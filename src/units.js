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
  if (isStandaloneUnit(u)) {
    // Vivienda independiente: no hay portal de promoción, pero sí su propia ubicación
    if (String(u.ubicacion || '').trim().length < 3) missing.push('Ubicación / dirección');
  } else if (!String(u.portal || '').trim()) {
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
  const safeSt = ['D', 'C', 'P', 'R', 'A'].includes(st) ? st : 'D';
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
      ceeMode: 'promo', // los borradores heredan el certificado global de su promoción (o «pendiente»)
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

/* ==========================================================================
   EDICIÓN MASIVA DE VIVIENDAS («Editar varias» en Admin → Inventario)
   ========================================================================== */

export const UNIT_REF_RE = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const UNIT_STATES = ['D', 'R', 'A', 'C', 'P'];
export const UNIT_ORIENTATIONS = ['Sur', 'Sureste', 'Suroeste', 'Este', 'Oeste', 'Norte', 'Noreste', 'Noroeste'];

/** Genera referencias en serie: prefijo + número con al menos 2 cifras (SER-01, SER-02…). */
export function buildSequentialRefs(count, prefix = 'REF-', start = 1) {
  const cleanPrefix = sanitizeRefPrefix(prefix);
  const first = Math.max(0, Math.floor(Number(start) || 0));
  const out = [];
  for (let i = 0; i < Math.max(0, Number(count) || 0); i++) {
    out.push(`${cleanPrefix}${String(first + i).padStart(2, '0')}`);
  }
  return out;
}

function numberInRange(value, min, max, integer) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return false;
  return !integer || Number.isInteger(n);
}

/**
 * Valida y planifica una edición masiva de viviendas.
 * @param {object} p
 * @param {Array}  p.units     Todas las viviendas actuales (V)
 * @param {Array}  p.edits     [{ origRef, fields: { ref?, promoId?, nombre?, portal?, pl?, h?, b?, m2?, ori?, r?, st?, t?, g?, tr?, active? } }]
 *                             Solo los campos modificados; los numéricos ya convertidos a número.
 * @param {Set}    p.promoIds  Identificadores de promoción válidos
 * @returns {{ errors: string[], updatedUnits: Array, renames: Map, deleteRefs: string[] }}
 *   - updatedUnits: viviendas resultantes (solo las que cambian), con su referencia final
 *   - renames: referencia antigua → nueva
 *   - deleteRefs: referencias antiguas cuyo documento debe borrarse (no reutilizadas por otra vivienda)
 */
export function planBulkUnitEdit({ units = [], edits = [], promoIds = new Set() } = {}) {
  const errors = [];
  const byRef = new Map(units.filter(u => u && !u.deleted).map(u => [String(u.ref || '').trim().toUpperCase(), u]));
  const updatedUnits = [];
  const renames = new Map();

  for (const edit of edits) {
    const origRef = String(edit?.origRef || '').trim().toUpperCase();
    const base = byRef.get(origRef);
    const f = edit?.fields || {};
    if (!base) { errors.push(`${origRef || '(sin referencia)'}: la vivienda ya no existe`); continue; }
    if (!Object.keys(f).length) continue;

    const nave = isNaveUnit(base);
    const next = { ...base };
    const label = origRef;

    if (f.ref !== undefined) {
      const ref = String(f.ref || '').trim().toUpperCase();
      if (!UNIT_REF_RE.test(ref)) errors.push(`${label}: referencia «${f.ref}» no válida (solo letras, números y guiones, 2-24 caracteres)`);
      next.ref = ref;
    }
    if (f.promoId !== undefined) {
      if (!promoIds.has(String(f.promoId))) errors.push(`${label}: promoción no válida`);
      next.promoId = String(f.promoId);
    }
    if (f.nombre !== undefined) {
      const nombre = String(f.nombre || '').trim();
      if (nombre.length < 3) errors.push(`${label}: el nombre / tipología necesita al menos 3 caracteres`);
      next.nombre = nombre.slice(0, 120);
    }
    if (f.portal !== undefined) {
      const portal = String(f.portal || '').trim();
      if (!portal && !isStandaloneUnit(next)) errors.push(`${label}: indica el ${nave ? 'módulo / nave' : 'portal / bloque'}`);
      next.portal = portal.slice(0, 60);
    }
    if (f.pl !== undefined) {
      if (!numberInRange(f.pl, 0, 30, true)) errors.push(`${label}: planta entre 0 (bajo) y 30`);
      next.pl = Number(f.pl);
    }
    if (f.h !== undefined) {
      if (!numberInRange(f.h, nave ? 0 : 1, nave ? 20 : 10, true)) errors.push(`${label}: ${nave ? 'despachos entre 0 y 20' : 'habitaciones entre 1 y 10'}`);
      next.h = Number(f.h);
    }
    if (f.b !== undefined) {
      if (!numberInRange(f.b, nave ? 0 : 1, nave ? 10 : 6, true)) errors.push(`${label}: ${nave ? 'aseos entre 0 y 10' : 'baños entre 1 y 6'}`);
      next.b = Number(f.b);
    }
    if (f.m2 !== undefined) {
      if (!numberInRange(f.m2, 15, nave ? 50000 : 999, false)) errors.push(`${label}: superficie entre 15 y ${nave ? '50.000' : '999'} m²`);
      next.m2 = Number(f.m2);
    }
    if (f.r !== undefined) {
      if (!numberInRange(f.r, 100, nave ? 100000 : 50000, false)) errors.push(`${label}: renta entre 100 € y ${nave ? '100.000' : '50.000'} €`);
      next.r = Math.round(Number(f.r));
    }
    if (f.ori !== undefined) {
      if (!UNIT_ORIENTATIONS.includes(f.ori)) errors.push(`${label}: orientación no válida`);
      next.ori = f.ori;
    }
    if (f.st !== undefined) {
      if (!UNIT_STATES.includes(f.st)) errors.push(`${label}: estado no válido`);
      next.st = f.st;
    }
    for (const k of ['t', 'g', 'tr']) {
      if (f[k] !== undefined) next[k] = Boolean(f[k]);
    }

    // Borrador completado: si ya no le falta ningún dato obligatorio, deja de ser borrador
    if (next.needsDetails === true && getUnitMissingDetails({ ...next, needsDetails: false }).length === 0) {
      delete next.needsDetails;
    }
    if (f.active !== undefined) {
      if (f.active) {
        const check = canActivateUnit(next);
        if (!check.ok) errors.push(`${label}: no se puede activar, faltan ${check.missing.slice(0, 3).join(', ')}`);
        next.active = true;
      } else {
        next.active = false;
      }
    } else if (next.needsDetails) {
      next.active = false;
    }

    if (next.ref !== origRef) {
      renames.set(origRef, next.ref);
      const prevAliases = Array.isArray(base.refAliases) ? base.refAliases : [];
      next.refAliases = [...new Set([...prevAliases, origRef].map(x => String(x || '').trim().toUpperCase()))]
        .filter(x => x && x !== next.ref)
        .slice(-10);
    }
    updatedUnits.push(next);
  }

  // Referencias finales únicas en todo el inventario (se permiten intercambios entre filas editadas)
  const finalRefs = new Map();
  for (const ref of byRef.keys()) {
    const finalRef = renames.get(ref) || ref;
    if (finalRefs.has(finalRef)) {
      errors.push(`La referencia ${finalRef} quedaría repetida (${finalRefs.get(finalRef)} y ${ref})`);
    } else {
      finalRefs.set(finalRef, ref);
    }
  }

  const deleteRefs = [...renames.keys()].filter(oldRef => !finalRefs.has(oldRef));
  return { errors, updatedUnits, renames, deleteRefs };
}

/* --------------------------------------------------------------------------
   Descripciones de viviendas: de un bloque de texto a resumen + apartados
   -------------------------------------------------------------------------- */

// Abreviaturas tras las que un punto NO termina la frase («Avda. Abogados», «n.º 14», «aprox. 20 m²»)
const ABBREVIATIONS = new Set(['avda', 'av', 'avd', 'c', 'cl', 'pza', 'pl', 'ctra', 'urb', 'sr', 'sra', 'dr', 'dra', 'n', 'nº', 'núm', 'num', 'aprox', 'etc', 'ej', 'p', 'pág', 'tel', 'tlf', 'admón', 'dcha', 'izq', 'izda', 'ud', 'uds', 'sta', 'sto', 'st']);

/** Divide un texto en frases sin cortar en abreviaturas, decimales ni «n.º». */
export function splitSentences(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const out = [];
  let start = 0;
  const re = /([.!?…])\s+(?=[«"(¿¡]?[A-ZÁÉÍÓÚÑÜ0-9])/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (m[1] === '.') {
      const before = s.slice(start, m.index);
      const lastWord = (before.match(/([\p{L}º]+)$/u) || [])[1] || '';
      // Una sola letra solo es abreviatura en minúscula («c. Mayor»); «Clase A. Incluye…» sí termina frase
      const isAbbr = lastWord.length === 1 ? /\p{Ll}/u.test(lastWord) : ABBREVIATIONS.has(lastWord.toLowerCase());
      if (lastWord && isAbbr) continue;
    }
    out.push(s.slice(start, m.index + 1).trim());
    start = m.index + m[0].length;
  }
  if (start < s.length) out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

const LOCATION_SENTENCE_RE = /^(Ubicad[ao]|Situad[ao]|Localizad[ao]|Se encuentra|Se sitúa|Se ubica|Muy bien comunicad|Bien comunicad|A \d+\s?(min|minutos|m|metros)\b|Próxim[ao] a|Cerca de)/i;

/**
 * Convierte la descripción libre de una vivienda en { lead, sections }:
 * - lead: 1–2 frases de resumen (lo que se ve sin desplegar).
 * - sections: [{ title, subtitle, items }] a partir de rótulos «Título: texto» (p. ej. «Baños:»,
 *   «Zona de día (Orientación Oeste):», «Calidades y extras incluidos:») y de las frases de ubicación.
 * Un rótulo sin texto propio («Distribución y estancias:») queda como encabezado de grupo (group: true).
 * Respeta los saltos de línea que escriba el admin. Sin rótulos, el texto largo se reparte igual.
 */
export function structureDescription(text, { leadMaxChars = 320 } = {}) {
  const raw = String(text || '').replace(/\r/g, '').trim();
  if (!raw) return { lead: '', sections: [], isLong: false };
  // Un salto de línea equivale a separador de frase (para que el rótulo de la línea siguiente se detecte)
  const flat = raw.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => (/[.:;!?]$/.test(l) ? l : `${l}.`)).join(' ');

  // Rótulos «Título (detalle opcional):» al inicio o tras «. », «: » o «; »
  // (el «:» se mira por delante y no se consume, así «Distribución: Zona de día (…):» da dos rótulos)
  const labelRe = /(^|[.:;!?]\s+)([A-ZÁÉÍÓÚÑ][^.:;!?()\n]{1,48}?(?:\s*\([^()\n]{1,80}\))?)(?=\s*:\s)/g;
  const marks = [];
  let m;
  while ((m = labelRe.exec(flat)) !== null) {
    const label = m[2].trim();
    const words = label.replace(/\([^)]*\)/g, '').trim().split(/\s+/);
    if (words.length > 6 || /\d$/.test(label)) continue;
    const labelEnd = m.index + m[0].length;
    const colon = flat.slice(labelEnd).match(/^\s*:\s+/);
    marks.push({ labelStart: m.index + m[1].length, bodyStart: labelEnd + (colon ? colon[0].length : 0), label });
  }

  const leadText = (marks.length ? flat.slice(0, marks[0].labelStart) : flat).trim();
  const sections = [];
  marks.forEach((mk, i) => {
    const body = flat.slice(mk.bodyStart, i + 1 < marks.length ? marks[i + 1].labelStart : flat.length).trim();
    const sub = mk.label.match(/^(.*?)\s*\(([^)]*)\)$/);
    const title = (sub ? sub[1] : mk.label).trim();
    const subtitle = sub ? sub[2].trim() : '';
    const items = splitSentences(body).map(x => x.replace(/^[,;:\s]+/, '')).filter(x => x.length > 1);
    sections.push({ title, subtitle, items, group: !items.length });
  });

  // Resumen: 1–2 frases; el resto del texto inicial pasa a «Más detalles»
  const leadSentences = splitSentences(leadText);
  let leadCount = 0;
  let leadLen = 0;
  while (leadCount < leadSentences.length && leadCount < 2 && (leadCount === 0 || leadLen + leadSentences[leadCount].length <= leadMaxChars)) {
    leadLen += leadSentences[leadCount].length + 1;
    leadCount++;
  }
  const lead = leadSentences.slice(0, leadCount).join(' ');
  const extraLead = leadSentences.slice(leadCount);
  if (extraLead.length) sections.unshift({ title: 'Más detalles', subtitle: '', items: extraLead, group: false });

  // Frases de ubicación al final del último apartado → apartado «Ubicación»
  const last = sections[sections.length - 1];
  if (last && last.title.toLowerCase() !== 'ubicación' && last.items.length > 1) {
    const idx = last.items.findIndex((x, i) => i > 0 && LOCATION_SENTENCE_RE.test(x));
    if (idx > 0) sections.push({ title: 'Ubicación', subtitle: '', items: last.items.splice(idx), group: false });
  }
  // Un rótulo de grupo al final, sin nada debajo, no aporta
  while (sections.length && sections[sections.length - 1].group) sections.pop();

  const isLong = sections.length > 0 || lead.length > leadMaxChars + 60;
  return { lead, sections, isLong };
}

/* --------------------------------------------------------------------------
   Ascensor (dato manual de cada vivienda)
   -------------------------------------------------------------------------- */

/**
 * Ascensor de una vivienda. El valor manual (`asc`: true/false) siempre manda. Sin valor (registros
 * antiguos o «sin indicar») se conserva el comportamiento anterior de la web: los pisos se mostraban
 * con ascensor y las naves no indican ascensor.
 * @returns {{ value: boolean|null, label: string, manual: boolean }}
 */
export function resolveElevator(unit) {
  if (unit && (unit.asc === true || unit.asc === false)) {
    return { value: unit.asc, label: unit.asc ? 'Sí' : 'No', manual: true };
  }
  if (isNaveUnit(unit)) return { value: null, label: '', manual: false };
  return { value: true, label: 'Sí', manual: false };
}

/** Valor del selector «Ascensor» del editor: 'si' | 'no' | '' (sin indicar) → true | false | undefined. */
export const parseElevatorChoice = choice => (choice === 'si' ? true : choice === 'no' ? false : undefined);

/* --------------------------------------------------------------------------
   Certificados de eficiencia energética (global de promoción e individual de vivienda)
   -------------------------------------------------------------------------- */
export const CEE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const ceeLetter = v => (CEE_LETTERS.includes(String(v || '').trim().toUpperCase()) ? String(v).trim().toUpperCase() : '');
const certNumber = v => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return v === '' || v === null || v === undefined || !Number.isFinite(n) || n < 0 || n > 9999 ? null : Math.round(n * 100) / 100;
};

/** Enlace válido para un PDF: https, o ruta del propio sitio a /certificados/ (R2 servido por la web). */
export function isSafeCertUrl(url) {
  const u = String(url || '').trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return true;
  return /^\/?certificados\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/.test(u.replace(/^\.\//, ''));
}

/** Referencia al PDF guardada en Firestore (solo metadatos: nunca el contenido del archivo). */
export function normalizeCertPdf(pdf) {
  if (!pdf || typeof pdf !== 'object' || !isSafeCertUrl(pdf.url)) return null;
  const key = String(pdf.key || '');
  const source = pdf.source === 'link' ? 'link' : 'r2';
  return {
    url: String(pdf.url).trim(),
    key: source === 'r2' && /^certificados\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/.test(key) ? key : '',
    name: String(pdf.name || 'certificado-energetico.pdf').slice(0, 120),
    size: Number.isFinite(Number(pdf.size)) && Number(pdf.size) > 0 ? Math.round(Number(pdf.size)) : 0,
    uploadedAt: String(pdf.uploadedAt || '').slice(0, 40),
    uploadedBy: String(pdf.uploadedBy || '').slice(0, 160),
    source
  };
}

/** Enlace válido para un plano en PDF: https, o ruta del propio sitio a /planos/ (R2 servido por la web). */
export function isSafePlanPdfUrl(url) {
  const u = String(url || '').trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return true;
  return /^\/?planos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/.test(u.replace(/^\.\//, ''));
}

/** Detecta si una URL pegada por el usuario apunta directamente a un documento PDF. */
export function isPdfLinkUrl(url) {
  const u = String(url || '').trim();
  if (!isSafePlanPdfUrl(u)) return false;
  if (/^\/?planos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/.test(u.replace(/^\.\//, ''))) return true;
  try {
    return /\.pdf$/i.test(new URL(u).pathname);
  } catch {
    return false;
  }
}

/** Referencia al plano técnico en PDF guardada en Firestore (solo metadatos, nunca el binario). */
export function normalizePlanPdf(pdf) {
  if (!pdf || typeof pdf !== 'object' || !isSafePlanPdfUrl(pdf.url)) return null;
  const key = String(pdf.key || '');
  const source = pdf.source === 'link' ? 'link' : 'r2';
  return {
    url: String(pdf.url).trim(),
    key: source === 'r2' && /^planos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/.test(key) ? key : '',
    name: String(pdf.name || 'plano-tecnico.pdf').slice(0, 120),
    size: Number.isFinite(Number(pdf.size)) && Number(pdf.size) > 0 ? Math.round(Number(pdf.size)) : 0,
    uploadedAt: String(pdf.uploadedAt || '').slice(0, 40),
    uploadedBy: String(pdf.uploadedBy || '').slice(0, 160),
    source
  };
}

export const PLAN_ZOOM_MIN = 1;
export const PLAN_ZOOM_MAX = 4;

/** Limita el desplazamiento (tx, ty) para que el plano ampliado no se pierda fuera del visor. */
export function clampPlanPan(tx, ty, scale, stageW, stageH) {
  const s = Math.max(PLAN_ZOOM_MIN, Number(scale) || PLAN_ZOOM_MIN);
  if (s <= 1.001) return { tx: 0, ty: 0 };
  const maxX = Math.max(0, (Math.max(0, Number(stageW) || 0) * (s - 1)) / 2);
  const maxY = Math.max(0, (Math.max(0, Number(stageH) || 0) * (s - 1)) / 2);
  return {
    tx: Math.max(-maxX, Math.min(maxX, Number(tx) || 0)),
    ty: Math.max(-maxY, Math.min(maxY, Number(ty) || 0))
  };
}

/** Calcula nuevo zoom y desplazamiento centrados en el punto (focalX, focalY) respecto al centro del visor. */
export function zoomPlanAroundPoint({
  scale = 1,
  tx = 0,
  ty = 0,
  nextScale = 1,
  focalX = 0,
  focalY = 0,
  stageW = 0,
  stageH = 0,
  minScale = PLAN_ZOOM_MIN,
  maxScale = PLAN_ZOOM_MAX
} = {}) {
  const cur = Math.max(minScale, Math.min(maxScale, Number(scale) || minScale));
  const target = Math.max(minScale, Math.min(maxScale, Math.round((Number(nextScale) || minScale) * 100) / 100));
  if (target <= minScale + 0.001) return { scale: minScale, tx: 0, ty: 0 };
  const ratio = target / cur;
  const rawTx = focalX - (focalX - (Number(tx) || 0)) * ratio;
  const rawTy = focalY - (focalY - (Number(ty) || 0)) * ratio;
  const clamped = clampPlanPan(rawTx, rawTy, target, stageW, stageH);
  return { scale: target, tx: clamped.tx, ty: clamped.ty };
}

/**
 * Certificado normalizado. Devuelve null si no hay ningún dato (así no se guardan objetos vacíos).
 * Campos: calificación de consumo y de emisiones (A–G), valores numéricos opcionales, nº de registro,
 * fecha, «provisional» y el PDF.
 */
export function normalizeEnergyCert(raw, scope = 'unit') {
  if (!raw || typeof raw !== 'object') return null;
  const cert = {
    scope: scope === 'promo' ? 'promo' : 'unit',
    provisional: Boolean(raw.provisional),
    consumo: ceeLetter(raw.consumo),
    emisiones: ceeLetter(raw.emisiones),
    consumoValor: certNumber(raw.consumoValor),
    emisionesValor: certNumber(raw.emisionesValor),
    registro: String(raw.registro || '').trim().slice(0, 80),
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.fecha || '')) ? String(raw.fecha) : '',
    pdf: normalizeCertPdf(raw.pdf)
  };
  return hasEnergyCertData(cert) ? cert : null;
}

export const hasEnergyCertData = c => Boolean(c && (c.consumo || c.emisiones || c.pdf || c.registro || c.consumoValor !== null && c.consumoValor !== undefined || c.emisionesValor !== null && c.emisionesValor !== undefined));

/**
 * Certificado que aplica a una vivienda (prioridad):
 *  1. Individual de la vivienda (ceeMode 'own' con datos).
 *  2. Global de su promoción (si existe), salvo que la vivienda tenga certificado individual.
 *  3. Registros antiguos: la letra «cee» que tenían (sin documento), si la vivienda no se ha
 *     configurado expresamente para heredar.
 *  4. Ninguno → pendiente.
 * @returns {{ source: 'unit'|'promo'|'legacy'|'none', letter: string, cert: object|null, label: string, pending: boolean }}
 */
export function resolveEnergyCert(unit, promo) {
  const mode = unit?.ceeMode === 'own' ? 'own' : unit?.ceeMode === 'promo' ? 'promo' : '';
  const own = mode === 'own' ? normalizeEnergyCert(unit?.energyCert, 'unit') : null;
  if (own) return { source: 'unit', letter: own.consumo || own.emisiones || '', cert: own, label: 'Certificado individual de la vivienda', pending: false };
  const global = normalizeEnergyCert(promo?.energyCert, 'promo');
  if (global) {
    return { source: 'promo', letter: global.consumo || global.emisiones || '', cert: global, label: `Global de la promoción${global.provisional ? ' · Provisional' : ''}`, pending: false };
  }
  const legacy = ceeLetter(unit?.cee);
  if (legacy && mode !== 'promo') {
    return { source: 'legacy', letter: legacy, cert: { scope: 'unit', provisional: false, consumo: legacy, emisiones: '', consumoValor: null, emisionesValor: null, registro: '', fecha: '', pdf: null }, label: 'Calificación indicada para la vivienda', pending: false };
  }
  return { source: 'none', letter: '', cert: null, label: 'Certificado pendiente', pending: true };
}

/* --------------------------------------------------------------------------
   Viviendas independientes (sin promoción)
   Se guardan con promoId = SIN_PROMO_ID (una «promoción virtual» que no existe en Firestore ni
   aparece como promoción) y con su propia ubicación en `ubicacion`.
   -------------------------------------------------------------------------- */
export const SIN_PROMO_ID = 'sin-promocion';
export const STANDALONE_GROUP_NAME = 'Viviendas independientes';
export const isStandaloneUnit = u => String(u?.promoId || '') === SIN_PROMO_ID;

/** Promoción virtual: hace que todo el código que espera una promoción funcione igual. */
export const STANDALONE_PROMO = Object.freeze({
  id: SIN_PROMO_ID,
  name: STANDALONE_GROUP_NAME,
  location: '',
  status: 'activa',
  isNew: false,
  isFeatured: false,
  visible: true,
  badge: 'VIVIENDA INDEPENDIENTE',
  delivery: 'Alquiler directo',
  portalsLabel: '',
  summary: 'Viviendas en alquiler directo fuera de promoción.',
  description: '',
  coverUrl: '',
  order: 9999,
  isVirtual: true
});

/** Grupo de visitas: la promoción o, en una vivienda independiente, la propia vivienda (otra dirección). */
export function visitGroupIdFor(unit) {
  if (!unit) return '';
  if (!isStandaloneUnit(unit)) return String(unit.promoId || 'cadmia');
  const slug = String(unit.ref || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return `suelta-${slug}`;
}
export const isStandaloneVisitGroup = id => /^suelta-/.test(String(id || ''));

/** Texto de procedencia de una vivienda: nombre de la promoción o «Vivienda independiente · ubicación». */
export function unitOriginLabel(unit, promo) {
  if (isStandaloneUnit(unit)) {
    const loc = String(unit?.ubicacion || '').trim();
    return `Vivienda independiente${loc ? ` · ${loc}` : ''}`;
  }
  return String(promo?.name || '');
}
