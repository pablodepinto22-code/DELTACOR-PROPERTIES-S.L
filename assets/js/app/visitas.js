/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Visitas (assets/js/app/visitas.js)
   Huecos e invitaciones de visita (lógica pura en src/visits.js).
   ========================================================================== */
import {
  collection, doc, getDocs, query, runTransaction, setDoc, Timestamp, where
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { esc } from '../../../src/security.js';
import { getSolOverallStatus, isVisitStatus, normSolStatus, SOL_STATES } from '../../../src/solicitations.js';
import { formatSlotLabel, INVITE_STATES, inviteIdFor, isInviteOpen, slotStartMs } from '../../../src/visits.js';
import { isStandaloneUnit, isStandaloneVisitGroup, visitGroupIdFor } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { cloudSaveSol, reportCloudWriteError } from './nube.js';
import { fbDb } from './firebase.js';
import { queueSheetUpsert, trackBgOp } from './integraciones.js';
import { getCfg } from './utilidades.js';
import { CURRENT_USER, isVerifiedAdmin } from './sesion.js';
import { getPromoById, PROMOS, SOLS, unitOrigin, V } from './catalogo.js';

/* ==========================================================================
   VISITAS · huecos (visitSlots) e invitaciones (visitInvites)
   Reglas en firestore.rules · lógica pura en src/visits.js
   ========================================================================== */
export let VISIT_SLOTS = [];      // admin: huecos recientes y futuros · cliente: huecos de las promociones de sus invitaciones
export let VISIT_INVITES = [];    // admin: todas · cliente: solo las suyas (mismo correo verificado)
export let VISITS_LOADED = false;
export let VISITS_LOAD_ERROR = '';  // código del último fallo al cargar (p. ej. permission-denied si faltan las reglas)
export const visitsLoadErrorHtml = forAdmin => {
  const denied = VISITS_LOAD_ERROR === 'permission-denied';
  const msg = forAdmin
    ? (denied
      ? 'Firestore no permite leer las visitas: falta <b>publicar las reglas nuevas</b>. Firebase Console → Firestore Database → Reglas → pega el contenido completo de <code>firestore.rules</code> → <b>Publicar</b>. Después pulsa «Reintentar».'
      : `No se pudieron cargar las visitas (${esc(VISITS_LOAD_ERROR || 'sin conexión')}). Comprueba la conexión y pulsa «Reintentar».`)
    : 'Ahora mismo no podemos mostrar tus visitas. Inténtalo de nuevo en unos minutos o contacta con nosotros.';
  return `<div class="panel"><p class="m" style="margin-bottom:10px">${msg}</p><button type="button" class="btn sm" data-visits-retry>Reintentar</button></div>`;
};
const VISIT_HISTORY_DAYS = 90;

export const visitDocData = d => ({ ...d.data(), id: d.id });

let VISITS_ADMIN_INFLIGHT = null;
export let VISITS_LOADED_AT = 0;          // última carga completa del admin
export function loadVisitsForAdmin({ reconcile = true } = {}) {
  if (!VISITS_ADMIN_INFLIGHT) {
    VISITS_ADMIN_INFLIGHT = fetchVisitsForAdmin().finally(() => { VISITS_ADMIN_INFLIGHT = null; });
  }
  return VISITS_ADMIN_INFLIGHT.then(() => { if (reconcile && VISITS_LOADED && SOLS.length) reconcileVisitStatuses(); });
}
async function fetchVisitsForAdmin() {
  try {
    const since = Timestamp.fromMillis(Date.now() - VISIT_HISTORY_DAYS * 86400000);
    const [slotSnap, invSnap] = await Promise.all([
      getDocs(query(collection(fbDb, 'visitSlots'), where('startsAt', '>=', since))),
      getDocs(collection(fbDb, 'visitInvites'))
    ]);
    VISIT_SLOTS = slotSnap.docs.map(visitDocData);
    VISIT_INVITES = invSnap.docs.map(visitDocData);
    VISITS_LOADED = true;
    VISITS_LOADED_AT = Date.now();
    VISITS_LOAD_ERROR = '';
  } catch (err) {
    VISITS_LOAD_ERROR = String(err?.code || 'error');
    console.warn('No se pudieron cargar las visitas:', err);
  }
}

export async function loadVisitsForClient(email) {
  try {
    const invSnap = await getDocs(query(collection(fbDb, 'visitInvites'), where('email', '==', String(email || '').toLowerCase())));
    VISIT_INVITES = invSnap.docs.map(visitDocData);
    const promoIds = [...new Set(VISIT_INVITES.filter(isInviteOpen).map(i => String(i.promoId || '')))].filter(Boolean);
    const snaps = await Promise.all(promoIds.map(pid => getDocs(query(collection(fbDb, 'visitSlots'), where('promoId', '==', pid)))));
    VISIT_SLOTS = snaps.flatMap(sn => sn.docs.map(visitDocData));
    VISITS_LOADED = true;
    VISITS_LOAD_ERROR = '';
  } catch (err) {
    VISITS_LOAD_ERROR = String(err?.code || 'error');
    VISIT_INVITES = [];
    VISIT_SLOTS = [];
    console.warn('No se pudieron cargar tus visitas:', err);
  }
}

export const getClientInviteFor = (solId, ref) => VISIT_INVITES.find(i => i.id === inviteIdFor(solId, ref)) || null;
export const getSlotById = id => VISIT_SLOTS.find(sl => sl.id === id) || null;

/**
 * Admin: alinea el estado de cada vivienda con su invitación (el candidato reserva o cancela
 * desde su Área de clientes y no puede modificar candidaturas): reservada → «Visita programada»,
 * pendiente → «Programar visita». Guarda en Firestore y Google Sheets solo lo que cambia.
 */
export function reconcileVisitStatuses() {
  if (!isVerifiedAdmin()) return 0;
  let changed = 0;
  VISIT_INVITES.forEach(inv => {
    if (!isInviteOpen(inv)) return;
    const sol = SOLS.find(x => x.id === inv.solId);
    const sel = sol && (sol.selecciones || []).find(x => String(x.ref || '').toUpperCase() === String(inv.ref || '').toUpperCase());
    if (!sel) return;
    const cur = normSolStatus(sel.estado);
    if (!isVisitStatus(cur)) return;
    const want = inv.status === INVITE_STATES.BOOKED ? SOL_STATES.VISIT_SCHEDULED : SOL_STATES.VISIT_TO_SCHEDULE;
    if (cur === want) return;
    sel.estado = want;
    trackBgOp(cloudSaveSol(sol));
    if (getCfg().appsScriptUrl) {
      const viviendasEstados = (sol.selecciones || []).map(x => `${x.ref} (${normSolStatus(x.estado)})`).join(' | ');
      queueSheetUpsert(sol, { 6: getSolOverallStatus(sol), 14: viviendasEstados });
    }
    changed++;
  });
  return changed;
}

/** Admin: crea (o reabre) la invitación a programar visita de una vivienda de una candidatura. */
/**
 * Grupo de visitas = promoción, o la propia vivienda si es independiente (cada una está en una
 * dirección distinta y tiene su propio calendario de huecos).
 */
export function visitGroupInfo(groupId, inv = null) {
  if (isStandaloneVisitGroup(groupId)) {
    const u = V.find(x => isStandaloneUnit(x) && visitGroupIdFor(x) === groupId);
    return { id: groupId, name: u ? `Vivienda ${u.ref}` : (inv?.promoName || 'Vivienda independiente'), location: u?.ubicacion || '' };
  }
  const p = PROMOS.find(x => x.id === groupId);
  return { id: groupId, name: p?.name || inv?.promoName || '', location: p?.location || '' };
}
export function visitGroupsForAdmin() {
  return [
    ...PROMOS.map(p => ({ id: p.id, name: p.name })),
    ...V.filter(u => u && !u.deleted && isStandaloneUnit(u))
      .map(u => ({ id: visitGroupIdFor(u), name: `Vivienda ${u.ref}${u.ubicacion ? ` · ${u.ubicacion}` : ''} (independiente)` }))
  ];
}

export async function ensureVisitInvite(sol, ref) {
  if (!isVerifiedAdmin() || !sol || !ref) return null;
  const id = inviteIdFor(sol.id, ref);
  const existing = VISIT_INVITES.find(i => i.id === id);
  if (existing && isInviteOpen(existing)) return existing;
  const prop = V.find(v => String(v.ref).toUpperCase() === String(ref).toUpperCase()) || null;
  const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
  const invite = {
    id,
    solId: String(sol.id),
    ref: String(ref).toUpperCase(),
    promoId: prop ? visitGroupIdFor(prop) : 'cadmia',
    promoName: prop && isStandaloneUnit(prop) ? unitOrigin(prop) : (promo?.name || ''),
    unitLabel: [String(ref).toUpperCase(), prop ? unitOrigin(prop) : promo?.name, prop?.portal].filter(Boolean).join(' · '),
    email: String(sol.email || '').trim().toLowerCase(),
    nombre: String(sol.nombre || '').slice(0, 140),
    telefono: String(sol.telefono || '').slice(0, 24),
    status: INVITE_STATES.PENDING,
    slotId: '',
    slotStartsAt: null,
    slotLabel: '',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
    createdBy: CURRENT_USER?.email || ''
  };
  try {
    await setDoc(doc(fbDb, 'visitInvites', id), invite);
    VISIT_INVITES = [...VISIT_INVITES.filter(i => i.id !== id), invite];
    return invite;
  } catch (err) {
    reportCloudWriteError('la invitación de visita', err);
    return null;
  }
}

/** Admin: cierra una invitación (anulada, realizada o no presentado) liberando su hueco si hace falta. */
export async function closeVisitInvite(inviteId, status = INVITE_STATES.CANCELLED) {
  if (!isVerifiedAdmin()) return false;
  const inv = VISIT_INVITES.find(i => i.id === inviteId);
  if (!inv) return true;
  const invRef = doc(fbDb, 'visitInvites', inviteId);
  try {
    // Lee la invitación actual: si el candidato cambió de hora, se libera el hueco correcto
    const res = await runTransaction(fbDb, async tx => {
      const iSnap = await tx.get(invRef);
      if (!iSnap.exists()) return { gone: true };
      const cur = iSnap.data();
      const curSlotId = String(cur.slotId || '');
      let releaseSlot = false;
      if (status === INVITE_STATES.CANCELLED && curSlotId) {
        const sSnap = await tx.get(doc(fbDb, 'visitSlots', curSlotId));
        releaseSlot = sSnap.exists() && sSnap.data().inviteId === inviteId;
      }
      if (releaseSlot) tx.update(doc(fbDb, 'visitSlots', curSlotId), { booked: false, inviteId: '', bookedAt: null });
      tx.update(invRef, {
        status,
        ...(status === INVITE_STATES.CANCELLED ? { slotId: '', slotStartsAt: null, slotLabel: '' } : {}),
        updatedAt: Timestamp.now(),
        closedBy: CURRENT_USER?.email || ''
      });
      return { curSlotId, releaseSlot, cur };
    });
    if (res.gone) {
      VISIT_INVITES = VISIT_INVITES.filter(i => i.id !== inviteId);
      return true;
    }
    if (res.releaseSlot) {
      const sl = getSlotById(res.curSlotId);
      if (sl) Object.assign(sl, { booked: false, inviteId: '', bookedAt: null });
    }
    Object.assign(inv, { slotId: res.cur.slotId || '', slotStartsAt: res.cur.slotStartsAt ?? null, slotLabel: res.cur.slotLabel || '' });
    if (status === INVITE_STATES.CANCELLED) Object.assign(inv, { slotId: '', slotStartsAt: null, slotLabel: '' });
    inv.status = status;
    return true;
  } catch (err) {
    reportCloudWriteError('la actualización de la visita', err);
    return false;
  }
}

export const hasLiveSyncForVisits = () => Boolean(getCfg().appsScriptUrl);


/** Admin: cierra todas las invitaciones abiertas de una candidatura (alquilada, rechazada o archivada). */
export function closeSolVisitInvites(sol, doneRef = '') {
  if (!sol) return;
  VISIT_INVITES.filter(i => i.solId === sol.id && isInviteOpen(i)).forEach(inv => {
    // La vivienda alquilada con visita ya reservada se da por visitada; el resto se anula (libera su hueco)
    const status = doneRef && String(inv.ref).toUpperCase() === String(doneRef).toUpperCase() && inv.status === INVITE_STATES.BOOKED
      ? INVITE_STATES.DONE
      : INVITE_STATES.CANCELLED;
    trackBgOp(closeVisitInvite(inv.id, status));
  });
}

/**
 * Reserva (candidato o admin) un hueco para una invitación en una única escritura:
 * libera el hueco anterior (si lo había), ocupa el nuevo y apunta la invitación a él.
 */
export async function bookVisitSlot(invite, slot) {
  const slotRef = doc(fbDb, 'visitSlots', slot.id);
  const invRef = doc(fbDb, 'visitInvites', invite.id);
  const bookedAt = Timestamp.now();
  // Transacción: lee el hueco y la invitación ACTUALES en el servidor (no los de la pantalla) para
  // no pisar una reserva hecha entretanto ni dejar huecos «reservados» por nadie.
  const res = await runTransaction(fbDb, async tx => {
    const sSnap = await tx.get(slotRef);
    const iSnap = await tx.get(invRef);
    if (!sSnap.exists()) throw visitConflict('Ese horario ya no existe. Elige otro, por favor.');
    if (!iSnap.exists()) throw visitConflict('La invitación de visita ya no existe.');
    const sl = sSnap.data();
    const cur = iSnap.data();
    if (!isInviteOpen(cur)) throw visitConflict('Esta visita ya está cerrada.');
    if (sl.booked && sl.inviteId !== invite.id) throw visitConflict('Ese horario acaba de reservarse. Elige otro, por favor.');
    if (slotStartMs(sl) <= Date.now()) throw visitConflict('Ese horario ya ha pasado.');
    const oldSlotId = cur.slotId && cur.slotId !== slot.id ? String(cur.slotId) : '';
    let releaseOld = false;
    if (oldSlotId) {
      const oSnap = await tx.get(doc(fbDb, 'visitSlots', oldSlotId));
      releaseOld = oSnap.exists() && oSnap.data().inviteId === invite.id;
    }
    const slotLabel = formatSlotLabel(sl);
    if (releaseOld) tx.update(doc(fbDb, 'visitSlots', oldSlotId), { booked: false, inviteId: '', bookedAt: null });
    tx.update(slotRef, { booked: true, inviteId: invite.id, bookedAt });
    tx.update(invRef, { status: INVITE_STATES.BOOKED, slotId: slot.id, slotStartsAt: sl.startsAt, slotLabel, updatedAt: bookedAt });
    return { oldSlotId: releaseOld ? oldSlotId : '', startsAt: sl.startsAt, slotLabel };
  });
  const prevSlot = res.oldSlotId ? getSlotById(res.oldSlotId) : null;
  if (prevSlot) Object.assign(prevSlot, { booked: false, inviteId: '', bookedAt: null });
  Object.assign(slot, { booked: true, inviteId: invite.id, bookedAt, startsAt: res.startsAt });
  Object.assign(invite, { status: INVITE_STATES.BOOKED, slotId: slot.id, slotStartsAt: res.startsAt, slotLabel: res.slotLabel, updatedAt: bookedAt });
  return invite;
}

function visitConflict(message) {
  const err = new Error(message);
  err.code = 'visit-conflict';
  return err;
}

/** Cancela la reserva (candidato hasta 24 h antes, o admin): la invitación vuelve a «elegir día y hora». */
export async function cancelVisitBooking(invite) {
  const invRef = doc(fbDb, 'visitInvites', invite.id);
  const released = await runTransaction(fbDb, async tx => {
    const iSnap = await tx.get(invRef);
    if (!iSnap.exists()) throw visitConflict('La invitación de visita ya no existe.');
    const cur = iSnap.data();
    if (cur.status !== INVITE_STATES.BOOKED || !cur.slotId) return '';   // ya estaba cancelada
    const slotRef = doc(fbDb, 'visitSlots', String(cur.slotId));
    const sSnap = await tx.get(slotRef);
    const ownsSlot = sSnap.exists() && sSnap.data().inviteId === invite.id;
    if (ownsSlot) tx.update(slotRef, { booked: false, inviteId: '', bookedAt: null });
    tx.update(invRef, { status: INVITE_STATES.PENDING, slotId: '', slotStartsAt: null, slotLabel: '', updatedAt: Timestamp.now() });
    return ownsSlot ? String(cur.slotId) : '';
  });
  const sl = released ? getSlotById(released) : null;
  if (sl) Object.assign(sl, { booked: false, inviteId: '', bookedAt: null });
  Object.assign(invite, { status: INVITE_STATES.PENDING, slotId: '', slotStartsAt: null, slotLabel: '' });
  return invite;
}

// Asignación desde otros módulos (un import solo se puede leer)
export function setVisitSlots(value) { VISIT_SLOTS = value; return value; }
export function setVisitInvites(value) { VISIT_INVITES = value; return value; }
export function setVisitsLoaded(value) { VISITS_LOADED = value; return value; }
export function setVisitsLoadError(value) { VISITS_LOAD_ERROR = value; return value; }
export function setVisitsLoadedAt(value) { VISITS_LOADED_AT = value; return value; }
