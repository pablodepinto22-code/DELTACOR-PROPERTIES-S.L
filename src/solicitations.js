/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Lógica de estados y ciclo de vida de solicitudes
   Módulo puro (src/solicitations.js) reutilizable entre Área de Clientes,
   Panel Admin, sincronización de Google Sheets y pruebas automatizadas.
   ========================================================================== */

// Estados de cada vivienda de una candidatura (valores internos guardados en Firestore y Sheets).
// Proceso: En revisión → Aprobado («Preaprobado») → Programar visita → Visita programada → Vendido («Alquilada»).
// «Rechazada» puede aplicarse en cualquier momento. Los valores internos se mantienen por compatibilidad
// con las candidaturas ya guardadas; lo que ve el usuario sale de solStatusLabel().
export const SOL_STATES = Object.freeze({
  REVIEW: 'En revisión',
  PREAPPROVED: 'Aprobado',
  VISIT_TO_SCHEDULE: 'Programar visita',
  VISIT_SCHEDULED: 'Visita programada',
  RENTED: 'Vendido',
  REJECTED: 'Rechazada'
});

const SOL_STATUS_LABELS = Object.freeze({
  'En revisión': 'En revisión',
  Aprobado: 'Preaprobado',
  'Programar visita': 'Programar visita',
  'Visita programada': 'Visita programada',
  Vendido: 'Alquilada',
  Rechazada: 'Rechazada'
});

/** Texto que se muestra al usuario para un estado (interno o antiguo). */
export function solStatusLabel(st) {
  return SOL_STATUS_LABELS[normSolStatus(st)] || 'En revisión';
}

/** ¿El estado pertenece a la fase de visita? */
export const isVisitStatus = st => {
  const n = normSolStatus(st);
  return n === SOL_STATES.VISIT_TO_SCHEDULE || n === SOL_STATES.VISIT_SCHEDULED;
};

export function normSolStatus(st) {
  if (st === 'Pre-aprobada' || st === 'Aprobado' || st === 'Preaprobado' || st === 'Preaprobada') return 'Aprobado';
  if (st === 'Programar visita') return 'Programar visita';
  if (st === 'Visita programada') return 'Visita programada';
  if (st === 'Vendido' || st === 'Alquilada' || st === 'Alquilado') return 'Vendido';
  if (st === 'No aprobada' || st === 'Rechazada') return 'Rechazada';
  return 'En revisión';
}

export function getSolOverallStatus(s) {
  if (!s) return 'En revisión';
  if (s.archived) {
    if (s.archiveReason === 'Vendido') return 'Vendido';
    if (s.archiveReason === 'Rechazada' || s.archiveReason === 'Rechazado') return 'Rechazada';
  }
  const states = (s.selecciones || []).map(x => normSolStatus(x?.estado));
  if (!states.length) return 'En revisión';
  if (states.includes('Vendido')) return 'Vendido';
  if (states.includes('Visita programada')) return 'Visita programada';
  if (states.includes('Programar visita')) return 'Programar visita';
  if (states.includes('En revisión')) return 'En revisión';
  if (states.every(st => st === 'Aprobado')) return 'Aprobado';
  if (states.every(st => st === 'Rechazada')) return 'Rechazada';
  return 'En revisión';
}

export function getSolLifecycle(s, findUnitByRef = null, normalizeUnitSt = st => st) {
  const sels = Array.isArray(s?.selecciones) ? s.selecciones : [];
  if (s?.archived) {
    const reason = String(s.archiveReason || '').trim();
    const label = reason === 'Vendido'
      ? 'Cerrada · Operación formalizada'
      : reason === 'Rechazada'
        ? 'Finalizada · No seleccionada'
        : (reason ? `Archivada · ${reason}` : 'Archivada');
    return {
      isPast: true,
      kind: reason === 'Vendido' ? 'sold' : reason === 'Rechazada' ? 'rejected' : 'archived',
      reason: reason || 'Archivada',
      label,
      badgeClass: reason === 'Vendido' ? 'D' : reason === 'Rechazada' ? 'A' : 'OFF'
    };
  }
  if (!sels.length) {
    return { isPast: false, kind: 'active', reason: '', label: 'En curso', badgeClass: 'R' };
  }
  const unitStates = sels.map(item => {
    const st = normSolStatus(item.estado);
    const prop = typeof findUnitByRef === 'function' ? findUnitByRef(item.ref) : null;
    const unitAlreadyGone = Boolean(prop && normalizeUnitSt(prop.st) === 'A' && st === 'En revisión');
    const unitPast = st === 'Vendido' || st === 'Rechazada' || unitAlreadyGone;
    return { item, st, prop, unitAlreadyGone, unitPast };
  });
  if (!unitStates.every(u => u.unitPast)) {
    return { isPast: false, kind: 'active', reason: '', label: 'En curso', badgeClass: 'R' };
  }
  if (unitStates.some(u => u.st === 'Vendido')) {
    return { isPast: true, kind: 'sold', reason: 'Vendido', label: 'Cerrada · Operación formalizada', badgeClass: 'D' };
  }
  if (unitStates.every(u => u.unitAlreadyGone)) {
    return { isPast: true, kind: 'closed', reason: 'Vivienda ya alquilada', label: 'Finalizada · Vivienda ya alquilada', badgeClass: 'OFF' };
  }
  return { isPast: true, kind: 'rejected', reason: 'Rechazada', label: 'Finalizada · No seleccionada', badgeClass: 'A' };
}

export function partitionSolicitudes(list, findUnitByRef = null, normalizeUnitSt = st => st) {
  const active = [];
  const past = [];
  for (const s of (list || [])) {
    if (!s || s.deleted) continue;
    if (getSolLifecycle(s, findUnitByRef, normalizeUnitSt).isPast) past.push(s);
    else active.push(s);
  }
  return { active, past };
}
