/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Datos en la nube (assets/js/app/nube.js)
   Guardado y borrado en Firestore y sincronización de datos públicos y protegidos.
   ========================================================================== */
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where, writeBatch
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { resolveWeb3FormsKey } from '../../../src/config.js';
import { normSolStatus } from '../../../src/solicitations.js';
import { SIN_PROMO_ID } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import {
  BLOG, DEFAULT_PROMOS, getAllPromoUnits, mergeSiteContent, migrateLegacyUnit, normalizePromo, PROMOS,
  refreshAllPropertyViews, savePromos, saveSiteContent, seedViviendas, setBlog, setPromos, setSiteContent,
  setSols, setSubs, setV, SITE_CONTENT, SOLS, sortPromos, STATS, SUBS, V
} from './catalogo.js';
import {
  AUTH_INITIALIZED, AUTO_REPAIR_RAN, CLOUD_ADMINS, FB_DB_ONLINE, FB_VIVIENDAS_EMPTY, fbAuth, fbDb,
  FIRESTORE_PROMO_IDS, LOCAL_WRITE_EPOCH, PENDING_REPAIR_PROMO_IDS, PENDING_REPAIR_UNIT_REFS, PUBLIC_SYNC_DONE,
  releasePrerenderedHome, setAutoRepairRan, setCloudAdmins, setFbDbOnline, setFbViviendasEmpty,
  setLocalWriteEpoch, setPublicSyncDone
} from './firebase.js';
import { DEFAULT_CFG } from './integraciones.js';
import { getCfg, notify, safeDecodeParam, safeSetItem, saveCfg } from './utilidades.js';
import { CURRENT_USER, isVerifiedAdmin } from './sesion.js';
import { loadVisitsForAdmin, loadVisitsForClient, reconcileVisitStatuses, VISITS_LOADED } from './visitas.js';
import { syncFavUi } from './navegacion.js';
import { route } from './enrutador.js';

export async function cloudSaveSubscriber(sub) {
  if (!sub || !isValidDocKey(sub.id)) return false;
  try {
    await setDoc(doc(fbDb, 'suscriptores', String(sub.id)), stripUndefinedDeep(sub));
    return true;
  } catch (_) {
    return false;
  }
}

export async function cloudDeleteSubscriber(subId) {
  if (!isVerifiedAdmin() || !isValidDocKey(subId)) return false;
  try {
    await deleteDoc(doc(fbDb, 'suscriptores', String(subId)));
    return true;
  } catch (err) {
    reportCloudWriteError('el borrado del suscriptor', err);
    return false;
  }
}

export const saveV = () => safeSetItem(localStorage, 'inv-viv-v8', JSON.stringify(V));
const saveBlog = () => safeSetItem(localStorage, 'inv-blog', JSON.stringify(BLOG));
const saveSols = () => {};
export const saveStats = () => safeSetItem(localStorage, 'inv-stats', JSON.stringify(STATS));

export const isValidDocKey = key => {
  const s = String(key || '').trim();
  return s.length >= 1 && s.length <= 150 && !s.includes('/') && !s.includes('..') && s !== '.' && !/[\x00-\x1f]/.test(s);
};

export function stripUndefinedDeep(val) {
  if (val === undefined) return null;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.filter(v => v !== undefined).map(stripUndefinedDeep);
  // Solo se limpian objetos planos: Timestamp, Date, GeoPoint, referencias, etc. se conservan tal cual
  // (copiarlos como mapa {seconds, nanoseconds} rompería las comparaciones de fechas en firestore.rules).
  const proto = Object.getPrototypeOf(val);
  if (proto !== Object.prototype && proto !== null) return val;
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (v !== undefined) out[k] = stripUndefinedDeep(v);
  }
  return out;
}

export function reportCloudWriteError(label, err) {
  console.error(`Firestore write error (${label}):`, err);
  const code = String(err?.code || '');
  if (code === 'permission-denied') {
    notify(`Sin permisos en Firestore para guardar ${label}. Cierra y vuelve a iniciar sesión o revisa las reglas de Firestore.`);
  } else if (code === 'invalid-argument' || /exceeds the maximum allowed size/i.test(String(err?.message || ''))) {
    notify(`No se pudo guardar ${label}: datos demasiado grandes o inválidos (prueba una imagen más ligera).`);
  } else {
    notify(`Error al guardar ${label} en Firestore (${code || 'sin conexión'}). Se conservó solo en local.`);
  }
}

export async function commitFirestoreOpsBatched(ops) {
  const CHUNK = 350;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = writeBatch(fbDb);
    ops.slice(i, i + CHUNK).forEach(op => {
      if (op.type === 'delete') batch.delete(op.ref);
      else if (op.merge) batch.set(op.ref, stripUndefinedDeep(op.data), { merge: true });
      else batch.set(op.ref, stripUndefinedDeep(op.data));
    });
    await batch.commit();
  }
}

/* Operaciones Cloud Firestore (con validación de rol administrador y aviso real si falla) */
export async function cloudSavePromo(promo) {
  if (!isVerifiedAdmin()) {
    notify('Sesión de administrador no verificada. Recarga o vuelve a iniciar sesión para guardar.');
    return false;
  }
  if (!promo || !isValidDocKey(promo.id)) {
    notify('Identificador de promoción no válido.');
    return false;
  }
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  const clean = stripUndefinedDeep(promo);
  delete clean.deleted;
  savePromos();
  try {
    await setDoc(doc(fbDb, 'promociones', String(promo.id)), clean);
    FIRESTORE_PROMO_IDS.add(String(promo.id));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    reportCloudWriteError(`la promoción «${promo.name || promo.id}»`, err);
    return false;
  }
}
export async function cloudDeletePromo(id, promoObj = null) {
  if (!isVerifiedAdmin() || !isValidDocKey(id)) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  savePromos();
  try {
    await deleteDoc(doc(fbDb, 'promociones', String(id)));
    FIRESTORE_PROMO_IDS.delete(String(id));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'promociones', String(id)), stripUndefinedDeep({ ...(promoObj || { id: String(id) }), deleted: true }), { merge: true });
      FIRESTORE_PROMO_IDS.delete(String(id));
      setFbDbOnline(true);
      return true;
    } catch (err2) {
      reportCloudWriteError('la eliminación de la promoción', err2 || err);
      return false;
    }
  }
}
export async function cloudSaveUnit(v) {
  if (!isVerifiedAdmin()) {
    notify('Sesión de administrador no verificada. Vuelve a iniciar sesión para guardar.');
    return false;
  }
  if (!v || !isValidDocKey(v.ref)) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  const clean = stripUndefinedDeep(v);
  delete clean.deleted;
  saveV();
  try {
    await setDoc(doc(fbDb, 'viviendas', String(v.ref)), clean);
    setFbDbOnline(true);
    return true;
  } catch (err) {
    reportCloudWriteError(`la vivienda ${v.ref}`, err);
    return false;
  }
}
export async function cloudDeleteUnit(ref, unitObj = null) {
  if (!isVerifiedAdmin() || !isValidDocKey(ref)) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  saveV();
  try {
    await deleteDoc(doc(fbDb, 'viviendas', String(ref)));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'viviendas', String(ref)), stripUndefinedDeep({ ...(unitObj || { ref: String(ref) }), deleted: true }), { merge: true });
      setFbDbOnline(true);
      return true;
    } catch (err2) {
      reportCloudWriteError(`la eliminación de ${ref}`, err2 || err);
      return false;
    }
  }
}
export async function cloudSaveSol(sol) {
  if (!sol || !isValidDocKey(sol.id)) return false;
  try {
    await setDoc(doc(fbDb, 'solicitudes', String(sol.id)), stripUndefinedDeep(sol));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    console.warn('Firestore save solicitud error:', err);
    return false;
  }
}
/**
 * Borra la candidatura del panel (Candidaturas/Archivo) pero deja al cliente una copia en su
 * «Historial», independiente del Excel. Por minimización de datos (RGPD) la copia NO guarda DNI,
 * teléfono, ingresos ni comentarios: solo referencia, fechas, viviendas y el resultado.
 */
const buildClientHistoryRecord = (sol, reason) => {
  const out = {
    id: String(sol.id),
    fecha: String(sol.fecha || ''),
    nombre: String(sol.nombre || ''),
    email: String(sol.email || '').trim().toLowerCase(),
    selecciones: (sol.selecciones || []).map(x => ({
      ref: String(x.ref || ''),
      estado: reason === 'Rechazada' ? 'Rechazada' : normSolStatus(x.estado)
    })),
    archived: true,
    archiveReason: String(reason || sol.archiveReason || 'Archivada'),
    archivedAt: String(sol.archivedAt || new Date().toLocaleString('es-ES')),
    clientHistoryOnly: true
  };
  if (sol.ownerUid) out.ownerUid = String(sol.ownerUid);
  if (sol.promoName || sol.archivePromo) out.promoName = String(sol.promoName || sol.archivePromo);
  return out;
};
export async function cloudKeepClientHistory(sol, reason) {
  if (!isVerifiedAdmin() || !sol || !isValidDocKey(sol.id)) return { ok: false, error: 'Permisos insuficientes' };
  try {
    // setDoc SIN merge: sustituye el documento completo, así desaparecen los datos personales sobrantes
    await setDoc(doc(fbDb, 'solicitudes', String(sol.id)), buildClientHistoryRecord(sol, reason));
    setFbDbOnline(true);
    return { ok: true, mode: 'client-history' };
  } catch (err) {
    console.warn('Firestore historial cliente error:', err);
    return cloudDeleteSol(sol.id, sol);
  }
}
async function cloudDeleteSol(id, solObj = null) {
  if (!isVerifiedAdmin() || !isValidDocKey(id)) return { ok: false, error: 'Permisos insuficientes' };
  try {
    await deleteDoc(doc(fbDb, 'solicitudes', String(id)));
    setFbDbOnline(true);
    return { ok: true, mode: 'delete' };
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'solicitudes', String(id)), stripUndefinedDeep({ ...(solObj || { id: String(id) }), deleted: true, archived: false }), { merge: true });
      setFbDbOnline(true);
      return { ok: true, mode: 'soft-delete' };
    } catch (err2) {
      console.warn('Firestore delete solicitud error:', err, err2);
      return { ok: false, error: err2 || err };
    }
  }
}
export async function cloudSaveBlog(b) {
  if (!isVerifiedAdmin() || !b || !isValidDocKey(b.id)) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  saveBlog();
  try {
    await setDoc(doc(fbDb, 'consejos', String(b.id)), stripUndefinedDeep(b));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    reportCloudWriteError('el artículo del blog', err);
    return false;
  }
}
export async function cloudDeleteBlog(id) {
  if (!isVerifiedAdmin() || !isValidDocKey(id)) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  saveBlog();
  try {
    await deleteDoc(doc(fbDb, 'consejos', String(id)));
    return true;
  } catch (err) {
    reportCloudWriteError('la eliminación del artículo', err);
    return false;
  }
}
export async function cloudSaveConfig(cfg) {
  if (!isVerifiedAdmin()) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  saveCfg(cfg);
  try {
    await setDoc(doc(fbDb, 'config', 'general'), stripUndefinedDeep(getCfg()), { merge: true });
    setFbDbOnline(true);
    return true;
  } catch (err) {
    reportCloudWriteError('la configuración', err);
    return false;
  }
}
export async function cloudSaveSiteContent(content) {
  if (!isVerifiedAdmin()) return false;
  setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
  setSiteContent(mergeSiteContent(content));
  saveSiteContent();
  try {
    await setDoc(doc(fbDb, 'config', 'siteContent'), stripUndefinedDeep(SITE_CONTENT));
    setFbDbOnline(true);
    return true;
  } catch (err) {
    reportCloudWriteError('el contenido de la web', err);
    return false;
  }
}
export async function cloudAddAdmin(email, name) {
  if (!isVerifiedAdmin()) { notify('Permisos insuficientes'); return false; }
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em) || !isValidDocKey(em)) {
    notify('Introduce un correo electrónico válido');
    return false;
  }
  const data = { email: em, name: String(name || '').trim().slice(0, 120) || em.split('@')[0], role: 'admin', createdAt: new Date().toISOString() };
  try {
    await setDoc(doc(fbDb, 'admins', em), data);
    setFbDbOnline(true);
    if (!CLOUD_ADMINS.some(a => a.email === em)) CLOUD_ADMINS.push(data);
    return true;
  } catch (err) {
    notify('Error guardando admin en Firestore: ' + (err.code || err.message));
    return false;
  }
}
export async function cloudRemoveAdmin(email) {
  if (!isVerifiedAdmin()) { notify('Permisos insuficientes'); return false; }
  const em = String(email || '').trim().toLowerCase();
  if (!isValidDocKey(em)) return false;
  if (em === CURRENT_USER?.email) { notify('No puedes revocar tu propia sesión de administrador'); return false; }
  try {
    await deleteDoc(doc(fbDb, 'admins', em));
    setCloudAdmins(CLOUD_ADMINS.filter(a => a.email !== em));
    return true;
  } catch (err) {
    notify('Error eliminando admin en Firestore: ' + (err.code || err.message));
    return false;
  }
}

/* Garantiza que Residencial Cadmia exista y tenga vinculadas sus 45 viviendas (auto-reparación segura) */
export async function ensureCadmiaUnitsAndPromos({ persistToCloud = false, forceRepair45 = false } = {}) {
  const dirtyPromos = new Map();
  const dirtyUnits = new Map();

  // 1. Localizar o restaurar la promoción Residencial Cadmia
  let cadmiaPromo = PROMOS.find(p => p.id === 'cadmia') || PROMOS.find(p => /cadmia/i.test(p.name || ''));
  if (!cadmiaPromo) {
    cadmiaPromo = normalizePromo({ ...DEFAULT_PROMOS[0], order: 1 });
    PROMOS.unshift(cadmiaPromo);
    dirtyPromos.set(cadmiaPromo.id, cadmiaPromo);
  }
  if (!PROMOS.some(p => p.isFeatured) && cadmiaPromo) {
    cadmiaPromo.isFeatured = true;
    dirtyPromos.set(cadmiaPromo.id, cadmiaPromo);
  }
  sortPromos(PROMOS);

  const cadmiaId = cadmiaPromo.id;
  // Las viviendas independientes (sin promoción) NO son huérfanas: nunca se recolocan en Cadmia
  const promoIdSet = new Set([...PROMOS.map(p => p.id), SIN_PROMO_ID]);

  // 2. Re-vincular viviendas huérfanas o con promoId='cadmia' a la promoción Cadmia real
  V.forEach(u => {
    if (!u || u.deleted) return;
    const pid = String(u.promoId || 'cadmia').trim() || 'cadmia';
    if (!promoIdSet.has(pid) || (pid === 'cadmia' && cadmiaId !== 'cadmia')) {
      u.promoId = cadmiaId;
      dirtyUnits.set(u.ref, u);
    }
  });

  // 3. Si Cadmia tiene < 45 viviendas, recuperar las REF-01..REF-45 de Cadmia que hubieran acabado en otra promoción
  const isCadmiaSeedUnit = u => {
    const m = String(u?.ref || '').match(/^REF-(\d{2})$/);
    if (!m) return false;
    const num = Number(m[1]);
    if (num < 1 || num > 45) return false;
    return /cadmia|alamos|álamos/i.test(String(u.rentgerUrl || '')) || /cadmia|alamos|álamos/i.test(String(u.desc || '')) || /cadmia|alamos|álamos/i.test(String(u.nombre || ''));
  };
  // Las viviendas de demostración solo se recolocan/recrean en la instalación inicial (Firestore sin
  // viviendas), sin conexión o con el botón «Inicializar» (forceRepair45). Con datos reales, mover,
  // borrar o renombrar REF-01…REF-45 es intencionado y no debe deshacerse al entrar un administrador.
  const allowSeedRepair = forceRepair45 || FB_VIVIENDAS_EMPTY || !FB_DB_ONLINE;
  if (allowSeedRepair && (getAllPromoUnits(cadmiaId).length < 45 || forceRepair45)) {
    V.forEach(u => {
      if (!u || u.deleted) return;
      if (u.promoId !== cadmiaId && isCadmiaSeedUnit(u)) {
        u.promoId = cadmiaId;
        dirtyUnits.set(u.ref, u);
      }
    });
  }

  // 4. Si aún faltan viviendas entre las 45 de Residencial Cadmia, añadir las faltantes sin sobreescribir las ya editadas
  if (allowSeedRepair && (getAllPromoUnits(cadmiaId).length < 45 || forceRepair45)) {
    const existingRefs = new Set(V.map(u => String(u.ref || '').toUpperCase()));
    // Una referencia renombrada nunca se recrea (sus enlaces antiguos redirigen a la nueva)
    V.forEach(u => (Array.isArray(u?.refAliases) ? u.refAliases : []).forEach(a => existingRefs.add(String(a || '').toUpperCase())));
    const seeds = seedViviendas();
    for (const seed of seeds) {
      if (getAllPromoUnits(cadmiaId).length >= 45) break;
      if (!existingRefs.has(seed.ref.toUpperCase())) {
        const added = migrateLegacyUnit({ ...seed, promoId: cadmiaId });
        V.push(added);
        existingRefs.add(added.ref.toUpperCase());
        dirtyUnits.set(added.ref, added);
      }
    }
  }

  V.sort((a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true }));
  dirtyPromos.forEach((_, pid) => PENDING_REPAIR_PROMO_IDS.add(String(pid)));
  dirtyUnits.forEach((_, ref) => PENDING_REPAIR_UNIT_REFS.add(String(ref)));
  if (dirtyPromos.size) savePromos();
  if (dirtyUnits.size) saveV();

  // 5. Persistir en Cloud Firestore si somos administrador verificado
  if (persistToCloud && isVerifiedAdmin()) {
    PENDING_REPAIR_PROMO_IDS.forEach(pid => {
      const p = PROMOS.find(x => String(x.id) === String(pid));
      if (p) dirtyPromos.set(p.id, p);
    });
    PENDING_REPAIR_UNIT_REFS.forEach(ref => {
      const u = V.find(x => !x.deleted && String(x.ref) === String(ref));
      if (u) dirtyUnits.set(u.ref, u);
    });
    PROMOS.forEach(p => {
      if (!FIRESTORE_PROMO_IDS.has(p.id)) dirtyPromos.set(p.id, p);
    });
    if (FB_VIVIENDAS_EMPTY) {
      V.forEach(u => { if (u && !u.deleted) dirtyUnits.set(u.ref, u); });
    }
    const ops = [];
    dirtyPromos.forEach(p => {
      if (isValidDocKey(p.id)) {
        const clean = stripUndefinedDeep(p);
        delete clean.deleted;
        ops.push({ type: 'set', ref: doc(fbDb, 'promociones', String(p.id)), data: clean });
      }
    });
    dirtyUnits.forEach(u => {
      if (isValidDocKey(u.ref)) {
        const clean = stripUndefinedDeep(u);
        delete clean.deleted;
        ops.push({ type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: clean });
      }
    });
    if (ops.length) {
      setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
      try {
        await commitFirestoreOpsBatched(ops);
        dirtyPromos.forEach((_, pid) => {
          FIRESTORE_PROMO_IDS.add(String(pid));
          PENDING_REPAIR_PROMO_IDS.delete(String(pid));
        });
        dirtyUnits.forEach((_, ref) => PENDING_REPAIR_UNIT_REFS.delete(String(ref)));
        setFbDbOnline(true);
        setFbViviendasEmpty(false);
        refreshAllPropertyViews();
        if (location.hash.startsWith('#admin')) route({ silent: true });
        if (dirtyUnits.size || dirtyPromos.size) {
          notify(`«${cadmiaPromo.name}» sincronizada en Firestore (${getAllPromoUnits(cadmiaId).length} viviendas)`);
        }
      } catch (err) {
        reportCloudWriteError('la sincronización de promociones y viviendas', err);
      }
    }
  }
  return { cadmiaPromo, repairedPromos: dirtyPromos.size, repairedUnits: dirtyUnits.size };
}

export async function cloudSeedAll() {
  if (!isVerifiedAdmin()) { notify('Solo un administrador autenticado puede inicializar Firestore'); return false; }
  await ensureCadmiaUnitsAndPromos({ persistToCloud: false, forceRepair45: true });
  try {
    const ops = [];
    PROMOS.forEach(p => {
      if (isValidDocKey(p.id)) {
        const clean = stripUndefinedDeep(p);
        delete clean.deleted;
        ops.push({ type: 'set', ref: doc(fbDb, 'promociones', String(p.id)), data: clean });
      }
    });
    V.forEach(v => {
      if (isValidDocKey(v.ref)) {
        const clean = stripUndefinedDeep(v);
        delete clean.deleted;
        ops.push({ type: 'set', ref: doc(fbDb, 'viviendas', String(v.ref)), data: clean });
      }
    });
    BLOG.forEach(b => {
      if (isValidDocKey(b.id)) ops.push({ type: 'set', ref: doc(fbDb, 'consejos', String(b.id)), data: stripUndefinedDeep(b) });
    });
    ops.push({ type: 'set', ref: doc(fbDb, 'config', 'general'), data: stripUndefinedDeep(getCfg()), merge: true });
    if (CURRENT_USER?.email) {
      ops.push({
        type: 'set',
        ref: doc(fbDb, 'admins', CURRENT_USER.email.toLowerCase()),
        data: {
          email: CURRENT_USER.email.toLowerCase(),
          name: CURRENT_USER.name || 'Administrador',
          role: 'admin',
          createdAt: new Date().toISOString()
        },
        merge: true
      });
    }
    setLocalWriteEpoch(LOCAL_WRITE_EPOCH + 1);
    await commitFirestoreOpsBatched(ops);
    PROMOS.forEach(p => FIRESTORE_PROMO_IDS.add(String(p.id)));
    setFbDbOnline(true);
    setFbViviendasEmpty(false);
    refreshAllPropertyViews();
    notify(`${PROMOS.length} promociones, ${V.length} viviendas y configuración guardadas en Cloud Firestore`);
    return true;
  } catch (err) {
    reportCloudWriteError('la sincronización completa', err);
    return false;
  }
}

export async function syncPublicData() {
  const startEpoch = LOCAL_WRITE_EPOCH;
  const prevOnline = FB_DB_ONLINE;
  const buildPublicRenderSig = () => JSON.stringify({
    p: PROMOS.map(({ createdAt, updatedAt, ...rest }) => rest),
    v: V.map(({ updatedAt, ...rest }) => rest),
    sc: SITE_CONTENT
  });
  const buildPromosRenderSig = () => JSON.stringify(PROMOS.map(({ createdAt, updatedAt, ...rest }) => rest));
  const prevPublicSig = buildPublicRenderSig();
  const prevBlogSig = JSON.stringify(BLOG);
  const startFichaRef = location.hash.startsWith('#ficha/') ? safeDecodeParam(location.hash.slice(7)).trim().toUpperCase() : '';
  const prevPromosSig = startFichaRef ? buildPromosRenderSig() : '';
  const prevFichaUnitSig = startFichaRef ? JSON.stringify(V.find(u => String(u.ref || '').toUpperCase() === startFichaRef) || null) : '';
  try {
    const [pSnap, vSnap, bSnap, scSnap] = await Promise.all([
      getDocs(collection(fbDb, 'promociones')).catch(() => ({ empty: true, docs: [] })),
      getDocs(collection(fbDb, 'viviendas')),
      getDocs(collection(fbDb, 'consejos')),
      getDoc(doc(fbDb, 'config', 'siteContent')).catch(() => ({ exists: () => false }))
    ]);
    setFbDbOnline(true);
    setPublicSyncDone(true);
    // Si el administrador guardó cambios locales mientras descargábamos, no pisamos sus cambios
    if (LOCAL_WRITE_EPOCH !== startEpoch) {
      releasePrerenderedHome();
      refreshAllPropertyViews();
      return;
    }
    FIRESTORE_PROMO_IDS.clear();
    PENDING_REPAIR_PROMO_IDS.clear();
    PENDING_REPAIR_UNIT_REFS.clear();
    if (pSnap && !pSnap.empty) {
      const loadedPromos = sortPromos(
        pSnap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(x => x && !x.deleted)
          .map(normalizePromo)
          .filter(Boolean)
      );
      loadedPromos.forEach(p => FIRESTORE_PROMO_IDS.add(String(p.id)));
      if (loadedPromos.length) {
        setPromos(loadedPromos);
        savePromos();
      }
    }
    if (!vSnap.empty) {
      setV(vSnap.docs
        .map(d => migrateLegacyUnit({ ref: d.id, ...d.data() }))
        .filter(x => x && !x.deleted)
        .sort((a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true })));
      setFbViviendasEmpty(false);
      saveV();
    } else {
      setFbViviendasEmpty(true);
    }
    if (!bSnap.empty) {
      setBlog(bSnap.docs
        .map(d => d.data())
        .filter(b => b && !b.deleted)
        .sort((a, b) => Number(b.id) - Number(a.id)));
      saveBlog();
      if (window.renderBlogList && JSON.stringify(BLOG) !== prevBlogSig) renderBlogList();
    }
    if (scSnap && scSnap.exists()) {
      setSiteContent(mergeSiteContent(scSnap.data()));
      saveSiteContent();
    }
    const canPersist = isVerifiedAdmin();
    if (canPersist) setAutoRepairRan(true);
    await ensureCadmiaUnitsAndPromos({ persistToCloud: canPersist });
    const nextPublicSig = buildPublicRenderSig();
    const publicChanged = nextPublicSig !== prevPublicSig;
    if (releasePrerenderedHome() || publicChanged) {
      refreshAllPropertyViews();
    }
    syncFavUi();
    if (location.hash.startsWith('#admin') && AUTH_INITIALIZED && isVerifiedAdmin()) {
      if (publicChanged || prevOnline !== FB_DB_ONLINE) route({ silent: true });
    } else if (location.hash.startsWith('#ficha/')) {
      const curRef = safeDecodeParam(location.hash.slice(7)).trim().toUpperCase();
      if (curRef === startFichaRef) {
        const nextUnit = V.find(u => String(u.ref || '').toUpperCase() === curRef) || null;
        const unitChanged = prevFichaUnitSig !== JSON.stringify(nextUnit);
        const promosChanged = buildPromosRenderSig() !== prevPromosSig;
        if (unitChanged || promosChanged) route({ silent: true });
      } else if (publicChanged) {
        route({ silent: true });
      }
    }
  } catch (_) {
    setFbDbOnline(false);
    setPublicSyncDone(true);
    await ensureCadmiaUnitsAndPromos({ persistToCloud: false });
    if (releasePrerenderedHome()) refreshAllPropertyViews();
  }
}

export async function syncProtectedData() {
  if (!CURRENT_USER || !fbAuth.currentUser || fbAuth.currentUser.emailVerified !== true) return;
  try {
    if (isVerifiedAdmin()) {
      const visitsReady = loadVisitsForAdmin({ reconcile: false });   // en paralelo, no en cola
      const [sSnap, aSnap, cSnap, subSnap] = await Promise.all([
        getDocs(collection(fbDb, 'solicitudes')),
        getDocs(collection(fbDb, 'admins')),
        getDoc(doc(fbDb, 'config', 'general')).catch(() => ({ exists: () => false })),
        getDocs(collection(fbDb, 'suscriptores')).catch(() => ({ docs: [] }))
      ]);
      setFbDbOnline(true);
      setSols(sSnap.docs
        .map(d => d.data())
        .filter(s => s && !s.deleted && !s.clientHistoryOnly)
        .sort((a, b) => String(b.id).localeCompare(String(a.id))));
      setSubs((subSnap?.docs || [])
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(s => s && s.email)
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))));
      setCloudAdmins(aSnap.docs.map(d => ({ email: d.id, ...d.data() })));
      await visitsReady;
      if (VISITS_LOADED) reconcileVisitStatuses();
      if (cSnap && cSnap.exists()) {
        const remote = cSnap.data();
        saveCfg({
          ...getCfg(),
          ...remote,
          googleSheetUrl: remote.googleSheetUrl || getCfg().googleSheetUrl || DEFAULT_CFG.googleSheetUrl,
          appsScriptUrl: remote.appsScriptUrl || getCfg().appsScriptUrl || DEFAULT_CFG.appsScriptUrl,
          web3formsKey: resolveWeb3FormsKey(remote.web3formsKey || getCfg().web3formsKey)
        });
      }
    } else {
      const curEm = CURRENT_USER.email.toLowerCase();
      const curUid = String(CURRENT_USER.uid || '').trim();
      const queries = [getDocs(query(collection(fbDb, 'solicitudes'), where('email', '==', curEm)))];
      if (curUid) {
        queries.push(getDocs(query(collection(fbDb, 'solicitudes'), where('ownerUid', '==', curUid))));
      }
      const settled = await Promise.allSettled(queries);
      const mergedById = new Map();
      let anyOk = false;
      for (const res of settled) {
        if (res.status === 'fulfilled' && res.value?.docs) {
          anyOk = true;
          res.value.docs.forEach(d => {
            const row = d.data();
            if (row && !row.deleted && row.id) mergedById.set(row.id, row);
          });
        }
      }
      if (anyOk) {
        setFbDbOnline(true);
        setSols([...mergedById.values()]);
      }
      await loadVisitsForClient(curEm);
    }
  } catch (_) {}
}
