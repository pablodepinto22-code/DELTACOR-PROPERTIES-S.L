/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Gestión de viviendas, lotes y borrado de promos
   Módulo puro (src/units.js) compartido por el panel admin y pruebas unitarias.
   ========================================================================== */

export function isNaveUnit(v) {
  return String(v?.tipoInmueble || 'piso').toLowerCase() === 'nave';
}

/**
 * Devuelve la lista de detalles obligatorios pendientes de completar en un inmueble.
 * Se utiliza para impedir que una vivienda creada en lote (borrador) se active
 * en la web pública antes de rellenar y guardar todos sus datos comerciales.
 */
export function getUnitMissingDetails(u) {
  if (!u || typeof u !== 'object') return ['Datos del inmueble'];
  const isNave = isNaveUnit(u);
  const missing = [];

  if (String(u.nombre || '').trim().length < 3) {
    missing.push('Nombre / tipología');
  }
  if (!String(u.portal || '').trim()) {
    missing.push(isNave ? 'Nave / módulo' : 'Portal / bloque');
  }

  const r = Number(u.r);
  const maxR = isNave ? 100000 : 50000;
  if (!Number.isFinite(r) || r < 100 || r > maxR) {
    missing.push('Renta mensual (€/mes)');
  }

  const m2 = Number(u.m2);
  const maxM2 = isNave ? 50000 : 999;
  if (!Number.isFinite(m2) || m2 < 15 || m2 > maxM2) {
    missing.push('Superficie (m²)');
  }

  const hRaw = u.h;
  const bRaw = u.b;
  const h = Number(hRaw);
  const b = Number(bRaw);
  if (isNave) {
    if (hRaw === null || hRaw === undefined || hRaw === '' || !Number.isInteger(h) || h < 0 || h > 20) {
      missing.push('Despachos / estancias');
    }
    if (bRaw === null || bRaw === undefined || bRaw === '' || !Number.isInteger(b) || b < 0 || b > 10) {
      missing.push('Aseos');
    }
  } else {
    if (!Number.isInteger(h) || h < 1 || h > 10) {
      missing.push('Habitaciones');
    }
    if (!Number.isInteger(b) || b < 1 || b > 6) {
      missing.push('Baños');
    }
  }

  const plRaw = u.pl;
  const pl = Number(plRaw);
  if (plRaw === null || plRaw === undefined || plRaw === '' || !Number.isInteger(pl) || pl < 0 || pl > 30) {
    missing.push('Planta');
  }

  if (String(u.desc || '').trim().length < 10) {
    missing.push('Descripción (mín. 10 car.)');
  }

  if (u.needsDetails === true && missing.length === 0) {
    missing.push('Confirmar y guardar detalles en el editor');
  }

  return missing;
}

/**
 * Comprueba si un inmueble puede activarse en la web pública.
 * - Los borradores (needsDetails === true) exigen completar todos los detalles obligatorios.
 * - Para inmuebles históricos sin bandera needsDetails, se mantiene compatibilidad pero
 *   exigiendo al menos renta y m² válidos (> 0).
 */
export function canActivateUnit(u) {
  if (!u || typeof u !== 'object') {
    return { ok: false, missing: ['Datos del inmueble'] };
  }
  if (u.needsDetails === true) {
    const missing = getUnitMissingDetails(u);
    return { ok: missing.length === 0, missing };
  }
  const isNave = isNaveUnit(u);
  const r = Number(u.r);
  const m2 = Number(u.m2);
  const maxR = isNave ? 100000 : 50000;
  const maxM2 = isNave ? 50000 : 999;
  const missing = [];
  if (!Number.isFinite(r) || r < 100 || r > maxR) missing.push('Renta mensual (€/mes)');
  if (!Number.isFinite(m2) || m2 < 15 || m2 > maxM2) missing.push('Superficie (m²)');
  return { ok: missing.length === 0, missing };
}

export function sanitizeRefPrefix(raw, fallback = 'REF-') {
  let clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  clean = clean.replace(/^-+/, '').slice(0, 14);
  if (!clean) clean = fallback;
  if (!clean.endsWith('-') && /[0-9]$/.test(clean)) clean += '-';
  if (!clean.endsWith('-')) clean += '-';
  return clean;
}

export function computeNextStartNumber(existingRefs, prefix = 'REF-') {
  const cleanPrefix = sanitizeRefPrefix(prefix);
  let maxForPrefix = 0;
  let maxAny = 0;
  for (const rawRef of (existingRefs || [])) {
    const ref = String(rawRef || '').trim().toUpperCase();
    const numMatch = ref.match(/(\d+)$/);
    if (!numMatch) continue;
    const n = Number(numMatch[1]);
    if (!Number.isFinite(n)) continue;
    if (n > maxAny) maxAny = n;
    if (ref.startsWith(cleanPrefix) && n > maxForPrefix) {
      maxForPrefix = n;
    }
  }
  if (maxForPrefix > 0) return maxForPrefix + 1;
  return cleanPrefix === 'REF-' ? maxAny + 1 : 1;
}

/**
 * Genera un lote de viviendas o naves en estado BORRADOR (active: false, needsDetails: true)
 * asignadas a una promoción, garantizando referencias únicas sin colisiones.
 */
export function generateBulkDraftUnits({
  promoId,
  count,
  prefix = 'REF-',
  startNum = null,
  existingRefs = [],
  tipoInmueble = 'piso',
  portal = '',
  pl = null,
  h = null,
  st = 'D'
} = {}) {
  const cleanPromoId = String(promoId || '').trim();
  if (!cleanPromoId) throw new Error('Selecciona una promoción válida');

  const safeCount = Number(count);
  if (!Number.isInteger(safeCount) || safeCount < 1 || safeCount > 100) {
    throw new Error('Indica una cantidad entre 1 y 100 inmuebles por lote');
  }

  const isNave = String(tipoInmueble || 'piso').toLowerCase() === 'nave';
  const cleanTipo = isNave ? 'nave' : 'piso';
  const cleanPrefix = sanitizeRefPrefix(prefix, isNave ? 'NAVE-' : 'REF-');
  const taken = new Set(Array.from(existingRefs || [], r => String(r || '').trim().toUpperCase()));
  let cursor = Number.isInteger(Number(startNum)) && Number(startNum) >= 1
    ? Number(startNum)
    : computeNextStartNumber(taken, cleanPrefix);

  const cleanPortal = String(portal || '').trim().slice(0, 60);
  const safeSt = ['D', 'C', 'R', 'A'].includes(st) ? st : 'D';
  const hasPl = pl !== null && pl !== undefined && pl !== '' && Number.isInteger(Number(pl)) && Number(pl) >= 0 && Number(pl) <= 30;
  const hasH = h !== null && h !== undefined && h !== '' && Number.isInteger(Number(h)) && Number(h) >= (isNave ? 0 : 1) && Number(h) <= (isNave ? 20 : 10);

  const padLen = Math.max(2, String(cursor + safeCount).length);
  const created = [];

  for (let i = 0; i < safeCount; i++) {
    let ref = `${cleanPrefix}${String(cursor).padStart(padLen, '0')}`;
    while (taken.has(ref) || !/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(ref)) {
      cursor += 1;
      ref = `${cleanPrefix}${String(cursor).padStart(padLen, '0')}`;
      if (ref.length > 24) throw new Error('El prefijo de referencia es demasiado largo para esta numeración');
    }
    taken.add(ref);
    cursor += 1;

    created.push({
      ref,
      promoId: cleanPromoId,
      tipoInmueble: cleanTipo,
      active: false,
      needsDetails: true,
      nombre: '',
      portal: cleanPortal,
      h: hasH ? Number(h) : 0,
      pl: hasPl ? Number(pl) : null,
      m2: 0,
      b: 0,
      t: false,
      g: !isNave,
      tr: false,
      ori: 'Sur',
      r: 0,
      st: safeSt,
      cee: 'A',
      photoIdx: ((i % 5) + 1),
      customPhotoUrl: '',
      customPhotos: [],
      customPlanUrl: '',
      rentgerUrl: '',
      desc: ''
    });
  }

  return created;
}

/**
 * Planifica el destino de las viviendas al eliminar una promoción:
 * - action === 'delete': elimina todas las viviendas asociadas a promoId
 * - action === 'move': reasigna todas las viviendas asociadas a targetPromoId
 */
export function planPromoDeletion({ promoId, units = [], action = 'move', targetPromoId = '' } = {}) {
  const pid = String(promoId || '').trim();
  const mode = action === 'delete' ? 'delete' : 'move';
  const linked = [];
  const untouched = [];

  for (const u of (units || [])) {
    if (!u) continue;
    if ((u.promoId || 'cadmia') === pid) linked.push(u);
    else untouched.push(u);
  }

  if (mode === 'delete') {
    const deletedRefs = new Set(linked.map(u => String(u.ref || '').trim()));
    return {
      mode: 'delete',
      deletedUnits: linked,
      deletedRefs,
      reassignedUnits: [],
      nextUnits: untouched
    };
  }

  const cleanTarget = String(targetPromoId || '').trim();
  if (linked.length > 0 && (!cleanTarget || cleanTarget === pid)) {
    throw new Error('Selecciona una promoción de destino distinta para mover las viviendas');
  }

  const reassignedUnits = linked.map(u => ({ ...u, promoId: cleanTarget }));
  return {
    mode: 'move',
    deletedUnits: [],
    deletedRefs: new Set(),
    reassignedUnits,
    nextUnits: [...untouched, ...reassignedUnits]
  };
}
