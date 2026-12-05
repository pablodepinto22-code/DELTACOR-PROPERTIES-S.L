/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Área de clientes (assets/js/app/area-clientes.js)
   Mis solicitudes, justificantes y Mis visitas.
   ========================================================================== */
import { collection, getDocs, query, where } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { esc, isSafeHttpUrl, parseEsDateMs } from '../../../src/security.js';
import {
  getSolLifecycle as getSolLifecycleCore, isVisitStatus, normSolStatus, solStatusLabel
} from '../../../src/solicitations.js';
import {
  availableSlotsForInvite, canChangeBooking, formatSlotLabel, formatVisitDate, groupSlotsByDate, INVITE_STATES,
  inviteDisplayStatus, isInviteOpen, slotStartMs
} from '../../../src/visits.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './vistas.js';
import { AUTH_INITIALIZED, fbAuth, fbDb } from './firebase.js';
import { postToAppsScript } from './integraciones.js';
import { $, eur, getCfg, GOOGLE_ICON, notify } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import {
  CURRENT_USER, isVerifiedAdmin, loginUser, refreshVerificationStatus, requestPasswordReset,
  resendVerificationEmail, signInWithGoogle
} from './sesion.js';
import {
  getPromoById, getSessionReceipts, normalizeUnitSt, setSols, SITE_CONTENT, SOLS, unitOrigin, unitRoomsShort,
  V
} from './catalogo.js';
import {
  bookVisitSlot, cancelVisitBooking, getClientInviteFor, getSlotById, loadVisitsForClient, VISIT_INVITES,
  VISIT_SLOTS, visitGroupInfo, VISITS_LOAD_ERROR, VISITS_LOADED, visitsLoadErrorHtml
} from './visitas.js';
import { openAuthModal } from './cabecera.js';
import { floorFullLabel } from './tarjetas.js';

/* ==========================================================================
   ÁREA DE CLIENTES: MIS SOLICITUDES E HISTORIAL (#area-clientes / #mi-solicitud)
   ========================================================================== */
function getSolLifecycle(s) {
  return getSolLifecycleCore(s, ref => V.find(v => v.ref === ref), normalizeUnitSt);
}

function getUserSolicitudesBuckets(email, verificationCode = '') {
  const normEmail = String(email || '').trim().toLowerCase();
  const verCode = String(verificationCode || '').trim().toUpperCase();
  const byId = new Map();
  [...SOLS, ...getSessionReceipts()].forEach(s => {
    if (!s || s.deleted || !s.id) return;
    if (!byId.has(s.id)) byId.set(s.id, s);
  });
  let all = [...byId.values()]
    .filter(s => String(s.email || '').trim().toLowerCase() === normEmail)
    .sort((a, b) => {
      const tb = parseEsDateMs(b.archivedAt || b.fecha);
      const ta = parseEsDateMs(a.archivedAt || a.fecha);
      if (tb !== ta) return tb - ta;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  if (verCode) {
    const verClean = verCode.replace(/[\s.\-\/]+/g, '');
    all = all.filter(s => {
      const idMatch = String(s.id || '').trim().toUpperCase() === verCode;
      const dniClean = String(s.dni || s.dniLast4 || '').trim().toUpperCase().replace(/[\s.\-\/]+/g, '');
      const dniTailMatch = verClean.length >= 4 && dniClean.length >= 4 && dniClean.slice(-4) === verClean.slice(-4);
      return idMatch || dniTailMatch;
    });
  }
  const past = [];
  const active = [];
  all.forEach(s => {
    if (getSolLifecycle(s).isPast) past.push(s);
    else active.push(s);
  });
  return { all, active, past };
}

function renderSolicitudCards(email, opts = {}) {
  const verCode = String(opts.verificationCode || '').trim().toUpperCase();
  const mode = opts.mode === 'historial' ? 'historial' : 'solicitudes';
  const { active: activeFound, past: pastFound } = getUserSolicitudesBuckets(email, verCode);

  if (mode === 'historial') {
    if (!pastFound.length) {
      if (activeFound.length) {
        return `<div class="panel" style="background:var(--card2)"><p class="m">Todavía no tienes solicitudes pasadas en tu historial. Actualmente tienes <b>${activeFound.length}</b> solicitud${activeFound.length === 1 ? '' : 'es'} en curso. <a href="#area-clientes" style="color:var(--b1);font-weight:700">Ver Mis solicitudes →</a></p></div>`;
      }
      return `<div class="panel" style="background:var(--card2)"><p class="m">${verCode
        ? 'No encontramos solicitudes pasadas en el historial que coincidan con ese correo y código de verificación.'
        : 'Todavía no hay solicitudes pasadas registradas en tu historial.'} <a href="#viviendas" style="color:var(--b1);font-weight:700">Explorar viviendas →</a></p></div>`;
    }
    const soldCount = pastFound.filter(s => getSolLifecycle(s).kind === 'sold').length;
    const otherPastCount = pastFound.length - soldCount;
    const rowsHtml = pastFound.map(s => {
      const sels = Array.isArray(s.selecciones) ? s.selecciones : [];
      const lc = getSolLifecycle(s);
      return `
      <div class="panel" data-hist-card="${esc(s.id)}" style="background:var(--card2);margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
          <div>
            <b>Ref. ${esc(s.id)}</b> · <span class="m">${esc(s.nombre || '')}</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="st ${lc.badgeClass}">${esc(lc.label)}</span>
            <span class="m" style="font-size:.78rem">${s.fecha ? `Solicitada ${esc(s.fecha)}` : ''}${s.archivedAt ? `${s.fecha ? ' · ' : ''}Cerrada ${esc(s.archivedAt)}` : ''}</span>
          </div>
        </div>
        <div style="display:grid;gap:6px">
          ${sels.map(item => {
            const prop = V.find(v => v.ref === item.ref);
            const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
            const rawSt = normSolStatus(item.estado);
            const unitGone = Boolean(prop && normalizeUnitSt(prop.st) === 'A' && rawSt === 'En revisión');
            const stLabel = unitGone ? 'Ya alquilada' : (rawSt === 'Vendido' ? 'Formalizada' : rawSt);
            const badgeClass = rawSt === 'Vendido' ? 'D' : rawSt === 'Rechazada' ? 'A' : 'OFF';
            return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:6px;background:var(--card);border:1px solid var(--line)">
              <div style="min-width:0">
                <a href="#ficha/${encodeURIComponent(item.ref)}" style="font-weight:700;color:var(--tx);text-decoration:none">${esc(item.ref)}</a>
                ${promo ? `<span class="m" style="font-size:.76rem"> · ${esc(promo.name)}</span>` : ''}
                ${prop ? `<span class="m" style="font-size:.76rem"> · ${esc(unitRoomsShort(prop))} · ${eur(prop.r)}/mes</span>` : ''}
              </div>
              <span class="st ${badgeClass}">${esc(stLabel)}</span>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    }).join('');
    return `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:12px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <span class="st C">Solicitudes pasadas: ${pastFound.length}</span>
          ${soldCount ? `<span class="st D">Formalizadas: ${soldCount}</span>` : ''}
          ${otherPastCount ? `<span class="st OFF">No seleccionadas / cerradas: ${otherPastCount}</span>` : ''}
        </div>
        ${activeFound.length ? `<a href="#area-clientes" style="font-size:.82rem;font-weight:700;color:var(--b1);text-decoration:none">Ver ${activeFound.length} en curso →</a>` : ''}
      </div>
      ${rowsHtml}`;
  }

  if (!activeFound.length) {
    if (pastFound.length) {
      return `<div class="panel" style="background:var(--card2)"><p class="m">No tienes solicitudes activas en este momento, pero constan <b>${pastFound.length}</b> solicitud${pastFound.length === 1 ? '' : 'es'} pasada${pastFound.length === 1 ? '' : 's'} en tu historial. <a href="#area-clientes/historial" style="color:var(--b1);font-weight:700">Ver historial →</a></p></div>`;
    }
    return `<div class="panel" style="background:var(--card2)"><p class="m">${verCode
      ? 'No encontramos ninguna candidatura activa que coincida con ese correo y código de verificación. Revisa tu referencia (SOL-...) o los últimos 4 caracteres de tu DNI/NIE.'
      : 'No tienes candidaturas activas registradas con este correo electrónico.'} <a href="#contacto" style="color:var(--b1);font-weight:700">Enviar candidatura →</a></p></div>`;
  }
  const buildSolProgressHtml = st => {
    if (st === 'Rechazada') {
      return `
        <div class="sol-stepper" role="list" aria-label="Progreso de solicitud: No seleccionada">
          <div class="sol-step done" role="listitem"><span class="sol-step-dot">✓</span><span class="sol-step-lbl">Recibida</span></div>
          <div class="sol-step done rej-prev" role="listitem"><span class="sol-step-dot">✓</span><span class="sol-step-lbl">Revisada</span></div>
          <div class="sol-step rej" role="listitem" aria-current="step"><span class="sol-step-dot">✕</span><span class="sol-step-lbl">No seleccionada</span></div>
        </div>`;
    }
    // Pasos: Recibida → En revisión → Preaprobada → Visita → Alquilada
    const order = ['En revisión', 'Aprobado', 'Programar visita', 'Vendido'];
    const pos = st === 'Visita programada' ? 2 : Math.max(0, order.indexOf(st));
    const isSold = st === 'Vendido';
    const stepCls = i => (isSold || i < pos ? 'done' : i === pos ? `cur ${i === 0 ? 'is-rev' : 'is-ok'}` : 'todo');
    const labels = ['En revisión', 'Preaprobada', st === 'Visita programada' ? 'Visita programada' : 'Visita', 'Alquilada'];
    return `
      <div class="sol-stepper" role="list" aria-label="Progreso de solicitud: ${esc(solStatusLabel(st))}">
        <div class="sol-step done" role="listitem"><span class="sol-step-dot">✓</span><span class="sol-step-lbl">Recibida</span></div>
        ${labels.map((lbl, i) => `<div class="sol-step ${stepCls(i)}" role="listitem" ${i === pos && !isSold ? 'aria-current="step"' : ''}><span class="sol-step-dot">${isSold || i < pos ? '✓' : i + 2}</span><span class="sol-step-lbl">${esc(lbl)}</span></div>`).join('')}
      </div>`;
  };
  return activeFound.map(s => `
    <div class="panel" style="background:var(--card2);margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:10px">
        <div><b>${esc(s.nombre)}</b> · <span class="m">Ref. ${esc(s.id)}</span></div>
        <span class="m">${esc(s.fecha)}</span>
      </div>
      ${(Array.isArray(s.selecciones) ? s.selecciones : []).map(item => {
        const prop = V.find(v => v.ref === item.ref);
        const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
        const st = normSolStatus(item.estado);
        const badgeClass = st === 'Aprobado' || st === 'Vendido' || isVisitStatus(st) ? 'D' : st === 'Rechazada' ? 'A' : 'R';
        const visitInvite = isVisitStatus(st) ? getClientInviteFor(s.id, item.ref) : null;
        const safeRentger = prop?.rentgerUrl && isSafeHttpUrl(prop.rentgerUrl) ? prop.rentgerUrl : '';
        return `
        <div class="sol-unit-card" data-sol-status="${esc(st)}">
          <div class="sol-unit-top">
            <div>
              <a href="#ficha/${encodeURIComponent(item.ref)}" style="font-weight:800;color:var(--tx);text-decoration:none">${esc(item.ref)}</a>
              ${prop ? `<span class="m" style="font-size:.76rem"> · ${esc(unitOrigin(prop))}</span>` : (promo ? `<span class="m" style="font-size:.76rem"> · ${esc(promo.name)}</span>` : '')}
              ${prop ? `<div class="m" style="font-size:.78rem;margin-top:2px">${esc([unitRoomsShort(prop), floorFullLabel(prop.pl), `${eur(prop.r)}/mes`].filter(Boolean).join(' · '))}</div>` : ''}
            </div>
            <span class="st ${badgeClass}">${esc(solStatusLabel(st))}</span>
          </div>
          ${buildSolProgressHtml(st)}
          <div class="sol-unit-foot">
            <div style="flex:1;min-width:180px">
              ${st === 'Aprobado'
                ? `<span style="color:var(--ok-tx);font-weight:700;font-size:.83rem">${ICO('check')} ${safeRentger ? '¡Preaprobado! Sube tu documentación para continuar.' : 'Preaprobado · Te enviaremos el enlace de documentación por correo.'}</span>`
                : st === 'Programar visita'
                ? `<span style="color:var(--ok-tx);font-weight:700;font-size:.83rem">${ICO('clock')} ¡Ya puedes programar tu visita! Elige día y hora en «Mis visitas».</span>`
                : st === 'Visita programada'
                ? `<span style="color:var(--ok-tx);font-weight:700;font-size:.83rem">${ICO('check')} Visita programada${visitInvite?.slotLabel ? `: ${esc(visitInvite.slotLabel)}` : ''}</span>`
                : st === 'Vendido'
                ? `<span style="color:var(--ok-tx);font-weight:700;font-size:.83rem">${ICO('check')} Operación cerrada · ¡Gracias por confiar en Deltacor Properties!</span>`
                : st === 'Rechazada'
                ? `<span class="m" style="font-size:.82rem">Candidatura no seleccionada para esta unidad. Puedes consultar otras viviendas libres.</span>`
                : `<span class="m" style="font-size:.82rem">Nuestro equipo está revisando tu perfil. Te avisaremos por correo al cambiar de estado.</span>`}
            </div>
            ${st === 'Aprobado' && safeRentger
              ? `<a class="btn ok sm" href="${esc(safeRentger)}" target="_blank" rel="noopener noreferrer">${ICO('file')} Subir documentación en Rentger →</a>`
              : isVisitStatus(st)
              ? `<a class="btn ok sm" href="#area-clientes/visitas">${ICO('clock')} ${st === 'Programar visita' ? 'Programar visita →' : 'Ver mis visitas →'}</a>`
              : st === 'Rechazada'
              ? `<a class="btn g sm" href="#viviendas">Ver otras viviendas →</a>`
              : `<a class="btn g sm" href="#ficha/${encodeURIComponent(item.ref)}">Ver vivienda</a>`}
          </div>
        </div>`;
      }).join('')}
    </div>`).join('');
}

let CLIENT_AREA_RENDER_SEQ = 0;

/* --------------------------------------------------------------------------
   ÁREA DE CLIENTES · MIS VISITAS (#area-clientes/visitas)
   -------------------------------------------------------------------------- */
let myVisitsChangeOpen = '';   // invitación cuya lista de horarios para «Cambiar día» está desplegada

function renderVisitSlotPicker(inv) {
  const byDay = groupSlotsByDate(availableSlotsForInvite(VISIT_SLOTS, inv));
  if (!byDay.size) {
    return '<p class="m" style="font-size:.84rem">Todavía no hay horarios disponibles para esta vivienda. Te avisaremos por correo en cuanto los publiquemos.</p>';
  }
  return `<div class="my-visit-days">${[...byDay.entries()].map(([date, list]) => `
    <div class="my-visit-day">
      <b>${esc(formatVisitDate(date))}</b>
      <div class="my-visit-times">${list.map(sl => `<button type="button" class="btn g sm" data-book-slot="${esc(sl.id)}" data-invite="${esc(inv.id)}">${esc(sl.time)}</button>`).join('')}</div>
    </div>`).join('')}</div>`;
}

function renderMyVisitsHtml() {
  const nowMs = Date.now();
  const open = VISIT_INVITES.filter(isInviteOpen).sort((a, b) => String(a.ref).localeCompare(String(b.ref)));
  const past = VISIT_INVITES.filter(i => !isInviteOpen(i)).sort((a, b) => slotStartMs({ startsAt: b.updatedAt }) - slotStartMs({ startsAt: a.updatedAt }));
  const office = [SITE_CONTENT?.officePhone, SITE_CONTENT?.officeEmail].filter(Boolean).join(' · ');
  const cards = open.map(inv => {
    const disp = inviteDisplayStatus(inv, nowMs);
    const promo = visitGroupInfo(inv.promoId, inv);
    const canChange = inv.status === INVITE_STATES.BOOKED && canChangeBooking(inv.slotStartsAt, nowMs);
    return `
      <div class="sol-unit-card my-visit-card">
        <div class="sol-unit-top">
          <div>
            <a href="#ficha/${encodeURIComponent(inv.ref)}" style="font-weight:800;color:var(--tx);text-decoration:none">${esc(inv.ref)}</a>
            <span class="m" style="font-size:.76rem"> · ${esc(promo?.name || inv.promoName || '')}</span>
            ${promo?.location ? `<div class="m" style="font-size:.78rem;margin-top:2px">${ICO('pin')} ${esc(promo.location)}</div>` : ''}
          </div>
          <span class="st ${disp.cls === 'ok' ? 'D' : 'R'}">${esc(disp.label)}</span>
        </div>
        ${inv.status === INVITE_STATES.BOOKED ? `
          <div class="my-visit-booked">
            <b>${ICO('clock')} ${esc(inv.slotLabel || '')}</b>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
              ${canChange
                ? `<button type="button" class="btn g sm" data-change-visit="${esc(inv.id)}">${myVisitsChangeOpen === inv.id ? 'Ocultar horarios' : 'Cambiar día u hora'}</button>
                   <button type="button" class="btn bad sm" data-cancel-visit="${esc(inv.id)}">Cancelar visita</button>`
                : `<span class="m" style="font-size:.8rem">Faltan menos de 24 h: para cualquier cambio contacta con nosotros${office ? ` (${esc(office)})` : ''}.</span>`}
            </div>
            ${canChange && myVisitsChangeOpen === inv.id ? `<div style="margin-top:10px">${renderVisitSlotPicker(inv)}</div>` : ''}
          </div>`
          : `<p style="margin:8px 0;font-weight:600;font-size:.88rem">Elige el día y la hora que mejor te vengan:</p>${renderVisitSlotPicker(inv)}`}
      </div>`;
  });
  const hist = past.map(inv => {
    const disp = inviteDisplayStatus(inv, nowMs);
    return `<div class="vis-list-row"><span><b>${esc(inv.ref)}</b> · ${esc(visitGroupInfo(inv.promoId, inv).name)}</span><span class="m">${esc(disp.label)}${inv.slotLabel ? ` · ${esc(inv.slotLabel)}` : ''}</span></div>`;
  });
  return `
    ${cards.length ? cards.join('') : `<div class="panel" style="background:var(--card2)"><p class="m">No tienes visitas pendientes. Cuando una de tus solicitudes pase a <b>«Programar visita»</b> te avisaremos por correo y podrás elegir día y hora aquí.</p></div>`}
    ${hist.length ? `<h3 style="margin:18px 0 6px;font-size:1.02rem">Visitas anteriores</h3>${hist.join('')}` : ''}`;
}

/** Avisa al Apps Script (v5.0) para enviar la confirmación o la cancelación por correo. Silencioso si no está disponible. */
async function notifyVisitChange(inviteId, event) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url || !fbAuth.currentUser) return;
  const rawBase = String(getCfg().baseUrl || (location.origin + location.pathname)).trim().replace(/\/+$/, '');
  const portalUrl = isSafeHttpUrl(rawBase) ? `${rawBase}/#area-clientes/visitas` : '';
  try { await postToAppsScript(url, { action: 'visit_notify', inviteId, event, portalUrl }); } catch (_) {}
}

function bindMyVisits(isStillActive) {
  const host = $('v-mi-solicitud');
  if (!host) return;
  host.onclick = async e => {
    const btn = e.target.closest('[data-book-slot],[data-cancel-visit],[data-change-visit],[data-visits-retry]');
    if (!btn || !isStillActive()) return;
    const rerender = () => { if ($('lsVisits')) $('lsVisits').innerHTML = VISITS_LOAD_ERROR ? visitsLoadErrorHtml(false) : renderMyVisitsHtml(); };
    if (btn.hasAttribute('data-visits-retry')) {
      btn.disabled = true;
      await loadVisitsForClient(CURRENT_USER?.email);
      rerender();
      return;
    }
    if (btn.dataset.changeVisit) {
      myVisitsChangeOpen = myVisitsChangeOpen === btn.dataset.changeVisit ? '' : btn.dataset.changeVisit;
      rerender();
      return;
    }
    const inv = VISIT_INVITES.find(i => i.id === (btn.dataset.invite || btn.dataset.cancelVisit));
    if (!inv) return;
    if (btn.dataset.cancelVisit) {
      if (!window.confirm(`¿Cancelar tu visita del ${inv.slotLabel}? Podrás elegir otro día después.`)) return;
      btn.disabled = true;
      try {
        await cancelVisitBooking(inv);
        notify('Visita cancelada. Puedes elegir otro día cuando quieras.');
        notifyVisitChange(inv.id, 'cancelled');
      } catch (err) {
        console.warn('No se pudo cancelar la visita:', err?.code || err);
        notify('No se pudo cancelar (quizá faltan menos de 24 h). Contacta con nosotros para cambiarla.');
      }
      myVisitsChangeOpen = '';
      await loadVisitsForClient(CURRENT_USER?.email);
      rerender();
      return;
    }
    const slot = getSlotById(btn.dataset.bookSlot);
    if (!slot) return;
    const label = formatSlotLabel(slot);
    const isChange = inv.status === INVITE_STATES.BOOKED;
    if (!window.confirm(`${isChange ? '¿Cambiar tu visita a' : '¿Confirmar tu visita el'} ${label}?`)) return;
    btn.disabled = true;
    try {
      await bookVisitSlot(inv, slot);
      notify(`Visita confirmada: ${label}. Te enviamos la confirmación por correo.`);
      notifyVisitChange(inv.id, isChange ? 'changed' : 'booked');
    } catch (err) {
      console.warn('No se pudo reservar la visita:', err?.code || err);
      notify(err?.code === 'visit-conflict' ? err.message : 'Ese horario acaba de reservarse o ya no está disponible. Elige otro, por favor.');
    }
    myVisitsChangeOpen = '';
    await loadVisitsForClient(CURRENT_USER?.email);
    rerender();
  };
}

export function renderMiSolicitud(subTab = 'solicitudes') {
  const renderSeq = ++CLIENT_AREA_RENDER_SEQ;
  const sec = $('v-mi-solicitud');
  const activeSub = subTab === 'historial' ? 'historial' : subTab === 'visitas' ? 'visitas' : 'solicitudes';
  const subTitle = activeSub === 'historial' ? 'Historial' : activeSub === 'visitas' ? 'Mis visitas' : 'Mis solicitudes';
  const buildTabsHtml = (counts = null) => {
    const solSuffix = counts ? ` (${counts.active})` : '';
    const histSuffix = counts ? ` (${counts.past})` : '';
    const openVisits = VISIT_INVITES.filter(isInviteOpen).length;
    return `
    <div class="tabs" id="clientAreaTabs" style="margin-bottom:16px">
      <a class="chip ${activeSub === 'solicitudes' ? 'on' : ''}" id="caTabSol" href="#area-clientes" style="text-decoration:none">${ICO('file')} Mis solicitudes${solSuffix}</a>
      <a class="chip ${activeSub === 'visitas' ? 'on' : ''}" id="caTabVisits" href="#area-clientes/visitas" style="text-decoration:none">${ICO('clock')} Mis visitas${openVisits ? ` (${openVisits})` : ''}</a>
      <a class="chip ${activeSub === 'historial' ? 'on' : ''}" id="caTabHist" href="#area-clientes/historial" style="text-decoration:none">${ICO('clock')} Historial${histSuffix}</a>
    </div>`;
  };
  const syncTabCounts = email => {
    const b = getUserSolicitudesBuckets(email);
    if ($('caTabSol')) $('caTabSol').innerHTML = `${ICO('file')} Mis solicitudes (${b.active.length})`;
    if ($('caTabHist')) $('caTabHist').innerHTML = `${ICO('clock')} Historial (${b.past.length})`;
  };

  if (CURRENT_USER) {
    if (CURRENT_USER.emailVerified !== true) {
      sec.innerHTML = `
      <div class="head">
        <div>
          <span class="tag" style="margin-bottom:8px">ÁREA DE CLIENTES</span>
          <h2>Verifica tu correo electrónico</h2>
          <p>Por seguridad y cumplimiento RGPD, necesitamos confirmar que eres el titular de <b>${esc(CURRENT_USER.email)}</b> antes de mostrar solicitudes o habilitar permisos de acceso.</p>
        </div>
      </div>
      <div class="panel" style="max-width:620px">
        <p style="margin-bottom:12px">Te hemos enviado un enlace de verificación a <b>${esc(CURRENT_USER.email)}</b>. Ábrelo desde tu bandeja de entrada (o revisa la carpeta de spam) y después pulsa <b>«Ya lo verifiqué»</b>.</p>
        <div class="cta" style="margin-bottom:12px">
          <button type="button" class="btn sm" id="checkVerifyBtn">${ICO('check')} Ya lo verifiqué · Comprobar</button>
          <button type="button" class="btn g sm" id="resendVerifyBtn">${ICO('mail')} Reenviar enlace de verificación</button>
        </div>
        <p class="m" style="font-size:.8rem">Consejo: si accedes con el botón <b>Continuar con Google</b>, tu correo queda verificado automáticamente al instante.</p>
      </div>`;
      $('checkVerifyBtn').onclick = async () => {
        const b = $('checkVerifyBtn');
        b.disabled = true;
        b.textContent = 'Comprobando…';
        const res = await refreshVerificationStatus();
        if (res.verified) {
          notify(res.role === 'admin' ? 'Correo verificado · Acceso de administrador activado' : 'Correo verificado correctamente');
          if (res.role === 'admin') location.hash = 'admin/promociones';
          else renderMiSolicitud(activeSub);
        } else {
          b.disabled = false;
          b.innerHTML = `${ICO('check')} Ya lo verifiqué · Comprobar`;
          notify('Tu correo todavía aparece sin verificar. Abre el enlace recibido en tu email y vuelve a intentarlo.');
        }
      };
      $('resendVerifyBtn').onclick = async () => {
        const b = $('resendVerifyBtn');
        b.disabled = true;
        const res = await resendVerificationEmail();
        notify(res.msg);
        b.disabled = false;
      };
      return;
    }

    const isAdmin = isVerifiedAdmin();
    const initBuckets = !isAdmin ? getUserSolicitudesBuckets(CURRENT_USER.email) : null;
    sec.innerHTML = `
    <div class="head">
      <div>
        <span class="tag" style="margin-bottom:8px">ÁREA DE CLIENTES</span>
        <h2>Área de clientes · ${subTitle}</h2>
        <p style="font-weight:600;color:var(--tx);margin-bottom:4px">Mi cuenta · ${esc(CURRENT_USER.name)} <span class="m" style="font-weight:500">(${esc(CURRENT_USER.email)})</span></p>
        <p>${isAdmin
          ? 'Has iniciado sesión con perfil de administrador. Usa el menú desplegable superior derecho con tu nombre para gestionar viviendas, candidaturas y QRs.'
          : (activeSub === 'historial'
            ? 'Aquí se recopilan tus solicitudes que ya pasaron: operaciones formalizadas, no seleccionadas o cerradas.'
            : activeSub === 'visitas'
              ? 'Elige día y hora para visitar las viviendas que te hemos preseleccionado. Puedes cambiar o cancelar tu visita hasta 24 horas antes.'
              : 'Consulta el estado actualizado de tus solicitudes activas y accede a la fase documental cuando seas preaprobado.')}</p>
      </div>
      ${isAdmin ? `<a class="btn sm" href="#admin/inventario">Abrir herramientas de gestión →</a>` : ''}
    </div>
    ${buildTabsHtml(initBuckets ? { active: initBuckets.active.length, past: initBuckets.past.length } : null)}
    <div class="panel" style="max-width:760px">
      ${isAdmin ? `
        <label>${activeSub === 'historial' ? 'Consultar historial de solicitudes pasadas por correo' : 'Consultar solicitudes activas por correo de solicitante'}
          <div style="display:flex;gap:10px;margin-top:5px;flex-wrap:wrap">
            <input id="quickLookupEmail" type="email" maxlength="160" placeholder="correo@solicitante.com" style="margin:0;flex:1;min-width:200px">
            <button type="button" class="btn sm" id="quickLookupBtn">Buscar</button>
          </div>
        </label>
        <div id="ls" style="margin-top:14px"><p class="m">Introduce el correo de un solicitante para consultar ${activeSub === 'historial' ? 'sus solicitudes pasadas en el historial' : 'el estado de sus solicitudes activas'}.</p></div>
      ` : activeSub === 'visitas' ? `
        <div id="lsVisits">${VISITS_LOADED ? renderMyVisitsHtml() : VISITS_LOAD_ERROR ? visitsLoadErrorHtml(false) : '<p class="m">Cargando tus visitas…</p>'}</div>
      ` : `
        <div id="ls">${renderSolicitudCards(CURRENT_USER.email, { mode: activeSub })}</div>
      `}
    </div>`;

    if (!isAdmin && activeSub === 'visitas') {
      bindMyVisits(() => renderSeq === CLIENT_AREA_RENDER_SEQ && sec.classList.contains('on'));
      loadVisitsForClient(CURRENT_USER.email).then(() => {
        if (renderSeq !== CLIENT_AREA_RENDER_SEQ || !sec.classList.contains('on')) return;
        if ($('lsVisits')) $('lsVisits').innerHTML = VISITS_LOAD_ERROR ? visitsLoadErrorHtml(false) : renderMyVisitsHtml();
        const openVisits = VISIT_INVITES.filter(isInviteOpen).length;
        if ($('caTabVisits')) $('caTabVisits').innerHTML = `${ICO('clock')} Mis visitas${openVisits ? ` (${openVisits})` : ''}`;
      });
      return;
    }

    if (isAdmin) {
      $('quickLookupBtn').onclick = async () => {
        const em = $('quickLookupEmail').value.trim().toLowerCase();
        if (!em) { notify('Introduce un correo electrónico'); return; }
        $('ls').innerHTML = renderSolicitudCards(em, { mode: activeSub });
      };
    } else if (CURRENT_USER.email) {
      (async () => {
        try {
          const curEm = CURRENT_USER.email.toLowerCase();
          const curUid = String(CURRENT_USER.uid || '').trim();
          const queries = [getDocs(query(collection(fbDb, 'solicitudes'), where('email', '==', curEm)))];
          if (curUid) {
            queries.push(getDocs(query(collection(fbDb, 'solicitudes'), where('ownerUid', '==', curUid))));
          }
          const settled = await Promise.allSettled(queries);
          const mergedById = new Map();
          for (const res of settled) {
            if (res.status === 'fulfilled' && res.value?.docs) {
              res.value.docs.forEach(d => {
                const row = d.data();
                if (row && !row.deleted && row.id) mergedById.set(row.id, row);
              });
            }
          }
          const remote = [...mergedById.values()];
          if (remote.length) {
            setSols([...remote, ...SOLS.filter(s => s && !s.deleted && !mergedById.has(s.id) && String(s.email || '').trim().toLowerCase() !== curEm)]);
            if (renderSeq !== CLIENT_AREA_RENDER_SEQ || !sec.classList.contains('on')) return;
            if ($('ls')) $('ls').innerHTML = renderSolicitudCards(CURRENT_USER.email, { mode: activeSub });
            syncTabCounts(CURRENT_USER.email);
          }
        } catch (_) {}
      })();
    }
    return;
  }

  if (!AUTH_INITIALIZED) {
    sec.innerHTML = `
    <div class="panel" style="max-width:480px;margin:32px auto;text-align:center;padding:28px 20px">
      <h3 style="margin-bottom:6px">Verificando tu sesión…</h3>
      <p class="m">Comprobando tus credenciales de acceso de forma segura.</p>
    </div>`;
    return;
  }

  const hasSessionReceipts = getSessionReceipts().length > 0;
  sec.innerHTML = `
  <div class="head">
    <div>
      <span class="tag" style="margin-bottom:8px">ÁREA DE CLIENTES</span>
      <h2>Área de clientes · ${subTitle}</h2>
      <p>${activeSub === 'visitas'
        ? 'Para programar tu visita, inicia sesión con el <b>mismo correo de tu candidatura</b> (con Google o con contraseña). Si enviaste la candidatura sin cuenta, créala en segundos con ese correo.'
        : activeSub === 'historial'
        ? 'Por protección de datos (RGPD), inicia sesión con el <b>mismo correo de tu candidatura</b> para consultar las solicitudes cerradas, formalizadas o archivadas desde cualquier dispositivo.'
        : 'Por protección de datos (RGPD), inicia sesión con el <b>mismo correo de tu candidatura</b> para consultar el estado actualizado en tiempo real y gestionar tus visitas.'}</p>
    </div>
  </div>
  ${buildTabsHtml()}
  <div class="split">
    <div class="panel">
      <h3>Iniciar sesión en tu cuenta</h3>
      <div style="margin-top:12px">
        <button type="button" class="btn btn-google" id="pageGoogleBtn">${GOOGLE_ICON} Continuar con Google</button>
      </div>
      <div class="auth-sep">o con correo y contraseña</div>
      <form id="pageLoginForm">
        <label>Correo electrónico
          <input id="pLoginEmail" type="email" autocomplete="email" maxlength="160" required placeholder="tu@correo.com">
        </label>
        <label>Contraseña
          <input id="pLoginPass" type="password" autocomplete="current-password" maxlength="128" required placeholder="••••••••">
        </label>
        <div class="err-txt" id="pLoginErr" style="margin-bottom:10px" hidden></div>
        <button class="btn" id="pLoginSubmit" style="width:100%" type="submit">Acceder</button>
        <div style="text-align:center;margin-top:10px">
          <button type="button" id="pForgotPassBtn" style="background:none;border:0;color:var(--mut);font-size:.82rem;font-weight:600;cursor:pointer;text-decoration:underline">¿Has olvidado tu contraseña?</button>
        </div>
      </form>
    </div>

    <div class="panel">
      <h3>¿Primera vez o consultas desde otro dispositivo?</h3>
      <p class="m" style="margin:6px 0 12px">Por tu privacidad (RGPD), el estado actualizado de tu candidatura, tus citas de visita y tu historial solo son accesibles tras verificar tu cuenta con el <b>mismo correo</b> que indicaste en el formulario.</p>
      <button type="button" class="btn g" id="pageCreateAccountBtn" style="width:100%">Crear cuenta de candidato</button>
      <p class="m" style="font-size:.8rem;margin:10px 0 0">Si usas Gmail o Google Workspace, también puedes acceder directamente con <b>Continuar con Google</b>.</p>
      ${activeSub === 'solicitudes' ? `
      <details id="sessionReceiptBox" ${hasSessionReceipts ? 'open' : ''} style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
        <summary style="cursor:pointer;font-weight:700;font-size:.9rem">Ver justificante enviado en esta sesión</summary>
        <p class="m" style="font-size:.82rem;margin:8px 0 12px">Solo muestra candidaturas enviadas desde esta pestaña antes de cerrarla. Para ver cambios de estado o acceder desde otro dispositivo, inicia sesión o crea tu cuenta arriba.</p>
        <div style="display:grid;gap:10px">
          <label style="margin:0">Correo electrónico
            <input id="quickLookupEmail" type="email" maxlength="160" autocomplete="email" placeholder="nombre@correo.com">
          </label>
          <label style="margin:0">Referencia (SOL-...) o últimos 4 caracteres del DNI/NIE
            <input id="quickLookupCode" type="text" maxlength="24" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Ej. SOL-A1B2C3 o 5678Z" style="text-transform:uppercase">
          </label>
          <button type="button" class="btn g" id="quickLookupBtn" style="width:100%">Ver justificante de esta sesión</button>
        </div>
        <div id="ls" style="margin-top:14px"></div>
      </details>` : ''}
    </div>
  </div>`;

  $('pageGoogleBtn').onclick = () => {
    const gBtn = $('pageGoogleBtn');
    gBtn.disabled = true;
    signInWithGoogle(user => {
      const isAdm = isVerifiedAdmin();
      notify(isAdm
        ? `Sesión iniciada como ${user.name}. Abriendo panel de gestión…`
        : `Bienvenido, ${user.name}`);
      if (isAdm) location.hash = 'admin/promociones';
      else renderMiSolicitud(activeSub);
    }).finally(() => { if (gBtn) gBtn.disabled = false; });
  };

  if ($('pageCreateAccountBtn')) {
    $('pageCreateAccountBtn').onclick = () => {
      openAuthModal($('pLoginEmail')?.value?.trim() || '', { startInSignup: true });
    };
  }

  if ($('pForgotPassBtn')) {
    $('pForgotPassBtn').onclick = async () => {
      if ($('pLoginErr')) $('pLoginErr').hidden = true;
      const res = await requestPasswordReset($('pLoginEmail')?.value || '');
      if (!res.ok) {
        if ($('pLoginErr')) {
          $('pLoginErr').textContent = res.msg;
          $('pLoginErr').hidden = false;
        }
      } else {
        notify(res.msg);
      }
    };
  }

  $('pageLoginForm').onsubmit = async e => {
    e.preventDefault();
    if ($('pLoginErr')) $('pLoginErr').hidden = true;
    const btn = $('pLoginSubmit');
    btn.disabled = true;
    btn.textContent = 'Accediendo…';
    const res = await loginUser($('pLoginEmail')?.value || '', $('pLoginPass')?.value || '');
    if (!res.ok) {
      if (btn) { btn.disabled = false; btn.textContent = 'Acceder'; }
      if ($('pLoginErr')) {
        $('pLoginErr').textContent = res.msg;
        $('pLoginErr').hidden = false;
      }
      return;
    }
    if (res.needsVerification) {
      notify(`Verifica tu correo (${res.user.email}) para acceder a tus datos privados.`);
      renderMiSolicitud(activeSub);
      return;
    }
    const isAdm = isVerifiedAdmin();
    notify(isAdm
      ? `Sesión iniciada como ${res.user.name}. Abriendo panel de gestión…`
      : `Bienvenido, ${res.user.name}`);
    if (isAdm) location.hash = 'admin/promociones';
    else renderMiSolicitud(activeSub);
  };

  if ($('quickLookupBtn')) {
    $('quickLookupBtn').onclick = () => {
      const em = $('quickLookupEmail')?.value.trim().toLowerCase() || '';
      const code = $('quickLookupCode')?.value.trim().toUpperCase() || '';
      if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
        notify('Introduce un correo electrónico válido');
        $('quickLookupEmail')?.focus();
        return;
      }
      if (code.length < 4) {
        notify('Introduce tu referencia SOL-... o los últimos 4 caracteres de tu DNI/NIE');
        $('quickLookupCode')?.focus();
        return;
      }
      if (renderSeq !== CLIENT_AREA_RENDER_SEQ || !sec.classList.contains('on')) return;
      const out = $('ls');
      if (!out) return;
      const { active, past } = getUserSolicitudesBuckets(em, code);
      if (active.length || past.length) {
        out.innerHTML = renderSolicitudCards(em, { verificationCode: code, mode: 'solicitudes' });
      } else {
        out.innerHTML = `
          <div class="panel" style="background:var(--card2)">
            <p class="m" style="margin:0 0 10px">No hay ningún justificante guardado en esta pestaña para <b>${esc(em)}</b> con ese código. Si enviaste tu candidatura en otro momento o dispositivo, inicia sesión o crea tu cuenta con ese mismo correo para consultar el estado real.</p>
            <button type="button" class="btn sm g" id="quickSignupHintBtn">Crear cuenta con ${esc(em)}</button>
          </div>`;
        if ($('quickSignupHintBtn')) {
          $('quickSignupHintBtn').onclick = () => openAuthModal(em, { startInSignup: true });
        }
      }
    };
  }
}
