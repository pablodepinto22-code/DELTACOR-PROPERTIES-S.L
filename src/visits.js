/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Visitas a viviendas (src/visits.js)
   Lógica pura compartida por el panel de administración («Visitas»), el Área de clientes
   («Mis visitas») y los tests. Las reglas de seguridad están en firestore.rules
   (colecciones visitSlots e visitInvites) y se prueban en tests/rules/.
   ========================================================================== */

export const VISIT_CHANGE_LIMIT_MS = 24 * 60 * 60 * 1000;   // el candidato puede cambiar/cancelar hasta 24 h antes
export const VISIT_MIN_LEAD_MS = 2 * 60 * 60 * 1000;        // no se ofrecen huecos que empiezan en menos de 2 h
export const VISIT_DEFAULT_DURATION = 30;

// Estados de una invitación de visita
export const INVITE_STATES = Object.freeze({
  PENDING: 'pending',     // el candidato aún no ha elegido hueco
  BOOKED: 'booked',       // hueco reservado
  DONE: 'done',           // visita realizada (la marca el admin)
  NOSHOW: 'noshow',       // no se presentó
  CANCELLED: 'cancelled'  // anulada por el admin (p. ej. la vivienda cambió de estado)
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidVisitDate = d => DATE_RE.test(String(d || '')) && !Number.isNaN(new Date(`${d}T00:00:00`).getTime());
export const isValidVisitTime = t => TIME_RE.test(String(t || ''));

/** Fecha y hora LOCALES (las del navegador del admin, en España) → milisegundos. */
export function localDateTimeToMs(date, time) {
  if (!isValidVisitDate(date) || !isValidVisitTime(time)) return Number.NaN;
  return new Date(`${date}T${time}:00`).getTime();
}

const timeToMinutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const minutesToTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const cleanIdPart = s => String(s || '').trim().replace(/[^A-Za-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 60);

/** Identificador estable de un hueco: misma promoción + día + hora = mismo hueco (evita duplicados). */
export function slotIdFor(promoId, date, time) {
  return `${cleanIdPart(promoId)}_${date}_${String(time).replace(':', '')}`;
}

/** Identificador de la invitación de una vivienda concreta dentro de una candidatura. */
export function inviteIdFor(solId, ref) {
  return `${cleanIdPart(solId)}_${cleanIdPart(String(ref || '').toUpperCase())}`;
}

/**
 * Genera los huecos de un día entre dos horas (la última visita termina como muy tarde a la hora final).
 * @returns {{ slots: Array, skipped: number, error: string }}
 */
export function buildDaySlots({ promoId, date, start, end, step = VISIT_DEFAULT_DURATION, duration = VISIT_DEFAULT_DURATION, existingIds = new Set(), nowMs = Date.now() } = {}) {
  if (!promoId) return { slots: [], skipped: 0, error: 'Selecciona una promoción' };
  if (!isValidVisitDate(date)) return { slots: [], skipped: 0, error: 'Fecha no válida' };
  if (!isValidVisitTime(start) || !isValidVisitTime(end)) return { slots: [], skipped: 0, error: 'Horas no válidas (formato HH:MM)' };
  const stepN = Math.round(Number(step));
  const durN = Math.round(Number(duration));
  if (!Number.isFinite(stepN) || stepN < 10 || stepN > 240) return { slots: [], skipped: 0, error: 'El intervalo debe estar entre 10 y 240 minutos' };
  if (!Number.isFinite(durN) || durN < 10 || durN > 240) return { slots: [], skipped: 0, error: 'La duración debe estar entre 10 y 240 minutos' };
  const from = timeToMinutes(start);
  const to = timeToMinutes(end);
  if (to - from < durN) return { slots: [], skipped: 0, error: 'La hora final debe ser posterior a la inicial (al menos una visita completa)' };

  const slots = [];
  let skipped = 0;
  for (let m = from; m + durN <= to; m += stepN) {
    const time = minutesToTime(m);
    const id = slotIdFor(promoId, date, time);
    const startsAtMs = localDateTimeToMs(date, time);
    if (existingIds.has(id) || startsAtMs <= nowMs) { skipped++; continue; }
    slots.push({ id, promoId, date, time, duration: durN, startsAtMs, booked: false, inviteId: '' });
    if (slots.length >= 60) break;
  }
  return { slots, skipped, error: slots.length || skipped ? '' : 'No cabe ninguna visita en ese horario' };
}

const msOf = v => {
  if (v === null || v === undefined || v === '') return Number.NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
  return Number.NaN;
};
export const slotStartMs = slot => msOf(slot?.startsAt ?? slot?.startsAtMs);

/** ¿Puede el candidato cambiar o cancelar una reserva que empieza en startsAt? (más de 24 h de antelación) */
export function canChangeBooking(startsAt, nowMs = Date.now()) {
  const ms = msOf(startsAt);
  return Number.isFinite(ms) && ms - nowMs > VISIT_CHANGE_LIMIT_MS;
}

/** Huecos que se pueden ofrecer a una invitación: misma promoción, libres y con al menos 2 h de antelación. */
export function availableSlotsForInvite(slots, invite, nowMs = Date.now()) {
  if (!invite) return [];
  return (slots || [])
    .filter(s => s && !s.booked && String(s.promoId) === String(invite.promoId) && slotStartMs(s) > nowMs + VISIT_MIN_LEAD_MS)
    .sort((a, b) => slotStartMs(a) - slotStartMs(b));
}

/** Agrupa huecos por día (YYYY-MM-DD) en orden cronológico. */
export function groupSlotsByDate(slots) {
  const map = new Map();
  [...(slots || [])].sort((a, b) => slotStartMs(a) - slotStartMs(b)).forEach(s => {
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  });
  return map;
}

/** «jueves, 10 de diciembre» */
export function formatVisitDate(date) {
  if (!isValidVisitDate(date)) return String(date || '');
  const txt = new Date(`${date}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

/** «Jueves, 10 de diciembre · 10:00» */
export function formatSlotLabel(slotOrDate, time = '') {
  const date = typeof slotOrDate === 'object' && slotOrDate ? slotOrDate.date : slotOrDate;
  const t = typeof slotOrDate === 'object' && slotOrDate ? slotOrDate.time : time;
  return `${formatVisitDate(date)} · ${t}`;
}

/** Estado visible de una invitación para el candidato y el admin. */
export function inviteDisplayStatus(invite, nowMs = Date.now()) {
  const st = invite?.status;
  if (st === INVITE_STATES.DONE) return { key: 'done', label: 'Visita realizada', cls: 'ok' };
  if (st === INVITE_STATES.NOSHOW) return { key: 'noshow', label: 'No se presentó', cls: 'bad' };
  if (st === INVITE_STATES.CANCELLED) return { key: 'cancelled', label: 'Visita anulada', cls: 'off' };
  if (st === INVITE_STATES.BOOKED) {
    const ms = msOf(invite.slotStartsAt);
    if (Number.isFinite(ms) && ms < nowMs) return { key: 'past', label: 'Visita pendiente de confirmar', cls: 'warn' };
    return { key: 'booked', label: 'Visita programada', cls: 'ok' };
  }
  return { key: 'pending', label: 'Elige día y hora', cls: 'warn' };
}

/** ¿Está la invitación todavía «viva» (pendiente o reservada)? */
export const isInviteOpen = invite => invite?.status === INVITE_STATES.PENDING || invite?.status === INVITE_STATES.BOOKED;
