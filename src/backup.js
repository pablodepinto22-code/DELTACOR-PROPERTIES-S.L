/* ==========================================================================
   Copias de seguridad de Firestore (formato común)
   - Panel de administración: «Descargar copia completa» (todas las colecciones,
     incluidos datos personales). Ver COPIAS-DE-SEGURIDAD.md.
   - scripts/copia-seguridad.mjs: copia pública (catálogo, textos y archivos de R2)
     que hace un chat de Claude sin credenciales.
   Las dos generan el mismo JSON:
   {
     formato: 'deltacor-copia', version: 1, alcance: 'completa' | 'publica',
     proyecto, fecha (ISO),
     colecciones: { promociones: { <id>: {...} }, viviendas: {...}, ... },
     config: { siteContent: {...}, general: {...} },
     recuento: { promociones: 5, ... },
     archivos: ['fotos/2026/12/x.webp', ...]   // referencias a R2 que aparecen en los datos
   }
   Tipos especiales de Firestore: fecha → { __tipo: 'fecha', iso }, punto geográfico →
   { __tipo: 'geo', lat, lng }, referencia → { __tipo: 'ref', path }, bytes → { __tipo: 'bytes', base64 }.
   ========================================================================== */

export const BACKUP_FORMAT = 'deltacor-copia';
export const BACKUP_VERSION = 1;

// Colecciones que lee cualquiera (reglas: allow read: if true) y las que solo lee un administrador
export const PUBLIC_COLLECTIONS = Object.freeze(['promociones', 'viviendas', 'consejos']);
export const PRIVATE_COLLECTIONS = Object.freeze(['solicitudes', 'suscriptores', 'visitSlots', 'visitInvites', 'admins']);
export const ALL_COLLECTIONS = Object.freeze([...PUBLIC_COLLECTIONS, ...PRIVATE_COLLECTIONS]);
export const PUBLIC_CONFIG_DOCS = Object.freeze(['siteContent']);
export const ALL_CONFIG_DOCS = Object.freeze(['siteContent', 'general']);

const FILE_PREFIXES = ['fotos', 'planos', 'certificados', 'modelos3d'];
const FILE_REF_RE = new RegExp(`^(?:https?://(?:www\\.)?deltacor\\.es)?/?((?:${FILE_PREFIXES.join('|')})/[A-Za-z0-9][A-Za-z0-9._\\-/]{0,300})(?:[?#].*)?$`);

/** Convierte un valor del SDK de Firestore (navegador) a JSON plano. */
export function toBackupValue(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(toBackupValue);
  if (v instanceof Date) return { __tipo: 'fecha', iso: v.toISOString() };
  if (typeof v === 'object') {
    if (typeof v.toDate === 'function' && 'seconds' in v) return { __tipo: 'fecha', iso: v.toDate().toISOString() };
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number' && typeof v.isEqual === 'function') return { __tipo: 'geo', lat: v.latitude, lng: v.longitude };
    if (typeof v.path === 'string' && v.firestore && typeof v.id === 'string') return { __tipo: 'ref', path: v.path };
    if (typeof v.toBase64 === 'function') return { __tipo: 'bytes', base64: v.toBase64() };
    const out = {};
    for (const k of Object.keys(v)) out[k] = toBackupValue(v[k]);
    return out;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
  return v;
}

/** Convierte un valor de la API REST de Firestore ({ stringValue: … }) al mismo JSON plano. */
export function fromFirestoreRest(value) {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return !!value.booleanValue;
  if ('integerValue' in value) {
    const n = Number(value.integerValue);
    return Number.isSafeInteger(n) ? n : String(value.integerValue);
  }
  if ('doubleValue' in value) {
    const n = Number(value.doubleValue);
    return Number.isFinite(n) ? n : String(value.doubleValue);
  }
  if ('timestampValue' in value) return { __tipo: 'fecha', iso: new Date(value.timestampValue).toISOString() };
  if ('geoPointValue' in value) return { __tipo: 'geo', lat: value.geoPointValue.latitude ?? 0, lng: value.geoPointValue.longitude ?? 0 };
  if ('referenceValue' in value) return { __tipo: 'ref', path: String(value.referenceValue).replace(/^projects\/[^/]+\/databases\/[^/]+\/documents\//, '') };
  if ('bytesValue' in value) return { __tipo: 'bytes', base64: value.bytesValue };
  if ('arrayValue' in value) return (value.arrayValue?.values || []).map(fromFirestoreRest);
  if ('mapValue' in value) return fromFirestoreRestFields(value.mapValue?.fields);
  return null;
}

export function fromFirestoreRestFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = fromFirestoreRest(v);
  return out;
}

/** Documento REST → { id, data } */
export function restDocToEntry(doc) {
  const id = decodeURIComponent(String(doc?.name || '').split('/').pop() || '');
  return { id, data: fromFirestoreRestFields(doc?.fields) };
}

/** Referencia a un archivo de R2 («fotos/2026/12/x.webp») o '' si el texto no lo es. */
export function fileRefFromString(s) {
  if (typeof s !== 'string' || s.length > 400) return '';
  const m = s.trim().match(FILE_REF_RE);
  if (!m) return '';
  const key = m[1].replace(/\/+/g, '/');
  if (key.split('/').some(part => part === '..' || part === '.' || part === '')) return '';
  return key;
}

/** Todas las referencias a archivos de R2 que aparecen en cualquier texto de los datos. */
export function collectFileRefs(data) {
  const found = new Set();
  const walk = v => {
    if (typeof v === 'string') { const k = fileRefFromString(v); if (k) found.add(k); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
  return [...found].sort();
}

/** Monta el objeto de copia. colecciones: { nombre: [{ id, data }] | { id: data } } */
export function buildBackup({ alcance, proyecto = '', fecha = new Date(), colecciones = {}, config = {} }) {
  const toMap = list => {
    if (!Array.isArray(list)) return { ...(list || {}) };
    const m = {};
    for (const e of list) if (e && e.id) m[e.id] = e.data ?? {};
    return m;
  };
  const cols = {};
  for (const [name, list] of Object.entries(colecciones)) cols[name] = toMap(list);
  const cfg = toMap(config);
  const recuento = {};
  for (const [name, m] of Object.entries(cols)) recuento[name] = Object.keys(m).length;
  recuento.config = Object.keys(cfg).length;
  return {
    formato: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    alcance: alcance === 'completa' ? 'completa' : 'publica',
    proyecto,
    fecha: (fecha instanceof Date ? fecha : new Date(fecha)).toISOString(),
    colecciones: cols,
    config: cfg,
    recuento,
    archivos: collectFileRefs({ cols, cfg })
  };
}

/** Comprueba que un JSON es una copia válida. Devuelve la lista de problemas (vacía si está bien). */
export function validateBackup(b) {
  const errs = [];
  if (!b || typeof b !== 'object') return ['No es un objeto JSON'];
  if (b.formato !== BACKUP_FORMAT) errs.push(`formato distinto de «${BACKUP_FORMAT}»`);
  if (b.version !== BACKUP_VERSION) errs.push(`versión ${b.version} no reconocida`);
  if (!['completa', 'publica'].includes(b.alcance)) errs.push('alcance desconocido');
  if (!b.fecha || Number.isNaN(Date.parse(b.fecha))) errs.push('fecha no válida');
  if (!b.colecciones || typeof b.colecciones !== 'object') errs.push('faltan las colecciones');
  else {
    const need = b.alcance === 'completa' ? ALL_COLLECTIONS : PUBLIC_COLLECTIONS;
    for (const c of need) if (!b.colecciones[c] || typeof b.colecciones[c] !== 'object') errs.push(`falta la colección ${c}`);
    for (const [c, m] of Object.entries(b.colecciones)) {
      if (b.recuento && b.recuento[c] !== undefined && b.recuento[c] !== Object.keys(m || {}).length) errs.push(`el recuento de ${c} no cuadra`);
    }
  }
  if (!b.config || typeof b.config !== 'object' || !b.config.siteContent) errs.push('falta config/siteContent');
  return errs;
}

export function backupFileName(alcance, fecha = new Date()) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `deltacor-copia-${alcance === 'completa' ? 'completa' : 'publica'}-${stamp}.json`;
}

/** Resumen en una línea: «promociones 5 · viviendas 68 · …» */
export function backupSummary(b) {
  return Object.entries(b?.recuento || {}).map(([k, v]) => `${k} ${v}`).join(' · ');
}
