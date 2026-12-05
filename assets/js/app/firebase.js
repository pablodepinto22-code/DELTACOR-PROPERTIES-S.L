/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Firebase (assets/js/app/firebase.js)
   Inicio de Firebase (Auth, Firestore, Analytics) y estado de conexión y sincronización.
   ========================================================================== */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  browserLocalPersistence, browserSessionPersistence, getAuth, indexedDBLocalPersistence, setPersistence
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { FIREBASE_CONFIG as firebaseConfig } from '../../../src/config.js';

const fbApp = initializeApp(firebaseConfig);
let fbAnalytics = null;
let fbAnalyticsLoading = false;
export async function initAnalyticsIfConsented() {
  if (fbAnalytics || fbAnalyticsLoading) return fbAnalytics;
  let consent = null;
  try { consent = localStorage.getItem('inv-ck'); } catch {}
  if (consent !== 'all') return null;
  fbAnalyticsLoading = true;
  try {
    const mod = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js");
    fbAnalytics = mod.getAnalytics(fbApp);
  } catch (_) {}
  fbAnalyticsLoading = false;
  return fbAnalytics;
}
export const fbAuth = getAuth(fbApp);
async function configurePersistentAuth() {
  try { await setPersistence(fbAuth, indexedDBLocalPersistence); return; } catch (_) {}
  try { await setPersistence(fbAuth, browserLocalPersistence); return; } catch (_) {}
  try { await setPersistence(fbAuth, browserSessionPersistence); return; } catch (_) {}
}
// La persistencia se configura UNA vez al cargar. Así el inicio de sesión con Google puede abrir
// su ventana emergente sin esperas previas: Safari (iOS/macOS) y Firefox bloquean el popup si
// entre el clic del usuario y window.open hay un await.
const AUTH_PERSISTENCE_READY = configurePersistentAuth();
export const ensurePersistentAuth = () => AUTH_PERSISTENCE_READY;
export let fbDb;
try {
  fbDb = initializeFirestore(fbApp, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (_) {
  fbDb = getFirestore(fbApp);
}

export let FB_DB_ONLINE = false;
export let FB_VIVIENDAS_EMPTY = false;
export let CLOUD_ADMINS = [];
export let AUTH_BUSY = false;
export let AUTH_INITIALIZED = false;
export let PUBLIC_SYNC_DONE = false;
// Portada pre-generada (index.html): no se repinta con datos provisionales (los de serie o los guardados
// en el navegador) hasta tener los reales de Firestore; así la foto y los textos no cambian un instante.
export let HOME_AWAITING_CLOUD = false;
export function releasePrerenderedHome() {
  if (!HOME_AWAITING_CLOUD) return false;
  HOME_AWAITING_CLOUD = false;
  return true;
}
export let LOCAL_WRITE_EPOCH = 0;
export let AUTO_REPAIR_RAN = false;
export const FIRESTORE_PROMO_IDS = new Set();
export const PENDING_REPAIR_PROMO_IDS = new Set();
export const PENDING_REPAIR_UNIT_REFS = new Set();

// Asignación desde otros módulos (un import solo se puede leer)
export function setFbDbOnline(value) { FB_DB_ONLINE = value; return value; }
export function setFbViviendasEmpty(value) { FB_VIVIENDAS_EMPTY = value; return value; }
export function setCloudAdmins(value) { CLOUD_ADMINS = value; return value; }
export function setAuthBusy(value) { AUTH_BUSY = value; return value; }
export function setAuthInitialized(value) { AUTH_INITIALIZED = value; return value; }
export function setPublicSyncDone(value) { PUBLIC_SYNC_DONE = value; return value; }
export function setHomeAwaitingCloud(value) { HOME_AWAITING_CLOUD = value; return value; }
export function setLocalWriteEpoch(value) { LOCAL_WRITE_EPOCH = value; return value; }
export function setAutoRepairRan(value) { AUTO_REPAIR_RAN = value; return value; }
