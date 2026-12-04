/* ==========================================================================
   FIREBASE 13.4.0 + MÓDULOS PROPIOS (src/config.js, src/security.js, src/solicitations.js)
   ========================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, setPersistence, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence,
  GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, updateProfile, signOut, onAuthStateChanged,
  sendPasswordResetEmail, sendEmailVerification
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, deleteDoc, Timestamp,
  query, where, writeBatch, runTransaction
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  FIREBASE_CONFIG as firebaseConfig,
  BOOTSTRAP_ADMIN_HASHES,
  DEFAULT_INTEGRATIONS,
  resolveWeb3FormsKey,
  getRuntimeBaseUrl,
  SHEET_HEADERS,
  ARCHIVE_SHEET_NAME,
  ARCHIVE_HEADERS,
  ALLOWED_ROUTES,
  ROUTE_TITLES,
  SOLVENCY_MAX_RENT_PCT,
  maxRentForIncome,
  minIncomeForRent,
  meetsSolvency,
  DEFAULT_HERO_TEXTS,
  modernizeHeroTexts,
  modernizePromoTexts
} from "../../src/config.js";
import {
  sha256Hex,
  esc,
  isSafeHttpUrl,
  cleanInstagramUrl,
  isSafeMapUrl,
  isSafeImageSrc,
  sanitizeSheetCell,
  sanitizeSheetName,
  normalizeDocNumber,
  isValidDniNie,
  isFlexibleDocValid,
  isValidPhone,
  parseEsDateMs,
  isClientAreaHash,
  isAllowedImageExtension,
  verifyImageMagicBytes,
  validateImageDimensions,
  richTextToHtml,
  getLegalDoc,
  legalDocToHtml,
  normalizeLegalDoc
} from "../../src/security.js";
import {
  normSolStatus,
  getSolOverallStatus,
  getSolLifecycle as getSolLifecycleCore,
  solStatusLabel,
  isVisitStatus,
  SOL_STATES
} from "../../src/solicitations.js";
import {
  INVITE_STATES,
  inviteIdFor,
  buildDaySlots,
  canChangeBooking,
  availableSlotsForInvite,
  groupSlotsByDate,
  formatVisitDate,
  formatSlotLabel,
  inviteDisplayStatus,
  isInviteOpen,
  slotStartMs,
  localDateTimeToMs,
  VISIT_DEFAULT_DURATION
} from "../../src/visits.js";
import {
  isNaveUnit,
  getUnitMissingDetails,
  canActivateUnit,
  computeNextStartNumber,
  generateBulkDraftUnits,
  planPromoDeletion,
  planBulkUnitEdit,
  buildSequentialRefs,
  structureDescription,
  resolveElevator,
  parseElevatorChoice,
  CEE_LETTERS,
  normalizeEnergyCert,
  normalizeCertPdf,
  normalizePlanPdf,
  PLAN_ZOOM_MIN,
  PLAN_ZOOM_MAX,
  clampPlanPan,
  zoomPlanAroundPoint,
  resolveEnergyCert,
  SIN_PROMO_ID,
  STANDALONE_PROMO,
  STANDALONE_GROUP_NAME,
  isStandaloneUnit,
  visitGroupIdFor,
  isStandaloneVisitGroup,
  unitOriginLabel,
  UNIT_ORIENTATIONS
} from "../../src/units.js";
import { normalizeModel3dRef, model3dHref } from "../../src/model3d.js";

const fbApp = initializeApp(firebaseConfig);
let fbAnalytics = null;
let fbAnalyticsLoading = false;
async function initAnalyticsIfConsented() {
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
const fbAuth = getAuth(fbApp);
async function configurePersistentAuth() {
  try { await setPersistence(fbAuth, indexedDBLocalPersistence); return; } catch (_) {}
  try { await setPersistence(fbAuth, browserLocalPersistence); return; } catch (_) {}
  try { await setPersistence(fbAuth, browserSessionPersistence); return; } catch (_) {}
}
// La persistencia se configura UNA vez al cargar. Así el inicio de sesión con Google puede abrir
// su ventana emergente sin esperas previas: Safari (iOS/macOS) y Firefox bloquean el popup si
// entre el clic del usuario y window.open hay un await.
const AUTH_PERSISTENCE_READY = configurePersistentAuth();
const ensurePersistentAuth = () => AUTH_PERSISTENCE_READY;
let fbDb;
try {
  fbDb = initializeFirestore(fbApp, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (_) {
  fbDb = getFirestore(fbApp);
}

let FB_DB_ONLINE = false;
let FB_VIVIENDAS_EMPTY = false;
let CLOUD_ADMINS = [];
let AUTH_BUSY = false;
let AUTH_INITIALIZED = false;
let PUBLIC_SYNC_DONE = false;
// Portada pre-generada (index.html): no se repinta con datos provisionales (los de serie o los guardados
// en el navegador) hasta tener los reales de Firestore; así la foto y los textos no cambian un instante.
let HOME_AWAITING_CLOUD = false;
function releasePrerenderedHome() {
  if (!HOME_AWAITING_CLOUD) return false;
  HOME_AWAITING_CLOUD = false;
  return true;
}
let LOCAL_WRITE_EPOCH = 0;
let AUTO_REPAIR_RAN = false;
const FIRESTORE_PROMO_IDS = new Set();
const PENDING_REPAIR_PROMO_IDS = new Set();
const PENDING_REPAIR_UNIT_REFS = new Set();

/* ==========================================================================
   CONFIGURACIÓN DE INTEGRACIONES (importada desde src/config.js)
   ========================================================================== */
const DEFAULT_CFG = {
  baseUrl: getRuntimeBaseUrl(),
  ...DEFAULT_INTEGRATIONS
};

function solToSheetRow(s) {
  return [
    sanitizeSheetCell(s.id || ''),
    sanitizeSheetCell(s.fecha || ''),
    sanitizeSheetCell(s.nombre || ''),
    sanitizeSheetCell(`${s.tipoDoc || 'DNI'}: ${s.dni || ''}`),
    sanitizeSheetCell(s.email || ''),
    sanitizeSheetCell(getSolOverallStatus(s)),
    sanitizeSheetCell(s.telefono || ''),
    Number(s.adultos || 0),
    Number(s.ninos || 0),
    sanitizeSheetCell(s.mascotas || 'No'),
    Number(s.ingresos || 0),
    maxRentForIncome(s.ingresos),
    sanitizeSheetCell(s.aval || 'No'),
    sanitizeSheetCell((s.selecciones || []).map(x => `${x.ref} (${normSolStatus(x.estado)})`).join(' | ')),
    sanitizeSheetCell(s.otrasOpciones || 'No'),
    sanitizeSheetCell(s.habitacionesDeseadas || 'Indiferente'),
    sanitizeSheetCell(s.comentario || '')
  ];
}

function getSolSheetNames(s) {
  const names = [];
  const addName = raw => {
    const clean = sanitizeSheetName(raw);
    if (clean && !names.some(n => n.toLowerCase() === clean.toLowerCase())) names.push(clean);
  };
  if (s && Array.isArray(s.selecciones) && typeof V !== 'undefined' && Array.isArray(V)) {
    s.selecciones.forEach(sel => {
      const unit = V.find(v => String(v.ref || '').toUpperCase() === String(sel?.ref || '').toUpperCase());
      if (unit) {
        const promo = typeof getPromoById === 'function' ? getPromoById(unit.promoId || 'cadmia') : null;
        if (promo?.name) addName(promo.name);
      }
    });
  }
  if (!names.length && s?.archivePromo) addName(s.archivePromo);
  if (!names.length && s?.promoName) addName(s.promoName);
  if (!names.length) {
    const fallback = (typeof getFeaturedPromo === 'function' && getFeaturedPromo())
      || (typeof PROMOS !== 'undefined' && PROMOS[0])
      || { name: 'Residencial Cadmia' };
    addName(fallback.name);
  }
  return names;
}

function getSolPromoLabel(s) {
  if (s?.archivePromo) return String(s.archivePromo).trim();
  const names = getSolSheetNames(s);
  return names.join(' · ') || 'Residencial Cadmia';
}

/* normSolStatus importada desde src/solicitations.js */

function getActiveSols() {
  return SOLS.filter(s => !s.archived && !s.deleted && !s.clientHistoryOnly);
}

function getArchivedSols() {
  return SOLS.filter(s => Boolean(s.archived) && !s.deleted && !s.clientHistoryOnly);
}

function solToArchiveRow(s) {
  return [
    ...solToSheetRow(s),
    sanitizeSheetCell(getSolPromoLabel(s)),
    sanitizeSheetCell(s.archiveReason || 'Archivada'),
    sanitizeSheetCell(s.archivedAt || new Date().toLocaleString('es-ES')),
    sanitizeSheetCell(s.archivedBy || '')
  ];
}

const SHEET_SYNC_CACHE_KEY = 'inv-sheets-synced-v5';
const SHEET_BATCH_SIZE = 100;
const SHEET_PENDING_QUEUE = new Map();
let sheetFlushTimer = null;

function solSyncHash(s) {
  return sha256Hex(JSON.stringify({ sheets: getSolSheetNames(s), row: solToSheetRow(s) }));
}

function getSyncedSheetHashes() {
  try {
    const raw = JSON.parse(localStorage.getItem(SHEET_SYNC_CACHE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function markSolsSynced(list) {
  const map = getSyncedSheetHashes();
  (list || []).forEach(s => {
    if (s && s.id) map[String(s.id)] = solSyncHash(s);
  });
  try { localStorage.setItem(SHEET_SYNC_CACHE_KEY, JSON.stringify(map)); } catch {}
}

function unmarkSolSynced(id) {
  const map = getSyncedSheetHashes();
  delete map[String(id)];
  try { localStorage.setItem(SHEET_SYNC_CACHE_KEY, JSON.stringify(map)); } catch {}
}

function getPendingSheetSols(list = getActiveSols()) {
  const map = getSyncedSheetHashes();
  return (list || []).filter(s => s && s.id && !s.archived && map[String(s.id)] !== solSyncHash(s));
}

function updateSheetSyncBadge() {
  const btn = $('syncSheetsBtn');
  if (!btn || btn.disabled) return;
  const pending = getPendingSheetSols(getActiveSols()).length;
  btn.innerHTML = pending > 0
    ? `${ICO('check')} Sincronizar cambios (${pending})`
    : `${ICO('check')} Sincronizar pendientes`;
}

let LAST_APPS_SCRIPT_CHECK = { url: '', version: null, checkedAt: 0, mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };

function updateMailQuotaBadge() {
  const badge = $('mailQuotaBadge');
  if (!badge) return;
  const info = LAST_APPS_SCRIPT_CHECK;
  if (info.version !== null && info.version < 4.6) {
    badge.textContent = 'Actualiza Apps Script a v5.0 para activar envíos automáticos';
    badge.style.color = 'var(--warn-tx)';
  } else if (typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0) {
    badge.textContent = `${info.remainingEmailQuota} correos disponibles hoy`;
    badge.style.color = info.remainingEmailQuota > 5 ? 'var(--ok-tx)' : 'var(--warn-tx)';
  } else if (info.version >= 4.6 && info.remainingEmailQuota === -1) {
    badge.textContent = 'Falta ejecutar «autorizarPermisos» (▶) una vez en Apps Script';
    badge.style.color = 'var(--warn-tx)';
  } else if (info.version >= 4.6) {
    badge.textContent = `Apps Script v${Number(info.version).toFixed(1)} listo`;
    badge.style.color = 'var(--ok-tx)';
  }
}

async function checkAppsScriptVersion(force = false) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url) return { ok: false, version: 0, configured: false };
  if (!force && LAST_APPS_SCRIPT_CHECK.url === url && Date.now() - LAST_APPS_SCRIPT_CHECK.checkedAt < 300000) {
    updateMailQuotaBadge();
    return {
      ok: true,
      version: LAST_APPS_SCRIPT_CHECK.version,
      configured: true,
      mainSheet: LAST_APPS_SCRIPT_CHECK.mainSheet,
      archiveSheet: LAST_APPS_SCRIPT_CHECK.archiveSheet,
      promoSheets: LAST_APPS_SCRIPT_CHECK.promoSheets || [],
      emailEnabled: Boolean(LAST_APPS_SCRIPT_CHECK.emailEnabled),
      remainingEmailQuota: LAST_APPS_SCRIPT_CHECK.remainingEmailQuota,
      mailProvider: LAST_APPS_SCRIPT_CHECK.mailProvider || 'gmail'
    };
  }
  try {
    const res = await fetch(url, { method: 'GET', cache: 'no-store' });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!data || typeof data !== 'object') {
      return { ok: false, version: null, configured: true, invalidResponse: true };
    }
    const ver = Number(data.version || (data.ok ? 1 : 0));
    const pSheets = Array.isArray(data.promoSheets) ? data.promoSheets : (data.mainSheet ? [data.mainSheet] : []);
    const remQuota = typeof data.remainingEmailQuota === 'number' ? data.remainingEmailQuota : null;
    LAST_APPS_SCRIPT_CHECK = {
      url,
      version: ver,
      checkedAt: Date.now(),
      mainSheet: data.mainSheet || pSheets[0] || '',
      archiveSheet: data.archiveSheet || '',
      promoSheets: pSheets,
      emailEnabled: Boolean(data.emailEnabled || ver >= 4.6),
      remainingEmailQuota: remQuota,
      mailProvider: data.mailProvider === 'brevo' ? 'brevo' : 'gmail'
    };
    updateMailQuotaBadge();
    return {
      ok: Boolean(data.ok),
      version: ver,
      configured: true,
      status: data.status || '',
      mainSheet: data.mainSheet || pSheets[0] || '',
      archiveSheet: data.archiveSheet || '',
      promoSheets: pSheets,
      emailEnabled: Boolean(data.emailEnabled || ver >= 4.6),
      remainingEmailQuota: remQuota,
      mailProvider: data.mailProvider === 'brevo' ? 'brevo' : 'gmail'
    };
  } catch {
    return { ok: false, version: null, configured: true };
  }
}

async function renderScriptVersionBanner(hostId) {
  const host = $(hostId);
  if (!host) return;
  const info = await checkAppsScriptVersion();
  const currentHost = $(hostId);
  if (!currentHost || !info.configured) return;

  if (info.version !== null && info.version < 4.6) {
    const curUrl = getCfg().appsScriptUrl || '';
    const isEmailUpgradeOnly = info.version >= 4.5;
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:14px 16px;background:var(--warn-bg);border-color:rgba(245,158,11,.5)">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:260px">
            <b style="color:var(--warn-tx);font-size:.92rem">${isEmailUpgradeOnly
              ? `Actualización disponible de Google Apps Script (v${esc(info.version)} → nueva v5.0 · Endurecido + Emails + Consultas + Visitas)`
              : `Actualización recomendada de Google Apps Script (versión activa: v${esc(info.version)} → nueva v5.0)`}</b>
            <div style="font-size:.82rem;color:var(--tx);margin-top:5px;line-height:1.5">
              ${isEmailUpgradeOnly
                ? 'La versión <b>v5.0</b> refuerza la seguridad anti-abuso (cuotas por correo, Custom Claims y protección contra sobrescritura) y mantiene el <b>envío automático de correos HTML</b> y la pestaña <b>Suscriptores</b>:'
                : 'Actualiza a <b>v5.0</b> para activar <b>autenticación segura de administrador (Firebase Token + Custom Claims)</b>, <b>cuotas anti-abuso</b>, <b>emails automáticos</b>, pestaña <b>Suscriptores</b> y colores de Estado:'}
              <ol style="margin:6px 0 0 18px;padding:0">
                <li>Pulsa <b>Copiar Apps Script v5.0</b> y pégalo entero en <b>Extensiones → Apps Script</b> (sustituyendo el código anterior) y guarda.</li>
                <li>En la barra superior del editor elige <code>autorizarPermisos</code> y pulsa <b>▶ Ejecutar</b> una sola vez (acepta los permisos de verificación y correo).</li>
                <li>Pulsa <b>Implementar → Administrar implementaciones → Editar (lápiz) → Versión: Nueva versión → Implementar</b>.</li>
              </ol>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
              <button type="button" class="btn sm" id="${esc(hostId)}CopyBtn">${ICO('file')} Copiar Apps Script v5.0</button>
              <button type="button" class="btn g sm" id="${esc(hostId)}RecheckBtn">Comprobar ahora</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">
              <input type="url" id="${esc(hostId)}UrlInput" value="${esc(curUrl)}" placeholder="https://script.google.com/macros/s/.../exec" style="flex:1;min-width:220px;margin:0;padding:7px 10px;font-size:.8rem">
              <button type="button" class="btn g sm" id="${esc(hostId)}SaveUrlBtn">Guardar URL</button>
            </div>
          </div>
        </div>
      </div>`;
    const copyBtn = $(`${hostId}CopyBtn`);
    const recheckBtn = $(`${hostId}RecheckBtn`);
    const saveUrlBtn = $(`${hostId}SaveUrlBtn`);
    const urlInput = $(`${hostId}UrlInput`);
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const tpl = await loadAppsScriptTemplate();
        if (!tpl) { notify('No se pudo cargar la plantilla de Apps Script'); return; }
        copyTextToClipboard(
          tpl,
          'Apps Script v5.0 copiado: pégalo en Apps Script, ejecuta «autorizarPermisos» (▶) y publica «Nueva versión»',
          'No se pudo copiar automáticamente'
        );
      };
    }
    if (recheckBtn) {
      recheckBtn.onclick = async () => {
        recheckBtn.disabled = true;
        recheckBtn.textContent = 'Comprobando…';
        const next = await checkAppsScriptVersion(true);
        if (next.version >= 4.6) {
          renderScriptVersionBanner(hostId);
          notify(`Apps Script v${next.version} seguro + emails automáticos conectados`);
        } else {
          recheckBtn.disabled = false;
          recheckBtn.textContent = 'Comprobar ahora';
          notify(next.invalidResponse
            ? 'La URL no devolvió JSON válido. Revisa que el acceso esté en «Cualquier usuario».'
            : `Sigue respondiendo v${next.version || 1}. En Apps Script recuerda elegir «Nueva versión» o pegar la nueva URL /exec.`);
        }
      };
    }
    if (saveUrlBtn && urlInput) {
      saveUrlBtn.onclick = async () => {
        const nextUrl = urlInput.value.trim();
        if (!isSafeHttpUrl(nextUrl, ['script.google.com'])) {
          notify('Pega una URL válida de Google Apps Script (https://script.google.com/macros/s/.../exec)');
          return;
        }
        saveUrlBtn.disabled = true;
        saveUrlBtn.textContent = 'Guardando…';
        LAST_APPS_SCRIPT_CHECK = { url: '', version: null, checkedAt: 0, mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };
        const savedOk = await cloudSaveConfig({ ...getCfg(), appsScriptUrl: nextUrl });
        if (!savedOk) {
          saveUrlBtn.disabled = false;
          saveUrlBtn.textContent = 'Guardar URL';
          return;
        }
        const next = await checkAppsScriptVersion(true);
        if (next.version >= 4.6) {
          renderScriptVersionBanner(hostId);
          notify(`URL guardada y verificada: Apps Script v${next.version} con emails automáticos activo`);
        } else {
          saveUrlBtn.disabled = false;
          saveUrlBtn.textContent = 'Guardar URL';
          notify(next.invalidResponse
            ? 'URL guardada, pero Apps Script devolvió error/login. Configura Acceso: «Cualquier usuario».'
            : `URL guardada, pero responde v${next.version || 1}. Publica una «Nueva versión» con el código v5.0.`);
        }
      };
    }
  } else if (info.version >= 4.6 && info.remainingEmailQuota === -1) {
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:12px 15px;background:var(--warn-bg);border-color:rgba(245,158,11,.5);color:var(--tx);font-size:.83rem">
        <b style="color:var(--warn-tx)">Apps Script v${esc(info.version)} conectado, pero faltan permisos de Google (Verificación + Correo).</b><br>
        Abre <b>Extensiones → Apps Script</b>, selecciona <code>autorizarPermisos</code> en la barra superior y pulsa <b>▶ Ejecutar</b> una sola vez para conceder permisos.
      </div>`;
  } else if (info.version >= 4.6 && hostId === 'cfgScriptBanner') {
    const pList = (info.promoSheets || []).length ? info.promoSheets.join(', ') : (info.mainSheet || 'Por promoción');
    const qInfo = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
      ? ` · Emails automáticos: <b>${info.remainingEmailQuota} disp. hoy</b>`
      : ' · Emails automáticos activos';
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:11px 14px;background:var(--ok-bg);border-color:rgba(16,185,129,.35);color:var(--ok-tx);font-size:.84rem">
        <b>Apps Script v${esc(info.version)} conectado y protegido</b> · Hojas: <b>${esc(pList)}</b> · Archivo: <b>${esc(info.archiveSheet || 'Archivo')}</b>${qInfo}
      </div>`;
  } else if (info.invalidResponse) {
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:12px 15px;background:var(--bad-bg);border-color:rgba(239,68,68,.35);color:var(--bad-tx);font-size:.83rem">
        <b>La URL de Google Apps Script no devolvió JSON.</b> Verifica en Google Apps Script que la implementación esté publicada como <b>Aplicación web</b> con acceso para <b>Cualquier usuario</b>.
      </div>`;
  } else {
    currentHost.innerHTML = '';
  }
}

async function postToAppsScript(url, body, _forceRefresh = false) {
  const payload = { ...(body || {}) };
  if (fbAuth.currentUser && typeof fbAuth.currentUser.getIdToken === 'function') {
    try { payload.idToken = await fbAuth.currentUser.getIdToken(_forceRefresh); } catch (_) {}
  }
  const serialized = JSON.stringify(payload);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: serialized
    });
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      if (data && typeof data.version === 'number') {
        LAST_APPS_SCRIPT_CHECK = {
          url,
          version: data.version,
          checkedAt: Date.now(),
          mainSheet: data.mainSheet || LAST_APPS_SCRIPT_CHECK.mainSheet || '',
          archiveSheet: data.archiveSheet || LAST_APPS_SCRIPT_CHECK.archiveSheet || '',
          promoSheets: Array.isArray(data.promoSheets) ? data.promoSheets : (LAST_APPS_SCRIPT_CHECK.promoSheets || []),
          emailEnabled: Boolean(data.emailEnabled || data.version >= 4.6 || LAST_APPS_SCRIPT_CHECK.emailEnabled),
          remainingEmailQuota: typeof data.remainingQuota === 'number'
            ? data.remainingQuota
            : (typeof data.remainingEmailQuota === 'number' ? data.remainingEmailQuota : LAST_APPS_SCRIPT_CHECK.remainingEmailQuota)
        };
        updateMailQuotaBadge();
      } else if (data && data.ok) {
        LAST_APPS_SCRIPT_CHECK = { url, version: 1, checkedAt: Date.now(), mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };
      }
      if (data && data.error === 'admin_auth_required' && !_forceRefresh && fbAuth.currentUser && (data.reason === 'lookup_400' || !data.reason)) {
        return postToAppsScript(url, body, true);
      }
      if (data && data.error === 'script_permission_required') {
        notify('Falta autorizar permisos en Google Apps Script: abre Extensiones → Apps Script, elige «autorizarPermisos» y pulsa ▶ Ejecutar una sola vez.');
      } else if (data && data.error === 'admin_auth_required') {
        const hint = data.reason === 'not_admin'
          ? 'Tu correo no figura como administrador en Firestore (/admins).'
          : data.reason === 'email_not_verified'
          ? 'Verifica primero tu correo electrónico.'
          : data.reason === 'lookup_403'
          ? 'La API Key de Firebase bloqueó la verificación desde Apps Script.'
          : 'Si ya eres admin, abre Apps Script y pulsa ▶ Ejecutar en «autorizarPermisos» una vez.';
        notify(`Google Sheets rechazó la operación: ${hint}`);
      }
      return { ok: res.ok && data.ok !== false, data, error: data?.error || '', opaque: false };
    } catch {
      return { ok: false, data: null, opaque: false, invalidResponse: true, error: 'Respuesta no JSON de Apps Script' };
    }
  } catch (corsOrNetErr) {
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: serialized
      });
      return { ok: true, data: null, opaque: true };
    } catch (err) {
      console.warn('Google Sheets sync error:', err || corsOrNetErr);
      return { ok: false, error: err || corsOrNetErr };
    }
  }
}

async function syncToGoogleSheets(mode, payloadOrAll, options = {}) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url) return { ok: false, skipped: true };

  const isOutdatedV4 = res => {
    if (!res.opaque && res.data && Number(res.data.version || 0) < 4.2) return true;
    if (res.opaque && LAST_APPS_SCRIPT_CHECK.url === url && LAST_APPS_SCRIPT_CHECK.version !== null && LAST_APPS_SCRIPT_CHECK.version < 4.2) return true;
    return false;
  };

  if (mode === 'upsert') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const body = {
      action: 'upsert',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: sheetNames[0],
      sheetNames,
      id: sol.id,
      row: solToSheetRow(sol)
    };
    if (options.changedCols && Object.keys(options.changedCols).length) {
      body.changedCols = options.changedCols;
    }
    const res = await postToAppsScript(url, body);
    if (res.ok) {
      markSolsSynced([sol]);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'upsert_batch') {
    const list = (payloadOrAll || []).filter(s => s && s.id && !s.archived);
    if (!list.length) return { ok: true, skipped: true, count: 0 };
    if (list.length === 1) {
      return syncToGoogleSheets('upsert', list[0], options);
    }
    let syncedCount = 0;
    for (let i = 0; i < list.length; i += SHEET_BATCH_SIZE) {
      const chunk = list.slice(i, i + SHEET_BATCH_SIZE);
      const res = await postToAppsScript(url, {
        action: 'upsert_batch',
        headers: SHEET_HEADERS,
        archiveSheet: ARCHIVE_SHEET_NAME,
        items: chunk.map(s => {
          const sNames = getSolSheetNames(s);
          return { id: s.id, sheetName: sNames[0], sheetNames: sNames, row: solToSheetRow(s) };
        })
      });
      if (!res.ok) return { ok: false, count: syncedCount, error: res.error };
      markSolsSynced(chunk);
      syncedCount += chunk.length;
    }
    updateSheetSyncBadge();
    return { ok: true, count: syncedCount };
  }

  if (mode === 'delete') {
    const id = typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.id;
    if (!id) return { ok: false, skipped: true };
    const res = await postToAppsScript(url, {
      action: 'delete',
      id,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: options.sheetName || ''
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok && !options.sheetName) {
      unmarkSolSynced(id);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'archive') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const res = await postToAppsScript(url, {
      action: 'archive',
      id: sol.id,
      promoName: getSolPromoLabel(sol),
      sheetNames,
      archiveSheet: ARCHIVE_SHEET_NAME,
      archiveHeaders: ARCHIVE_HEADERS,
      archiveRow: solToArchiveRow(sol)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      unmarkSolSynced(sol.id);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'restore') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const res = await postToAppsScript(url, {
      action: 'restore',
      id: sol.id,
      sheetName: sheetNames[0],
      sheetNames,
      headers: SHEET_HEADERS,
      row: solToSheetRow(sol),
      archiveSheet: ARCHIVE_SHEET_NAME
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      markSolsSynced([sol]);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'sync_archive') {
    const list = (payloadOrAll || []).filter(s => s && s.id && s.archived && !s.deleted && !s.clientHistoryOnly);
    const res = await postToAppsScript(url, {
      action: 'sync_archive',
      archiveSheet: ARCHIVE_SHEET_NAME,
      archiveHeaders: ARCHIVE_HEADERS,
      rows: list.map(solToArchiveRow)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    return { ...res, count: list.length };
  }

  if (mode === 'sync_all') {
    const list = (payloadOrAll || []).filter(s => s && s.id && !s.archived);
    const bySheet = new Map();
    if (typeof PROMOS !== 'undefined' && Array.isArray(PROMOS)) {
      PROMOS.forEach(p => {
        if (p?.name) bySheet.set(sanitizeSheetName(p.name), []);
      });
    }
    list.forEach(s => {
      const sNames = getSolSheetNames(s);
      const row = solToSheetRow(s);
      sNames.forEach(sn => {
        if (!bySheet.has(sn)) bySheet.set(sn, []);
        bySheet.get(sn).push(row);
      });
    });
    const sheetsPayload = Array.from(bySheet.entries()).map(([name, rows]) => ({ name, rows }));
    const res = await postToAppsScript(url, {
      action: 'sync_all',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheets: sheetsPayload,
      rows: list.map(solToSheetRow)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      markSolsSynced(list);
      updateSheetSyncBadge();
    }
    return { ...res, count: list.length, sheetsCount: sheetsPayload.length };
  }

  if (mode === 'ensure_promo_sheet') {
    const promoName = sanitizeSheetName(typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.name);
    if (!promoName) return { ok: false, skipped: true };
    const oldSheetName = options.oldName ? sanitizeSheetName(options.oldName) : '';
    const body = {
      action: 'ensure_promo_sheet',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: promoName,
      sheetNames: [promoName]
    };
    if (oldSheetName && oldSheetName.toLowerCase() !== promoName.toLowerCase()) {
      body.oldSheetName = oldSheetName;
    }
    const res = await postToAppsScript(url, body);
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) LAST_APPS_SCRIPT_CHECK.checkedAt = 0;
    return { ...res, sheetName: promoName };
  }

  if (mode === 'delete_promo_sheet') {
    const promoName = sanitizeSheetName(typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.name);
    if (!promoName || promoName.toLowerCase() === ARCHIVE_SHEET_NAME.toLowerCase()) {
      return { ok: false, skipped: true };
    }
    const verInfo = await checkAppsScriptVersion(true);
    if (verInfo.version !== null && verInfo.version < 4.4) {
      return { ok: false, outdatedScript: true, version: verInfo.version, sheetName: promoName };
    }
    const res = await postToAppsScript(url, {
      action: 'delete_promo_sheet',
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: promoName
    });
    const respVer = Number(res.data?.version || verInfo.version || 0);
    if (isOutdatedV4(res) || (res.ok && res.data && res.data.action !== 'delete_promo_sheet') || (respVer > 0 && respVer < 4.4)) {
      return { ok: false, outdatedScript: true, version: respVer || 1, sheetName: promoName };
    }
    if (res.ok) LAST_APPS_SCRIPT_CHECK.checkedAt = 0;
    return { ...res, sheetName: promoName };
  }

  return { ok: false, skipped: true };
}

function queueSheetUpsert(sol, changedCols = null) {
  if (!sol || !sol.id || sol.archived || !getCfg().appsScriptUrl) return;
  const prev = SHEET_PENDING_QUEUE.get(sol.id);
  const mergedCols = prev && prev.changedCols && changedCols
    ? { ...prev.changedCols, ...changedCols }
    : (prev ? null : changedCols);
  SHEET_PENDING_QUEUE.set(sol.id, { sol, changedCols: mergedCols });
  updateSheetSyncBadge();
  clearTimeout(sheetFlushTimer);
  sheetFlushTimer = setTimeout(flushSheetQueue, 650);
}

let SHEET_BG_CHAIN = Promise.resolve();
let BG_OPS_INFLIGHT = 0;

window.addEventListener('beforeunload', e => {
  if (BG_OPS_INFLIGHT > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function trackBgOp(promise) {
  BG_OPS_INFLIGHT++;
  return Promise.resolve(promise).finally(() => {
    BG_OPS_INFLIGHT = Math.max(0, BG_OPS_INFLIGHT - 1);
  });
}

function enqueueSheetOp(mode, payload, options = {}, onResult = null) {
  if (!getCfg().appsScriptUrl) return Promise.resolve({ ok: true, skipped: true });
  const job = SHEET_BG_CHAIN.then(async () => {
    const res = await syncToGoogleSheets(mode, payload, options);
    if (typeof onResult === 'function') onResult(res);
    return res;
  }).catch(err => {
    console.warn('Background Sheets sync error:', err);
    const fail = { ok: false, error: err?.message || String(err) };
    if (typeof onResult === 'function') onResult(fail);
    return fail;
  });
  SHEET_BG_CHAIN = job.then(() => undefined, () => undefined);
  return trackBgOp(job);
}

async function flushSheetQueue() {
  if (!SHEET_PENDING_QUEUE.size) return;
  const entries = Array.from(SHEET_PENDING_QUEUE.values()).filter(e => e.sol && !e.sol.archived);
  SHEET_PENDING_QUEUE.clear();
  if (!entries.length) return;
  if (entries.length === 1) {
    enqueueSheetOp('upsert', entries[0].sol, { changedCols: entries[0].changedCols });
  } else {
    enqueueSheetOp('upsert_batch', entries.map(e => e.sol));
  }
}

const AUTO_EMAIL_PREF_KEY = 'inv-auto-email-v1';

function getAutoEmailEnabled() {
  try {
    return localStorage.getItem(AUTO_EMAIL_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

function setAutoEmailEnabled(enabled) {
  safeSetItem(localStorage, AUTO_EMAIL_PREF_KEY, enabled ? '1' : '0');
}

async function sendStatusChangeEmail(sol, { ref = '', status = '', prop = null, notifyResult = true } = {}) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url || !isVerifiedAdmin() || !sol || !sol.email) {
    return { ok: false, skipped: true };
  }
  const cleanEmail = String(sol.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return { ok: false, skipped: true, error: 'invalid_email' };
  }
  // «Visita realizada» es un aviso (no un estado de la candidatura): se envía tal cual
  const st = status === 'Visita realizada' ? 'Visita realizada' : normSolStatus(status || getSolOverallStatus(sol));
  const isVisitMail = isVisitStatus(st) || st === 'Visita realizada';
  if (isVisitMail) {
    // Apps Script < 5.0 no conoce estos avisos y enviaría un correo «En revisión» por error
    const info = await checkAppsScriptVersion();
    if (!(Number(info.version) >= 5)) {
      if (notifyResult) notify('Estado actualizado. Para enviar los correos de visitas, actualiza Google Apps Script a v5.0 (Configuración → Copiar Apps Script).');
      return { ok: false, skipped: true, needsV50: true };
    }
  }
  const unitRef = String(ref || (Array.isArray(sol.selecciones) ? sol.selecciones.map(x => x.ref).join(', ') : '')).trim();
  const unitInfo = prop
    ? [unitRoomsShort(prop), floorFullLabel(prop.pl), `${eur(prop.r)}/mes`].filter(Boolean).join(' · ')
    : '';
  const promoName = (prop ? getPromoById(prop.promoId || 'cadmia')?.name : '') || getSolPromoLabel(sol);
  const rentgerUrl = (prop?.rentgerUrl && isSafeHttpUrl(prop.rentgerUrl)) ? prop.rentgerUrl : '';
  const rawBase = String(getCfg().baseUrl || (location.origin + location.pathname)).trim().replace(/\/+$/, '');
  const portalUrl = isSafeHttpUrl(rawBase) ? `${rawBase}/#${isVisitMail ? 'area-clientes/visitas' : 'mi-solicitud'}` : '';
  const rawReplyTo = String(SITE_CONTENT?.officeEmail || '').trim();
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawReplyTo) ? rawReplyTo : '';
  // Visitas: próximos días con huecos libres (invitación) o día y hora reservados (confirmación)
  let visitDays = [];
  let visitSlot = '';
  let visitAddress = '';
  if (isVisitMail) {
    const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
    visitAddress = String((prop && isStandaloneUnit(prop) ? prop.ubicacion : promo?.location) || '').slice(0, 140);
    const inv = getClientInviteFor(sol.id, String(ref || '').split(',')[0].trim());
    if (st === SOL_STATES.VISIT_TO_SCHEDULE && inv) {
      const byDay = groupSlotsByDate(availableSlotsForInvite(VISIT_SLOTS, inv));
      visitDays = [...byDay.entries()].slice(0, 8).map(([date, list]) => `${formatVisitDate(date)}: ${list.slice(0, 8).map(x => x.time).join(', ')}${list.length > 8 ? '…' : ''}`);
    }
    if (inv?.slotLabel) visitSlot = String(inv.slotLabel).slice(0, 120);
  }

  const res = await trackBgOp(postToAppsScript(url, {
    action: 'send_status_email',
    to: cleanEmail,
    candidateName: String(sol.nombre || 'Solicitante').trim().slice(0, 120),
    solId: String(sol.id || '').trim().slice(0, 40),
    status: st,
    unitRef: unitRef.slice(0, 120),
    unitInfo: unitInfo.slice(0, 140),
    promoName: String(promoName || 'Deltacor Properties').trim().slice(0, 120),
    rentgerUrl,
    portalUrl,
    replyTo,
    visitDays,
    visitSlot,
    visitAddress
  }));

  if (res.ok && (res.data?.sent || res.opaque)) {
    if (notifyResult) {
      const stLbl = st === 'Visita realizada' ? st : solStatusLabel(st);
      notify(res.opaque
        ? `Aviso de estado («${stLbl}») enviado a ${cleanEmail}`
        : `Correo de aviso («${stLbl}») enviado automáticamente a ${cleanEmail}`);
    }
    return { ok: true, sent: true, opaque: Boolean(res.opaque), remainingQuota: res.data?.remainingQuota };
  }

  const errCode = String(res.error || res.data?.error || '');
  const needsV46 = errCode.startsWith('unknown_action') || (res.data && Number(res.data.version || 0) < 4.6);
  if (notifyResult) {
    if (needsV46) {
      notify('Estado actualizado. Para enviar correos automáticos, actualiza Apps Script a v5.0 («Nueva versión»).');
    } else if (errCode === 'mail_permission_required') {
      notify('Estado actualizado, pero falta autorizar el permiso de correo en Google Apps Script (v5.0).');
    } else if (errCode === 'mail_quota_exceeded') {
      notify('Estado actualizado, pero se alcanzó el límite diario de correos de Gmail hoy.');
    } else if (errCode !== 'admin_auth_required' && errCode !== 'script_permission_required') {
      notify(`Estado actualizado, pero no se pudo enviar el correo automático (${errCode || 'revisa Apps Script v5.0'}).`);
    }
  }
  return { ok: false, needsV46, error: errCode };
}

let _cachedAppsScriptTemplate = '';
async function loadAppsScriptTemplate() {
  if (_cachedAppsScriptTemplate) return _cachedAppsScriptTemplate;
  try {
    const mod = await import('../../src/apps-script-template.js');
    _cachedAppsScriptTemplate = String(mod.APPS_SCRIPT_TEMPLATE || '');
    return _cachedAppsScriptTemplate;
  } catch (err) {
    console.warn('No se pudo cargar src/apps-script-template.js:', err);
    return '';
  }
}
const GOOGLE_ICON = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const safeGetJson = (storage, key, fallback) => {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
};
const safeSetItem = (storage, key, value) => {
  try { storage.setItem(key, value); } catch {}
};

/* isSafeHttpUrl, isSafeMapUrl, isValidPhone y esc importadas desde src/security.js */

const safeDecodeParam = val => {
  try { return decodeURIComponent(String(val || '')); } catch { return String(val || ''); }
};

const generateSolId = () => {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const arr = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(arr);
  else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  const rand = Array.from(arr, b => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(0, 4);
  return `SOL-${ts}${rand}`;
};

const RATE_LIMIT_MAP = new Map();
const checkRateLimit = (key, cooldownMs = 15000) => {
  const now = Date.now();
  const prev = RATE_LIMIT_MAP.get(key) || 0;
  if (now - prev < cooldownMs) {
    const waitSec = Math.max(1, Math.ceil((cooldownMs - (now - prev)) / 1000));
    return { ok: false, allowed: false, waitSec };
  }
  RATE_LIMIT_MAP.set(key, now);
  return { ok: true, allowed: true, waitSec: 0 };
};

// Tras migrar a OVH, un dominio de GitHub Pages guardado en #admin/config dejaría los QR y los
// enlaces de los correos apuntando a la web antigua: si la web ya se sirve por HTTPS desde otro
// dominio, se usa automáticamente el dominio actual. En GitHub Pages y en local no cambia nada.
function isStaleHostingBase(savedBase) {
  try {
    const saved = new URL(savedBase);
    const isOldHost = /(^|\.)(github\.io|pages\.dev)$/i.test(saved.hostname);
    return isOldHost && location.protocol === 'https:' && saved.hostname.toLowerCase() !== location.hostname.toLowerCase();
  } catch (_) {
    return false;
  }
}

function normalizeBaseUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (!u.pathname || u.pathname === '/') return `${u.origin}/`;
    return s;
  } catch (_) {
    return s;
  }
}

const getCfg = () => {
  const saved = safeGetJson(localStorage, 'inv-cfg', {});
  const liveBase = normalizeBaseUrl(location.href.split('#')[0].split('?')[0]);
  const savedBase = normalizeBaseUrl(saved.baseUrl);
  const baseUrl = (!savedBase || /\/ivencor\b/i.test(savedBase) || !isSafeHttpUrl(savedBase) || isStaleHostingBase(savedBase)) ? liveBase : savedBase;
  const googleSheetUrl = isSafeHttpUrl(saved.googleSheetUrl, ['docs.google.com']) ? saved.googleSheetUrl : DEFAULT_CFG.googleSheetUrl;
  const appsScriptUrl = isSafeHttpUrl(saved.appsScriptUrl, ['script.google.com']) ? saved.appsScriptUrl : DEFAULT_CFG.appsScriptUrl;
  return {
    ...DEFAULT_CFG,
    baseUrl,
    googleSheetUrl,
    appsScriptUrl,
    web3formsKey: resolveWeb3FormsKey(saved.web3formsKey)
  };
};
async function sendWeb3Forms(fields) {
  const key = resolveWeb3FormsKey(getCfg().web3formsKey);
  if (!key) return { ok: false, skipped: true, message: 'Falta Access Key de Web3Forms' };
  try {
    const formData = new FormData();
    formData.append('access_key', key);
    formData.append('from_name', 'Web Deltacor Properties');
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') formData.append(k, String(v));
    });
    const res = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: formData
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok && data.success === true;
    if (!ok) console.warn('Web3Forms respuesta:', res.status, data);
    return { ok, data, message: data.message || '' };
  } catch (err) {
    console.warn('Web3Forms error de red:', err);
    return { ok: false, error: err, message: err?.message || 'Error de conexión' };
  }
}
// Formularios de contacto (consulta rápida, chat, lista de espera y aviso de candidatura).
// Apps Script v4.9 los guarda en la pestaña «Consultas» y avisa por correo sin servicios de terceros.
// Si el script desplegado aún es una versión anterior o no responde, se usa Web3Forms como respaldo,
// así que ningún mensaje se pierde mientras se actualiza el script.
async function sendContactMessage(contact, web3Fields) {
  const url = getCfg().appsScriptUrl;
  if (url) {
    try {
      const res = await postToAppsScript(url, { action: 'contact_message', ...contact });
      if (res && res.ok === true && !res.opaque && res.data && res.data.action === 'contact_message') {
        return { ok: true, via: 'apps-script', data: res.data, message: '' };
      }
    } catch (_) {}
  }
  const fallback = await sendWeb3Forms(web3Fields);
  return { ...fallback, via: 'web3forms' };
}

const saveCfg = (c) => {
  const clean = {
    baseUrl: isSafeHttpUrl(c?.baseUrl) ? normalizeBaseUrl(c.baseUrl) : normalizeBaseUrl(DEFAULT_CFG.baseUrl),
    googleSheetUrl: isSafeHttpUrl(c?.googleSheetUrl, ['docs.google.com']) ? String(c.googleSheetUrl).trim() : '',
    appsScriptUrl: isSafeHttpUrl(c?.appsScriptUrl, ['script.google.com']) ? String(c.appsScriptUrl).trim() : '',
    web3formsKey: resolveWeb3FormsKey(c?.web3formsKey)
  };
  safeSetItem(localStorage, 'inv-cfg', JSON.stringify(clean));
};

/* Helpers */
const $ = id => document.getElementById(id);
// Números con punto de miles SIEMPRE: en 'es-ES' los navegadores no agrupan los de 4 cifras («3125»).
// 'de-DE' usa las mismas convenciones (punto de miles, coma decimal) y agrupa todos: «3.125».
const fmtNum = (n, opts = {}) => Number(n || 0).toLocaleString('de-DE', opts);
const eur = n => fmtNum(n) + ' €';
// Solvencia (src/config.js): la renta no puede superar el SOLVENCY_MAX_RENT_PCT (40 %) de los ingresos netos
const solvencyPct = (rent, income) => (Number(income) > 0 ? Math.round((Number(rent) / Number(income)) * 1000) / 10 : 0);
const fmtPct = p => `${Number(p || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`;
function solvencyVerdict(rent, income) {
  const pct = solvencyPct(rent, income);
  if (meetsSolvency(income, rent)) {
    return { ok: true, cls: 'ok', pct, text: `Cumples la solvencia: la renta es el ${fmtPct(pct)} de tus ingresos (máximo ${SOLVENCY_MAX_RENT_PCT}%).` };
  }
  return {
    ok: false,
    cls: 'bad',
    pct,
    text: `La renta supone el ${fmtPct(pct)} de tus ingresos y supera el máximo del ${SOLVENCY_MAX_RENT_PCT}%. Necesitas ingresos conjuntos de al menos ${eur(minIncomeForRent(rent))}/mes (sumando un cotitular) o aportar aval.`
  };
}
const notify = m => { const t = $('toast'); if (!t) return; t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3200); };
const safeShowModal = (dlg = $('dlg')) => {
  if (!dlg) return;
  if (!dlg.open) {
    try { dlg.showModal(); } catch (_) {}
  }
};
const copyTextToClipboard = async (text, okMsg = 'Copiado al portapapeles', failMsg = 'No se pudo copiar automáticamente') => {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(str);
      if (okMsg) notify(okMsg);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand?.('copy');
    ta.remove();
    if (ok) {
      if (okMsg) notify(okMsg);
      return true;
    }
  } catch (_) {}
  if (failMsg) notify(failMsg);
  return false;
};

/* Emblema Vectorial Deltacor Properties (para iconos compactos y respaldo ligero) */
const LOGO = () => `<svg viewBox="0 0 120 74" role="img" aria-label="Deltacor Properties"><path d="M8 60h17l19-24 19 24h26v-5H66L44 27 22 55H8z" fill="#3f4f5c"/><path d="M51 35l19-24 27 35h15v5H92L70 22 57 38z" fill="#84bd38"/><rect x="38" y="45" width="12" height="10" rx="5" fill="#c3cad0"/><rect x="64" y="34" width="13" height="14" rx="6" fill="#c3cad0"/><path d="M20 54l3-15 3 15zM28 54l4-22 4 22zM98 54l5-25 5 25z" fill="#84bd38"/></svg>`;

/* Respaldo de logotipo vectorial sin atributo inline onerror + cierre delegado de modales */
(() => {
  const logoImg = $('brandLogoImg');
  const logoWrap = $('lgS');
  const applyFallback = () => {
    if (logoWrap && !logoWrap.dataset.svgFallback) {
      logoWrap.dataset.svgFallback = '1';
      logoWrap.innerHTML = LOGO();
    }
  };
  if (logoImg) {
    logoImg.addEventListener('error', applyFallback, { once: true });
    if (logoImg.complete && logoImg.naturalWidth === 0) applyFallback();
  }
  const dlgEl = $('dlg');
  if (dlgEl) {
    let dlgMouseDownOnBackdrop = false;
    dlgEl.addEventListener('mousedown', e => { dlgMouseDownOnBackdrop = (e.target === dlgEl); });
    dlgEl.addEventListener('click', e => {
      if (e.target.closest('[data-close-dlg]')) dlgEl.close();
      else if (e.target === dlgEl && dlgMouseDownOnBackdrop && !dlgEl.querySelector('#promoEditorForm, #unitEditorForm')) {
        dlgEl.close();
      }
      dlgMouseDownOnBackdrop = false;
    });
    dlgEl.addEventListener('close', () => {
      dlgEl.classList.remove('wide');
      dlgEl.oncancel = null;
    });
  }
})();
const ICONS = {
  building: '<path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
  thermo: '<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  ruler: '<path d="M21.3 8.7 8.7 21.3c-1 1-2.5 1-3.4 0l-2.6-2.6c-1-1-1-2.5 0-3.4L15.3 2.7c1-1 2.5-1 3.4 0l2.6 2.6c1 1 1 2.5 0 3.4zM7.5 10.5l2 2M10.5 7.5l2 2M13.5 4.5l2 2"/>',
  bath: '<path d="M4 12h16v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4zM6 12V5a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  car: '<path d="M5 17h14v-5l-2-5H7L5 12v5z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18V3z"/>',
  chevron: '<polyline points="6 9 12 15 18 9"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="1"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  whatsapp: '<path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.34.14 11.91c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.86 11.86 0 0 0 5.73 1.46h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.18-1.24-6.17-3.47-8.4zm-8.46 18.3h-.01a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.75.98 1-3.66-.24-.38a9.85 9.85 0 0 1-1.51-5.24c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.13 1.03 6.99 2.9a9.84 9.84 0 0 1 2.9 7c0 5.45-4.44 9.88-9.88 9.88zm5.42-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z" fill="currentColor" stroke="none"/>',
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  cube: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/>'
};
const ICO = (name, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* Galería de imágenes arquitectónicas optimizadas en WebP (carga diferida, sustituibles desde el panel) */
const DEMO_PHOTOS = [
  {"file": "fachada_residencial_cadmia.webp", "caption": "Fachada Residencial Cadmia · Móstoles", "src": "./assets/demo/fachada_residencial_cadmia.webp"},
  {"file": "salon_mirador_sur.webp", "caption": "Salón-Comedor Mirador con salida a terraza", "src": "./assets/demo/salon_mirador_sur.webp"},
  {"file": "cocina_roble_norte.webp", "caption": "Cocina Equipada Roble Norte y encimera de cuarzo", "src": "./assets/demo/cocina_roble_norte.webp"},
  {"file": "suite_principal_obra_nueva.webp", "caption": "Dormitorio Principal Suite con armario empotrado", "src": "./assets/demo/suite_principal_obra_nueva.webp"},
  {"file": "terraza_panoramica_mostoles.webp", "caption": "Terraza Privada Exterior con barandilla acristalada", "src": "./assets/demo/terraza_panoramica_mostoles.webp"},
  {"file": "bano_porcelanico_gres.webp", "caption": "Baño Completo en gres porcelánico y ducha efecto lluvia", "src": "./assets/demo/bano_porcelanico_gres.webp"}
];

/* Tema Claro / Oscuro */
const applyTheme = t => {
  const safeT = t === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', safeT);
  // El navegador no debe repintar la web con su modo oscuro forzado (Xiaomi, Samsung…)
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', `only ${safeT}`);
  safeSetItem(localStorage, 'inv-theme', safeT);
};
let savedTheme = null;
let savedCookies = null;
try { savedTheme = localStorage.getItem('inv-theme'); } catch {}
try { savedCookies = localStorage.getItem('inv-ck'); } catch {}
applyTheme(savedTheme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'));
$('themeBtn').onclick = () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');

/* Banner Cookies RGPD (Firebase Analytics solo se carga tras consentimiento explícito) */
const syncCookieOffset = () => {
  const ck = $('cookieBar');
  const cmp = $('compareBar');
  const wa = $('waFab');
  const visible = Boolean(ck && !ck.hidden);
  const cmpVis = Boolean(cmp && !cmp.hidden);
  const hasWa = Boolean(wa && !wa.hidden);
  // Read layout geometry first to avoid forced synchronous reflow between writes
  const ckH = visible ? Math.ceil(ck.getBoundingClientRect().height || ck.offsetHeight || 0) : 0;
  const cmpH = cmpVis ? Math.ceil(cmp.getBoundingClientRect().height || cmp.offsetHeight || 0) : 0;
  const rootStyle = document.documentElement.style;
  if (ckH > 0) rootStyle.setProperty('--ck-h', `${ckH}px`);
  else rootStyle.removeProperty('--ck-h');
  if (cmpH > 0) rootStyle.setProperty('--cmp-h', `${cmpH}px`);
  else rootStyle.removeProperty('--cmp-h');
  $('chatFab')?.classList.toggle('has-cookie', visible);
  wa?.classList.toggle('has-cookie', visible);
  $('igFab')?.classList.toggle('has-cookie', visible);
  $('igFab')?.classList.toggle('has-wa', hasWa);
  $('chatPanel')?.classList.toggle('has-cookie', visible);
  cmp?.classList.toggle('has-cookie', visible);
};
{
  let ckResizeRaf = 0;
  window.addEventListener('resize', () => {
    const ck = $('cookieBar');
    const cmp = $('compareBar');
    if (((!ck || ck.hidden) && (!cmp || cmp.hidden)) || ckResizeRaf) return;
    ckResizeRaf = requestAnimationFrame(() => { ckResizeRaf = 0; syncCookieOffset(); });
  }, { passive: true });
}
if (!savedCookies) {
  $('cookieBar').hidden = false;
  syncCookieOffset();
} else if (savedCookies === 'all') {
  initAnalyticsIfConsented();
}
$('ckAccept').onclick = () => {
  safeSetItem(localStorage, 'inv-ck', 'all');
  $('cookieBar').hidden = true;
  syncCookieOffset();
  initAnalyticsIfConsented();
  notify('Preferencias de cookies guardadas');
};
$('ckReject').onclick = () => { safeSetItem(localStorage, 'inv-ck', 'essential'); $('cookieBar').hidden = true; syncCookieOffset(); };

/* ==========================================================================
   SISTEMA DE USUARIOS, ROLES Y SINCRONIZACIÓN SEGURA FIREBASE AUTH + FIRESTORE
   ========================================================================== */
// Purgar claves heredadas inseguras (evita escalada de privilegios o persistencia de PII en localStorage)
(() => {
  try {
    localStorage.removeItem('inv-role-cache');
    localStorage.removeItem('inv-sols');
    localStorage.removeItem('inv-sheets-synced-v4');
    sessionStorage.removeItem('inv-session');
  } catch {}
})();

let CURRENT_USER = null;

function isVerifiedAdmin() {
  const fbUser = fbAuth.currentUser;
  if (!CURRENT_USER || CURRENT_USER.role !== 'admin' || !fbUser) return false;
  if (fbUser.emailVerified !== true) return false;
  return fbUser.uid === CURRENT_USER.uid && String(fbUser.email || '').trim().toLowerCase() === CURRENT_USER.email;
}

function clearSensitiveSessionState({ preserveGuestReceipts = false } = {}) {
  SOLS = [];
  SUBS = [];
  CLOUD_ADMINS = [];
  try {
    localStorage.removeItem('inv-sols');
    localStorage.removeItem('inv-role-cache');
    localStorage.removeItem('inv-sheets-synced-v4');
    localStorage.removeItem(SHEET_SYNC_CACHE_KEY);
    sessionStorage.removeItem('inv-session');
    if (!preserveGuestReceipts) {
      sessionStorage.removeItem('dc-my-receipts-v1');
      sessionStorage.removeItem('inv-chat-user-v1');
    }
    const prevCfg = safeGetJson(localStorage, 'inv-cfg', null);
    if (prevCfg && prevCfg.googleSheetUrl) {
      safeSetItem(localStorage, 'inv-cfg', JSON.stringify({ ...prevCfg, googleSheetUrl: '' }));
    }
  } catch {}
}

function setSession(user, opts = {}) {
  CURRENT_USER = user
    ? {
        uid: String(user.uid || ''),
        email: String(user.email || '').trim().toLowerCase(),
        name: String(user.name || '').trim().slice(0, 120),
        emailVerified: user.emailVerified === true,
        role: (user.role === 'admin' && user.emailVerified === true) ? 'admin' : 'candidate',
        isFirebase: true
      }
    : null;
  if (!CURRENT_USER) clearSensitiveSessionState(opts);
  updateUserHeader();
  if (window.renderBlogList) renderBlogList();
}

function isConfiguredAdminEmail(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return false;
  return BOOTSTRAP_ADMIN_HASHES.includes(sha256Hex(em)) || CLOUD_ADMINS.some(a => String(a.email || '').toLowerCase() === em);
}

async function fetchRoleFromFirestore(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return 'candidate';
  if (isConfiguredAdminEmail(em)) return 'admin';
  try {
    const snap = await getDoc(doc(fbDb, 'admins', em));
    FB_DB_ONLINE = true;
    const isAdminDoc = snap.exists() && String(snap.data()?.role || 'admin').trim().toLowerCase() === 'admin';
    return isAdminDoc ? 'admin' : 'candidate';
  } catch (_) {
    return isConfiguredAdminEmail(em) ? 'admin' : 'candidate';
  }
}

async function hasAdminCustomClaimClient(fbUser) {
  if (!fbUser || typeof fbUser.getIdTokenResult !== 'function') return false;
  try {
    const tokenRes = await fbUser.getIdTokenResult();
    const claims = tokenRes?.claims || {};
    return claims.admin === true || String(claims.role || '').trim().toLowerCase() === 'admin';
  } catch (_) {
    return false;
  }
}

async function resolveUserRoleFast(email, isVerified = true, fbUser = null) {
  const em = String(email || '').trim().toLowerCase();
  if (!em || isVerified !== true) return 'candidate';
  if (await hasAdminCustomClaimClient(fbUser || fbAuth.currentUser)) return 'admin';
  if (isConfiguredAdminEmail(em)) return 'admin';
  const remotePromise = fetchRoleFromFirestore(em);
  const resolved = await Promise.race([
    remotePromise,
    new Promise(r => setTimeout(() => r(null), 5000))
  ]);
  if (resolved !== null) return resolved;
  // Si Firestore tarda más de 5s en arrancar, actualizamos el rol en cuanto responda
  remotePromise.then(freshRole => {
    if (freshRole === 'admin' && CURRENT_USER && CURRENT_USER.email === em && CURRENT_USER.emailVerified === true && CURRENT_USER.role !== 'admin') {
      setSession({ ...CURRENT_USER, role: 'admin', emailVerified: true });
      refreshAllPropertyViews();
      triggerBackgroundSync();
      route({ silent: true });
    }
  });
  return isConfiguredAdminEmail(em) ? 'admin' : 'candidate';
}

/* isClientAreaHash importada desde src/security.js */

function triggerBackgroundSync() {
  if (!CURRENT_USER || CURRENT_USER.emailVerified !== true) return;
  const prevOnline = FB_DB_ONLINE;
  const prevProtectedSig = JSON.stringify({ s: SOLS, a: CLOUD_ADMINS, u: SUBS });
  syncProtectedData().then(async () => {
    if (isVerifiedAdmin() && PUBLIC_SYNC_DONE && !AUTO_REPAIR_RAN) {
      AUTO_REPAIR_RAN = true;
      await ensureCadmiaUnitsAndPromos({ persistToCloud: true });
    }
    const nextProtectedSig = JSON.stringify({ s: SOLS, a: CLOUD_ADMINS, u: SUBS });
    const protectedChanged = nextProtectedSig !== prevProtectedSig || FB_DB_ONLINE !== prevOnline;
    const h = (location.hash || '').replace(/^#/, '');
    if (isClientAreaHash(h)) {
      if (protectedChanged) route({ silent: true });
      return;
    }
    if (h.startsWith('admin') && isVerifiedAdmin()) {
      const activeSub = (h.split('/')[1] || adminTab || 'promociones').toLowerCase();
      const needsFullAdminRedraw = ['candidatos', 'archivo', 'suscriptores', 'usuarios', 'config'].includes(activeSub) || !$('admTabs');
      if (needsFullAdminRedraw) {
        if (protectedChanged || !$('admTabs')) route({ silent: true });
      } else if (protectedChanged) {
        const activeSolsCount = getActiveSols().length;
        const archivedSolsCount = getArchivedSols().length;
        const activeSubsCount = SUBS.filter(s => s && s.estado !== 'Baja').length;
        if ($('admStatActive')) $('admStatActive').textContent = String(activeSolsCount);
        if ($('admStatArch')) $('admStatArch').textContent = String(archivedSolsCount);
        if ($('admTabCand')) $('admTabCand').innerHTML = admTabLabelHtml('admTabCand', activeSolsCount);
        if ($('admTabArch')) $('admTabArch').innerHTML = admTabLabelHtml('admTabArch', archivedSolsCount);
        if ($('admTabSubs')) $('admTabSubs').innerHTML = admTabLabelHtml('admTabSubs', activeSubsCount);
      }
    }
  });
}

async function loginUser(email, pass) {
  const em = String(email || '').trim().toLowerCase();
  AUTH_BUSY = true;
  try {
    await ensurePersistentAuth();
    const cred = await signInWithEmailAndPassword(fbAuth, em, pass);
    const userEmail = cred.user.email.toLowerCase();
    const emailVerified = cred.user.emailVerified === true;
    const role = emailVerified ? await resolveUserRoleFast(userEmail, true, cred.user) : 'candidate';
    const u = { uid: cred.user.uid, email: userEmail, name: cred.user.displayName || userEmail.split('@')[0], role, emailVerified, isFirebase: true };
    AUTH_INITIALIZED = true;
    setSession(u);
    if (emailVerified) triggerBackgroundSync();
    return { ok: true, user: u, needsVerification: !emailVerified };
  } catch (err) {
    // Mensaje genérico para credenciales erróneas (evita enumeración de cuentas)
    const msgMap = {
      'auth/invalid-credential': 'Correo o contraseña incorrectos.',
      'auth/user-not-found': 'Correo o contraseña incorrectos.',
      'auth/wrong-password': 'Correo o contraseña incorrectos.',
      'auth/invalid-email': 'Introduce un correo electrónico válido.',
      'auth/user-disabled': 'Esta cuenta está deshabilitada. Contacta con Deltacor Properties.',
      'auth/network-request-failed': 'Sin conexión con el servidor de autenticación. Comprueba tu red e inténtalo de nuevo.',
      'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
      'auth/operation-not-allowed': 'El acceso con correo y contraseña no está habilitado.'
    };
    return { ok: false, msg: msgMap[err.code] || 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.' };
  } finally {
    AUTH_BUSY = false;
  }
}

async function registerWithEmail(name, email, pass) {
  const em = String(email || '').trim().toLowerCase();
  if (String(pass || '').length < 8) {
    return { ok: false, msg: 'Por seguridad, la contraseña debe tener al menos 8 caracteres.' };
  }
  AUTH_BUSY = true;
  try {
    await ensurePersistentAuth();
    const cred = await createUserWithEmailAndPassword(fbAuth, em, pass);
    const cleanName = String(name || '').trim().slice(0, 120);
    if (cleanName) updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    const emailVerified = cred.user.emailVerified === true;
    if (!emailVerified && typeof sendEmailVerification === 'function') {
      try { await sendEmailVerification(cred.user); } catch (_) {}
    }
    const role = emailVerified ? await resolveUserRoleFast(em, true, cred.user) : 'candidate';
    const u = { uid: cred.user.uid, email: em, name: cleanName || em.split('@')[0], role, emailVerified, isFirebase: true };
    AUTH_INITIALIZED = true;
    setSession(u);
    if (emailVerified) triggerBackgroundSync();
    return { ok: true, user: u, needsVerification: !emailVerified };
  } catch (err) {
    const msgMap = {
      'auth/email-already-in-use': 'Ese correo ya está registrado. Inicia sesión o recupera tu contraseña.',
      'auth/weak-password': 'La contraseña debe tener al menos 8 caracteres.',
      'auth/invalid-email': 'Introduce un correo electrónico válido.',
      'auth/network-request-failed': 'Sin conexión de red. Comprueba tu conexión e inténtalo de nuevo.',
      'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
      'auth/operation-not-allowed': 'El registro con correo no está habilitado.'
    };
    return { ok: false, msg: msgMap[err.code] || 'No se pudo crear la cuenta en este momento.' };
  } finally {
    AUTH_BUSY = false;
  }
}

async function resendVerificationEmail() {
  const fbUser = fbAuth.currentUser;
  if (!fbUser) return { ok: false, msg: 'Inicia sesión primero.' };
  if (fbUser.emailVerified) return { ok: true, msg: 'Tu correo ya está verificado.' };
  const lim = checkRateLimit('email-verify', 30000);
  if (!lim.allowed) return { ok: false, msg: `Espera ${lim.waitSec}s antes de reenviar el enlace de verificación.` };
  try {
    await sendEmailVerification(fbUser);
    return { ok: true, msg: `Enlace de verificación enviado a ${fbUser.email}. Revisa también tu carpeta de spam.` };
  } catch (_) {
    return { ok: false, msg: 'No se pudo reenviar el correo ahora. Inténtalo en un minuto.' };
  }
}

async function refreshVerificationStatus() {
  const fbUser = fbAuth.currentUser;
  if (!fbUser) return { ok: false, verified: false };
  try {
    if (typeof fbUser.reload === 'function') await fbUser.reload();
    if (typeof fbUser.getIdToken === 'function') await fbUser.getIdToken(true);
    const verified = fbUser.emailVerified === true;
    if (!verified) return { ok: true, verified: false };
    const em = (fbUser.email || '').toLowerCase();
    const role = await resolveUserRoleFast(em, true, fbUser);
    setSession({ uid: fbUser.uid, email: em, name: fbUser.displayName || em.split('@')[0], role, emailVerified: true, isFirebase: true });
    if (role === 'admin') refreshAllPropertyViews();
    triggerBackgroundSync();
    route({ silent: true });
    return { ok: true, verified: true, role };
  } catch (_) {
    return { ok: false, verified: false };
  }
}

async function requestPasswordReset(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
    return { ok: false, msg: 'Introduce primero un correo electrónico válido.' };
  }
  const lim = checkRateLimit('pw-reset', 20000);
  if (!lim.allowed) {
    return { ok: false, msg: `Espera ${lim.waitSec}s antes de solicitar otro correo de recuperación.` };
  }
  try {
    await sendPasswordResetEmail(fbAuth, em);
  } catch (_) {
    // Respuesta uniforme para evitar enumeración de correos registrados
  }
  return { ok: true, msg: 'Si existe una cuenta asociada a ese correo, recibirás un enlace para restablecer tu contraseña.' };
}

async function signInWithGoogle(onSuccess) {
  AUTH_BUSY = true;
  try {
    // Sin await antes del popup (ver AUTH_PERSISTENCE_READY): conserva el gesto del usuario
    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(fbAuth, provider);
    const em = (res.user.email || '').toLowerCase();
    const emailVerified = res.user.emailVerified === true;
    const role = emailVerified ? await resolveUserRoleFast(em, true, res.user) : 'candidate';
    const user = { uid: res.user.uid, email: em, name: res.user.displayName || em.split('@')[0], role, emailVerified, isFirebase: true };
    AUTH_INITIALIZED = true;
    setSession(user);
    if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
    if (emailVerified) triggerBackgroundSync();
    if (onSuccess) onSuccess(user);
  } catch (err) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
    if (err.code === 'auth/popup-blocked') {
      notify('Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes o entra con correo y contraseña.');
    } else if (err.code === 'auth/network-request-failed') {
      notify('Sin conexión de red al conectar con Google. Revisa tu conexión e inténtalo de nuevo.');
    } else if (err.code === 'auth/operation-not-allowed' || err.code === 'auth/unauthorized-domain') {
      notify('Activa Google en Firebase Auth y autoriza este dominio (' + (location.hostname || 'localhost') + ').');
    } else {
      notify('No se pudo completar el acceso con Google. Inténtalo de nuevo.');
    }
  } finally {
    AUTH_BUSY = false;
  }
}

/* ==========================================================================
   BASE DE DATOS INICIAL (45 Viviendas + Artículos + Analítica)
   ========================================================================== */
function seedViviendas() {
  const orientations = ['Sur', 'Sureste', 'Suroeste', 'Este', 'Oeste'];
  const modelos2 = ['Tipología Brisa · 2D', 'Tipología Mirador · 2D', 'Tipología Solano · 2D'];
  const modelos3 = ['Tipología Cadmia · 3D', 'Tipología Parque · 3D', 'Tipología Horizonte · 3D'];
  const modelos4 = ['Tipología Familiar · 4D', 'Tipología Esquina Sur · 4D', 'Ático Cadmia · 4D'];
  const list = [];
  for (let i = 1; i <= 45; i++) {
    const h = i % 3 === 0 ? 4 : i % 3 === 1 ? 2 : 3;
    const pl = 1 + (i % 6);
    const t = i % 2 === 0;
    const g = i % 3 !== 2;
    const tr = i % 2 === 1;
    const st = [7, 19, 33].includes(i) ? 'A' : [4, 12, 26, 40].includes(i) ? 'R' : 'D';
    const m2 = (h === 2 ? 68 : h === 3 ? 86 : 108) + (i % 5) * 2;
    const b = h === 2 ? 1 : 2;
    const r = (h === 2 ? 890 : h === 3 ? 1120 : 1420) + pl * 12 + (t ? 35 : 0) + (g ? 55 : 0);
    const portal = i <= 15 ? 'Portal A' : i <= 30 ? 'Portal B' : 'Portal C';
    const nombre = pl === 6 && h === 4 ? 'Ático Mirador Cadmia' : (h === 2 ? modelos2[i % 3] : h === 3 ? modelos3[i % 3] : modelos4[i % 3]);
    list.push({
      ref: 'REF-' + String(i).padStart(2, '0'),
      promoId: 'cadmia',
      active: true,
      nombre,
      portal, h, pl, m2, b, t, g, tr,
      ori: orientations[i % orientations.length],
      r, st,
      cee: 'A',
      photoIdx: (i % 5) + 1, // Rota entre salón, cocina, suite, terraza y baño como portada de tarjeta
      customPhotoUrl: '',
      rentgerUrl: `https://app.rentger.com/candidatura/deltacor-cadmia-ref-${String(i).padStart(2, '0')}`,
      desc: `${nombre} en Residencial Cadmia (${portal}, Planta ${pl}), con orientación ${orientations[i % orientations.length]} y excelente luminosidad natural. Salón-comedor amplio, cocina equipada con electrodomésticos eficientes, climatización por aerotermia suelo radiante/refrescante${t ? ', amplia terraza exterior' : ''}${g ? ', plaza de garaje incluida' : ''}${tr ? ' y trastero' : ''}.`
    });
  }
  return list;
}

/* isSafeImageSrc importada desde src/security.js */


/** Enlace a un PDF para abrir/descargar en la web (rutas /certificados/... o /planos/... del propio sitio). */
const certPdfHref = pdf => {
  if (!pdf?.url) return '';
  return /^https:\/\//i.test(pdf.url) ? pdf.url : `${location.origin}/${String(pdf.url).replace(/^\.?\//, '')}`;
};
const planPdfHref = certPdfHref;
const isSameOriginHref = href => {
  try { return Boolean(href) && new URL(href, location.origin).origin === location.origin; } catch { return false; }
};


function getNextUnitRef() {
  let maxNum = 0;
  V.forEach(u => {
    const m = String(u.ref || '').match(/(\d+)/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  });
  return 'REF-' + String(maxNum + 1).padStart(2, '0');
}

/** Certificado que aplica a la vivienda (individual > global de la promoción > antiguo > pendiente). */
const unitCertInfo = v => resolveEnergyCert(v, getPromoById(v?.promoId || 'cadmia'));
/** «Residencial Cadmia» o «Vivienda independiente · Calle Mayor 3, Alcorcón». */
const unitOrigin = v => unitOriginLabel(v, getPromoById(v?.promoId || 'cadmia'));
/** «Portal A · Planta 1» (las viviendas independientes pueden no tener portal). */
const unitPlaceLabel = (v, floorFn = floorFullLabel) => [String(v?.portal || '').trim(), floorFn(v?.pl)].filter(Boolean).join(' · ');
const ceeShort = v => unitCertInfo(v).letter || 'pendiente';

function getUnitCustomPhotos(v) {
  if (!v) return [];
  if (Array.isArray(v.customPhotos) && v.customPhotos.length) {
    return v.customPhotos
      .filter(p => p && isSafeImageSrc(p.src))
      .map((p, idx) => ({
        file: p.file || `${String(v.ref || 'vivienda').toLowerCase()}_foto_${idx + 1}.jpg`,
        caption: p.caption || `${v.ref} · Fotografía ${idx + 1}`,
        src: String(p.src).trim()
      }));
  }
  if (v.customPhotoUrl && isSafeImageSrc(v.customPhotoUrl)) {
    return [{
      file: `${String(v.ref || 'vivienda').toLowerCase()}_principal.jpg`,
      caption: `${v.ref} · Fotografía principal`,
      src: String(v.customPhotoUrl).trim()
    }];
  }
  return [];
}

function getUnitPhotos(v) {
  const custom = getUnitCustomPhotos(v);
  if (Array.isArray(v?.customPhotos) && custom.length) {
    return custom;
  }
  const baseIdx = Number.isInteger(v?.photoIdx) ? v.photoIdx % DEMO_PHOTOS.length : 1;
  const ordered = [DEMO_PHOTOS[baseIdx], ...DEMO_PHOTOS.filter((_, idx) => idx !== baseIdx)];
  if (custom.length) {
    return [custom[0], ...ordered];
  }
  return ordered;
}

const DEFAULT_PROMOS = [
  {
    id: 'cadmia',
    name: 'Residencial Cadmia',
    location: 'PAU-4 · Móstoles (Madrid)',
    status: 'nueva',
    isNew: true,
    isFeatured: true,
    visible: true,
    badge: 'NUEVA · OBRA NUEVA',
    delivery: 'Obra nueva a estrenar · Entrega inmediata',
    portalsLabel: '3 Portales · 6 Plantas · CEE A',
    summary: 'Nueva promoción de obra nueva en alquiler directo con viviendas de 2, 3 y 4 dormitorios, terraza, garaje, trastero y climatización por aerotermia.',
    description: 'Residencial Cadmia inaugura la nueva generación de viviendas en alquiler de Deltacor Properties en el PAU-4 de Móstoles, junto a MetroSur, Cercanías C-5, parques y zonas comerciales.',
    coverUrl: '',
    createdAt: '2026-11-01T00:00:00.000Z'
  }
];

function normalizePromo(rawPromo) {
  if (!rawPromo || typeof rawPromo !== 'object') return null;
  // «En construcción» guardado en textos antiguos → «En preparación»
  const p = modernizePromoTexts(rawPromo);
  const id = String(p.id || '').trim() || ('promo-' + Date.now());
  const st = ['nueva', 'activa', 'usada', 'construccion', 'oculta'].includes(p.status) ? p.status : (p.isNew ? 'nueva' : 'activa');
  const feat = p.isFeatured !== undefined ? Boolean(p.isFeatured) : (p.featured !== undefined ? Boolean(p.featured) : (id === 'cadmia'));
  const isNewVal = st === 'usada' ? false : (p.isNew !== undefined ? Boolean(p.isNew) : (st === 'nueva'));
  const ordRaw = Number(p.order);
  const order = Number.isFinite(ordRaw) && ordRaw > 0 ? ordRaw : (id === 'cadmia' ? 1 : 99);
  return {
    id,
    name: String(p.name || 'Promoción Residencial').trim(),
    location: String(p.location || 'Madrid').trim(),
    status: st,
    isNew: isNewVal,
    isFeatured: feat,
    visible: p.visible !== false && st !== 'oculta',
    badge: String(p.badge || (st === 'nueva' || isNewVal ? 'NUEVA · OBRA NUEVA' : st === 'usada' ? 'USADAS' : st === 'construccion' ? 'EN PREPARACIÓN' : 'EN COMERCIALIZACIÓN')).trim(),
    // Si el admin deja el texto vacío se respeta (la web muestra un texto genérico al pintarlo)
    delivery: p.delivery !== undefined && p.delivery !== null ? String(p.delivery).trim() : (st === 'construccion' ? 'Próximamente · En preparación' : st === 'usada' ? 'Usadas · Alquiler directo' : 'Obra nueva · Alquiler directo'),
    portalsLabel: p.portalsLabel !== undefined && p.portalsLabel !== null ? String(p.portalsLabel).trim() : (st === 'usada' ? 'Inmuebles usados' : 'Obra nueva'),
    summary: String(p.summary || '').trim(),
    description: String(p.description || '').trim(),
    coverUrl: p.coverUrl && isSafeImageSrc(p.coverUrl) ? String(p.coverUrl).trim() : '',
    order,
    createdAt: p.createdAt || new Date().toISOString(),
    // Certificado energético global de la promoción (solo metadatos; el PDF está en R2)
    ...(normalizeEnergyCert(p.energyCert, 'promo') ? { energyCert: normalizeEnergyCert(p.energyCert, 'promo') } : {})
  };
}

function sortPromos(list) {
  return (list || []).sort((a, b) =>
    (Number(a?.order || 99) - Number(b?.order || 99)) ||
    String(a?.createdAt || '').localeCompare(String(b?.createdAt || '')) ||
    String(a?.name || '').localeCompare(String(b?.name || ''), 'es')
  );
}

function loadPromosInitial() {
  const saved = safeGetJson(localStorage, 'dc-promos-v1', null);
  if (Array.isArray(saved) && saved.length) {
    const clean = sortPromos(saved.map(normalizePromo).filter(Boolean));
    if (clean.length) return clean;
  }
  return DEFAULT_PROMOS.map(normalizePromo);
}

let PROMOS = loadPromosInitial();
let _promoMap = null;
let _promoMapRef = null;
let _promoMapLen = -1;
const savePromos = () => {
  _promoMap = null;
  safeSetItem(localStorage, 'dc-promos-v1', JSON.stringify(PROMOS));
};

function isPromoPublic(p) {
  return Boolean(p && p.visible !== false && p.status !== 'oculta');
}
function getPromoById(id) {
  if (!_promoMap || _promoMapRef !== PROMOS || _promoMapLen !== PROMOS.length) {
    _promoMap = new Map();
    for (let i = 0; i < PROMOS.length; i++) _promoMap.set(PROMOS[i].id, PROMOS[i]);
    _promoMapRef = PROMOS;
    _promoMapLen = PROMOS.length;
  }
  const pid = String(id || 'cadmia');
  if (pid === SIN_PROMO_ID) return STANDALONE_PROMO; // viviendas independientes (sin promoción)
  return _promoMap.get(pid) || PROMOS[0] || DEFAULT_PROMOS[0];
}
function getPublicPromos() {
  return PROMOS.filter(isPromoPublic);
}
function getFeaturedPromo() {
  const pub = getPublicPromos();
  if (!pub.length) return null;
  return pub.find(p => p.isFeatured) || pub.find(p => p.isNew) || pub[0];
}
function setFeaturedPromo(promoId) {
  const target = PROMOS.find(p => p.id === promoId);
  if (!target) return null;
  PROMOS.forEach(p => {
    const next = p.id === promoId;
    if (Boolean(p.isFeatured) !== next) {
      p.isFeatured = next;
      trackBgOp(cloudSavePromo(p));
    } else {
      p.isFeatured = next;
    }
  });
  savePromos();
  return target;
}
function getPromoStatusMeta(p) {
  const st = p?.status || 'activa';
  if (st === 'oculta' || p?.visible === false) return { label: 'Oculta en web', cls: 'OFF' };
  if (st === 'construccion') return { label: 'En preparación', cls: 'C' };
  if (st === 'usada') return { label: 'Usadas', cls: 'U' };
  if (st === 'nueva' || p?.isNew) return { label: 'NUEVA · Obra nueva', cls: 'NEW' };
  return { label: 'En comercialización', cls: 'D' };
}
// Portadas que index.html ya trae como archivo (portada pre-generada en el build): si la foto de Firestore
// es la misma (misma firma), se sigue usando el archivo ya pintado en vez del data:URI equivalente.
const PRERENDER_COVERS = new Map();
const _coverSigCache = new Map();
function coverSig(src) {
  const t = String(src || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16)}:${t.length}`;
}
function prerenderedCoverFor(p) {
  const pre = PRERENDER_COVERS.get(String(p?.id || ''));
  if (!pre || !p?.coverUrl) return '';
  let cached = _coverSigCache.get(p.id);
  if (!cached || cached.src !== p.coverUrl) {
    cached = { src: p.coverUrl, sig: coverSig(p.coverUrl) };
    _coverSigCache.set(p.id, cached);
  }
  return cached.sig === pre.sig ? pre.url : '';
}
function getPromoCover(p) {
  const preCover = prerenderedCoverFor(p);
  if (preCover) return preCover;
  if (p?.coverUrl && isSafeImageSrc(p.coverUrl)) return p.coverUrl;
  const pubPhotos = getPromoPhotos();
  if (p?.id === 'cadmia' && pubPhotos[0]?.src) return pubPhotos[0].src;
  const unitWithPhoto = V.find(v => (v.promoId || 'cadmia') === p?.id && getUnitCustomPhotos(v).length);
  if (unitWithPhoto) return getUnitCustomPhotos(unitWithPhoto)[0].src;
  return DEMO_PHOTOS[0].src;
}
function isUnitPublic(v) {
  if (!v || v.deleted || v.active === false || v.needsDetails === true) return false;
  const p = getPromoById(v.promoId || 'cadmia');
  return Boolean(p && p.visible !== false && p.status !== 'oculta');
}
const normalizeUnitSt = st => ['D', 'R', 'A', 'C', 'P'].includes(st) ? st : 'D';
const isUnitOpenSt = st => normalizeUnitSt(st) === 'D';
function isUnitBookable(v) {
  if (!isUnitPublic(v) || normalizeUnitSt(v.st) !== 'D') return false;
  const p = getPromoById(v.promoId || 'cadmia');
  return Boolean(p && p.status !== 'construccion');
}
function getPublicUnits(promoId = 'ALL') {
  return V.filter(v => isUnitPublic(v) && (promoId === 'ALL' || String(v.promoId || 'cadmia') === String(promoId)));
}
function getAllPromoUnits(promoId = 'ALL') {
  return V.filter(v => !v.deleted && (promoId === 'ALL' || String(v.promoId || 'cadmia') === String(promoId)));
}

function refreshAllPropertyViews() {
  const navViv = document.querySelector('#nl a[data-r="viviendas"]');
  if (navViv) navViv.textContent = 'Viviendas';
  if (isVerifiedAdmin() && typeof updateUserHeader === 'function') updateUserHeader();
  if (window.applySiteContent) window.applySiteContent();
  const isInicioOn = $('v-inicio')?.classList.contains('on');
  const isPromosOn = $('v-promociones')?.classList.contains('on');
  const isViviendasOn = $('v-viviendas')?.classList.contains('on');
  const isAlzadoOn = $('v-alzado')?.classList.contains('on');
  if ((isInicioOn || isPromosOn) && window.renderPromocionesPage) window.renderPromocionesPage();
  if (isViviendasOn && window.renderCatalog) window.renderCatalog();
  if (isInicioOn && window.refreshInicio) window.refreshInicio({ includePromos: false });
  if (isAlzadoOn && window.renderBuildingExplorer) window.renderBuildingExplorer();
  if (window.renderCompareBar) window.renderCompareBar();
  if (window.__refreshChatWelcome) window.__refreshChatWelcome();
}

const DEFAULT_SITE_CONTENT = {
  heroTag: DEFAULT_HERO_TEXTS.heroTag,
  heroTitle: DEFAULT_HERO_TEXTS.heroTitle,
  heroSubtitle: DEFAULT_HERO_TEXTS.heroSubtitle,
  promoName: 'Residencial Cadmia',
  promoSubtitle: 'Imágenes arquitectónicas y especificaciones comunes de nuestra nueva promoción Residencial Cadmia.',
  heroBadge: 'NUEVA OBRA · PAU-4 MÓSTOLES',
  heroCardCaption: '3 Portales · 6 Plantas · Obra nueva con CEE A',
  promoPhotos: [
    { src: '', caption: 'Fachada Residencial Cadmia · PAU-4 Móstoles', file: 'fachada_residencial_cadmia.jpg' },
    { src: '', caption: 'Salón comedor exterior con terraza', file: 'salon_comedor.jpg' },
    { src: '', caption: 'Cocina de diseño equipada con electrodomésticos', file: 'cocina_equipada.jpg' }
  ],
  calidades: [
    { icon: 'pin', title: 'Ubicación PAU-4 Móstoles', text: 'Residencial Cadmia, junto a MetroSur, Cercanías C-5, Hospital Rey Juan Carlos y parques.' },
    { icon: 'thermo', title: 'Aerotermia y confort', text: 'Climatización frío/calor por suelo radiante-refrescante y carpintería con rotura de puente térmico.' },
    { icon: 'shield', title: 'Zonas comunes privadas', text: 'Control de acceso, zonas ajardinadas, ascensores de última generación y garaje subterráneo.' },
    { icon: 'file', title: 'Certificación Energética A', text: 'Edificio de consumo energético casi nulo con certificado general y específico por inmueble.' }
  ],
  condiciones: [
    { title: '1. Solvencia económica mínima (renta ≤ 40 % de los ingresos)', text: 'La renta mensual de la vivienda elegida no puede superar el 40 % de la suma de ingresos netos mensuales demostrables de los titulares del contrato (equivale a ingresos de al menos 2,5 veces la renta).' },
    { title: '2. Fianza legal y garantías adicionales', text: 'Se solicita 1 mensualidad de fianza legal (depositada en la Agencia de Vivienda Social de la Comunidad de Madrid). En caso de no alcanzar el ratio de solvencia, valoramos positivamente la presentación de aval bancario o avalista personal de acreditada solvencia.' },
    { title: '3. Documentación necesaria (solo tras pre-aprobación)', text: 'No pedimos documentación sensible en el primer paso. Únicamente si tu candidatura pasa a estado Pre-aprobada te habilitaremos el enlace seguro de Rentger para adjuntar DNI/NIE, últimas 3 nóminas, contrato laboral y vida laboral.' },
    { title: '4. Fases hasta la firma y entrega de llaves', text: '① Envío de solicitud única → ② Estudio preliminar → ③ Pre-aprobación y subida documental en Rentger → ④ Visita presencial a la vivienda → ⑤ Firma de contrato y entrega.' }
  ],
  aboutTitle: 'Deltacor Properties S.L.',
  aboutP1: 'Somos una sociedad patrimonialista especializada en la gestión y el arrendamiento directo de pisos, casas y naves, principalmente en la Comunidad de Madrid, y en el desarrollo de promociones residenciales de obra nueva.',
  aboutP2: 'Gestionamos desde un único portal todos nuestros inmuebles y promociones, presentes y futuros, bajo un modelo digital ágil, sin comisiones de agencia para el inquilino y con seguimiento online de cada candidatura.',
  aboutBullets: [
    { lead: 'Trato directo con la propiedad:', text: 'Sin honorarios de intermediación.' },
    { lead: 'Inmuebles revisados:', text: 'Pisos, casas y naves listos para entrar, y obra nueva a estrenar.' },
    { lead: 'Transparencia total:', text: 'Conoces desde el inicio la renta, condiciones y estado real de disponibilidad.' },
    { lead: 'Portal único:', text: 'Todos los inmuebles y promociones de Deltacor Properties en un solo lugar.' }
  ],
  officeTitle: 'Oficina de atención · Deltacor Properties',
  officeAddress: 'Residencial Cadmia · Deltacor Properties, Móstoles (28931, Madrid)',
  officeHours: 'Lunes a Viernes de 9:30 a 14:00 y de 16:30 a 19:30',
  officeEmail: 'deltacor.properties@gmail.com',
  officePhone: '',
  whatsappPhone: '',
  instagramUrl: 'https://www.instagram.com/deltacor.properties',
  mapUrl: 'https://www.openstreetmap.org/export/embed.html?bbox=-3.8820%2C40.3120%2C-3.8500%2C40.3320&layer=mapnik&marker=40.3223%2C-3.8649',
  legalTitular: 'En cumplimiento de la Ley 34/2002 (LSSI-CE), se informa que el presente sitio web es titularidad de Deltacor Properties S.L., con domicilio en Móstoles (Madrid).',
  legalRgpd: 'Responsable: Deltacor Properties S.L. · Finalidad: Gestionar las solicitudes de arrendamiento, evaluar preliminarmente la solvencia económica y habilitar el acceso al área privada y plataforma documental Rentger. · Legitimación: Consentimiento expreso del interesado y aplicación de medidas precontractuales (art. 6.1.a y 6.1.b RGPD). · Destinatarios: Herramientas de gestión interna (Google Workspace/Sheets) y plataforma de validación documental Rentger únicamente en caso de pre-aprobación. · Derechos: Acceso, rectificación, supresión y oposición mediante solicitud escrita a deltacor.properties@gmail.com.',
  legalCookies: 'Este sitio emplea almacenamiento técnico local necesario para conservar la sesión del candidato y analítica básica agregada de accesos desde cartelería QR.'
};

// Los textos que escribe el administrador se guardan y muestran TAL CUAL. (Antes una migración de
// la marca antigua sustituía «Invercor Patrimonio»/«INVERCOR» por «Deltacor Properties» en cualquier
// texto, incluso en el que se acababa de escribir. Firestore ya no contiene textos de la marca antigua.)

function migrateLegacyUnit(u) {
  if (!u || typeof u !== 'object') return u;
  const needsDetails = Boolean(u.needsDetails);
  return {
    ...u,
    promoId: String(u.promoId || 'cadmia').trim() || 'cadmia',
    tipoInmueble: String(u.tipoInmueble || 'piso').toLowerCase() === 'nave' ? 'nave' : 'piso',
    st: normalizeUnitSt(u.st),
    needsDetails,
    active: needsDetails ? false : (u.active !== false),
    nombre: u.nombre || '',
    desc: u.desc || ''
  };
}

/* isNaveUnit importada desde src/units.js */
const unitRoomsShort = v => {
  if (isNaveUnit(v)) return Number(v?.h) > 0 ? `Nave · ${Number(v.h)} est.` : 'Nave';
  return `${Number(v?.h) || 0} hab.`;
};
const unitDistLabel = v => {
  const h = Number(v?.h) || 0;
  const b = Number(v?.b) || 0;
  if (isNaveUnit(v)) {
    const parts = [h > 0 ? `${h} despacho${h > 1 ? 's' : ''}` : 'Nave diáfana'];
    if (b > 0) parts.push(`${b} aseo${b > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }
  return `${h} hab · ${b} baño${b > 1 ? 's' : ''}`;
};

// Textos antiguos del criterio de solvencia (ingresos ≥ 3 × renta) guardados tal cual en Firestore:
// si coinciden EXACTAMENTE con el texto por defecto anterior se sustituyen por el nuevo (renta ≤ 40 %).
// Cualquier texto personalizado desde el panel se respeta sin cambios.
const LEGACY_SOLVENCY_TEXTS = new Map([
  ['1. Solvencia económica mínima (Ratio 3x)', '1. Solvencia económica mínima (renta ≤ 40 % de los ingresos)'],
  ['La suma de ingresos netos mensuales demostrables de los titulares del contrato debe ser igual o superior a 3 veces la renta mensual de la vivienda elegida.', 'La renta mensual de la vivienda elegida no puede superar el 40 % de la suma de ingresos netos mensuales demostrables de los titulares del contrato (equivale a ingresos de al menos 2,5 veces la renta).']
]);
const migrateLegacySolvencyText = txt => LEGACY_SOLVENCY_TEXTS.get(String(txt).trim()) || txt;

function mergeSiteContent(raw) {
  // Los textos de portada antiguos sin personalizar (solo obra nueva en Móstoles) pasan a los actuales
  const src = raw && typeof raw === 'object' ? modernizeHeroTexts(raw) : {};
  const d = DEFAULT_SITE_CONTENT;
  return {
    ...d,
    ...src,
    heroTag: src.heroTag !== undefined ? String(src.heroTag) : d.heroTag,
    heroTitle: src.heroTitle !== undefined ? String(src.heroTitle) : d.heroTitle,
    heroSubtitle: src.heroSubtitle !== undefined ? String(src.heroSubtitle) : d.heroSubtitle,
    promoName: src.promoName !== undefined ? String(src.promoName) : d.promoName,
    promoSubtitle: src.promoSubtitle !== undefined ? String(src.promoSubtitle) : d.promoSubtitle,
    aboutTitle: src.aboutTitle !== undefined ? String(src.aboutTitle) : d.aboutTitle,
    aboutP1: src.aboutP1 !== undefined ? String(src.aboutP1) : d.aboutP1,
    aboutP2: src.aboutP2 !== undefined ? String(src.aboutP2) : d.aboutP2,
    officeTitle: src.officeTitle !== undefined ? String(src.officeTitle) : d.officeTitle,
    officeAddress: src.officeAddress !== undefined ? String(src.officeAddress) : d.officeAddress,
    officeEmail: src.officeEmail !== undefined ? String(src.officeEmail) : d.officeEmail,
    legalTitular: src.legalTitular !== undefined ? String(src.legalTitular) : d.legalTitular,
    legalRgpd: src.legalRgpd !== undefined ? String(src.legalRgpd) : d.legalRgpd,
    // Aviso legal por apartados (vacío = se usan los tres textos de arriba)
    legalDoc: normalizeLegalDoc(src.legalDoc),
    promoPhotos: d.promoPhotos.map((defItem, i) => {
      const incoming = Array.isArray(src.promoPhotos) ? src.promoPhotos[i] : null;
      return {
        src: incoming && isSafeImageSrc(incoming.src) ? String(incoming.src).trim() : '',
        caption: incoming?.caption !== undefined ? String(incoming.caption) : defItem.caption,
        file: incoming?.file || defItem.file
      };
    }),
    calidades: d.calidades.map((defItem, i) => {
      const incoming = Array.isArray(src.calidades) ? src.calidades[i] : null;
      return {
        icon: defItem.icon,
        title: incoming?.title !== undefined ? String(incoming.title) : defItem.title,
        text: incoming?.text !== undefined ? String(incoming.text) : defItem.text
      };
    }),
    condiciones: d.condiciones.map((defItem, i) => {
      const incoming = Array.isArray(src.condiciones) ? src.condiciones[i] : null;
      return {
        title: migrateLegacySolvencyText(incoming?.title !== undefined ? String(incoming.title) : defItem.title),
        text: migrateLegacySolvencyText(incoming?.text !== undefined ? String(incoming.text) : defItem.text)
      };
    }),
    aboutBullets: d.aboutBullets.map((defItem, i) => {
      const incoming = Array.isArray(src.aboutBullets) ? src.aboutBullets[i] : null;
      return {
        lead: incoming?.lead !== undefined ? String(incoming.lead) : defItem.lead,
        text: incoming?.text !== undefined ? String(incoming.text) : defItem.text
      };
    })
  };
}

let SITE_CONTENT = mergeSiteContent(safeGetJson(localStorage, 'inv-site-content', null));
const saveSiteContent = () => safeSetItem(localStorage, 'inv-site-content', JSON.stringify(SITE_CONTENT));

// Los nombres de archivo (p. ej. "salon_comedor.jpg") son datos internos: no se muestran al público
function photoFileLabel(file) {
  const f = String(file || '').trim();
  return /\.(jpe?g|png|webp|gif|avif|heic|svg)$/i.test(f) ? '' : f;
}

function getPromoPhotos() {
  return SITE_CONTENT.promoPhotos.map((ph, idx) => {
    const fallback = DEMO_PHOTOS[idx] || DEMO_PHOTOS[0];
    return {
      src: ph.src && isSafeImageSrc(ph.src) ? ph.src : fallback.src,
      caption: ph.caption || fallback.caption,
      file: ph.file || fallback.file
    };
  });
}

const DEFAULT_BLOG = [
  { id: 1, title: 'Cómo preparar tu solicitud y acelerar la pre-aprobación', date: '10 Nov 2026', cat: 'Guía Candidatos', body: 'Antes de enviar tu candidatura, comprueba que la renta mensual no supere el 40 % de la suma de ingresos netos mensuales de los titulares (es decir, que los ingresos sean al menos 2,5 veces la renta). Ten preparados en formato PDF tu DNI/NIE, las 3 últimas nóminas, el contrato laboral y tu vida laboral actualizada para subirlos a Rentger en cuanto recibas la pre-aprobación.' },
  { id: 2, title: 'Ventajas de vivir en una promoción de obra nueva con calificación A', date: '04 Nov 2026', cat: 'Eficiencia y Hogar', body: 'Todas las viviendas de nuestra promoción en Móstoles cuentan con aislamiento térmico reforzado, carpintería con rotura de puente térmico y sistema de aerotermia, lo que reduce hasta un 45 % el consumo energético mensual frente a viviendas convencionales.' },
  { id: 3, title: 'Normas básicas de convivencia y uso de zonas comunes', date: '28 Oct 2026', cat: 'Comunidad', body: 'Para garantizar el descanso y bienestar de los vecinos, te recordamos respetar los horarios de silencio nocturno, mantener limpios los accesos a garajes y trasteros, y cumplir con la normativa interna de la comunidad.' }
];

const SESSION_RECEIPTS_KEY = 'dc-my-receipts-v1';
const getSessionReceipts = () => {
  const list = safeGetJson(sessionStorage, SESSION_RECEIPTS_KEY, []);
  return Array.isArray(list) ? list : [];
};
const saveSessionReceipt = sol => {
  if (!sol || !sol.id) return;
  const clean = {
    id: String(sol.id),
    fecha: String(sol.fecha || ''),
    nombre: String(sol.nombre || ''),
    email: String(sol.email || '').trim().toLowerCase(),
    dniLast4: String(sol.dni || '').trim().toUpperCase().slice(-4),
    selecciones: Array.isArray(sol.selecciones) ? sol.selecciones.map(x => ({ ref: String(x.ref || ''), estado: normSolStatus(x.estado) })) : []
  };
  const next = [clean, ...getSessionReceipts().filter(r => r && r.id !== clean.id)].slice(0, 10);
  safeSetItem(sessionStorage, SESSION_RECEIPTS_KEY, JSON.stringify(next));
};

let V = (safeGetJson(localStorage, 'inv-viv-v8', null) || seedViviendas()).map(migrateLegacyUnit);
let BLOG = safeGetJson(localStorage, 'inv-blog', null) || DEFAULT_BLOG;
// Por privacidad RGPD, las solicitudes con DNI/ingresos y suscriptores nunca se persisten en localStorage
let SOLS = [];
let SUBS = [];
let STATS = safeGetJson(localStorage, 'inv-stats', { qrScans: 0, views: {} });

async function cloudSaveSubscriber(sub) {
  if (!sub || !isValidDocKey(sub.id)) return false;
  try {
    await setDoc(doc(fbDb, 'suscriptores', String(sub.id)), stripUndefinedDeep(sub));
    return true;
  } catch (_) {
    return false;
  }
}

async function cloudDeleteSubscriber(subId) {
  if (!isVerifiedAdmin() || !isValidDocKey(subId)) return false;
  try {
    await deleteDoc(doc(fbDb, 'suscriptores', String(subId)));
    return true;
  } catch (err) {
    reportCloudWriteError('el borrado del suscriptor', err);
    return false;
  }
}

const saveV = () => safeSetItem(localStorage, 'inv-viv-v8', JSON.stringify(V));
const saveBlog = () => safeSetItem(localStorage, 'inv-blog', JSON.stringify(BLOG));
const saveSols = () => {};
const saveStats = () => safeSetItem(localStorage, 'inv-stats', JSON.stringify(STATS));

const isValidDocKey = key => {
  const s = String(key || '').trim();
  return s.length >= 1 && s.length <= 150 && !s.includes('/') && !s.includes('..') && s !== '.' && !/[\x00-\x1f]/.test(s);
};

function stripUndefinedDeep(val) {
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

function reportCloudWriteError(label, err) {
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

async function commitFirestoreOpsBatched(ops) {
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
async function cloudSavePromo(promo) {
  if (!isVerifiedAdmin()) {
    notify('Sesión de administrador no verificada. Recarga o vuelve a iniciar sesión para guardar.');
    return false;
  }
  if (!promo || !isValidDocKey(promo.id)) {
    notify('Identificador de promoción no válido.');
    return false;
  }
  LOCAL_WRITE_EPOCH++;
  const clean = stripUndefinedDeep(promo);
  delete clean.deleted;
  savePromos();
  try {
    await setDoc(doc(fbDb, 'promociones', String(promo.id)), clean);
    FIRESTORE_PROMO_IDS.add(String(promo.id));
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    reportCloudWriteError(`la promoción «${promo.name || promo.id}»`, err);
    return false;
  }
}
async function cloudDeletePromo(id, promoObj = null) {
  if (!isVerifiedAdmin() || !isValidDocKey(id)) return false;
  LOCAL_WRITE_EPOCH++;
  savePromos();
  try {
    await deleteDoc(doc(fbDb, 'promociones', String(id)));
    FIRESTORE_PROMO_IDS.delete(String(id));
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'promociones', String(id)), stripUndefinedDeep({ ...(promoObj || { id: String(id) }), deleted: true }), { merge: true });
      FIRESTORE_PROMO_IDS.delete(String(id));
      FB_DB_ONLINE = true;
      return true;
    } catch (err2) {
      reportCloudWriteError('la eliminación de la promoción', err2 || err);
      return false;
    }
  }
}
async function cloudSaveUnit(v) {
  if (!isVerifiedAdmin()) {
    notify('Sesión de administrador no verificada. Vuelve a iniciar sesión para guardar.');
    return false;
  }
  if (!v || !isValidDocKey(v.ref)) return false;
  LOCAL_WRITE_EPOCH++;
  const clean = stripUndefinedDeep(v);
  delete clean.deleted;
  saveV();
  try {
    await setDoc(doc(fbDb, 'viviendas', String(v.ref)), clean);
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    reportCloudWriteError(`la vivienda ${v.ref}`, err);
    return false;
  }
}
async function cloudDeleteUnit(ref, unitObj = null) {
  if (!isVerifiedAdmin() || !isValidDocKey(ref)) return false;
  LOCAL_WRITE_EPOCH++;
  saveV();
  try {
    await deleteDoc(doc(fbDb, 'viviendas', String(ref)));
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'viviendas', String(ref)), stripUndefinedDeep({ ...(unitObj || { ref: String(ref) }), deleted: true }), { merge: true });
      FB_DB_ONLINE = true;
      return true;
    } catch (err2) {
      reportCloudWriteError(`la eliminación de ${ref}`, err2 || err);
      return false;
    }
  }
}
async function cloudSaveSol(sol) {
  if (!sol || !isValidDocKey(sol.id)) return false;
  try {
    await setDoc(doc(fbDb, 'solicitudes', String(sol.id)), stripUndefinedDeep(sol));
    FB_DB_ONLINE = true;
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
async function cloudKeepClientHistory(sol, reason) {
  if (!isVerifiedAdmin() || !sol || !isValidDocKey(sol.id)) return { ok: false, error: 'Permisos insuficientes' };
  try {
    // setDoc SIN merge: sustituye el documento completo, así desaparecen los datos personales sobrantes
    await setDoc(doc(fbDb, 'solicitudes', String(sol.id)), buildClientHistoryRecord(sol, reason));
    FB_DB_ONLINE = true;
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
    FB_DB_ONLINE = true;
    return { ok: true, mode: 'delete' };
  } catch (err) {
    try {
      await setDoc(doc(fbDb, 'solicitudes', String(id)), stripUndefinedDeep({ ...(solObj || { id: String(id) }), deleted: true, archived: false }), { merge: true });
      FB_DB_ONLINE = true;
      return { ok: true, mode: 'soft-delete' };
    } catch (err2) {
      console.warn('Firestore delete solicitud error:', err, err2);
      return { ok: false, error: err2 || err };
    }
  }
}
async function cloudSaveBlog(b) {
  if (!isVerifiedAdmin() || !b || !isValidDocKey(b.id)) return false;
  LOCAL_WRITE_EPOCH++;
  saveBlog();
  try {
    await setDoc(doc(fbDb, 'consejos', String(b.id)), stripUndefinedDeep(b));
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    reportCloudWriteError('el artículo del blog', err);
    return false;
  }
}
async function cloudDeleteBlog(id) {
  if (!isVerifiedAdmin() || !isValidDocKey(id)) return false;
  LOCAL_WRITE_EPOCH++;
  saveBlog();
  try {
    await deleteDoc(doc(fbDb, 'consejos', String(id)));
    return true;
  } catch (err) {
    reportCloudWriteError('la eliminación del artículo', err);
    return false;
  }
}
async function cloudSaveConfig(cfg) {
  if (!isVerifiedAdmin()) return false;
  LOCAL_WRITE_EPOCH++;
  saveCfg(cfg);
  try {
    await setDoc(doc(fbDb, 'config', 'general'), stripUndefinedDeep(getCfg()), { merge: true });
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    reportCloudWriteError('la configuración', err);
    return false;
  }
}
async function cloudSaveSiteContent(content) {
  if (!isVerifiedAdmin()) return false;
  LOCAL_WRITE_EPOCH++;
  SITE_CONTENT = mergeSiteContent(content);
  saveSiteContent();
  try {
    await setDoc(doc(fbDb, 'config', 'siteContent'), stripUndefinedDeep(SITE_CONTENT));
    FB_DB_ONLINE = true;
    return true;
  } catch (err) {
    reportCloudWriteError('el contenido de la web', err);
    return false;
  }
}
async function cloudAddAdmin(email, name) {
  if (!isVerifiedAdmin()) { notify('Permisos insuficientes'); return false; }
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em) || !isValidDocKey(em)) {
    notify('Introduce un correo electrónico válido');
    return false;
  }
  const data = { email: em, name: String(name || '').trim().slice(0, 120) || em.split('@')[0], role: 'admin', createdAt: new Date().toISOString() };
  try {
    await setDoc(doc(fbDb, 'admins', em), data);
    FB_DB_ONLINE = true;
    if (!CLOUD_ADMINS.some(a => a.email === em)) CLOUD_ADMINS.push(data);
    return true;
  } catch (err) {
    notify('Error guardando admin en Firestore: ' + (err.code || err.message));
    return false;
  }
}
async function cloudRemoveAdmin(email) {
  if (!isVerifiedAdmin()) { notify('Permisos insuficientes'); return false; }
  const em = String(email || '').trim().toLowerCase();
  if (!isValidDocKey(em)) return false;
  if (em === CURRENT_USER?.email) { notify('No puedes revocar tu propia sesión de administrador'); return false; }
  try {
    await deleteDoc(doc(fbDb, 'admins', em));
    CLOUD_ADMINS = CLOUD_ADMINS.filter(a => a.email !== em);
    return true;
  } catch (err) {
    notify('Error eliminando admin en Firestore: ' + (err.code || err.message));
    return false;
  }
}

/* Garantiza que Residencial Cadmia exista y tenga vinculadas sus 45 viviendas (auto-reparación segura) */
async function ensureCadmiaUnitsAndPromos({ persistToCloud = false, forceRepair45 = false } = {}) {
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
      LOCAL_WRITE_EPOCH++;
      try {
        await commitFirestoreOpsBatched(ops);
        dirtyPromos.forEach((_, pid) => {
          FIRESTORE_PROMO_IDS.add(String(pid));
          PENDING_REPAIR_PROMO_IDS.delete(String(pid));
        });
        dirtyUnits.forEach((_, ref) => PENDING_REPAIR_UNIT_REFS.delete(String(ref)));
        FB_DB_ONLINE = true;
        FB_VIVIENDAS_EMPTY = false;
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

async function cloudSeedAll() {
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
    LOCAL_WRITE_EPOCH++;
    await commitFirestoreOpsBatched(ops);
    PROMOS.forEach(p => FIRESTORE_PROMO_IDS.add(String(p.id)));
    FB_DB_ONLINE = true;
    FB_VIVIENDAS_EMPTY = false;
    refreshAllPropertyViews();
    notify(`${PROMOS.length} promociones, ${V.length} viviendas y configuración guardadas en Cloud Firestore`);
    return true;
  } catch (err) {
    reportCloudWriteError('la sincronización completa', err);
    return false;
  }
}

async function syncPublicData() {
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
    FB_DB_ONLINE = true;
    PUBLIC_SYNC_DONE = true;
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
        PROMOS = loadedPromos;
        savePromos();
      }
    }
    if (!vSnap.empty) {
      V = vSnap.docs
        .map(d => migrateLegacyUnit({ ref: d.id, ...d.data() }))
        .filter(x => x && !x.deleted)
        .sort((a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true }));
      FB_VIVIENDAS_EMPTY = false;
      saveV();
    } else {
      FB_VIVIENDAS_EMPTY = true;
    }
    if (!bSnap.empty) {
      BLOG = bSnap.docs
        .map(d => d.data())
        .filter(b => b && !b.deleted)
        .sort((a, b) => Number(b.id) - Number(a.id));
      saveBlog();
      if (window.renderBlogList && JSON.stringify(BLOG) !== prevBlogSig) renderBlogList();
    }
    if (scSnap && scSnap.exists()) {
      SITE_CONTENT = mergeSiteContent(scSnap.data());
      saveSiteContent();
    }
    const canPersist = isVerifiedAdmin();
    if (canPersist) AUTO_REPAIR_RAN = true;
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
    FB_DB_ONLINE = false;
    PUBLIC_SYNC_DONE = true;
    await ensureCadmiaUnitsAndPromos({ persistToCloud: false });
    if (releasePrerenderedHome()) refreshAllPropertyViews();
  }
}

async function syncProtectedData() {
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
      FB_DB_ONLINE = true;
      SOLS = sSnap.docs
        .map(d => d.data())
        .filter(s => s && !s.deleted && !s.clientHistoryOnly)
        .sort((a, b) => String(b.id).localeCompare(String(a.id)));
      SUBS = (subSnap?.docs || [])
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(s => s && s.email)
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
      CLOUD_ADMINS = aSnap.docs.map(d => ({ email: d.id, ...d.data() }));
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
        FB_DB_ONLINE = true;
        SOLS = [...mergedById.values()];
      }
      await loadVisitsForClient(curEm);
    }
  } catch (_) {}
}

/* ==========================================================================
   VISITAS · huecos (visitSlots) e invitaciones (visitInvites)
   Reglas en firestore.rules · lógica pura en src/visits.js
   ========================================================================== */
let VISIT_SLOTS = [];      // admin: huecos recientes y futuros · cliente: huecos de las promociones de sus invitaciones
let VISIT_INVITES = [];    // admin: todas · cliente: solo las suyas (mismo correo verificado)
let VISITS_LOADED = false;
let VISITS_LOAD_ERROR = '';  // código del último fallo al cargar (p. ej. permission-denied si faltan las reglas)
const visitsLoadErrorHtml = forAdmin => {
  const denied = VISITS_LOAD_ERROR === 'permission-denied';
  const msg = forAdmin
    ? (denied
      ? 'Firestore no permite leer las visitas: falta <b>publicar las reglas nuevas</b>. Firebase Console → Firestore Database → Reglas → pega el contenido completo de <code>firestore.rules</code> → <b>Publicar</b>. Después pulsa «Reintentar».'
      : `No se pudieron cargar las visitas (${esc(VISITS_LOAD_ERROR || 'sin conexión')}). Comprueba la conexión y pulsa «Reintentar».`)
    : 'Ahora mismo no podemos mostrar tus visitas. Inténtalo de nuevo en unos minutos o contacta con nosotros.';
  return `<div class="panel"><p class="m" style="margin-bottom:10px">${msg}</p><button type="button" class="btn sm" data-visits-retry>Reintentar</button></div>`;
};
const VISIT_HISTORY_DAYS = 90;

const visitDocData = d => ({ ...d.data(), id: d.id });

let VISITS_ADMIN_INFLIGHT = null;
let VISITS_LOADED_AT = 0;          // última carga completa del admin
function loadVisitsForAdmin({ reconcile = true } = {}) {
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

async function loadVisitsForClient(email) {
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

const getClientInviteFor = (solId, ref) => VISIT_INVITES.find(i => i.id === inviteIdFor(solId, ref)) || null;
const getSlotById = id => VISIT_SLOTS.find(sl => sl.id === id) || null;

/**
 * Admin: alinea el estado de cada vivienda con su invitación (el candidato reserva o cancela
 * desde su Área de clientes y no puede modificar candidaturas): reservada → «Visita programada»,
 * pendiente → «Programar visita». Guarda en Firestore y Google Sheets solo lo que cambia.
 */
function reconcileVisitStatuses() {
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
function visitGroupInfo(groupId, inv = null) {
  if (isStandaloneVisitGroup(groupId)) {
    const u = V.find(x => isStandaloneUnit(x) && visitGroupIdFor(x) === groupId);
    return { id: groupId, name: u ? `Vivienda ${u.ref}` : (inv?.promoName || 'Vivienda independiente'), location: u?.ubicacion || '' };
  }
  const p = PROMOS.find(x => x.id === groupId);
  return { id: groupId, name: p?.name || inv?.promoName || '', location: p?.location || '' };
}
function visitGroupsForAdmin() {
  return [
    ...PROMOS.map(p => ({ id: p.id, name: p.name })),
    ...V.filter(u => u && !u.deleted && isStandaloneUnit(u))
      .map(u => ({ id: visitGroupIdFor(u), name: `Vivienda ${u.ref}${u.ubicacion ? ` · ${u.ubicacion}` : ''} (independiente)` }))
  ];
}

async function ensureVisitInvite(sol, ref) {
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
async function closeVisitInvite(inviteId, status = INVITE_STATES.CANCELLED) {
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

const hasLiveSyncForVisits = () => Boolean(getCfg().appsScriptUrl);


/** Admin: cierra todas las invitaciones abiertas de una candidatura (alquilada, rechazada o archivada). */
function closeSolVisitInvites(sol, doneRef = '') {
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
async function bookVisitSlot(invite, slot) {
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
async function cancelVisitBooking(invite) {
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

/* Detección de entrada por Código QR (?qr=1 o ?ref=REF-XX) */
const urlParams = new URLSearchParams(location.search);
if (urlParams.get('qr') || urlParams.get('utm_source') === 'qr') {
  STATS.qrScans = (STATS.qrScans || 0) + 1;
  saveStats();
}
const rawUrlRef = String(urlParams.get('ref') || '').trim().toUpperCase();
if (/^[A-Z0-9-]{2,24}$/.test(rawUrlRef) && !location.hash) {
  location.hash = 'ficha/' + encodeURIComponent(rawUrlRef);
}



/* ==========================================================================
   GENERADOR DE CÓDIGOS QR REALES ISO/IEC 18004 (Versiones 1-10, Nivel M, 100% Escaneables)
   ========================================================================== */
const QR_ENGINE = (() => {
  const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x; GF_LOG[x] = i;
    x <<= 1; if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  const gfMul = (a, b) => (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;

  const rsEncode = (data, nsym) => {
    let g = [1];
    for (let i = 0; i < nsym; i++) {
      const ng = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) {
        ng[j] ^= g[j];
        ng[j + 1] ^= gfMul(g[j], GF_EXP[i]);
      }
      g = ng;
    }
    const res = data.concat(new Array(nsym).fill(0));
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef) for (let j = 1; j < g.length; j++) res[i + j] ^= gfMul(g[j], coef);
    }
    return res.slice(data.length);
  };

  // [ver, data_cw, ec_per_block, g1b, g1d, g2b, g2d, aligns]
  const SPECS = [
    null,
    [1,  16, 10, 1, 16, 0,  0, []],
    [2,  28, 16, 1, 28, 0,  0, [6, 18]],
    [3,  44, 26, 1, 44, 0,  0, [6, 22]],
    [4,  64, 18, 2, 32, 0,  0, [6, 26]],
    [5,  86, 24, 2, 43, 0,  0, [6, 30]],
    [6, 108, 16, 4, 27, 0,  0, [6, 34]],
    [7, 124, 18, 4, 31, 0,  0, [6, 22, 38]],
    [8, 154, 22, 2, 38, 2, 39, [6, 24, 42]],
    [9, 182, 22, 3, 36, 2, 37, [6, 26, 46]],
    [10,216, 26, 4, 43, 1, 44, [6, 28, 50]]
  ];

  const bchFmt = d5 => {
    let d = d5 << 10;
    for (let i = 4; i >= 0; i--) if (d & (1 << (i + 10))) d ^= 0x537 << i;
    return ((d5 << 10) | d) ^ 0x5412;
  };
  const bchVer = v => {
    let d = v << 12;
    for (let i = 5; i >= 0; i--) if (d & (1 << (i + 12))) d ^= 0x1f25 << i;
    return (v << 12) | d;
  };
  const maskFn = (m, r, c) => {
    switch (m) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  function encode(text) {
    const raw = new TextEncoder().encode(String(text || 'https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/'));
    let spec = null;
    for (let v = 1; v <= 10; v++) {
      const s = SPECS[v], ccBits = v <= 9 ? 8 : 16;
      if (4 + ccBits + raw.length * 8 <= s[1] * 8) { spec = s; break; }
    }
    if (!spec) spec = SPECS[10];
    const [ver, dataCw, ecPb, g1b, g1d, g2b, g2d, aligns] = spec;
    const size = ver * 4 + 17;
    const maxBytes = Math.floor((dataCw * 8 - 4 - (ver <= 9 ? 8 : 16)) / 8);
    const bytes = raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;

    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) push(b, 8);
    const capBits = dataCw * 8;
    push(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let p = 0; bits.length < capBits; p++) push(p & 1 ? 0x11 : 0xec, 8);

    const cws = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cws.push(v);
    }

    const blocks = [], ecs = [];
    let off = 0;
    for (let i = 0; i < g1b; i++) { const b = cws.slice(off, off + g1d); off += g1d; blocks.push(b); ecs.push(rsEncode(b, ecPb)); }
    for (let i = 0; i < g2b; i++) { const b = cws.slice(off, off + g2d); off += g2d; blocks.push(b); ecs.push(rsEncode(b, ecPb)); }

    const finalCw = [];
    const maxD = Math.max(...blocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) finalCw.push(b[i]);
    for (let i = 0; i < ecPb; i++) for (const e of ecs) finalCw.push(e[i]);

    const mat = Array.from({ length: size }, () => new Uint8Array(size));
    const isFn = Array.from({ length: size }, () => new Uint8Array(size));
    const setFn = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) { mat[r][c] = v ? 1 : 0; isFn[r][c] = 1; } };
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onB = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inI = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r0 + dr, c0 + dc, inO && (onB || inI));
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    for (const r of aligns) for (const c of aligns) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    for (let i = 0; i < 9; i++) if (i !== 6) { setFn(8, i, 0); setFn(i, 8, 0); }
    for (let i = 0; i < 8; i++) { setFn(8, size - 1 - i, 0); setFn(size - 1 - i, 8, 0); }
    setFn(size - 8, 8, 1);
    if (ver >= 7) {
      const vb = bchVer(ver);
      for (let i = 0; i < 18; i++) {
        const bit = (vb >> i) & 1;
        setFn((i / 3) | 0, size - 11 + (i % 3), bit);
        setFn(size - 11 + (i % 3), (i / 3) | 0, bit);
      }
    }

    const dataBits = [];
    for (const cw of finalCw) for (let b = 7; b >= 0; b--) dataBits.push((cw >> b) & 1);
    let bi = 0, up = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let k = 0; k < size; k++) {
        const r = up ? size - 1 - k : k;
        for (let dc = 0; dc >= -1; dc--) {
          const c = col + dc;
          if (!isFn[r][c]) mat[r][c] = bi < dataBits.length ? dataBits[bi++] : 0;
        }
      }
      up = !up;
    }

    const putFmt = (g, m) => {
      const fmt = bchFmt((0b00 << 3) | m);
      for (let i = 0; i < 6; i++) g[8][i] = (fmt >> (14 - i)) & 1;
      g[8][7] = (fmt >> 8) & 1; g[8][8] = (fmt >> 7) & 1; g[7][8] = (fmt >> 6) & 1;
      for (let i = 0; i < 6; i++) g[5 - i][8] = (fmt >> (5 - i)) & 1;
      for (let i = 0; i < 7; i++) g[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) g[8][size - 8 + i] = (fmt >> (7 - i)) & 1;
    };

    let best = null, bestPen = 1e9;
    for (let m = 0; m < 8; m++) {
      const g = mat.map(row => row.slice());
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!isFn[r][c] && maskFn(m, r, c)) g[r][c] ^= 1;
      putFmt(g, m);
      let pen = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let rc = 1;
        for (let c = 0; c < size; c++) {
          dark += g[r][c];
          if (c > 0) {
            if (g[r][c] === g[r][c - 1]) { rc++; if (rc === 5) pen += 3; else if (rc > 5) pen += 1; } else rc = 1;
          }
        }
      }
      for (let c = 0; c < size; c++) {
        let rc = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === g[r - 1][c]) { rc++; if (rc === 5) pen += 3; else if (rc > 5) pen += 1; } else rc = 1;
        }
      }
      for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
        const s2 = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1];
        if (s2 === 0 || s2 === 4) pen += 3;
      }
      pen += Math.abs(((dark * 20) / (size * size) | 0) - 10) * 10;
      if (pen < bestPen) { bestPen = pen; best = g; }
    }
    return best;
  }
  return { encode };
})();

const QR_SVG_CACHE = new Map();
function makeQrSvg(text, label = '', sublabel = '') {
  const cacheKey = `${text}\u0000${label}\u0000${sublabel}`;
  const cached = QR_SVG_CACHE.get(cacheKey);
  if (cached) return cached;
  const grid = QR_ENGINE.encode(text);
  const n = grid.length, q = 4, total = n + q * 2;
  const parts = [];
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!grid[r][c]) { c++; continue; }
      const c0 = c;
      while (c < n && grid[r][c]) c++;
      const run = c - c0;
      parts.push(`M${c0 + q} ${r + q}h${run}v1h-${run}z`);
    }
  }
  const extraH = label ? (sublabel ? 7.2 : 4.8) : 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total + extraH}" shape-rendering="crispEdges" role="img" aria-label="Código QR ${esc(label || text)}">
    <rect width="100%" height="100%" fill="#ffffff"/>
    <path fill="#2b3844" d="${parts.join('')}"/>
    ${label ? `<rect x="${q}" y="${total + 0.2}" width="${n}" height="0.32" fill="#4f7d17"/><text x="${total / 2}" y="${total + 3.0}" text-anchor="middle" font-family="Plus Jakarta Sans,Helvetica,Arial,sans-serif" font-size="2.0" font-weight="700" fill="#2b3844">${esc(label)}</text>` : ''}
    ${sublabel ? `<text x="${total / 2}" y="${total + 5.4}" text-anchor="middle" font-family="Plus Jakarta Sans,Helvetica,Arial,sans-serif" font-size="1.25" font-weight="600" fill="#4f7d17">${esc(sublabel)}</text>` : ''}
  </svg>`;
  if (QR_SVG_CACHE.size >= 120) QR_SVG_CACHE.clear();
  QR_SVG_CACHE.set(cacheKey, svg);
  return svg;
}

function downloadQrSvg(text, filename, label = '', sublabel = '') {
  const svgStr = makeQrSvg(text, label, sublabel);
  const a = document.createElement('a');
  a.download = filename + '.svg';
  a.href = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1200);
  notify('QR vectorial descargado (' + filename + '.svg)');
}

function downloadQrPng(text, filename, label = '', sublabel = '') {
  const svgStr = makeQrSvg(text, label, sublabel);
  const img = new Image();
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  img.onerror = () => {
    URL.revokeObjectURL(url);
    notify('No se pudo generar la imagen PNG del QR');
  };
  img.onload = () => {
    const vb = svgStr.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const ratio = vb ? Number(vb[2]) / Number(vb[1]) : 1;
    const canvas = document.createElement('canvas');
    canvas.width = 1200; canvas.height = Math.round(1200 * ratio);
    const c2 = canvas.getContext('2d');
    c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, canvas.width, canvas.height);
    c2.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const a = document.createElement('a');
    a.download = filename + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    notify('QR descargado en alta resolución (' + filename + '.png)');
  };
  img.src = url;
}

/* Normalización y validación de DNI / NIE / Pasaporte importada desde src/security.js */

/* ==========================================================================
   CABECERA DE USUARIO Y DESPLEGABLE DINÁMICO POR ROL (Sin enlaces admin visibles)
   ========================================================================== */
function updateUserHeader() {
  const btn = $('userBtn');
  const lbl = $('userBtnLabel');
  const menu = $('userMenu');

  if (!CURRENT_USER) {
    btn.classList.remove('is-admin');
    lbl.innerHTML = !AUTH_INITIALIZED
      ? `${ICO('user')} <span class="lbl-full">Verificando…</span><span class="lbl-short">…</span>`
      : `${ICO('user')} <span class="lbl-full">Iniciar sesión</span><span class="lbl-short">Acceder</span>`;
    menu.classList.remove('open');
    menu.innerHTML = '';
    btn.setAttribute('aria-expanded', 'false');
    return;
  }

  const isAdmin = isVerifiedAdmin();
  btn.classList.toggle('is-admin', isAdmin);
  lbl.innerHTML = `${ICO(isAdmin ? 'shield' : 'user')} <span>${esc((CURRENT_USER.name || 'Usuario').split(' ')[0])}</span> ${ICO('chevron')}`;

  if (isAdmin) {
    menu.innerHTML = `
      <div class="user-menu-head">
        <b>${esc(CURRENT_USER.name)}</b>
        <small>${esc(CURRENT_USER.email)}</small>
        <span class="role-tag">Administrador</span>
      </div>
      <a href="#admin/promociones" data-menu-close>${ICO('building')} Promociones</a>
      <a href="#admin/inventario" data-menu-close>${ICO('building')} Inventario</a>
      <a href="#admin/candidatos" data-menu-close>${ICO('users')} Candidaturas y Solvencia</a>
      <a href="#admin/visitas" data-menu-close>${ICO('clock')} Visitas</a>
      <a href="#admin/archivo" data-menu-close>${ICO('file')} Archivo</a>
      <a href="#admin/suscriptores" data-menu-close>${ICO('bell')} Suscriptores (Alertas)</a>
      <a href="#admin/qrs" data-menu-close>${ICO('qr')} Generador Códigos QR</a>
      <a href="#admin/blog" data-menu-close>${ICO('edit')} Consejos / Blog</a>
      <a href="#admin/web" data-menu-close>${ICO('file')} Contenido Web y Textos</a>
      <a href="#admin/usuarios" data-menu-close>${ICO('lock')} Usuarios y Roles</a>
      <a href="#admin/config" data-menu-close>${ICO('sliders')} Integraciones y Google Sheets</a>
      <hr>
      <a href="#area-clientes" data-menu-close>${ICO('search')} Área de clientes (vista candidato)</a>
      <button type="button" class="danger" id="menuLogoutBtn">${ICO('logout')} Cerrar sesión</button>
    `;
  } else {
    const needsVerify = CURRENT_USER.emailVerified !== true;
    menu.innerHTML = `
      <div class="user-menu-head">
        <b>${esc(CURRENT_USER.name)}</b>
        <small>${esc(CURRENT_USER.email)}</small>
        ${needsVerify
          ? '<span class="role-tag" style="background:var(--warn-tx)">Verifica tu correo</span>'
          : '<span class="role-tag">Área de clientes</span>'}
      </div>
      <a href="#area-clientes" data-menu-close>${ICO('file')} ${needsVerify ? 'Verificar correo / Mis solicitudes' : 'Mis solicitudes'}</a>
      <a href="#area-clientes/visitas" data-menu-close>${ICO('clock')} Mis visitas</a>
      <a href="#area-clientes/historial" data-menu-close>${ICO('clock')} Historial</a>
      <a href="#contacto" data-menu-close>${ICO('plus')} Nueva candidatura</a>
      <hr>
      <button type="button" class="danger" id="menuLogoutBtn">${ICO('logout')} Cerrar sesión</button>
    `;
  }

  const logoutBtn = $('menuLogoutBtn');
  if (logoutBtn) {
    logoutBtn.onclick = async () => {
      try { await signOut(fbAuth); } catch (_) {}
      setSession(null);
      if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
      notify('Sesión cerrada');
      if (location.hash.startsWith('#admin')) location.hash = 'inicio';
      else {
        route({ silent: true });
        refreshAllPropertyViews();
      }
    };
  }
}

function openAuthModal(defaultEmail = '', { startInSignup = false } = {}) {
  let isSignup = Boolean(startInSignup);
  const draw = () => {
    $('dlg').classList.remove('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3>${isSignup ? 'Crear cuenta de candidato' : 'Acceso de Usuario'}</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <p class="m" style="margin-bottom:14px">${isSignup
        ? 'Regístrate para consultar el estado de tus solicitudes desde cualquier dispositivo.'
        : 'Inicia sesión con tu cuenta de Google o correo para consultar tu candidatura o gestionar la promoción.'}</p>
      <button type="button" class="btn btn-google" id="modalGoogleBtn">${GOOGLE_ICON} Continuar con Google</button>
      <div class="auth-sep">o con correo y contraseña</div>
      <form id="modalLoginForm">
        ${isSignup ? `<label>Nombre y apellidos<input id="mLoginName" required maxlength="120" autocomplete="name" autocapitalize="words" placeholder="Tu nombre completo"></label>` : ''}
        <label>Correo electrónico
          <input id="mLoginEmail" type="email" autocomplete="email" maxlength="160" required value="${esc(defaultEmail)}" placeholder="tu@correo.com">
        </label>
        <label>Contraseña
          <input id="mLoginPass" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" required minlength="${isSignup ? 8 : 6}" maxlength="128" placeholder="${isSignup ? 'Mínimo 8 caracteres' : 'Tu contraseña'}">
        </label>
        <div class="err-txt" id="mLoginErr" style="margin-bottom:10px" hidden></div>
        <button class="btn" id="mLoginSubmit" style="width:100%" type="submit">${isSignup ? 'Crear cuenta' : 'Entrar'}</button>
      </form>
      <div style="display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:12px;font-size:.82rem">
        ${!isSignup ? `<button type="button" id="mForgotPassBtn" style="background:none;border:0;color:var(--mut);font-weight:600;cursor:pointer;text-decoration:underline">¿Has olvidado tu contraseña?</button>` : ''}
        <button type="button" id="toggleAuthMode" style="background:none;border:0;color:var(--b1);font-weight:700;cursor:pointer">
          ${isSignup ? '¿Ya tienes cuenta? Inicia sesión' : '¿Primera vez? Crear cuenta de candidato'}
        </button>
      </div>
    `;
    safeShowModal($('dlg'));

    $('toggleAuthMode').onclick = () => { isSignup = !isSignup; draw(); };

    const forgotBtn = $('mForgotPassBtn');
    if (forgotBtn) {
      forgotBtn.onclick = async () => {
        if ($('mLoginErr')) $('mLoginErr').hidden = true;
        const res = await requestPasswordReset($('mLoginEmail')?.value || '');
        if (!res.ok) {
          if ($('mLoginErr')) {
            $('mLoginErr').textContent = res.msg;
            $('mLoginErr').hidden = false;
          }
        } else {
          notify(res.msg);
        }
      };
    }

    $('modalGoogleBtn').onclick = () => {
      const gBtn = $('modalGoogleBtn');
      gBtn.disabled = true;
      signInWithGoogle(user => {
        if ($('dlg')?.open) $('dlg').close();
        const isAdm = isVerifiedAdmin();
        notify(isAdm
          ? `Bienvenido, ${user.name}. Desplegable de administración activado.`
          : `Bienvenido, ${user.name}`);
        if (isClientAreaHash(location.hash) || location.hash.startsWith('#admin') || location.hash.startsWith('#ficha')) route({ silent: true });
        else refreshAllPropertyViews();
        if (isAdm) {
          requestAnimationFrame(() => {
            $('userMenu')?.classList.add('open');
            $('userBtn')?.setAttribute('aria-expanded', 'true');
          });
        }
      }).finally(() => { if (gBtn) gBtn.disabled = false; });
    };

    $('modalLoginForm').onsubmit = async e => {
      e.preventDefault();
      if ($('mLoginErr')) $('mLoginErr').hidden = true;
      const btn = $('mLoginSubmit');
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = isSignup ? 'Creando cuenta…' : 'Entrando…';

      const res = isSignup
        ? await registerWithEmail($('mLoginName')?.value || '', $('mLoginEmail')?.value || '', $('mLoginPass')?.value || '')
        : await loginUser($('mLoginEmail')?.value || '', $('mLoginPass')?.value || '');

      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = prevText; }
        if ($('mLoginErr')) {
          $('mLoginErr').textContent = res.msg;
          $('mLoginErr').hidden = false;
        }
        return;
      }
      if ($('dlg')?.open) $('dlg').close();
      if (res.needsVerification) {
        notify(isSignup
          ? `Cuenta creada. Verifica el enlace enviado a ${res.user.email} para activar tu acceso.`
          : `Verifica tu correo (${res.user.email}) para acceder a tus datos privados.`);
        if (!isClientAreaHash(location.hash)) location.hash = 'mi-solicitud';
        else route({ silent: true });
        return;
      }
      const isAdm = isVerifiedAdmin();
      notify(isAdm
        ? `Bienvenido, ${res.user.name}. Desplegable de administración activado.`
        : `Bienvenido, ${res.user.name}`);
      if (isClientAreaHash(location.hash) || location.hash.startsWith('#admin') || location.hash.startsWith('#ficha')) route({ silent: true });
      else refreshAllPropertyViews();
      if (isAdm) {
        requestAnimationFrame(() => {
          $('userMenu')?.classList.add('open');
          $('userBtn')?.setAttribute('aria-expanded', 'true');
        });
      }
    };
  };
  draw();
}

const ensureClientMenu = () => {
  const menu = $('clientAreaMenu');
  if (!menu || menu.childElementCount) return menu;
  menu.innerHTML = `
    <a class="client-opt" id="clientOptSolicitudes" href="#area-clientes" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h.01M13 12h2M9 16h.01M13 16h2"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Mis solicitudes</b>
        <small class="client-opt-sub">Consulta el estado actual de tus candidaturas en curso en Deltacor.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>
    <hr class="client-sep">
    <a class="client-opt" id="clientOptVisitas" href="#area-clientes/visitas" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Mis visitas</b>
        <small class="client-opt-sub">Elige día y hora para visitar tus viviendas preseleccionadas.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>
    <hr class="client-sep">
    <a class="client-opt" id="clientOptHistorial" href="#area-clientes/historial" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Historial</b>
        <small class="client-opt-sub">Recopila tus solicitudes pasadas, cerradas o archivadas.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>`;
  return menu;
};
const closeClientMenu = () => {
  $('clientAreaMenu')?.classList.remove('open');
  $('clientAreaBtn')?.setAttribute('aria-expanded', 'false');
};
const positionClientMenu = () => {
  const menu = $('clientAreaMenu');
  const btn = $('clientAreaBtn');
  const nav = btn?.closest('.nav');
  if (!menu || !btn || !nav) return;
  if (window.innerWidth <= 1150) {
    menu.style.left = '';
    menu.style.right = '';
    return;
  }
  const navRect = nav.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  const menuW = Math.min(392, window.innerWidth - 24);
  const desiredLeft = btnRect.right - navRect.left - menuW;
  const clampedLeft = Math.max(12, Math.min(navRect.width - menuW - 12, desiredLeft));
  menu.style.left = `${Math.round(clampedLeft)}px`;
  menu.style.right = 'auto';
};

if ($('clientAreaBtn')) {
  $('clientAreaBtn').onclick = e => {
    e.preventDefault();
    e.stopPropagation();
    window.__closeFloatingChat?.();
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    if (window.innerWidth <= 1150) {
      $('nl')?.classList.remove('open');
      $('bur')?.setAttribute('aria-expanded', 'false');
    }
    const menu = ensureClientMenu();
    if (!menu) return;
    const willOpen = !menu.classList.contains('open');
    if (willOpen) {
      positionClientMenu();
      menu.classList.add('open');
      $('clientAreaBtn').setAttribute('aria-expanded', 'true');
    } else {
      closeClientMenu();
    }
  };
}
{
  let cmResizeRaf = 0;
  window.addEventListener('resize', () => {
    if (!$('clientAreaMenu')?.classList.contains('open') || cmResizeRaf) return;
    cmResizeRaf = requestAnimationFrame(() => { cmResizeRaf = 0; positionClientMenu(); });
  }, { passive: true });
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('clientAreaMenu')?.classList.contains('open')) {
    closeClientMenu();
    $('clientAreaBtn')?.focus();
  }
});

$('userBtn').onclick = e => {
  e.stopPropagation();
  window.__closeFloatingChat?.();
  closeClientMenu();
  $('nl')?.classList.remove('open');
  $('bur')?.setAttribute('aria-expanded', 'false');
  if (!CURRENT_USER) {
    openAuthModal();
  } else {
    const open = $('userMenu').classList.toggle('open');
    $('userBtn').setAttribute('aria-expanded', open);
  }
};

document.addEventListener('click', e => {
  if (!e.target.closest('.nav-acts') || e.target.closest('[data-menu-close]')) {
    $('userMenu').classList.remove('open');
    $('userBtn').setAttribute('aria-expanded', 'false');
  }
  if ((!e.target.closest('#clientAreaMenu') && !e.target.closest('#clientAreaBtn')) || e.target.closest('[data-client-close]')) {
    closeClientMenu();
  }
  if (!e.target.closest('header')) {
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
  }
});

/* ==========================================================================
   NAVEGACIÓN PÚBLICA (100% limpia, sin enlaces de administración visibles)
   ========================================================================== */
const NAV_ITEMS = [
  ['inicio', 'Inicio'],
  ['promociones', 'Promociones'],
  ['viviendas', 'Viviendas'],
  ['alzado', 'Alzado'],
  ['condiciones', 'Condiciones'],
  ['quienes', 'Quiénes somos'],
  ['consejos', 'Consejos'],
  ['contacto', 'Solicitar'],
  ['area-clientes', 'Área de clientes']
];
if ($('nl').children.length !== NAV_ITEMS.length) {
  $('nl').innerHTML = NAV_ITEMS.map(r => r[0] === 'area-clientes'
    ? `<a href="#area-clientes" data-r="area-clientes" id="clientAreaBtn" class="nav-client-btn" aria-expanded="false" aria-haspopup="true" aria-controls="clientAreaMenu">${r[1]} <svg class="nav-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></a>`
    : `<a href="#${r[0]}" data-r="${r[0]}">${r[1]}</a>`).join('');
} else {
  const navVivInit = $('nl').querySelector('a[data-r="viviendas"]');
  if (navVivInit) navVivInit.textContent = 'Viviendas';
}

const MAX_SEL_UNITS = 10;
let SEL = [];
let CMP = [];

function addUnitsToSelection(refs) {
  const list = Array.isArray(refs) ? refs : [refs];
  SEL = SEL.filter(r => V.some(v => v.ref === r && isUnitBookable(v)));
  let added = 0;
  let capped = false;
  for (const raw of list) {
    const r = String(raw || '').trim().toUpperCase();
    if (!r || SEL.includes(r)) continue;
    const unit = V.find(v => v.ref === r);
    if (!unit || !isUnitBookable(unit)) continue;
    if (SEL.length >= MAX_SEL_UNITS) {
      capped = true;
      break;
    }
    SEL.push(r);
    added++;
  }
  return { added, capped };
}

const FAV_STORAGE_KEY = 'dc-favs-v1';
function loadFavs() {
  const parsed = safeGetJson(localStorage, FAV_STORAGE_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return [...new Set(parsed.filter(r => typeof r === 'string' && r.trim()).map(r => r.trim().toUpperCase()))].slice(0, 40);
}
function saveFavs() {
  safeSetItem(localStorage, FAV_STORAGE_KEY, JSON.stringify(FAVS));
}
let FAVS = loadFavs();

function syncFavUi() {
  if (PUBLIC_SYNC_DONE) {
    const pubRefs = new Set(getPublicUnits('ALL').map(v => v.ref));
    const cleaned = FAVS.filter(r => pubRefs.has(r));
    if (cleaned.length !== FAVS.length) {
      FAVS = cleaned;
      saveFavs();
    }
  }
  document.querySelectorAll('[data-fav]').forEach(btn => {
    const ref = btn.dataset.fav;
    const on = FAVS.includes(ref);
    if (btn.classList.contains('on') !== on) btn.classList.toggle('on', on);
    const pressedStr = String(on);
    if (btn.getAttribute('aria-pressed') !== pressedStr) btn.setAttribute('aria-pressed', pressedStr);
    const nextTitle = on ? 'Quitar de favoritas' : 'Guardar en favoritas';
    if (btn.title !== nextTitle) btn.title = nextTitle;
    const lbl = btn.querySelector('.fav-lbl');
    const nextLbl = on ? ' Guardada' : ' Favorita';
    if (lbl && lbl.textContent !== nextLbl) lbl.textContent = nextLbl;
  });
  if ($('favCountChip') && $('favCountChip').textContent !== String(FAVS.length)) {
    $('favCountChip').textContent = String(FAVS.length);
  }
}

function toggleFav(ref) {
  const clean = String(ref || '').trim().toUpperCase();
  if (!clean || !V.some(v => v.ref === clean)) return;
  const had = FAVS.includes(clean);
  if (had) {
    FAVS = FAVS.filter(r => r !== clean);
  } else {
    if (FAVS.length >= 20) {
      notify('Puedes guardar hasta 20 viviendas favoritas');
      return;
    }
    FAVS = [...FAVS, clean];
  }
  saveFavs();
  syncFavUi();
  if (location.hash === '#viviendas' && typeof renderCatalog === 'function') renderCatalog();
  notify(had ? `${clean} eliminada de tus favoritas` : `${clean} guardada en tus favoritas`);
}

const DOC_CHK_KEY = 'dc-doc-chk-v1';
const DOC_PROFILES = {
  asalariado: {
    label: 'Asalariado',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de todos los titulares mayores de edad' },
      { id: 'contrato', text: 'Contrato de trabajo indefinido (o antigüedad demostrable)' },
      { id: 'nominas', text: '3 últimas nóminas (la renta no debe superar el 40 % de los ingresos netos)' },
      { id: 'vida', text: 'Informe de Vida Laboral actualizado (Tesorería SS)' },
      { id: 'irpf', text: 'Última declaración de la Renta (IRPF) o certificado de retenciones' }
    ]
  },
  autonomo: {
    label: 'Autónomo',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de todos los titulares' },
      { id: 'alta', text: 'Alta en RETA / Modelo 036-037 y últimos recibos de cuota' },
      { id: 'irpf', text: 'Última declaración anual de la Renta (Modelo 100)' },
      { id: 'trim', text: 'Modelos trimestrales del año en curso (130/131 y 303 de IVA)' },
      { id: 'banco', text: 'Extracto bancario reciente que refleje estabilidad de ingresos' }
    ]
  },
  avalista: {
    label: 'Con avalista',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de titulares y del avalista solidario' },
      { id: 'ing_tit', text: 'Justificante de ingresos, beca o contrato de los titulares' },
      { id: 'ing_av', text: '3 últimas nóminas o IRPF del avalista (que cubra el criterio del 40 %)' },
      { id: 'vida_av', text: 'Contrato laboral o Vida Laboral actualizada del avalista' },
      { id: 'aval_alt', text: 'Opcional: pre-aprobación de aval bancario o seguro de caución' }
    ]
  }
};
function loadDocChecks() {
  const parsed = safeGetJson(localStorage, DOC_CHK_KEY, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}
function saveDocChecks(map) {
  safeSetItem(localStorage, DOC_CHK_KEY, JSON.stringify(map || {}));
}

function formatWaPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D+/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 9 && /^[6789]/.test(digits)) digits = '34' + digits;
  if (digits.length < 9 || digits.length > 15) return '';
  return digits;
}


function openWaitlistModal(unit) {
  if (!unit) return;
  const dlg = $('dlg');
  if (!dlg) return;
  dlg.oncancel = null;
  dlg.classList.remove('wide');
  const promo = getPromoById(unit.promoId);
  const savedChat = safeGetJson(sessionStorage, 'inv-chat-user-v1', {});
  const preName = (CURRENT_USER?.name || savedChat?.name || '').trim();
  const preEmail = (CURRENT_USER?.email || savedChat?.email || '').trim();
  const prePhone = (savedChat?.phone || '').trim();
  const safeRef = esc(unit.ref);
  const safeSt = ['D', 'R', 'A', 'C', 'P'].includes(unit.st) ? unit.st : 'R';
  const standalone = isStandaloneUnit(unit);
  const origin = unitOrigin(unit);
  const placeTxt = unitPlaceLabel(unit, floorFullLabel);
  const inOriginTxt = standalone ? '' : ` en ${origin}`;

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px">
      <div>
        <h3>Lista de espera · ${safeRef}</h3>
        <p class="m" style="margin-top:2px">${esc(origin)} · ${esc(unit.nombre || unitRoomsShort(unit))} (${eur(unit.r)}/mes · ${stLabel(safeSt)})</p>
      </div>
      <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
    </div>
    <p class="m" style="margin-bottom:12px">Si esta vivienda vuelve a quedar disponible —o se libera una unidad similar${esc(inOriginTxt)}— te avisaremos por correo de forma prioritaria.</p>
    <form id="waitlistForm" novalidate>
      <input type="text" name="wl_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="row">
        <label>Nombre y apellidos *<input id="wlName" required maxlength="120" value="${esc(preName)}" placeholder="Tu nombre completo"></label>
        <label>Email de aviso *<input id="wlEmail" type="email" required maxlength="160" value="${esc(preEmail)}" placeholder="tu@email.com"></label>
      </div>
      <label>Teléfono (opcional, para aviso rápido)<input id="wlPhone" type="tel" maxlength="24" value="${esc(prePhone)}" placeholder="600 000 000"></label>
      <label class="ck" style="margin-top:8px"><input type="checkbox" id="wlSimilar" checked><span>Avísame también si queda libre ${isNaveUnit(unit) ? 'otra nave similar' : 'otra vivienda similar'} (${esc(unitRoomsShort(unit))}${esc(inOriginTxt)})</span></label>
      <label class="ck" style="margin-top:6px"><input type="checkbox" id="wlRgpd" required><span>Acepto recibir este aviso puntual de disponibilidad conforme a la <a href="#privacidad" data-close-dlg style="color:var(--b1)">Política de Privacidad</a>.</span></label>
      <div id="wlErr" class="m" style="color:var(--bad-tx);margin-top:6px" hidden></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;flex-wrap:wrap">
        <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
        <button type="submit" class="btn sm" id="wlSubmitBtn">${ICO('bell')} Apuntarme al aviso</button>
      </div>
    </form>`;
  safeShowModal(dlg);

  $('waitlistForm').onsubmit = async e => {
    e.preventDefault();
    const fm = e.target;
    if (fm.wl_hp && fm.wl_hp.value) return;
    const errEl = $('wlErr');
    errEl.hidden = true;
    const name = $('wlName').value.trim().slice(0, 120);
    const email = $('wlEmail').value.trim().toLowerCase().slice(0, 160);
    const phone = $('wlPhone').value.trim().slice(0, 24);
    const similar = $('wlSimilar').checked;
    if (name.length < 2) {
      errEl.textContent = 'Introduce tu nombre para poder avisarte.';
      errEl.hidden = false;
      $('wlName').focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      errEl.textContent = 'Introduce un correo electrónico válido.';
      errEl.hidden = false;
      $('wlEmail').focus();
      return;
    }
    if (!$('wlRgpd').checked) {
      errEl.textContent = 'Debes aceptar el aviso de privacidad para continuar.';
      errEl.hidden = false;
      return;
    }
    const lim = checkRateLimit('waitlist', 8000);
    if (!lim.allowed) {
      errEl.textContent = `Espera ${lim.waitSec}s antes de enviar otro aviso.`;
      errEl.hidden = false;
      return;
    }
    const btn = $('wlSubmitBtn');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      safeSetItem(sessionStorage, 'inv-chat-user-v1', JSON.stringify({ name, email, phone }));
    } catch {}
    const waitlistUnitInfo = [unit.ref, origin, placeTxt, unitRoomsShort(unit), `${eur(unit.r)}/mes (Estado actual: ${stLabel(safeSt)})`].filter(Boolean).join(' · ');
    const res = await sendContactMessage({
      tipo: 'lista_espera',
      nombre: name,
      email,
      telefono: phone || '',
      referencia: `${unit.ref} · ${origin}`,
      mensaje: `Quiere apuntarse a la lista de espera de ${waitlistUnitInfo}.\n${similar ? 'También quiere aviso de viviendas similares disponibles.' : 'Solo le interesa esta referencia exacta.'}`,
      origen: 'Lista de espera'
    }, {
      subject: `Lista de espera [${unit.ref}] · ${origin} - ${name}`,
      name,
      email,
      replyto: email,
      telefono: phone || 'No indicado',
      vivienda_solicitada: waitlistUnitInfo,
      avisar_similares: similar ? 'Sí, avisar también de viviendas similares disponibles' : 'Solo esta referencia exacta',
      origen: 'Lista de espera · Deltacor Properties'
    });
    btn.disabled = false;
    btn.innerHTML = `${ICO('bell')} Apuntarme al aviso`;
    if (res.ok) {
      dlg.close();
      notify(`Aviso registrado para ${unit.ref}. Te escribiremos a ${email} si queda libre.`);
    } else {
      errEl.textContent = 'No se pudo registrar ahora mismo. Comprueba tu conexión e inténtalo de nuevo.';
      errEl.hidden = false;
    }
  };
}

let activePortal = 'ALL';
let activeCatalogPromo = 'ALL';
let activeAlzadoPromo = 'cadmia';
let alzadoShowInactive = false;
let adminInvPromo = 'ALL';
let adminInvVis = 'ALL';
let previewRef = 'REF-01';
let alzadoColorMode = 'status';
let alzadoInspTab = 'specs';
let alzadoIncome = '';
let alzadoFilters = { st: 'ALL', h: 0, ori: 'ALL', maxR: 0, fl: null, t: false, g: false, tr: false };
let adminTab = 'promociones';

function buildPlanSvgSchematic(v, { fullSize = false } = {}) {
  const m2 = Number(v.m2) || 75;
  const svgStyle = fullSize
    ? 'background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:12px'
    : 'width:100%;max-width:410px;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:10px';
  if (isNaveUnit(v)) {
    const h = Number(v.h) || 0;
    const b = Number(v.b) || 0;
    const naveLabel = String(v.planSuiteLabel || 'NAVE DIÁFANA').trim().toUpperCase();
    const zoneLabel = String(v.planLeftLabel || (v.tr ? 'OFICINA / ALMACÉN' : (v.t ? 'PATIO / MUELLE' : 'ACCESO RODADO'))).trim().toUpperCase();
    const auxLine = [h > 0 ? `${h} DESPACHO${h > 1 ? 'S' : ''}` : 'ESPACIO DIÁFANO', b > 0 ? `${b} ASEO${b > 1 ? 'S' : ''}` : ''].filter(Boolean).join(' · ');
    return `<svg viewBox="0 0 420 220" style="${svgStyle}">
        <rect x="14" y="14" width="392" height="192" fill="#f7f9f5" stroke="#2b3844" stroke-width="3"/>
        <line x1="14" y1="152" x2="406" y2="152" stroke="#2b3844" stroke-width="1.5" stroke-dasharray="5 4"/>
        <text x="210" y="76" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="800" fill="#4f7d17">${esc(naveLabel)}</text>
        <text x="210" y="96" text-anchor="middle" font-family="sans-serif" font-size="9.5" fill="#5e6b75">${esc(auxLine)} · Orientación ${esc(v.ori || 'Sur')}</text>
        <text x="210" y="114" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Superficie construida: ${esc(m2)} m² · ${esc(v.ref || '')}</text>
        <text x="210" y="182" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#2b3844">${esc(zoneLabel)}${v.g ? ' · PARKING / CARGA' : ''}</text>
      </svg>`;
  }
  const h = Number(v.h) || 2;
  const b = Number(v.b) || 1;
  const salonM2 = Number(v.planSalonM2) > 0 ? Number(v.planSalonM2) : Math.round(m2 * 0.34);
  const leftLabel = String(v.planLeftLabel || (v.t ? 'TERRAZA EXTERIOR' : 'COCINA EQUIPADA')).trim().toUpperCase();
  const suiteLabel = String(v.planSuiteLabel || 'DORMITORIO SUITE').trim().toUpperCase();
  const extraDorms = Math.max(0, h - 1);
  const dormLine = extraDorms > 0
    ? `${extraDorms} DORMITORIO${extraDorms > 1 ? 'S' : ''} + ${b} BAÑO${b > 1 ? 'S' : ''}`
    : `${b} BAÑO${b > 1 ? 'S' : ''} · ZONA SERVICIO`;
  return `<svg viewBox="0 0 420 220" style="${svgStyle}">
      <rect x="14" y="14" width="392" height="192" fill="#f7f9f5" stroke="#2b3844" stroke-width="3"/>
      <line x1="175" y1="14" x2="175" y2="206" stroke="#2b3844" stroke-width="2"/>
      <line x1="175" y1="110" x2="406" y2="110" stroke="#2b3844" stroke-width="2"/>
      <line x1="14" y1="145" x2="175" y2="145" stroke="#2b3844" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="94" y="82" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#4f7d17">SALÓN - COMEDOR</text>
      <text x="94" y="98" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">${esc(salonM2)} m² · Orientación ${esc(v.ori || 'Sur')}</text>
      <text x="94" y="179" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#2b3844">${esc(leftLabel)}</text>
      <text x="290" y="62" text-anchor="middle" font-family="sans-serif" font-size="10.5" font-weight="700" fill="#2b3844">${esc(suiteLabel)}</text>
      <text x="290" y="78" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Armario empotrado · Baño</text>
      <text x="290" y="158" text-anchor="middle" font-family="sans-serif" font-size="10.5" font-weight="700" fill="#2b3844">${esc(dormLine)}</text>
      <text x="290" y="174" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Total construido: ${esc(m2)} m² · ${esc(v.ref || '')}</text>
    </svg>`;
}

function buildPlanSvg(v, { allowZoomBtn = true } = {}) {
  if (!v) return '';
  const hasImg = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const pdf = normalizePlanPdf(v.planPdf);
  const pdfUrl = pdf ? planPdfHref(pdf) : '';
  const zoomBtn = allowZoomBtn && v.ref
    ? `<button type="button" class="btn g sm" data-open-plan-zoom="${esc(v.ref)}" data-plan-mode="pdf">${ICO('search')} Zoom</button>`
    : '';
  const pdfBar = pdfUrl ? `
      <div class="plan-pdf-bar">
        <div class="plan-pdf-meta">
          <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
          <span class="plan-pdf-name" title="${esc(pdf.name)}">${esc(pdf.name)}</span>
        </div>
        <div class="plan-pdf-acts">
          ${zoomBtn}
          <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Ver PDF</a>
          <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
        </div>
      </div>` : '';
  if (hasImg) {
    return `<div class="custom-plan-box" style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%">
      <img src="${esc(v.customPlanUrl)}" alt="Plano técnico ${esc(v.ref)}" loading="lazy" decoding="async" style="width:100%;max-width:560px;max-height:390px;object-fit:contain;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:6px;display:block;margin:auto">
      ${pdfBar}
      ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
    </div>`;
  }
  if (pdfUrl) {
    const canEmbed = isSameOriginHref(pdfUrl);
    return `<div class="custom-plan-box ${canEmbed ? 'is-pdf-only' : ''}" style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%">
      ${canEmbed
        ? `<iframe class="plan-pdf-frame" src="${esc(pdfUrl)}#toolbar=0&navpanes=0&view=FitH" title="Plano técnico ${esc(v.ref)} (PDF)" loading="lazy"></iframe>${pdfBar}`
        : `<div class="plan-pdf-card">
            <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
            <b style="font-size:.94rem">Plano técnico · ${esc(v.ref || '')}</b>
            <span class="m" style="font-size:.8rem;overflow-wrap:anywhere">${esc(pdf.name)}</span>
            <div class="plan-pdf-acts" style="justify-content:center">
              <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir plano (PDF)</a>
              <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
            </div>
          </div>`}
      ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
    </div>`;
  }
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:100%">
    ${buildPlanSvgSchematic(v)}
    ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
  </div>`;
}

let activePlanViewerCleanup = null;
function openPlanViewerModal(v, { initialMode = '' } = {}) {
  if (!v) return;
  const dlg = $('dlg');
  if (!dlg) return;
  // Nunca sobrescribir un modal de edición de admin ya abierto
  if (dlg.open && !dlg.classList.contains('plan-modal')) return;
  if (activePlanViewerCleanup) {
    activePlanViewerCleanup();
    activePlanViewerCleanup = null;
  }

  const isNave = isNaveUnit(v);
  const safeRef = esc(v.ref || '');
  const hasImg = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const pdf = normalizePlanPdf(v.planPdf);
  const pdfUrl = pdf ? planPdfHref(pdf) : '';
  const canEmbedPdf = Boolean(pdfUrl && isSameOriginHref(pdfUrl));
  const hasBoth = Boolean(hasImg && pdfUrl);

  let mode = (initialMode === 'pdf' && pdfUrl)
    ? 'pdf'
    : (initialMode === 'img' && hasImg)
      ? 'img'
      : (hasImg ? 'img' : (pdfUrl ? 'pdf' : 'svg'));

  let scale = PLAN_ZOOM_MIN;
  let tx = 0;
  let ty = 0;
  let pdfZoom = 1;
  const PDF_MAX_ZOOM = 3;

  const draw = () => {
    const isPdfMode = mode === 'pdf';
    const zoomEnabled = !isPdfMode || canEmbedPdf;
    dlg.classList.add('wide', 'plan-modal');
    dlg.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <h3 style="margin:0;font-size:1.05rem">Plano Técnico · ${safeRef} (${isNave ? 'Nave' : `${Number(v.h)} Hab`} · ${Number(v.m2)} m²)</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <div class="plan-zoom-bar">
        ${hasBoth ? `
        <div class="plan-zoom-tabs" role="tablist" aria-label="Formato del plano">
          <button type="button" role="tab" class="plan-zoom-tab ${mode === 'img' ? 'on' : ''}" data-pz-mode="img" aria-selected="${mode === 'img'}">Imagen</button>
          <button type="button" role="tab" class="plan-zoom-tab ${mode === 'pdf' ? 'on' : ''}" data-pz-mode="pdf" aria-selected="${mode === 'pdf'}">PDF</button>
        </div>` : `<span class="m" style="font-size:.8rem;font-weight:700">${isPdfMode ? 'Documento PDF' : (hasImg ? 'Plano real' : 'Plano orientativo')}</span>`}
        ${zoomEnabled ? `
        <div class="plan-zoom-group" role="group" aria-label="Controles de zoom del plano">
          <button type="button" class="btn g sm plan-zoom-btn" id="pzOut" aria-label="Alejar" title="Alejar (−)">−</button>
          <span class="plan-zoom-lvl" id="pzLevel" aria-live="polite">100%</span>
          <button type="button" class="btn g sm plan-zoom-btn" id="pzIn" aria-label="Acercar" title="Acercar (+)">+</button>
          <button type="button" class="btn g sm" id="pzReset" title="Restablecer zoom (0)">Ajustar</button>
        </div>` : ''}
      </div>
      ${isPdfMode
        ? (canEmbedPdf
          ? `<div class="plan-zoom-stage is-pdf" id="pzStage">
              <iframe class="plan-zoom-pdf-frame" id="pzPdfFrame" src="${esc(pdfUrl)}#toolbar=1&navpanes=0&view=FitH" title="Plano técnico ${safeRef} (PDF)" style="width:100%;height:100%"></iframe>
            </div>`
          : `<div class="plan-zoom-stage" id="pzStage" style="cursor:default">
              <div class="plan-pdf-card">
                <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
                <b style="font-size:.96rem">Plano técnico · ${safeRef}</b>
                <span class="m" style="font-size:.82rem;overflow-wrap:anywhere">${esc(pdf.name)}</span>
                <div class="plan-pdf-acts" style="justify-content:center">
                  <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir plano (PDF)</a>
                  <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
                </div>
              </div>
            </div>`)
        : `<div class="plan-zoom-stage" id="pzStage">
            <div class="plan-zoom-content" id="pzContent">
              ${mode === 'img'
                ? `<img src="${esc(v.customPlanUrl)}" alt="Plano técnico ${safeRef}" draggable="false" decoding="async">`
                : buildPlanSvgSchematic(v, { fullSize: true })}
            </div>
          </div>`}
      ${v.planNote ? `<p class="m" style="font-size:.8rem;text-align:center;margin:8px 0 0">${esc(v.planNote)}</p>` : ''}
      ${zoomEnabled ? `<p class="plan-zoom-hint">${isPdfMode
        ? 'Usa − / + o la barra del visor PDF para ampliar con nitidez · Desplázate para recorrer el plano'
        : 'Usa − / +, la rueda del ratón o pellizco para hacer zoom · Arrastra para moverte · Doble clic para acercar'}</p>` : ''}
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:12px">
        ${pdfUrl ? `<a class="btn g sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir PDF en pestaña nueva</a><a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar PDF</a>` : ''}
        <button type="button" class="btn sm" data-close-dlg>Cerrar</button>
      </div>`;

    if (!dlg.open) safeShowModal(dlg);

    dlg.querySelectorAll('[data-pz-mode]').forEach(btn => {
      btn.onclick = () => {
        const nextMode = btn.dataset.pzMode;
        if (nextMode === mode) return;
        mode = nextMode;
        scale = PLAN_ZOOM_MIN;
        tx = 0;
        ty = 0;
        pdfZoom = 1;
        draw();
      };
    });

    const stage = $('pzStage');
    const content = $('pzContent');
    const pdfFrame = $('pzPdfFrame');
    const lvlEl = $('pzLevel');
    const outBtn = $('pzOut');
    const inBtn = $('pzIn');
    const resetBtn = $('pzReset');

    const applyTransform = () => {
      if (isPdfMode) {
        if (pdfFrame && stage) {
          const prevPct = parseFloat(pdfFrame.style.width) || 100;
          const nextPct = Math.round(pdfZoom * 100);
          const ratio = nextPct / prevPct;
          const cx = stage.scrollLeft + stage.clientWidth / 2;
          const cy = stage.scrollTop + stage.clientHeight / 2;
          pdfFrame.style.width = `${nextPct}%`;
          pdfFrame.style.height = `${nextPct}%`;
          if (ratio !== 1) {
            stage.scrollLeft = Math.max(0, cx * ratio - stage.clientWidth / 2);
            stage.scrollTop = Math.max(0, cy * ratio - stage.clientHeight / 2);
          }
        }
        if (lvlEl) lvlEl.textContent = `${Math.round(pdfZoom * 100)}%`;
        if (outBtn) outBtn.disabled = pdfZoom <= 1.001;
        if (inBtn) inBtn.disabled = pdfZoom >= PDF_MAX_ZOOM - 0.001;
        if (resetBtn) resetBtn.disabled = pdfZoom <= 1.001;
        return;
      }
      if (content) {
        content.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
      }
      if (stage) {
        stage.classList.toggle('is-zoomed', scale > 1.001);
      }
      if (lvlEl) lvlEl.textContent = `${Math.round(scale * 100)}%`;
      if (outBtn) outBtn.disabled = scale <= PLAN_ZOOM_MIN + 0.001;
      if (inBtn) inBtn.disabled = scale >= PLAN_ZOOM_MAX - 0.001;
      if (resetBtn) resetBtn.disabled = scale <= PLAN_ZOOM_MIN + 0.001 && tx === 0 && ty === 0;
    };

    const zoomBy = (next, clientX = null, clientY = null) => {
      if (isPdfMode) {
        pdfZoom = Math.max(1, Math.min(PDF_MAX_ZOOM, Math.round(next * 100) / 100));
        applyTransform();
        return;
      }
      const rect = stage ? stage.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const focalX = clientX !== null ? (clientX - rect.left - rect.width / 2) : 0;
      const focalY = clientY !== null ? (clientY - rect.top - rect.height / 2) : 0;
      const res = zoomPlanAroundPoint({
        scale, tx, ty, nextScale: next, focalX, focalY,
        stageW: rect.width, stageH: rect.height
      });
      scale = res.scale;
      tx = res.tx;
      ty = res.ty;
      applyTransform();
    };

    const resetZoom = () => {
      if (isPdfMode) {
        pdfZoom = 1;
        if (stage) { stage.scrollLeft = 0; stage.scrollTop = 0; }
      } else {
        scale = PLAN_ZOOM_MIN;
        tx = 0;
        ty = 0;
      }
      applyTransform();
    };

    if (inBtn) inBtn.onclick = () => zoomBy(isPdfMode ? pdfZoom + 0.25 : scale + 0.5);
    if (outBtn) outBtn.onclick = () => zoomBy(isPdfMode ? pdfZoom - 0.25 : scale - 0.5);
    if (resetBtn) resetBtn.onclick = resetZoom;

    if (!isPdfMode && stage) {
      stage.addEventListener('wheel', e => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoomBy(scale * factor, e.clientX, e.clientY);
      }, { passive: false });

      stage.addEventListener('dblclick', e => {
        e.preventDefault();
        if (scale > 1.05) resetZoom();
        else zoomBy(2.25, e.clientX, e.clientY);
      });

      const pointers = new Map();
      let dragStart = null;
      let pinchStart = null;

      stage.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        try { stage.setPointerCapture(e.pointerId); } catch {}
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
          pinchStart = null;
          if (scale > 1.001) {
            dragStart = { x: e.clientX, y: e.clientY, tx, ty };
            stage.classList.add('is-dragging');
          }
        } else if (pointers.size === 2) {
          dragStart = null;
          stage.classList.remove('is-dragging');
          const [p1, p2] = [...pointers.values()];
          pinchStart = {
            dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
            midX: (p1.x + p2.x) / 2,
            midY: (p1.y + p2.y) / 2,
            scale,
            tx,
            ty
          };
        }
      });

      stage.addEventListener('pointermove', e => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const rect = stage.getBoundingClientRect();
        if (pointers.size === 2 && pinchStart) {
          const [p1, p2] = [...pointers.values()];
          const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          const res = zoomPlanAroundPoint({
            scale: pinchStart.scale,
            tx: pinchStart.tx + (midX - pinchStart.midX),
            ty: pinchStart.ty + (midY - pinchStart.midY),
            nextScale: pinchStart.scale * (dist / pinchStart.dist),
            focalX: midX - rect.left - rect.width / 2,
            focalY: midY - rect.top - rect.height / 2,
            stageW: rect.width,
            stageH: rect.height
          });
          scale = res.scale;
          tx = res.tx;
          ty = res.ty;
          applyTransform();
          return;
        }
        if (pointers.size === 1 && dragStart && scale > 1.001) {
          const clamped = clampPlanPan(
            dragStart.tx + (e.clientX - dragStart.x),
            dragStart.ty + (e.clientY - dragStart.y),
            scale, rect.width, rect.height
          );
          tx = clamped.tx;
          ty = clamped.ty;
          applyTransform();
        }
      });

      const endPointer = e => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinchStart = null;
        if (pointers.size === 1 && scale > 1.001) {
          const [rem] = [...pointers.values()];
          dragStart = { x: rem.x, y: rem.y, tx, ty };
        } else {
          dragStart = null;
          stage.classList.remove('is-dragging');
        }
      };
      stage.addEventListener('pointerup', endPointer);
      stage.addEventListener('pointercancel', endPointer);
    }

    applyTransform();
  };

  const onKey = e => {
    if (!dlg.open || !dlg.classList.contains('plan-modal')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); $('pzIn')?.click(); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); $('pzOut')?.click(); }
    else if (e.key === '0') { e.preventDefault(); $('pzReset')?.click(); }
  };
  const cleanup = () => {
    document.removeEventListener('keydown', onKey);
    dlg.removeEventListener('close', cleanup);
    dlg.classList.remove('plan-modal', 'wide');
    if (activePlanViewerCleanup === cleanup) activePlanViewerCleanup = null;
  };
  activePlanViewerCleanup = cleanup;
  document.addEventListener('keydown', onKey);
  dlg.addEventListener('close', cleanup, { once: true });

  draw();
}

// Botón de lista de espera: «Próximamente» aún no está libre; el resto (reservada, alquilada…) puede quedar libre
const waitlistLabel = st => (st === 'P' ? 'Avísame cuando esté disponible' : 'Avísame si queda libre');
const stLabel = s => ({ D: 'Disponible', R: 'Reservada', A: 'Alquilada', C: 'En preparación', P: 'Próximamente' }[s] || 'Disponible');
const floorShortLabel = fl => (fl === null || fl === undefined || fl === '' || Number.isNaN(Number(fl))) ? '' : (Number(fl) === 0 ? 'PB' : `P${Number(fl)}`);
const floorFullLabel = fl => (fl === null || fl === undefined || fl === '' || Number.isNaN(Number(fl))) ? '' : (Number(fl) === 0 ? 'Planta Baja' : `Planta ${Number(fl)}`);

const propertyCard = v => {
  const photos = getUnitPhotos(v);
  const cover = photos[0];
  const pr = getPromoById(v.promoId);
  const isNave = isNaveUnit(v);
  const canBook = isUnitBookable(v);
  const isFav = FAVS.includes(v.ref);
  const safeRef = esc(v.ref);
  const safeRefUri = encodeURIComponent(v.ref);
  const safeSt = normalizeUnitSt(v.st);
  const promoInlineTag = pr.status === 'usada'
    ? ' <span class="st U" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">USADA</span>'
    : (pr.isNew ? ' <span class="st NEW" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">NUEVA</span>' : '');
  const naveTag = isNave ? ' <span class="st NAVE" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">NAVE</span>' : '';
  const has3d = Boolean(normalizeModel3dRef(v.model3d));
  return `
<article class="card">
  <div class="card-media">
    <a href="#ficha/${safeRefUri}" style="display:block;width:100%;height:100%">
      <img src="${esc(cover.src)}" alt="${safeRef} · ${esc(cover.caption)}" loading="lazy" decoding="async">
    </a>
    ${has3d ? `<a class="card-3d" href="#ficha/${safeRefUri}" title="Con recorrido virtual 3D" aria-label="${safeRef}: con recorrido virtual 3D">${ICO('cube')} 3D</a>` : ''}
    <div class="card-top">
      <span class="ref-badge">${safeRef}${v.portal ? ` · ${esc(v.portal)}` : ''}</span>
      <span class="st ${safeSt}">${stLabel(safeSt)}</span>
    </div>
    <div class="card-media-bot">
      <span>${floorFullLabel(v.pl)} · Orientación ${esc(v.ori)}</span>
      <span>${photos.length} foto${photos.length === 1 ? '' : 's'} · CEE ${esc(ceeShort(v))}</span>
    </div>
  </div>
  <div class="card-body">
    <div>
      <div class="card-title">${esc(v.nombre || (isNave ? `Nave · ${Number(v.m2) || 0} m²` : (v.h + ' Habitaciones')))}</div>
      <div class="card-sub">${esc(unitOrigin(v))}${promoInlineTag}${naveTag} · ${isNave ? (Number(v.h) > 0 ? `${Number(v.h)} desp.` : 'Diáfana') : `${Number(v.h) || 0} dorm.`} · ${Number(v.m2) || 0} m²</div>
    </div>
    <div class="card-feats">
      <span>${ICO('ruler')} ${Number(v.m2) || 0} m²</span>
      ${Number(v.b) > 0 ? `<span>${ICO('bath')} ${Number(v.b)} ${isNave ? (Number(v.b) > 1 ? 'aseos' : 'aseo') : (Number(v.b) > 1 ? 'baños' : 'baño')}</span>` : ''}
      ${v.t ? `<span>${ICO('sun')} ${isNave ? 'Patio/Muelle' : 'Terraza'}</span>` : ''}
      ${v.g ? `<span>${ICO('car')} ${isNave ? 'Parking/Carga' : 'Garaje'}</span>` : ''}
      ${v.tr ? `<span>${ICO('box')} ${isNave ? 'Oficina/Almacén' : 'Trastero'}</span>` : ''}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:auto;padding-top:6px;border-top:1px solid var(--line)">
      <span class="price">${eur(v.r)}<small class="m">/mes</small></span>
      <span class="m">Ingresos mín.: ${eur(minIncomeForRent(v.r))}</span>
    </div>
    <div class="card-actions">
      <a class="btn g sm" style="flex:1" href="#ficha/${safeRefUri}">Ver ficha y fotos</a>
      <button type="button" class="btn g sm btn-fav ${isFav ? 'on' : ''}" data-fav="${safeRef}" aria-pressed="${isFav}" title="${isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}</button>
      <button type="button" class="btn g sm btn-cmp ${CMP.includes(v.ref) ? 'on' : ''}" data-cmp="${safeRef}" title="Comparar hasta 3 viviendas">${ICO('columns')}<span class="card-cmp-lbl"> Comparar</span></button>
      ${canBook
        ? `<button type="button" class="btn sm btn-apply-full" data-quick-apply="${safeRef}">Solicitar</button>`
        : `<button type="button" class="btn g sm btn-apply-full" data-waitlist="${safeRef}" title="Apuntarme a la lista de espera">${ICO('bell')} ${waitlistLabel(v.st)}</button>`}
    </div>
  </div>
</article>`;
};

/* ==========================================================================
   FORMULARIO ÚNICO DE CANDIDATURA
   ========================================================================== */
function renderUniqueForm(preselectedRef = null) {
  SEL = SEL.filter(r => V.some(v => v.ref === r && isUnitBookable(v))).slice(0, MAX_SEL_UNITS);
  if (preselectedRef) addUnitsToSelection(preselectedRef);
  const avail = V.filter(isUnitBookable);
  if (!avail.length) {
    return `
    <div style="padding:18px;border-radius:6px;background:var(--card2);border:1px solid var(--line)">
      <span class="st C" style="margin-bottom:8px">SIN VIVIENDAS DISPONIBLES AHORA</span>
      <h4 style="margin:4px 0 6px;font-size:1.02rem">Actualmente no hay viviendas abiertas para nueva candidatura</h4>
      <p class="m" style="margin:0 0 14px;font-size:.86rem">En cuanto liberemos nuevas unidades o próximas promociones abriremos el formulario de candidatura. Mientras tanto puedes apuntarte a los avisos prioritarios o escribirnos mediante la consulta rápida.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn sm" href="#promociones">${ICO('bell')} Apuntarme a avisos prioritarios</a>
        <a class="btn g sm" href="#viviendas">Ver catálogo publicado</a>
      </div>
    </div>`;
  }
  const preEmail = CURRENT_USER && CURRENT_USER.role === 'candidate' ? CURRENT_USER.email : '';
  const preName = CURRENT_USER && CURRENT_USER.role === 'candidate' ? CURRENT_USER.name : '';

  return `
  <form id="fm" novalidate>
    <input type="text" name="website_url" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label>1. Tipología deseada (puedes marcar varias)</label>
    <div class="chips" id="roomFilterChecks">
      ${[2, 3, 4].map(n => `<label class="ck" style="margin:0;background:var(--card2);border:1px solid var(--line);padding:6px 14px;border-radius:4px"><input type="checkbox" name="hab" value="${n}"> ${n} hab.</label>`).join('')}
      ${avail.some(isNaveUnit) ? `<label class="ck" style="margin:0;background:var(--card2);border:1px solid var(--line);padding:6px 14px;border-radius:4px"><input type="checkbox" name="hab" value="nave"> Nave</label>` : ''}
    </div>

    <label>2. Viviendas de interés (añade todas las que desees; las reservadas se ocultan automáticamente)
      <input id="pick" list="dl" maxlength="40" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Escribe REF-01 o selecciona del desplegable…">
    </label>
    <datalist id="dl">
      ${avail.map(v => `<option value="${esc(v.ref)}">${esc(v.ref)} · ${esc(unitOrigin(v))} · ${esc(unitRoomsShort(v))} · ${floorFullLabel(v.pl)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes</option>`).join('')}
    </datalist>
    <div class="tags" id="tg"></div>

    <div class="row">
      <label>3. Nombre y apellidos del solicitante principal *
        <input id="nm" required minlength="2" maxlength="120" autocomplete="name" autocapitalize="words" value="${esc(preName)}" placeholder="Ej. Laura Gómez Martín">
      </label>
      <label>4. Tipo y número de documento (DNI / NIE / Pasaporte) *
        <div style="display:grid;grid-template-columns:112px minmax(0,1fr);gap:8px">
          <select id="docType" aria-label="Tipo de documento"><option value="DNI">DNI</option><option value="NIE">NIE</option><option value="Pasaporte">Pasaporte</option></select>
          <input id="dni" required minlength="5" maxlength="20" placeholder="12345678Z o X1234567L" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" style="text-transform:uppercase">
        </div>
        <span class="err-txt" id="dniErr" hidden>Introduce un DNI, NIE o Pasaporte válido (mín. 5 caracteres y 4 números; puedes incluir espacios o guiones).</span>
        <span class="m" id="dniHint" hidden style="display:block;font-size:.76rem;color:var(--warn-tx);margin-top:4px"></span>
      </label>
    </div>

    <div class="row">
      <label>5. Correo electrónico (servirá para entrar en "Área de clientes") *
        <input id="em" type="email" required maxlength="160" autocomplete="email" value="${esc(preEmail)}" placeholder="nombre@correo.com">
      </label>
      <label>Teléfono móvil *
        <input id="tl" type="tel" inputmode="tel" required minlength="9" maxlength="20" autocomplete="tel" placeholder="600 123 456">
      </label>
    </div>

    <div class="row row-compact-2">
      <label>6. Nº de adultos *
        <input id="ad" type="number" inputmode="numeric" min="1" max="10" value="1" required>
      </label>
      <label>Nº de niños
        <input id="ni" type="number" inputmode="numeric" min="0" max="10" value="0">
      </label>
    </div>

    <label>7. ¿Tienes mascotas? *
      <select id="ms"><option value="No">No</option><option value="Sí">Sí</option></select>
    </label>

    <label id="mw" hidden>Indica cantidad y tipo de mascotas (obligatorio) *
      <input id="mt" maxlength="160" placeholder="Ej. 1 perro pequeño de 8 kg">
    </label>

    <div class="row">
      <label>8. Ingresos netos mensuales totales (€) *
        <input id="in" type="number" inputmode="decimal" min="0" max="1000000" step="any" required placeholder="Ej. 3200">
      </label>
      <label>9. ¿Dispones de aval si no alcanzas solvencia? *
        <select id="av">
          <option value="No">No necesito / No dispongo</option>
          <option value="Aval bancario">Sí, dispongo de aval bancario</option>
          <option value="Avalista solvente">Sí, dispongo de avalista personal solvente</option>
        </select>
      </label>
    </div>

    <div class="solv-pill" id="liveSolv">Introduce tus ingresos netos mensuales para comprobar al instante tu solvencia frente a las viviendas elegidas.</div>

    <label class="ck">
      <input type="checkbox" id="ot" checked>
      <span><b>10. Autorizo recibir alternativas:</b> Deseo que me ofrezcáis otras viviendas libres de la promoción acordes a mis ingresos si las elegidas se reservan.</span>
    </label>

    <label>11. ¿En qué te podemos ayudar? (consulta opcional)
      <textarea id="tx" rows="3" maxlength="1200" placeholder="Indica fecha prevista de entrada, dudas sobre garaje o cualquier detalle adicional…"></textarea>
    </label>

    <label class="ck">
      <input type="checkbox" id="rgpd" required>
      <span><b>12. Protección de Datos (RGPD):</b> He leído y acepto la <a href="#privacidad" style="color:var(--b1)">Política de Privacidad</a> y consiento el tratamiento de mis datos por Deltacor Properties S.L. para el estudio de solvencia. *</span>
    </label>

    <button class="btn" style="width:100%;margin-top:8px;padding:14px" type="submit">Enviar candidatura única</button>
  </form>`;
}

function bindUniqueForm(hostRoot = document) {
  const fm = hostRoot ? hostRoot.querySelector('#fm') : $('fm');
  if (!fm) return;
  const q = sel => fm.querySelector(sel);
  const avail = V.filter(isUnitBookable);

  const elTg = q('#tg');
  const elIn = q('#in');
  const elLiveSolv = q('#liveSolv');
  const elRooms = q('#roomFilterChecks');
  const elDl = q('#dl');
  const elPick = q('#pick');
  const elMs = q('#ms');
  const elMw = q('#mw');
  const elMt = q('#mt');
  const elDocType = q('#docType');
  const elDni = q('#dni');
  const elDniErr = q('#dniErr');
  const elDniHint = q('#dniHint');
  const elNm = q('#nm');
  const elEm = q('#em');
  const elTl = q('#tl');
  const elAd = q('#ad');
  const elNi = q('#ni');
  const elAv = q('#av');
  const elOt = q('#ot');
  const elTx = q('#tx');

  const renderTags = () => {
    elTg.innerHTML = SEL.length
      ? SEL.map(r => {
          const v = V.find(x => x.ref === r);
          const sr = esc(r);
          return `<span>${sr}${v ? ` (${isNaveUnit(v) ? 'Nave' : `${Number(v.h)}h`} · ${eur(v.r)})` : ''}<button type="button" data-x="${sr}" aria-label="Quitar ${sr}">✕</button></span>`;
        }).join('')
      : '<span style="background:var(--card2);color:var(--mut);border:1px dashed var(--line)">Ninguna vivienda seleccionada todavía</span>';
    updateLiveSolvency();
  };

  const updateLiveSolvency = () => {
    const inc = Number(elIn.value || 0);
    if (!Number.isFinite(inc) || inc <= 0) {
      elLiveSolv.textContent = 'Introduce tus ingresos netos mensuales para comprobar al instante tu solvencia frente a las viviendas elegidas.';
      return;
    }
    const maxRent = maxRentForIncome(inc);
    const matching = avail.filter(v => v.r <= maxRent);
    if (!SEL.length) {
      elLiveSolv.innerHTML = `Con <b>${eur(inc)}/mes</b> alcanzas solvencia directa para rentas de hasta <b>${eur(maxRent)}/mes</b> (${matching.length} viviendas disponibles).`;
      return;
    }
    const okRefs = SEL.filter(r => { const v = V.find(x => x.ref === r); return v && meetsSolvency(inc, v.r); });
    const warnRefs = SEL.filter(r => !okRefs.includes(r));
    elLiveSolv.innerHTML = `Renta máxima (${SOLVENCY_MAX_RENT_PCT}% de tus ingresos): <b>${eur(maxRent)}/mes</b>. ` +
      (okRefs.length ? `<span style="color:var(--ok-tx)">${ICO('check')} Cumples solvencia directa en: ${okRefs.map(esc).join(', ')}.</span> ` : '') +
      (warnRefs.length ? `<span style="color:var(--warn-tx)">${ICO('warn')} Requerirá aval en: ${warnRefs.map(esc).join(', ')}.</span>` : '');
  };

  elRooms.onchange = () => {
    const checkedVals = [...fm.querySelectorAll('input[name="hab"]:checked')].map(c => c.value);
    const checkedRooms = checkedVals.filter(v => v !== 'nave').map(Number);
    const wantNave = checkedVals.includes('nave');
    const filtered = checkedVals.length
      ? avail.filter(v => (wantNave && isNaveUnit(v)) || (!isNaveUnit(v) && checkedRooms.includes(Number(v.h))))
      : avail;
    elDl.innerHTML = filtered.map(v => `<option value="${esc(v.ref)}">${esc(v.ref)} · ${esc(unitOrigin(v))} · ${esc(unitRoomsShort(v))} · ${floorFullLabel(v.pl)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes</option>`).join('');
  };

  elTg.onclick = e => {
    const btn = e.target.closest('button[data-x]');
    const x = btn?.dataset.x;
    if (x) { SEL = SEL.filter(r => r !== x); renderTags(); }
  };

  elPick.onchange = () => {
    const r = elPick.value.trim().toUpperCase();
    if (avail.some(v => v.ref === r) && !SEL.includes(r)) {
      if (SEL.length >= 10) {
        notify('Puedes seleccionar un máximo de 10 viviendas por candidatura');
      } else {
        SEL.push(r);
        renderTags();
      }
    } else if (r && !avail.some(v => v.ref === r)) {
      notify('Esa referencia no está disponible o ya está reservada');
    }
    elPick.value = '';
  };

  elMs.onchange = () => {
    const isYes = elMs.value === 'Sí';
    elMw.hidden = !isYes;
    elMt.required = isYes;
  };

  const syncDocTypeAndValidate = (showErr = true, normalizeInput = false, autoDetectType = true) => {
    const rawTrim = elDni.value.trim();
    let clean = normalizeDocNumber(rawTrim, elDocType.value);
    if (autoDetectType && elDocType.value !== 'Pasaporte') {
      if (/^[XYZ][0-9]/.test(clean)) elDocType.value = 'NIE';
      else if (/^[0-9]/.test(clean)) elDocType.value = 'DNI';
      clean = normalizeDocNumber(rawTrim, elDocType.value);
    }
    if (normalizeInput && clean && rawTrim.toUpperCase() !== clean) {
      elDni.value = clean;
    }
    const valid = isFlexibleDocValid(clean, elDocType.value);
    if (showErr) {
      elDni.classList.toggle('invalid', rawTrim.length > 0 && !valid);
      elDniErr.hidden = !rawTrim.length || valid;
      if (elDniHint) {
        const looksLikeSpanishDoc = elDocType.value !== 'Pasaporte' && /^[0-9XYZ][0-9]{7}[A-Z]$/.test(clean);
        if (valid && looksLikeSpanishDoc && !isValidDniNie(clean)) {
          elDniHint.textContent = 'Revisa la letra por si hubiera una errata (puedes enviar la solicitud igualmente).';
          elDniHint.hidden = false;
        } else {
          elDniHint.hidden = true;
        }
      }
    }
    return valid;
  };

  elDni.oninput = () => {
    if (elDocType.value !== 'Pasaporte') {
      const clean = normalizeDocNumber(elDni.value, elDocType.value);
      if (/^[XYZ][0-9]/.test(clean)) elDocType.value = 'NIE';
      else if (/^[0-9]/.test(clean)) elDocType.value = 'DNI';
    }
    if (!elDniErr.hidden || (elDniHint && !elDniHint.hidden)) syncDocTypeAndValidate(true, false, true);
  };
  elDni.onblur = () => syncDocTypeAndValidate(true, true, true);
  elDocType.onchange = () => {
    elDni.placeholder = elDocType.value === 'Pasaporte'
      ? 'Ej. PAA123456'
      : (elDocType.value === 'NIE' ? 'Ej. X1234567L' : 'Ej. 12345678Z');
    if (elDni.value.trim()) syncDocTypeAndValidate(true, false, false);
  };

  elIn.oninput = updateLiveSolvency;
  renderTags();

  fm.onsubmit = async e => {
    e.preventDefault();
    if (fm.website_url && fm.website_url.value) return;
    if (!SEL.length) { notify('Selecciona al menos una vivienda disponible'); elPick.focus(); return; }
    const cleanName = elNm.value.trim().slice(0, 120);
    if (cleanName.length < 2) {
      notify('Introduce tu nombre y apellidos completos (mín. 2 caracteres)'); elNm.focus(); return;
    }
    if (!syncDocTypeAndValidate(true, true)) {
      elDni.classList.add('invalid'); elDniErr.hidden = false; elDni.focus();
      notify('Introduce un DNI, NIE o Pasaporte válido (mín. 5 caracteres)'); return;
    }
    const cleanEmail = elEm.value.trim().toLowerCase().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length < 5) {
      notify('Introduce un correo electrónico válido'); elEm.focus(); return;
    }
    const authUser = fbAuth.currentUser;
    if (authUser && !isVerifiedAdmin()) {
      if (authUser.emailVerified !== true) {
        notify('Verifica primero el correo de tu cuenta desde Área de clientes (o cierra sesión para enviar como invitado)');
        return;
      }
      const authEm = String(authUser.email || '').trim().toLowerCase();
      if (authEm && cleanEmail !== authEm) {
        notify(`Con sesión iniciada usa tu correo verificado (${authEm}) o cierra sesión para enviar con otro correo`);
        elEm.focus();
        return;
      }
    }
    const cleanPhone = elTl.value.trim().slice(0, 20);
    if (!isValidPhone(cleanPhone) || cleanPhone.length < 9) {
      notify('Introduce un teléfono de contacto válido (mín. 9 dígitos)'); elTl.focus(); return;
    }
    if (elMs.value === 'Sí' && !elMt.value.trim()) {
      notify('Indica cuántas mascotas tienes y de qué tipo'); elMt.focus(); return;
    }
    const incVal = Number(elIn.value);
    if (!Number.isFinite(incVal) || incVal < 0 || incVal > 1000000) {
      notify('Introduce unos ingresos netos mensuales válidos'); elIn.focus(); return;
    }
    if (!fm.checkValidity()) { fm.reportValidity(); return; }

    const submitBtn = fm.querySelector('button[type="submit"]');
    if (submitBtn?.disabled) return;

    const habs = [...fm.querySelectorAll('input[name="hab"]:checked')]
      .map(c => (c.value === 'nave' ? 'Nave' : String(Number(c.value))))
      .filter(v => v && v !== 'NaN');
    const resolvedDocType = ['DNI', 'NIE', 'Pasaporte'].includes(elDocType.value) ? elDocType.value : 'DNI';
    const cleanDoc = normalizeDocNumber(elDni.value, resolvedDocType).slice(0, 20);
    const payload = {
      id: generateSolId(),
      fecha: new Date().toLocaleString('es-ES'),
      nombre: cleanName,
      tipoDoc: resolvedDocType,
      dni: cleanDoc,
      email: cleanEmail,
      telefono: cleanPhone,
      adultos: Math.max(1, Math.min(10, Math.round(Number(elAd.value) || 1))),
      ninos: Math.max(0, Math.min(10, Math.round(Number(elNi.value) || 0))),
      mascotas: elMs.value === 'Sí' ? elMt.value.trim().slice(0, 160) : 'No',
      ingresos: Math.round(incVal),
      aval: ['No', 'Aval bancario', 'Avalista solvente'].includes(elAv.value) ? elAv.value : 'No',
      otrasOpciones: elOt.checked ? 'Sí' : 'No',
      habitacionesDeseadas: habs.length ? habs.join(', ') : 'Indiferente',
      comentario: elTx.value.trim().slice(0, 1200),
      selecciones: SEL.slice(0, MAX_SEL_UNITS).map(r => ({ ref: r, estado: 'En estudio' }))
    };
    if (authUser && authUser.emailVerified === true && cleanEmail === String(authUser.email || '').trim().toLowerCase() && authUser.uid) {
      payload.ownerUid = String(authUser.uid);
    }
    // firestore.rules limita promoName a 200 caracteres: varias promociones con nombres largos no deben bloquear la candidatura
    payload.promoName = String(getSolPromoLabel(payload) || '').slice(0, 200);

    const prevBtnTxt = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Enviando candidatura…'; }

    const cfg = getCfg();
    const refsStr = payload.selecciones.map(s => s.ref).join(', ');

    const resumenMensaje = [
      `ID solicitud: ${payload.id}`,
      `Fecha: ${payload.fecha}`,
      `Viviendas seleccionadas: ${refsStr}`,
      `Solicitante: ${payload.nombre}`,
      `Documento: ${payload.tipoDoc} ${payload.dni}`,
      `Email: ${payload.email}`,
      `Teléfono: ${payload.telefono}`,
      `Ocupantes: ${payload.adultos} adultos, ${payload.ninos} niños`,
      `Mascotas: ${payload.mascotas}`,
      `Ingresos mensuales netos: ${payload.ingresos} €`,
      `Aval: ${payload.aval}`,
      `Habitaciones deseadas: ${payload.habitacionesDeseadas}`,
      `Acepta otras opciones: ${payload.otrasOpciones}`,
      `Comentarios: ${payload.comentario || '(Sin comentarios)'}`
    ].join('\n');

    const avisoCandidatura = resumenMensaje
      .split('\n')
      .map(l => (l.startsWith('Documento: ') ? `Documento: ${payload.tipoDoc} (número completo en la hoja de candidaturas)` : l))
      .join('\n');
    const [cloudOk, mailRes] = await Promise.all([
      cloudSaveSol(payload),
      sendContactMessage({
        tipo: 'candidatura',
        nombre: payload.nombre,
        email: payload.email,
        telefono: payload.telefono,
        referencia: `${payload.id} · ${refsStr}`.slice(0, 160),
        mensaje: avisoCandidatura,
        origen: 'Formulario de candidatura'
      }, {
        subject: `Nueva candidatura Deltacor Properties (${refsStr}) - ${payload.nombre}`,
        name: payload.nombre,
        email: payload.email,
        replyto: payload.email,
        message: resumenMensaje,
        id_solicitud: payload.id,
        fecha: payload.fecha,
        documento: `${payload.tipoDoc}: ${payload.dni}`,
        telefono: payload.telefono,
        viviendas: refsStr,
        adultos: payload.adultos,
        ninos: payload.ninos,
        mascotas: payload.mascotas,
        ingresos_mensuales: `${payload.ingresos} €`,
        aval: payload.aval,
        otras_opciones: payload.otrasOpciones,
        habitaciones_deseadas: payload.habitacionesDeseadas
      })
    ]);

    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = prevBtnTxt; }

    if (!cloudOk && !mailRes.ok) {
      notify('No se pudo enviar la candidatura ahora mismo. Comprueba tu conexión y vuelve a intentarlo.');
      return;
    }

    SOLS.unshift(payload);
    saveSessionReceipt(payload);
    if (cfg.appsScriptUrl) {
      trackBgOp(syncToGoogleSheets('upsert', payload));
    }

    notify(cloudOk && mailRes.ok
      ? `¡Candidatura ${payload.id} registrada y enviada! Redirigiendo…`
      : cloudOk
        // Guardada en la base de datos aunque falle el aviso por correo: el equipo la ve en el panel
        ? `Candidatura ${payload.id} registrada correctamente. Puedes seguirla en tu área de clientes.`
        : `Candidatura ${payload.id} enviada a Deltacor Properties. Guarda este número de referencia.`);
    const savedEmail = payload.email;
    const savedId = payload.id;
    SEL = [];
    fm.reset();
    elDni.classList.remove('invalid');
    elDniErr.hidden = true;
    if (elDniHint) elDniHint.hidden = true;
    elMw.hidden = true;
    elMt.required = false;
    setTimeout(() => {
      location.hash = 'area-clientes';
      setTimeout(() => {
        if ($('quickLookupEmail')) $('quickLookupEmail').value = savedEmail;
        if ($('quickLookupCode')) $('quickLookupCode').value = savedId;
        if ($('quickLookupEmail') && $('quickLookupCode')) $('quickLookupBtn')?.click();
      }, 80);
    }, 650);
  };
}

/* ==========================================================================
   VISTAS PRINCIPALES
   ========================================================================== */
function heroUnitsBtnLabel(n, avail = n) {
  if (n > 1) return 'Explorar viviendas'; // sin número: el botón no muestra cuántas hay
  if (n === 1) return avail > 0 ? 'Ver la vivienda disponible' : 'Ver vivienda publicada';
  return 'Avísame de nuevas viviendas';
}
// Lleva al bloque "Entérate antes que nadie" visible en la vista actual
function scrollToAlertBox() {
  const box = document.querySelector('.view.on #homeAlertBox, .view.on #promosAlertBox');
  if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return Boolean(box);
}
function syncHeroUnitsBtn(n, avail = n) {
  const btn = $('heroBtnUnits');
  if (!btn) return;
  btn.textContent = heroUnitsBtnLabel(n, avail);
  btn.onclick = n > 0 ? null : e => { if (scrollToAlertBox()) e.preventDefault(); };
}

// La portada llega pre-generada en index.html (build: scripts/prerender-home.mjs) para quien lee la web sin
// JavaScript. Al arrancar se reutilizan sus textos, la foto principal y las tarjetas de promociones, así la
// portada no parpadea ni salta mientras llegan los datos (después se actualizan como siempre).
function readPrerenderedHome() {
  const root = document.querySelector('#app [data-prerender]');
  if (!root) return null;
  const text = id => String(root.querySelector(`#${id}`)?.textContent || '').trim();
  const visual = root.querySelector('#homeHeroVisual');
  const promos = root.querySelector('#homePromosGrid');
  root.querySelectorAll('img[data-cover-of][data-cover-sig]').forEach(img => {
    const src = img.getAttribute('src') || '';
    if (/^(?:\.\/)?promociones\/[a-z0-9-]+\/portada\.(?:webp|jpg|png)$/i.test(src)) {
      PRERENDER_COVERS.set(img.dataset.coverOf, { url: src, sig: img.dataset.coverSig });
    }
  });
  return {
    tag: text('heroTag'),
    title: text('heroTitle'),
    desc: text('heroDesc'),
    btnText: text('heroBtnUnits'),
    // HTML generado y escapado en el build, servido por la propia web (no procede de datos del usuario)
    visualHtml: visual && visual.querySelector('#heroFacadeClick img') ? visual.innerHTML : '',
    promosHtml: promos ? promos.innerHTML : ''
  };
}
function heroTitleHtml(title) {
  const t = String(title || '');
  const m = t.match(/Deltacor Properties/i);
  return m ? `${esc(t.slice(0, m.index))}<em>${esc(m[0])}</em>${esc(t.slice(m.index + m[0].length))}` : esc(t);
}

function renderApp() {
  const pre = readPrerenderedHome();
  HOME_AWAITING_CLOUD = Boolean(pre) && !PUBLIC_SYNC_DONE;
  // Red lenta o caída: como mucho 8 s con la portada pre-generada (sus datos son reales, del último build)
  if (HOME_AWAITING_CLOUD) setTimeout(() => { if (releasePrerenderedHome()) refreshAllPropertyViews(); }, 8000);
  const initPubUnits = getPublicUnits();

  $('app').innerHTML = `
  <!-- 1. INICIO -->
  <section class="view" id="v-inicio">
    <div class="hero">
      <div class="hero-copy">
        <span class="tag new-launch" id="heroTag">${esc(pre?.tag || DEFAULT_HERO_TEXTS.heroTag)}</span>
        <h1 id="heroTitle">${heroTitleHtml(pre?.title || DEFAULT_HERO_TEXTS.heroTitle)}</h1>
        <p id="heroDesc">${esc(pre?.desc || DEFAULT_HERO_TEXTS.heroSubtitle)}</p>
        <div class="cta">
          <a class="btn" id="heroBtnUnits" href="#viviendas">${esc(pre?.btnText || heroUnitsBtnLabel(initPubUnits.length, initPubUnits.filter(isUnitBookable).length))}</a>
          <a class="btn g" href="#promociones">${ICO('building')} Ver promociones</a>
          <a class="btn g" href="#alzado">Alzado interactivo</a>
        </div>
      </div>
      <div class="hero-visual" id="homeHeroVisual">${pre?.visualHtml || ''}</div>
    </div>

    <div class="tick">
      <span>${ICO('building')} Pisos, casas y naves</span>
      <span>${ICO('bolt')} Certificado energético en cada ficha</span>
      <span>${ICO('qr')} Acceso directo por QR</span>
      <span>${ICO('search')} Gestión directa sin intermediarios</span>
    </div>

    <div class="stats" id="homeStats"></div>

    <div class="head" id="homePromosHead">
      <div>
        <h2>Nuestras Promociones</h2>
        <p>Promociones activas y próximos lanzamientos gestionados directamente por <span class="nowrap">Deltacor Properties</span>.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" id="homePromosActs">
        <a class="btn g sm" href="#promociones">Ver todas las promociones →</a>
      </div>
    </div>
    <div class="promos-grid" id="homePromosGrid">${pre?.promosHtml || ''}</div>
    <div id="homeAlertTopSlot"></div>

    <div class="head">
      <div>
        <h2 id="promoTitle">Residencial Cadmia · Galería y calidades</h2>
        <p id="promoSub">Imágenes arquitectónicas y especificaciones de nuestra promoción de obra nueva en alquiler.</p>
      </div>
    </div>
    <div class="promo-box">
      <div class="promo-gallery" id="promoGallery"></div>
      <div class="promo-grid" id="promoGrid"></div>
    </div>

    <div class="head" id="homeFeaturedHead">
      <div>
        <h2>Viviendas destacadas disponibles</h2>
        <p>Consulta la ficha completa con galería fotográfica, plano técnico, QR individual y formulario pre-marcado.</p>
      </div>
      <a class="btn g sm" href="#viviendas">Ver catálogo completo →</a>
    </div>
    <div class="grid" id="homeFeatured"></div>

    <div id="homeAlertBottomSlot"><div id="homeAlertBox"></div></div>

    <div class="qr-showcase" id="homeQrShowcase" hidden></div>
  </section>

  <!-- 1B. PROMOCIONES -->
  <section class="view" id="v-promociones">
    <div class="head">
      <div>
        <h2>Promociones · Deltacor Properties</h2>
        <p>Explora nuestras promociones y los inmuebles en alquiler: obra nueva, pisos, casas y naves.</p>
      </div>
      <div id="promosPageActs" style="display:flex;gap:8px;flex-wrap:wrap"></div>
    </div>
    <div class="promos-grid" id="promosPageGrid"></div>
    <div id="promosAlertBox"></div>
  </section>

  <!-- 2. CATÁLOGO DE VIVIENDAS -->
  <section class="view" id="v-viviendas">
    <div class="head">
      <div>
        <h2>Catálogo de viviendas en alquiler</h2>
        <p>Selecciona una promoción y filtra en tiempo real por dormitorios, extras, precio máximo, estado o referencia.</p>
      </div>
    </div>

    <div class="promo-switcher" id="catPromoSwitcher"></div>

    <div class="filter-bar">
      <div class="chips" id="ch">
        <button type="button" class="chip on" data-h="0">Todas</button>
        <button type="button" class="chip" data-h="2">2 habitaciones</button>
        <button type="button" class="chip" data-h="3">3 habitaciones</button>
        <button type="button" class="chip" data-h="4">4 habitaciones</button>
        <button type="button" class="chip" data-kind="nave" id="naveFilterChip" hidden>${ICO('building')} Naves</button>
        <button type="button" class="chip" data-x="onlyU" id="usadaFilterChip" hidden>Usadas</button>
        <button type="button" class="chip" data-x="t">${ICO('sun')} Con terraza</button>
        <button type="button" class="chip" data-x="g">${ICO('car')} Con garaje</button>
        <button type="button" class="chip" data-x="tr">${ICO('box')} Con trastero</button>
        <button type="button" class="chip" data-x="onlyD">${ICO('check')} Solo disponibles</button>
        <button type="button" class="chip" data-x="onlyFav" id="favFilterChip">${ICO('heart')} Favoritas (<span id="favCountChip">0</span>)</button>
      </div>
      <div class="mob-filter-bar">
        <button type="button" class="btn g sm" id="catAdvToggleBtn" aria-expanded="false" aria-controls="catAdvFilters" style="width:100%;justify-content:space-between">
          <span>${ICO('sliders')} Buscar, planta y presupuesto <span id="catAdvCount" class="st D" style="margin-left:6px;display:none">0</span></span>
          <span id="catAdvChev">${ICO('chevron')}</span>
        </button>
      </div>
      <div class="filter-adv-wrap" id="catAdvFilters" data-collapsed="true">
        <div class="filter-inputs">
          <label style="margin:0">Buscar referencia<input id="q" maxlength="40" placeholder="Ej. REF-14" autocapitalize="characters" autocorrect="off" spellcheck="false"></label>
          <label style="margin:0">Planta<select id="fPl"><option value="ALL">Todas las plantas</option></select></label>
          <div class="price-slider-box">
            <div class="price-slider-hd">
              <label for="mx" style="margin:0">Presupuesto máximo</label>
              <div class="price-slider-val">
                <span id="mxVal">Sin límite</span>
                <button type="button" class="price-reset-btn" id="mxReset" hidden>Sin límite</button>
              </div>
            </div>
            <input class="price-range" id="mx" type="range" min="800" max="2000" step="25" value="2000" aria-label="Presupuesto máximo mensual">
            <div class="price-slider-scale">
              <span id="mxMinLbl">800 €</span>
              <span id="mxMidLbl">1.400 €</span>
              <span id="mxMaxLbl">2.000 €</span>
            </div>
          </div>
        </div>
      </div>
      <div class="filter-foot">
        <div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center">
          <span id="catCountHint">Mostrando viviendas disponibles</span>
          <span id="catSolvHint"></span>
        </div>
        <div class="cat-sort-wrap">
          <label for="fSort">Ordenar:</label>
          <select id="fSort" aria-label="Ordenar viviendas">
            <option value="avail">Disponibles primero</option>
            <option value="price-asc">Precio: menor a mayor</option>
            <option value="price-desc">Precio: mayor a menor</option>
            <option value="m2-desc">Mayor superficie (m²)</option>
            <option value="pl-desc">Plantas más altas</option>
            <option value="ref">Referencia (A–Z)</option>
          </select>
        </div>
      </div>
    </div>
    <div class="fav-banner" id="favBanner" hidden></div>
    <div class="grid" id="gr"></div>
  </section>

  <!-- 3. FICHA INDIVIDUAL DE VIVIENDA -->
  <section class="view" id="v-ficha"></section>

  <!-- 2B. ALZADO INTERACTIVO PROFUNDO -->
  <section class="view" id="v-alzado">
    <div class="head">
      <div>
        <h2 id="alzadoTitle">Alzado Interactivo · Residencial Cadmia</h2>
        <p>Explora el edificio completo por promoción, portal y planta, resalta viviendas según tus criterios e inspecciona su plano y solvencia al instante.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn g sm" href="#viviendas">Ver en modo catálogo</a>
        <a class="btn sm" href="#contacto">Enviar candidatura</a>
      </div>
    </div>
    <div id="alzadoApp"></div>
  </section>

<section class="view" id="v-condiciones">
    <div class="head">
      <div>
        <h2>Condiciones de arrendamiento</h2>
        <p>Requisitos transparentes de solvencia, garantías y fases del proceso de selección.</p>
      </div>
    </div>
    <div class="split">
      <div id="condList"></div>
      <div class="panel">
        <h3>Simulador rápido de solvencia</h3>
        <p class="m" style="margin-bottom:12px">Calcula al instante qué viviendas de la promoción encajan con los ingresos netos de tu unidad familiar.</p>
        <label>Ingresos netos mensuales conjuntos (€)
          <input id="ing" type="number" inputmode="decimal" value="3300" min="0" max="1000000" step="100">
        </label>
        <div class="est">
          <span>Renta mensual máxima recomendada</span><br>
          <b id="mxr">1.100 €</b>
        </div>
        <div id="sim" class="m"></div>
      </div>
    </div>
  </section>

  <!-- 5. QUIÉNES SOMOS -->
  <section class="view" id="v-quienes">
    <div class="head"><div><h2>Quiénes somos</h2><p>Gestión patrimonial directa, transparente y sin intermediarios.</p></div></div>
    <div class="split">
      <div class="panel">
        <h3 id="quienesTitle">Deltacor Properties S.L.</h3>
        <div id="quienesP1" class="rt" style="margin-top:10px;color:var(--mut)"></div>
        <div id="quienesP2" class="rt" style="margin-top:10px;color:var(--mut)"></div>
      </div>
      <div class="panel">
        <h3>Nuestro compromiso con el inquilino</h3>
        <ul id="quienesList" style="margin-top:10px;padding-left:18px;color:var(--mut);display:grid;gap:8px"></ul>
      </div>
    </div>
  </section>

  <!-- 6. CONSEJOS DE ALQUILER (CMS) -->
  <section class="view" id="v-consejos">
    <div class="head"><div><h2>Consejos y guías de alquiler</h2><p>Recomendaciones prácticas para candidatos e inquilinos.</p></div></div>
    <div id="blogList"></div>
  </section>

  <!-- 7. FORMULARIO ÚNICO Y CONTACTO -->
  <section class="view" id="v-contacto">
    <div class="head">
      <div>
        <h2>Solicitud de alquiler y contacto</h2>
        <p>Rellena este único formulario para postularte a una o varias viviendas simultáneamente.</p>
      </div>
    </div>
    <div class="split">
      <div class="panel" id="mainFormContainer"></div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="panel">
          <h3 id="oficinaTitle">Oficina de atención</h3>
          <p class="m" id="oficinaDir" style="margin-top:8px"></p>
          <p class="m" id="oficinaHor" style="margin-top:6px"></p>
          <p class="m" id="oficinaEmail" style="margin-top:6px"></p>
          <p class="m" id="oficinaTel" style="margin-top:6px" hidden></p>
          <div id="oficinaWaWrap" style="margin-top:10px" hidden></div>
          <div id="oficinaMapWrap" style="margin-top:14px;border-radius:6px;overflow:hidden;border:1px solid var(--line)"></div>
        </div>
        <div class="panel">
          <h3>Consulta general rápida</h3>
          <form id="quickContact" novalidate>
            <input type="text" name="qc_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
            <label>Nombre<input id="qcName" required minlength="2" maxlength="100" autocomplete="name" autocapitalize="words" placeholder="Tu nombre"></label>
            <label>Email<input id="qcEmail" type="email" required maxlength="160" autocomplete="email" placeholder="tu@email.com"></label>
            <label>Mensaje<textarea id="qcMsg" rows="2" required minlength="4" maxlength="1000" placeholder="¿Tienes alguna duda antes de enviar tu candidatura?"></textarea></label>
            <button class="btn g sm" id="qcSubmit" type="submit" style="width:100%">Enviar consulta</button>
          </form>
        </div>
      </div>
    </div>
  </section>

  <!-- 8. ÁREA DE USUARIOS / MI SOLICITUD -->
  <section class="view" id="v-mi-solicitud"></section>

  <!-- 9. VISTAS DE ADMINISTRACIÓN (Accesibles solo mediante el desplegable de usuario admin) -->
  <section class="view" id="v-admin"></section>

  <!-- 10. TEXTOS LEGALES RGPD / LSSI-CE -->
  <section class="view" id="v-privacidad">
    <div class="head"><div><h2>Aviso Legal, Política de Privacidad y Cookies</h2></div></div>
    <div class="panel legal" id="legalBox"></div>
  </section>
  `;

  let alzadoFiltersExpanded = false;

  const sunProfile = ori => ({
    'Sur': 'Máxima luminosidad todo el día',
    'Sureste': 'Sol de mañana y mediodía',
    'Suroeste': 'Sol de tarde y atardeceres',
    'Este': 'Sol directo por la mañana',
    'Oeste': 'Sol directo por la tarde',
    'Norte': 'Luz indirecta uniforme y gran confort térmico',
    'Noreste': 'Sol suave a primera hora y frescor por la tarde',
    'Noroeste': 'Luz estable y sol de última hora'
  }[ori] || 'Buena ventilación cruzada');

  const unitMatchesAlzado = v => {
    const f = alzadoFilters;
    if (f.st !== 'ALL' && v.st !== f.st) return false;
    if (f.h && Number(v.h) !== f.h) return false;
    if (f.ori !== 'ALL' && String(v.ori || '') !== f.ori) return false;
    if (f.maxR && Number(v.r) > f.maxR) return false;
    if (f.fl !== null && f.fl !== undefined && Number(v.pl) !== Number(f.fl)) return false;
    if (f.t && !v.t) return false;
    if (f.g && !v.g) return false;
    if (f.tr && !v.tr) return false;
    return true;
  };

  const alzadoColorClass = v => {
    if (alzadoColorMode === 'rooms') {
      const h = Math.max(1, Math.min(5, Number(v.h) || 2));
      return `m-h-${h}`;
    }
    if (alzadoColorMode === 'price') return Number(v.r) <= 1050 ? 'm-p-low' : Number(v.r) <= 1350 ? 'm-p-mid' : 'm-p-high';
    const safeSt = normalizeUnitSt(v.st);
    return `m-st-${safeSt}`;
  };

  const renderPromoCardHtml = (p, isAdmin = false) => {
    const meta = getPromoStatusMeta(p);
    const allUnits = getAllPromoUnits(p.id);
    const activeUnits = allUnits.filter(u => u.active !== false);
    const hiddenUnits = allUnits.length - activeUnits.length;
    const availUnits = activeUnits.filter(u => isUnitOpenSt(u.st));
    const minRent = availUnits.length
      ? Math.min(...availUnits.map(u => Number(u.r) || 0))
      : activeUnits.length ? Math.min(...activeUnits.map(u => Number(u.r) || 0)) : 0;
    const isHiddenPromo = !isPromoPublic(p);
    const isFeatured = Boolean(p.isFeatured);
    const coverSrc = getPromoCover(p);
    const canOpenAlzado = isAdmin ? true : (!isHiddenPromo && activeUnits.length > 0);
    return `
      <article class="promo-card ${p.isNew && !isHiddenPromo ? 'is-new' : ''} ${isFeatured ? 'is-featured' : ''} ${isHiddenPromo ? 'is-hidden-promo' : ''}">
        <div class="promo-card-media">
          <img src="${esc(coverSrc)}" alt="${esc(p.name)}" loading="lazy" decoding="async">
          <div class="promo-card-top">
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <span class="st ${meta.cls}">${esc(meta.label)}</span>
              ${isFeatured ? '<span class="st FEAT">★ Portada</span>' : ''}
            </div>
            <span class="ref-badge">${esc(p.location)}</span>
          </div>
          <div class="promo-card-bot">
            <h3>${esc(p.name)}</h3>
            <small>${esc(p.delivery || (p.status === 'construccion' ? 'En preparación · Próximamente' : p.status === 'usada' ? 'Usadas · Alquiler directo' : 'Alquiler obra nueva'))}${p.portalsLabel ? ` · ${esc(p.portalsLabel)}` : ''}</small>
          </div>
        </div>
        <div class="promo-card-body">
          <p class="promo-card-desc">${esc(p.summary || p.description || '')}</p>
          ${!isAdmin && !activeUnits.length ? `
          <div class="promo-kpis promo-kpis-soon"><div><b>Viviendas en preparación</b><span>Apúntate a la lista prioritaria y te avisamos antes de publicarlas</span></div></div>` : `
          <div class="promo-kpis">
            <div><b>${activeUnits.length}${isAdmin && hiddenUnits ? `<small style="font-size:.68rem;color:var(--mut);font-weight:700"> /${allUnits.length}</small>` : ''}</b><span>${isAdmin && hiddenUnits ? 'Activas / Total' : 'Viviendas'}</span></div>
            <div><b>${availUnits.length}</b><span>Disponibles</span></div>
            <div><b>${minRent > 0 ? eur(minRent) : 'Próximamente'}</b><span>${minRent > 0 ? 'Desde / mes' : 'En preparación'}</span></div>
          </div>`}
          ${isAdmin && (isHiddenPromo || hiddenUnits > 0) ? `
            <div style="font-size:.74rem;color:var(--mut);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${isHiddenPromo ? '<span class="st OFF">Promoción oculta en web pública y alzado</span>' : ''}
              ${hiddenUnits > 0 ? `<span class="st OFF">${hiddenUnits} vivienda${hiddenUnits === 1 ? '' : 's'} desactivada${hiddenUnits === 1 ? '' : 's'}</span>` : ''}
            </div>` : ''}
          <div class="promo-card-acts">
            ${!activeUnits.length && !isAdmin
              ? `<button type="button" class="btn sm" data-promo-notify="${esc(p.id)}">${ICO('bell')} Avísame</button>`
              : `<button type="button" class="btn sm" data-open-promo-cat="${esc(p.id)}">Ver viviendas</button>`}
            ${canOpenAlzado ? `<button type="button" class="btn g sm" data-open-promo-alz="${esc(p.id)}">Alzado</button>` : ''}
            ${isAdmin ? `
              <button type="button" class="feat-btn ${isFeatured ? 'is-on' : ''}" data-promo-feature="${esc(p.id)}" title="${isFeatured ? 'Esta promoción es la portada principal de Inicio' : 'Mostrar esta promoción como portada principal en Inicio'}">${isFeatured ? '★ En portada' : '☆ Marcar como portada'}</button>
              <button type="button" class="btn g sm" data-promo-edit="${esc(p.id)}">${ICO('edit')} Editar</button>
              <button type="button" class="vis-toggle ${!isHiddenPromo ? 'is-on' : 'is-off'}" data-promo-toggle="${esc(p.id)}" title="Mostrar u ocultar esta promoción en la web pública y en el alzado interactivo">${!isHiddenPromo ? 'Activa en web' : 'Oculta en web'}</button>
              <button type="button" class="btn g sm" data-promo-add-unit="${esc(p.id)}">${ICO('plus')} Vivienda</button>
              <button type="button" class="btn g sm" data-promo-bulk-units="${esc(p.id)}">${ICO('plus')} Varias</button>
            ` : ''}
          </div>
        </div>
      </article>`;
  };

  const bindPromoGridActions = container => {
    if (!container) return;
    container.onclick = e => {
      if (e.target.closest('[data-promo-notify]')) {
        scrollToAlertBox();
        return;
      }
      const catBtn = e.target.closest('[data-open-promo-cat]');
      if (catBtn) {
        activeCatalogPromo = catBtn.dataset.openPromoCat;
        location.hash = 'viviendas';
        return;
      }
      const alzBtn = e.target.closest('[data-open-promo-alz]');
      if (alzBtn) {
        const pid = alzBtn.dataset.openPromoAlz;
        const pr = PROMOS.find(p => p.id === pid);
        if (pr && !isPromoPublic(pr) && isVerifiedAdmin()) {
          alzadoShowInactive = true;
        }
        activeAlzadoPromo = pid;
        activePortal = 'ALL';
        location.hash = 'alzado';
        return;
      }
      const featBtn = e.target.closest('[data-promo-feature]');
      if (featBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = setFeaturedPromo(featBtn.dataset.promoFeature);
        if (!pr) return;
        refreshAllPropertyViews();
        notify(isPromoPublic(pr)
          ? `«${pr.name}» ahora es la promoción de portada en Inicio`
          : `«${pr.name}» marcada como portada (actívala para mostrarla en Inicio)`);
        return;
      }
      const editBtn = e.target.closest('[data-promo-edit]');
      if (editBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = PROMOS.find(p => p.id === editBtn.dataset.promoEdit);
        if (pr) openPromoEditorModal(pr);
        return;
      }
      const togBtn = e.target.closest('[data-promo-toggle]');
      if (togBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = PROMOS.find(p => p.id === togBtn.dataset.promoToggle);
        if (!pr) return;
        const currentlyVisible = isPromoPublic(pr);
        pr.visible = !currentlyVisible;
        if (pr.visible && pr.status === 'oculta') pr.status = pr.isNew ? 'nueva' : 'activa';
        if (!pr.visible) pr.status = 'oculta';
        savePromos();
        trackBgOp(cloudSavePromo(pr));
        refreshAllPropertyViews();
        notify(pr.visible ? `${pr.name} activada en la web y en el alzado` : `${pr.name} ocultada de la web y del alzado`);
        return;
      }
      const bulkBtn = e.target.closest('[data-promo-bulk-units]');
      if (bulkBtn) {
        if (!isVerifiedAdmin()) return;
        const pid = bulkBtn.dataset.promoBulkUnits;
        openBulkUnitsModal(pid, (_created, promoId) => {
          adminInvPromo = promoId;
          adminInvVis = 'PENDING';
          location.hash = 'admin/inventario';
        });
        return;
      }
      const addUnitBtn = e.target.closest('[data-promo-add-unit]');
      if (addUnitBtn) {
        if (!isVerifiedAdmin()) return;
        adminInvPromo = addUnitBtn.dataset.promoAddUnit;
        openUnitEditorModal(null, saved => {
          activeAlzadoPromo = saved.promoId || adminInvPromo;
          previewRef = saved.ref;
        }, addUnitBtn.dataset.promoAddUnit);
      }
    };
  };

  window.renderPromocionesPage = () => {
    const isAdmin = isVerifiedAdmin();
    const list = isAdmin ? PROMOS : getPublicPromos();
    const isPromosActive = Boolean($('v-promociones')?.classList.contains('on'));
    if (isPromosActive) {
      if ($('promosPageActs')) {
        $('promosPageActs').innerHTML = isAdmin
          ? `<button type="button" class="btn sm" id="pubAddPromoBtn">${ICO('plus')} Añadir nueva promoción</button>
             <a class="btn g sm" href="#admin/promociones">${ICO('sliders')} Panel de promociones</a>`
          : `<a class="btn sm" href="#contacto">Enviar candidatura</a>`;
        if ($('pubAddPromoBtn')) {
          $('pubAddPromoBtn').onclick = () => openPromoEditorModal(null);
        }
      }
      if ($('promosPageGrid')) {
        $('promosPageGrid').innerHTML = list.length
          ? list.map(p => renderPromoCardHtml(p, isAdmin)).join('')
          : `<div class="panel"><p class="m">No hay promociones activas en este momento.</p></div>`;
        bindPromoGridActions($('promosPageGrid'));
      }
      if (window.mountNewHomesAlert) window.mountNewHomesAlert('promosAlertBox', 'Promociones');
    }
    if ($('homePromosActs') && !HOME_AWAITING_CLOUD) {
      $('homePromosActs').innerHTML = `
        ${isAdmin ? `<button type="button" class="btn sm" id="homeAddPromoBtn">${ICO('plus')} Añadir promoción</button>` : ''}
        <a class="btn g sm" href="#promociones">Ver todas (${list.length}) →</a>`;
      if ($('homeAddPromoBtn')) {
        $('homeAddPromoBtn').onclick = () => openPromoEditorModal(null);
      }
    }
    if ($('homePromosGrid') && !HOME_AWAITING_CLOUD) {
      $('homePromosGrid').innerHTML = list.length
        ? list.map(p => renderPromoCardHtml(p, isAdmin)).join('')
        : `<div class="panel"><p class="m">Próximamente anunciaremos nuevas promociones.</p></div>`;
      bindPromoGridActions($('homePromosGrid'));
    }
  };

  window.renderAlzadoPage = () => {
    const root = $('alzadoApp');
    if (!root) return;

    const isAdmin = isVerifiedAdmin();
    const publicPromos = getPublicPromos();
    const hiddenPromos = PROMOS.filter(p => !isPromoPublic(p));
    const visiblePromos = (isAdmin && alzadoShowInactive) ? PROMOS : publicPromos;

    if (!visiblePromos.length) {
      if ($('alzadoTitle')) $('alzadoTitle').textContent = 'Alzado Interactivo · Deltacor Properties';
      root.innerHTML = `
        <div class="panel" style="text-align:center;padding:38px 24px">
          <h3 style="margin-bottom:8px">Sin promociones activas en el alzado interactivo</h3>
          <p class="m" style="max-width:560px;margin:0 auto 16px">${isAdmin && hiddenPromos.length
            ? `Hay ${hiddenPromos.length} promoción${hiddenPromos.length === 1 ? '' : 'es'} desactivada${hiddenPromos.length === 1 ? '' : 's'}, por lo que sus viviendas están ocultas del alzado interactivo público.`
            : 'Actualmente no hay promociones activas publicadas en el alzado interactivo.'}</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${isAdmin && hiddenPromos.length ? `<button type="button" class="btn g sm" id="alzShowHiddenEmptyBtn">Mostrar promociones ocultas (${hiddenPromos.length})</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn sm" id="alzAddPromoEmptyBtn">${ICO('plus')} Añadir nueva promoción</button>` : ''}
            <a class="btn g sm" href="#promociones">Ver promociones</a>
          </div>
        </div>`;
      root.onclick = e => {
        if (e.target.closest('#alzShowHiddenEmptyBtn')) {
          alzadoShowInactive = true;
          renderAlzadoPage();
          return;
        }
        if (e.target.closest('#alzAddPromoEmptyBtn')) {
          openPromoEditorModal(null, saved => {
            activeAlzadoPromo = saved.id;
            activePortal = 'ALL';
            if (!isPromoPublic(saved)) alzadoShowInactive = true;
            renderAlzadoPage();
          });
        }
      };
      return;
    }

    if (!visiblePromos.some(p => p.id === activeAlzadoPromo)) {
      const feat = getFeaturedPromo();
      activeAlzadoPromo = (feat && visiblePromos.some(p => p.id === feat.id) ? feat : visiblePromos[0]).id;
    }
    const curPromo = visiblePromos.find(p => p.id === activeAlzadoPromo) || visiblePromos[0];
    const curPromoIsHidden = !isPromoPublic(curPromo);
    if ($('alzadoTitle')) {
      $('alzadoTitle').textContent = `Alzado Interactivo · ${curPromo.name}`;
    }

    const promoAllUnits = getAllPromoUnits(curPromo.id);
    const promoPublicUnits = curPromoIsHidden ? [] : promoAllUnits.filter(u => u.active !== false);
    const hiddenCount = promoAllUnits.length - promoPublicUnits.length;
    const baseUnits = (isAdmin && alzadoShowInactive) ? promoAllUnits : promoPublicUnits;
    const hasAnyHidden = hiddenPromos.length > 0 || hiddenCount > 0;
    const hiddenSummaryParts = [];
    if (hiddenPromos.length > 0) hiddenSummaryParts.push(`${hiddenPromos.length} prom.`);
    if (hiddenCount > 0) hiddenSummaryParts.push(`${hiddenCount} viv.`);
    const hiddenSummaryText = hiddenSummaryParts.join(' · ');

    const promoSelectorHtml = visiblePromos.length > 0 ? `
      <div class="promo-switcher" id="alzPromoBar" style="margin-bottom:0">
        ${visiblePromos.map(p => {
          const pAll = getAllPromoUnits(p.id);
          const pHidden = !isPromoPublic(p);
          const pAct = pHidden ? 0 : pAll.filter(u => u.active !== false).length;
          return `<button type="button" class="chip ${p.id === curPromo.id ? 'on' : ''}" data-alz-promo="${esc(p.id)}">
            ${p.isFeatured && !pHidden ? '<span title="Promoción de portada" style="color:var(--b1)">★</span> ' : ''}${esc(p.name)}
            ${p.isNew && !pHidden ? '<span class="new-tag-inline">NUEVA</span>' : ''}
            ${pHidden ? '<span class="off-tag-inline">OCULTA</span>' : ''}
            ${p.status === 'construccion' ? '<span style="font-size:.66rem;opacity:.85">· En preparación</span>' : ''}
            ${isAdmin ? `<span style="opacity:.8">(${pAct}/${pAll.length})</span>` : ''}
          </button>`;
        }).join('')}
        ${isAdmin && (hasAnyHidden || alzadoShowInactive) ? `
          <button type="button" class="chip ${alzadoShowInactive ? 'on' : ''}" id="alzToggleInactiveBtn" style="margin-left:auto">
            ${alzadoShowInactive ? 'Ocultar desactivadas' : `Mostrar ocultas (${hiddenSummaryText})`}
          </button>` : ''}
      </div>` : '';

    if (!baseUnits.length) {
      root.innerHTML = `
        <div class="alz-toolbar">${promoSelectorHtml}</div>
        <div class="panel" style="text-align:center;padding:36px 24px">
          <h3 style="margin-bottom:8px">${isAdmin ? `Alzado automático · ${esc(curPromo.name)}` : `Próximamente · ${esc(curPromo.name)}`}</h3>
          <p class="m" style="max-width:560px;margin:0 auto 14px">${isAdmin
            ? (hiddenCount > 0
              ? `Esta promoción tiene ${hiddenCount} vivienda${hiddenCount === 1 ? '' : 's'} desactivada${hiddenCount === 1 ? '' : 's'} o en una promoción oculta.`
              : `Todavía no hay viviendas activas en <b>${esc(curPromo.name)}</b>. El alzado interactivo se construye automáticamente por portales y plantas a medida que añades viviendas a esta promoción.`)
            : `Todavía no hay viviendas publicadas en <b>${esc(curPromo.name)}</b>. Apúntate a la lista prioritaria y te avisaremos antes que a nadie cuando abran las solicitudes.`}</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${isAdmin && hiddenCount > 0 ? `<button type="button" class="btn g sm" id="alzShowHiddenEmptyBtn">Mostrar viviendas ocultas (${hiddenCount})</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn g sm" id="alzBulkUnitsBtn">${ICO('plus')} Crear varias viviendas</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn sm" id="alzAddFirstBtn">${ICO('plus')} Añadir primera vivienda a ${esc(curPromo.name)}</button>` : ''}
            ${!isAdmin ? `<a class="btn sm" href="#promociones">${ICO('bell')} Avisarme de novedades</a><a class="btn g sm" href="#viviendas">Ver catálogo publicado</a>` : ''}
          </div>
        </div>`;
      root.onclick = e => {
        const prBtn = e.target.closest('[data-alz-promo]');
        if (prBtn) { activeAlzadoPromo = prBtn.dataset.alzPromo; activePortal = 'ALL'; renderAlzadoPage(); return; }
        if (e.target.closest('#alzToggleInactiveBtn') || e.target.closest('#alzShowHiddenEmptyBtn')) {
          alzadoShowInactive = !alzadoShowInactive;
          renderAlzadoPage();
          return;
        }
        if (e.target.closest('#alzBulkUnitsBtn')) {
          openBulkUnitsModal(curPromo.id, (_created, promoId) => {
            adminInvPromo = promoId;
            adminInvVis = 'PENDING';
            location.hash = 'admin/inventario';
          });
          return;
        }
        if (e.target.closest('#alzAddFirstBtn')) {
          openUnitEditorModal(null, saved => {
            activeAlzadoPromo = saved.promoId || curPromo.id;
            previewRef = saved.ref;
            activePortal = 'ALL';
            renderAlzadoPage();
          }, curPromo.id);
        }
      };
      return;
    }

    const portals = [...new Set(baseUnits.map(v => String(v.portal || 'Portal A').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    if (activePortal !== 'ALL' && !portals.includes(activePortal)) {
      activePortal = 'ALL';
    }
    const visiblePortals = activePortal === 'ALL' ? portals : [activePortal];
    const scopeUnits = baseUnits.filter(v => visiblePortals.includes(String(v.portal || 'Portal A').trim()));

    const allFloors = [...new Set(scopeUnits.map(v => Number(v.pl)).filter(Number.isFinite))].sort((a, b) => b - a);
    const maxFloor = allFloors.length ? Math.max(...allFloors) : 6;
    if (alzadoFilters.fl !== null && !allFloors.includes(Number(alzadoFilters.fl))) {
      alzadoFilters.fl = null;
    }

    const roomCounts = [...new Set(baseUnits.map(v => Number(v.h)).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
    if (alzadoFilters.h && !roomCounts.includes(alzadoFilters.h)) {
      alzadoFilters.h = 0;
    }

    const orientations = [...new Set(baseUnits.map(v => String(v.ori || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    if (alzadoFilters.ori !== 'ALL' && !orientations.includes(alzadoFilters.ori)) {
      alzadoFilters.ori = 'ALL';
    }

    const highestRent = Math.max(...baseUnits.map(v => Number(v.r) || 0), 1500);
    const rentThresholds = [1050, 1250, 1500];
    if (highestRent > 1500) rentThresholds.push(1800);
    if (highestRent > 1800) rentThresholds.push(2200);
    if (highestRent > 2200) rentThresholds.push(3000);

    const matchedUnits = scopeUnits.filter(unitMatchesAlzado);

    if (!scopeUnits.some(v => v.ref === previewRef)) {
      previewRef = (matchedUnits.find(v => isUnitOpenSt(v.st)) || matchedUnits[0] || scopeUnits[0] || baseUnits[0]).ref;
    }
    const cur = baseUnits.find(v => v.ref === previewRef) || scopeUnits[0] || baseUnits[0];
    const curSafeSt = normalizeUnitSt(cur.st);
    const curRefUri = encodeURIComponent(cur.ref);
    const photos = getUnitPhotos(cur);
    const inCmp = CMP.includes(cur.ref);
    const curBookable = isUnitBookable(cur);

    const cntD = scopeUnits.filter(v => isUnitOpenSt(v.st)).length;
    const cntR = scopeUnits.filter(v => v.st === 'R').length;
    const cntA = scopeUnits.filter(v => v.st === 'A').length;
    const cntC = scopeUnits.filter(v => v.st === 'C').length;
    const cntP = scopeUnits.filter(v => v.st === 'P').length;
    const tot = scopeUnits.length || 1;
    const pctD = (cntD / tot * 100).toFixed(1);
    const pctR = (cntR / tot * 100).toFixed(1);
    const pctA = (cntA / tot * 100).toFixed(1);
    const pctC = (cntC / tot * 100).toFixed(1);
    const pctP = (cntP / tot * 100).toFixed(1);

    const activeFilterCount =
      (alzadoFilters.st !== 'ALL' ? 1 : 0) +
      (alzadoFilters.h ? 1 : 0) +
      (alzadoFilters.ori !== 'ALL' ? 1 : 0) +
      (alzadoFilters.maxR ? 1 : 0) +
      (alzadoFilters.fl !== null ? 1 : 0) +
      (alzadoFilters.t ? 1 : 0) +
      (alzadoFilters.g ? 1 : 0) +
      (alzadoFilters.tr ? 1 : 0);
    const hasFilters = activeFilterCount > 0;
    const priceM2 = cur.m2 > 0 ? (cur.r / cur.m2).toFixed(1) : '0.0';
    const fianza = cur.r;
    const garantia = cur.r;
    const entrada = cur.r + fianza + garantia;
    const incNum = Number(alzadoIncome) || 0;
    const ratioVerdict = incNum > 0 ? solvencyVerdict(cur.r, incNum) : null;
    const ratioCls = ratioVerdict ? ratioVerdict.cls : '';
    const ratioMsg = ratioVerdict
      ? ratioVerdict.text
      : `Introduce tus ingresos netos mensuales para comprobar la solvencia sobre esta vivienda (ingresos mínimos: ${eur(minIncomeForRent(cur.r))}/mes).`;

    const roomPalette = { 1: '#a3d959', 2: '#84bd38', 3: '#5a8e1b', 4: '#3c4d5b', 5: '#24303a' };
    const legendHtml = alzadoColorMode === 'status'
      ? `<span><i class="dot ok"></i>Disponible (${cntD})</span><span><i class="dot warn"></i>Reservada (${cntR})</span><span><i class="dot bad"></i>Alquilada (${cntA})</span>${cntC > 0 ? `<span><i class="dot" style="background:#546777"></i>En preparación (${cntC})</span>` : ''}${cntP > 0 ? `<span><i class="dot" style="background:#0e7490"></i>Próximamente (${cntP})</span>` : ''}`
      : alzadoColorMode === 'rooms'
        ? roomCounts.map(n => `<span><i class="dot" style="background:${roomPalette[Math.min(5, n)] || '#3c4d5b'}"></i>${n} Dormitorio${n > 1 ? 's' : ''}</span>`).join('')
        : `<span><i class="dot ok"></i>Hasta 1.050 €/mes</span><span><i class="dot" style="background:#3c4d5b"></i>1.051 – 1.350 €/mes</span><span><i class="dot" style="background:#8a5624"></i>Más de 1.350 €/mes</span>`;

    const colsCls = visiblePortals.length === 1 ? 'cols-1' : visiblePortals.length === 2 ? 'cols-2' : visiblePortals.length === 3 ? 'cols-3' : 'cols-4';
    const hasCustomPlan = Boolean((cur.customPlanUrl && isSafeImageSrc(cur.customPlanUrl)) || normalizePlanPdf(cur.planPdf));
    const salonM2Show = Number(cur.planSalonM2) > 0 ? Number(cur.planSalonM2) : Math.round(cur.m2 * 0.34);

    const curIsNave = isNaveUnit(cur);
    const renderInspectorBody = () => {
      if (alzadoInspTab === 'plan') {
        const planSpecs = curIsNave
          ? `
            <div><small>Zona diáfana aprox.</small><b>${Math.round(cur.m2 * 0.78)} m²</b></div>
            <div><small>Oficina / Despachos</small><b>${Number(cur.h) > 0 ? `${Number(cur.h)} despacho${Number(cur.h) > 1 ? 's' : ''}` : 'Espacio diáfano'}</b></div>
            <div><small>Aseos / Vestuarios</small><b>${Number(cur.b) > 0 ? `${Number(cur.b)} aseo${Number(cur.b) > 1 ? 's' : ''}` : 'A consultar'}</b></div>
            <div><small>${cur.t ? 'Patio / Muelle' : 'Superficie total'}</small><b>${cur.t ? 'Exterior ' + esc(cur.ori) : Number(cur.m2) + ' m² construidos'}</b></div>`
          : `
            <div><small>Salón-comedor aprox.</small><b>${salonM2Show} m²</b></div>
            <div><small>Dormitorio suite</small><b>${Math.round(cur.m2 * 0.17)} m²</b></div>
            <div><small>Cocina y zona día</small><b>${Math.round(cur.m2 * 0.14)} m²</b></div>
            <div><small>${cur.t ? 'Terraza privada' : 'Distribución total'}</small><b>${cur.t ? 'Exterior ' + esc(cur.ori) : Number(cur.m2) + ' m² construidos'}</b></div>`;
        return `
          <div class="alz-plan-clickable" data-open-plan-zoom="${esc(cur.ref)}" title="Pulsa para ampliar y hacer zoom" style="text-align:center;margin-bottom:8px">${buildPlanSvg(cur)}</div>
          <button type="button" class="btn g sm full" data-open-plan-zoom="${esc(cur.ref)}" style="margin-bottom:10px">${ICO('search')} Ampliar plano y hacer zoom</button>
          <div class="alz-spec-mini">${planSpecs}</div>
          <p class="m" style="font-size:.77rem">${cur.planNote ? esc(cur.planNote) : `${hasCustomPlan ? 'Plano técnico de' : 'Plano esquemático orientativo de'} <b>${esc(cur.nombre)}</b>. Solicita el dossier acotado en tu visita o candidatura.`}</p>`;
      }
      if (alzadoInspTab === 'sim') {
        return `
          <div style="margin-bottom:10px">
            <div class="alz-sim-row"><span>Renta mensual</span><b>${eur(cur.r)} / mes</b></div>
            <div class="alz-sim-row"><span>Fianza legal (1 mes · AVS Madrid)</span><b>${eur(fianza)}</b></div>
            <div class="alz-sim-row"><span>Garantía adicional (1 mes)</span><b>${eur(garantia)}</b></div>
            <div class="alz-sim-row"><span>Total estimado a la firma</span><b style="color:var(--b1)">${eur(entrada)}</b></div>
            <div class="alz-sim-row"><span>Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)</span><b>${eur(minIncomeForRent(cur.r))} / mes</b></div>
          </div>
          <label style="margin-bottom:6px;font-size:.78rem">Tus ingresos netos mensuales (€)
            <input id="alzIncomeInp" type="number" inputmode="decimal" min="0" max="1000000" step="any" value="${esc(alzadoIncome)}" placeholder="Ej: 3200">
          </label>
          <div id="alzRatioBox" class="alz-ratio-box ${incNum > 0 ? ratioCls : ''}">${ratioMsg}</div>`;
      }
      const curExtras = curIsNave
        ? [cur.t ? 'Patio/Muelle' : '', cur.g ? 'Parking/Carga' : '', cur.tr ? 'Oficina/Almacén' : ''].filter(Boolean).join(' · ')
        : [cur.t ? 'Terraza' : '', cur.g ? 'Garaje' : '', cur.tr ? 'Trastero' : ''].filter(Boolean).join(' · ');
      return `
        <div class="alz-spec-mini">
          <div><small>Promoción</small><b>${esc(curPromo.name)}</b></div>
          <div><small>Superficie</small><b>${Number(cur.m2)} m² (${priceM2} €/m²)</b></div>
          <div><small>${curIsNave ? 'Tipo / Distribución' : 'Distribución'}</small><b>${esc(unitDistLabel(cur))}</b></div>
          <div><small>Ubicación</small><b>${esc(cur.portal)} · ${floorFullLabel(cur.pl)}</b></div>
          <div><small>Orientación</small><b>${esc(cur.ori)} · CEE ${esc(ceeShort(cur))}</b></div>
          <div><small>Equipamiento</small><b>${curExtras || 'Sin extras'}</b></div>
        </div>
        <p class="m" style="font-size:.82rem;line-height:1.55">${esc(structureDescription(cur.desc).lead)}${structureDescription(cur.desc).sections.length ? ` <a href="#ficha/${encodeURIComponent(cur.ref)}" style="font-weight:700;color:var(--b1)">Ver descripción completa →</a>` : ''}</p>`;
    };

    root.innerHTML = `
      <div class="alz-toolbar">
        ${promoSelectorHtml}
        <div class="alz-top-row">
          <div class="alz-seg" role="tablist" aria-label="Seleccionar vista de portal">
            <button type="button" class="${activePortal === 'ALL' ? 'on' : ''}" data-alz-portal="ALL">Edificio completo (${baseUnits.length})</button>
            ${portals.map(p => {
              const free = baseUnits.filter(v => String(v.portal || 'Portal A').trim() === p && isUnitOpenSt(v.st)).length;
              return `<button type="button" class="${activePortal === p ? 'on' : ''}" data-alz-portal="${esc(p)}">${esc(p)} (${free} libres)</button>`;
            }).join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <div class="alz-seg" aria-label="Modo de visualización">
              <button type="button" class="${alzadoColorMode === 'status' ? 'on' : ''}" data-alz-mode="status">Por estado</button>
              <button type="button" class="${alzadoColorMode === 'rooms' ? 'on' : ''}" data-alz-mode="rooms">Por dormitorios</button>
              <button type="button" class="${alzadoColorMode === 'price' ? 'on' : ''}" data-alz-mode="price">Mapa de renta</button>
            </div>
            ${isAdmin ? `<button type="button" class="btn g sm" id="alzBulkUnitsBtn">${ICO('plus')} Varias</button><button type="button" class="btn sm" id="alzAddUnitBtn">${ICO('plus')} Añadir vivienda</button>` : ''}
          </div>
        </div>

        <div class="mob-filter-bar" style="margin-bottom:0">
          <button type="button" class="btn g sm" id="alzFiltersToggleBtn" aria-expanded="${alzadoFiltersExpanded ? 'true' : 'false'}" style="width:100%;justify-content:space-between">
            <span>${ICO('sliders')} Filtros del alzado${activeFilterCount ? ` <span class="st D" style="margin-left:6px">${activeFilterCount}</span>` : ''}</span>
            <span>${alzadoFiltersExpanded ? 'Ocultar' : 'Mostrar'}</span>
          </button>
        </div>

        <div class="alz-filters-wrap" data-collapsed="${alzadoFiltersExpanded ? 'false' : 'true'}">
          <div class="alz-filters">
            <label>Estado
              <select id="alzFSt">
                <option value="ALL" ${alzadoFilters.st === 'ALL' ? 'selected' : ''}>Todos los estados</option>
                <option value="D" ${alzadoFilters.st === 'D' ? 'selected' : ''}>Solo disponibles</option>
                <option value="R" ${alzadoFilters.st === 'R' ? 'selected' : ''}>Reservadas</option>
                <option value="A" ${alzadoFilters.st === 'A' ? 'selected' : ''}>Alquiladas</option>
                <option value="C" ${alzadoFilters.st === 'C' ? 'selected' : ''}>En preparación</option>
                <option value="P" ${alzadoFilters.st === 'P' ? 'selected' : ''}>Próximamente</option>
              </select>
            </label>
            <label>Dormitorios
              <select id="alzFH">
                <option value="0" ${alzadoFilters.h === 0 ? 'selected' : ''}>Cualquiera</option>
                ${roomCounts.map(n => `<option value="${n}" ${alzadoFilters.h === n ? 'selected' : ''}>${n} Habitaci${n === 1 ? 'ón' : 'ones'}</option>`).join('')}
              </select>
            </label>
            <label>Orientación
              <select id="alzFOri">
                <option value="ALL" ${alzadoFilters.ori === 'ALL' ? 'selected' : ''}>Todas</option>
                ${orientations.map(o => `<option value="${esc(o)}" ${alzadoFilters.ori === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
              </select>
            </label>
            <label>Renta máxima
              <select id="alzFMaxR">
                <option value="0" ${alzadoFilters.maxR === 0 ? 'selected' : ''}>Sin límite</option>
                ${rentThresholds.map(rt => `<option value="${rt}" ${alzadoFilters.maxR === rt ? 'selected' : ''}>Hasta ${eur(rt)}/mes</option>`).join('')}
              </select>
            </label>
            <div class="alz-extras">
              <button type="button" class="chip ${alzadoFilters.t ? 'on' : ''}" data-alz-extra="t">${ICO('sun')} Terraza</button>
              <button type="button" class="chip ${alzadoFilters.g ? 'on' : ''}" data-alz-extra="g">${ICO('car')} Garaje</button>
              <button type="button" class="chip ${alzadoFilters.tr ? 'on' : ''}" data-alz-extra="tr">${ICO('box')} Trastero</button>
              ${hasFilters ? `<button type="button" class="chip" id="alzResetBtn" style="color:#dc2626;border-color:#dc2626">Limpiar</button>` : ''}
            </div>
          </div>
        </div>

        <div class="alz-occ">
          <div class="alz-occ-meta">
            <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">${legendHtml}</div>
            <span class="st ${matchedUnits.length ? 'D' : 'R'}">${matchedUnits.length} de ${scopeUnits.length} viviendas resaltadas${alzadoFilters.fl !== null ? ' · ' + floorFullLabel(alzadoFilters.fl) : ''}</span>
          </div>
          <div class="alz-occ-bar" title="Disponibles ${pctD}% · Reservadas ${pctR}% · Alquiladas ${pctA}%${cntC ? ` · En preparación ${pctC}%` : ''}${cntP ? ` · Próximamente ${pctP}%` : ''}">
            <div class="seg-d" style="width:${pctD}%"></div>
            <div class="seg-r" style="width:${pctR}%"></div>
            <div class="seg-a" style="width:${pctA}%"></div>
            <div class="seg-c" style="width:${pctC}%"></div>
            <div class="seg-p" style="width:${pctP}%"></div>
          </div>
        </div>
      </div>

      <div class="alz-layout">
        <div>
          <div class="alz-building" id="alzBuildingAnchor">
            <div class="alz-roof">
              <span>${ICO('building')} CUBIERTA · ${esc(curPromo.name.toUpperCase())}${curPromo.isNew && !curPromoIsHidden ? ' · NUEVA OBRA' : ''}${curPromoIsHidden ? ' · PROMOCIÓN OCULTA EN WEB' : ''}</span>
              <span>${esc(curPromo.location.toUpperCase())} · ${portals.length} PORTAL${portals.length === 1 ? '' : 'ES'}</span>
            </div>
            <div class="alz-portals ${colsCls}">
              ${visiblePortals.map(portal => {
                const pAll = baseUnits.filter(v => String(v.portal || 'Portal A').trim() === portal);
                const pFree = pAll.filter(v => isUnitOpenSt(v.st)).length;
                return `
                <div class="alz-portal-col">
                  <div class="alz-portal-hd">
                    <b>${esc(portal)}</b>
                    <small>${pFree}/${pAll.length} libres</small>
                  </div>
                  ${allFloors.map(fl => {
                    const fUnits = pAll
                      .filter(v => Number(v.pl) === fl)
                      .sort((a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true }));
                    if (!fUnits.length) return '';
                    const isAttic = fl === maxFloor && maxFloor >= 4 && fUnits.some(u => /ático|atico/i.test(u.nombre || '') || fl >= 6);
                    return `
                    <div class="alz-floor-row">
                      <button type="button" class="alz-fl-tag ${alzadoFilters.fl === fl ? 'on' : ''}" data-alz-fl="${fl}" title="Filtrar ${floorFullLabel(fl)}">
                        <span>${floorShortLabel(fl)}</span>
                        ${fl === 0 ? '<small>Bajo</small>' : (isAttic ? '<small>Ático</small>' : '')}
                      </button>
                      <div class="alz-fl-units">
                        ${fUnits.map(v => {
                          const match = unitMatchesAlzado(v);
                          const sel = v.ref === cur.ref;
                          const isOff = v.active === false;
                          const vNave = isNaveUnit(v);
                          return `
                          <button type="button" class="alz-unit ${alzadoColorClass(v)} ${sel ? 'sel' : ''} ${match ? '' : 'dim'} ${isOff ? 'is-off' : ''}" data-alz-ref="${esc(v.ref)}" title="${esc(v.ref)} · ${esc(v.nombre)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes (${stLabel(v.st)})${isOff ? ' · Oculta en web' : ''}${v.t ? (vNave ? ' · Patio/Muelle' : ' · Terraza') : ''}${v.g ? (vNave ? ' · Parking/Carga' : ' · Garaje') : ''}${v.tr ? (vNave ? ' · Oficina/Almacén' : ' · Trastero') : ''}">
                            <div class="alz-unit-top">
                              <b>${esc(v.ref)}</b>
                              <span style="font-size:.63rem;font-weight:800;color:var(--mut)">${isOff ? 'OFF' : (vNave ? 'NAVE' : `${Number(v.h)}D`)}</span>
                            </div>
                            <div class="alz-unit-mid">${Number(v.m2)} m² · ${esc(v.ori)}</div>
                            <div class="alz-unit-bot">
                              <span>${eur(v.r)}</span>
                              <span class="alz-badges">${v.t ? `<i class="b-t" title="${vNave ? 'Patio / Muelle' : 'Terraza'}">${vNave ? 'P' : 'T'}</i>` : ''}${v.g ? `<i class="b-g" title="${vNave ? 'Parking / Carga' : 'Garaje'}">${vNave ? 'C' : 'G'}</i>` : ''}${v.tr ? `<i class="b-tr" title="${vNave ? 'Oficina / Almacén' : 'Trastero'}">${vNave ? 'Of' : 'Tr'}</i>` : ''}</span>
                            </div>
                          </button>`;
                        }).join('')}
                      </div>
                    </div>`;
                  }).join('')}
                </div>`;
              }).join('')}
            </div>
            <div class="alz-ground">
              <span>PLANTA BAJA · PORTALES DE ACCESO, ZONAS COMUNES Y PATIO AJARDINADO</span>
              <span class="m" style="font-size:.71rem">Accesibilidad universal · Ascensores</span>
            </div>
            <div class="alz-basement">
              <span>SÓTANO -1 / -2 · ${scopeUnits.filter(v => v.g).length} PLAZAS DE GARAJE · ${scopeUnits.filter(v => v.tr).length} TRASTEROS</span>
              <span>Acceso directo por ascensor</span>
            </div>
          </div>

          <div class="panel alz-floor-tbl">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              <h3 style="font-size:1.1rem">Resumen por altura (${activePortal === 'ALL' ? esc(curPromo.name) : esc(activePortal)})</h3>
              <span class="m" style="font-size:.77rem">Pulsa una planta para resaltarla en el alzado</span>
            </div>
            <div class="tbl-wrap">
              <table>
                <thead>
                  <tr><th>Planta</th><th>Libres</th><th>Tipologías</th><th>Rango renta</th><th>Sup. media</th><th>Media €/m²</th></tr>
                </thead>
                <tbody>
                  ${allFloors.map(fl => {
                    const flAll = scopeUnits.filter(v => Number(v.pl) === fl);
                    if (!flAll.length) return '';
                    const flFree = flAll.filter(v => isUnitOpenSt(v.st));
                    const minR = Math.min(...flAll.map(v => v.r));
                    const maxR = Math.max(...flAll.map(v => v.r));
                    const avgM2 = Math.round(flAll.reduce((a, b) => a + b.m2, 0) / flAll.length);
                    const avgPm2 = (flAll.reduce((a, b) => a + (b.m2 > 0 ? b.r / b.m2 : 0), 0) / flAll.length).toFixed(1);
                    const rooms = [...new Set(flAll.map(v => isNaveUnit(v) ? 'Nave' : `${Number(v.h)}D`))].sort((a, b) => (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99)).join(' · ');
                    const isAttic = fl === maxFloor && maxFloor >= 4 && flAll.some(u => /ático|atico/i.test(u.nombre || '') || fl >= 6);
                    return `
                    <tr class="${alzadoFilters.fl === fl ? 'on' : ''}" data-alz-fl="${fl}">
                      <td><b>${floorFullLabel(fl)}</b> ${isAttic ? '<span class="st D" style="margin-left:4px">Áticos</span>' : ''}</td>
                      <td><b>${flFree.length}</b> / ${flAll.length}</td>
                      <td>${rooms}</td>
                      <td>${minR === maxR ? eur(minR) : `${eur(minR)} – ${eur(maxR)}`}</td>
                      <td>${avgM2} m²</td>
                      <td>${avgPm2} €/m²</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <aside class="alz-inspector" aria-label="Detalle de vivienda seleccionada">
          <div class="alz-insp-media" id="alzInspMedia">
            <img src="${esc(photos[0].src)}" alt="${esc(cur.ref)} · ${esc(cur.nombre)}" decoding="async">
            <div class="alz-insp-top">
              <span class="ref-badge">${esc(cur.ref)} · ${esc(cur.portal)} · ${floorShortLabel(cur.pl)}</span>
              <span class="st ${curSafeSt}">${stLabel(curSafeSt)}</span>
            </div>
            <div class="alz-insp-bot">
              <div>
                <b>${esc(cur.nombre)}${curIsNave ? ' <span class="st NAVE" style="font-size:.6rem;padding:1px 6px;vertical-align:middle">NAVE</span>' : ''}</b>
                <small>${esc(curPromo.name)} · ${esc(unitDistLabel(cur))} · ${Number(cur.m2)} m² · ${esc(cur.ori)}</small>
              </div>
              <span class="ref-badge">${photos.length} foto${photos.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div class="alz-insp-body">
            <button type="button" class="btn g sm mob-back-alz" id="alzBackTopBtn" style="width:100%">↑ Volver al alzado del edificio</button>
            ${isAdmin && cur.active === false ? `<div style="margin-bottom:10px"><span class="st OFF">Desactivada / Oculta en web pública</span></div>` : ''}
            <div class="alz-insp-price">
              <span class="price">${eur(cur.r)}<small style="font:600 .8rem 'Plus Jakarta Sans',sans-serif;color:var(--mut)"> /mes</small></span>
              <span class="m" style="font-size:.78rem">Ingresos mín.: <b>${eur(minIncomeForRent(cur.r))}</b></span>
            </div>
            <div class="alz-insp-tabs">
              <button type="button" class="${alzadoInspTab === 'specs' ? 'on' : ''}" data-alz-itab="specs">Resumen</button>
              <button type="button" class="${alzadoInspTab === 'plan' ? 'on' : ''}" data-alz-itab="plan">Plano</button>
              <button type="button" class="${alzadoInspTab === 'sim' ? 'on' : ''}" data-alz-itab="sim">Simulador</button>
            </div>
            ${renderInspectorBody()}
            <div class="alz-insp-actions">
              <a class="btn g sm full" href="#ficha/${curRefUri}">Ver ficha completa</a>
              <button type="button" class="btn g sm btn-cmp ${inCmp ? 'on' : ''}" data-cmp="${esc(cur.ref)}" aria-pressed="${inCmp}">${ICO('columns')}<span class="cmp-lbl"> ${inCmp ? 'En comparador' : 'Comparar'}</span></button>
              <button type="button" class="btn g sm btn-fav ${FAVS.includes(cur.ref) ? 'on' : ''}" data-fav="${esc(cur.ref)}" aria-pressed="${FAVS.includes(cur.ref)}" title="${FAVS.includes(cur.ref) ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}<span class="fav-lbl">${FAVS.includes(cur.ref) ? ' Guardada' : ' Favorita'}</span></button>
              ${isAdmin ? `
                <button type="button" class="btn g sm" id="alzEditUnitBtn">${ICO('edit')} Editar ${esc(cur.ref)}</button>
                <button type="button" class="vis-toggle ${cur.active !== false ? 'is-on' : 'is-off'}" id="alzToggleUnitActBtn" style="justify-content:center">${cur.active !== false ? 'Activa en web' : 'Oculta en web'}</button>
              ` : ''}
              ${curBookable
                ? `<button type="button" class="btn sm full" data-quick-apply="${esc(cur.ref)}">Solicitar ${esc(cur.ref)} ahora →</button>`
                : cur.active === false
                  ? `<button type="button" class="btn g sm full" disabled style="opacity:.6;cursor:not-allowed">Vivienda oculta en web</button>`
                  : `<button type="button" class="btn g sm full" data-waitlist="${esc(cur.ref)}">${ICO('bell')} ${waitlistLabel(cur.st)} (${esc(cur.ref)})</button>`}
            </div>
          </div>
        </aside>
      </div>`;

    root.onclick = e => {
      if (e.target.closest('#alzFiltersToggleBtn')) {
        alzadoFiltersExpanded = !alzadoFiltersExpanded;
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzBackTopBtn')) {
        $('alzBuildingAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const prBtn = e.target.closest('[data-alz-promo]');
      if (prBtn) {
        activeAlzadoPromo = prBtn.dataset.alzPromo;
        activePortal = 'ALL';
        alzadoFilters.fl = null;
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzToggleInactiveBtn')) {
        alzadoShowInactive = !alzadoShowInactive;
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzAddUnitBtn')) {
        openUnitEditorModal(null, saved => {
          activeAlzadoPromo = saved.promoId || curPromo.id;
          previewRef = saved.ref;
          if (activePortal !== 'ALL' && activePortal !== saved.portal) activePortal = 'ALL';
          renderAlzadoPage();
        }, curPromo.id);
        return;
      }
      if (e.target.closest('#alzBulkUnitsBtn')) {
        openBulkUnitsModal(curPromo.id, (_created, promoId) => {
          adminInvPromo = promoId;
          adminInvVis = 'PENDING';
          location.hash = 'admin/inventario';
        });
        return;
      }
      if (e.target.closest('#alzEditUnitBtn')) {
        openUnitEditorModal(cur, saved => {
          activeAlzadoPromo = saved.promoId || curPromo.id;
          previewRef = saved.ref;
          if (activePortal !== 'ALL' && activePortal !== saved.portal) activePortal = 'ALL';
          renderAlzadoPage();
        });
        return;
      }
      if (e.target.closest('#alzToggleUnitActBtn')) {
        if (!isVerifiedAdmin()) return;
        const wantsActive = cur.active === false || Boolean(cur.needsDetails);
        if (wantsActive) {
          const check = canActivateUnit(cur);
          if (!check.ok) {
            notify(`Completa los detalles de ${cur.ref} antes de activarla (faltan: ${check.missing.slice(0, 3).join(', ')})`);
            return;
          }
        }
        cur.active = wantsActive;
        trackBgOp(cloudSaveUnit(cur));
        refreshAllPropertyViews();
        notify(cur.active ? `${cur.ref} activada en la web pública` : `${cur.ref} desactivada de la web pública`);
        return;
      }
      const pBtn = e.target.closest('[data-alz-portal]');
      if (pBtn) { activePortal = pBtn.dataset.alzPortal; renderAlzadoPage(); return; }
      const mBtn = e.target.closest('[data-alz-mode]');
      if (mBtn) { alzadoColorMode = mBtn.dataset.alzMode; renderAlzadoPage(); return; }
      const exBtn = e.target.closest('[data-alz-extra]');
      if (exBtn) { const k = exBtn.dataset.alzExtra; alzadoFilters[k] = !alzadoFilters[k]; renderAlzadoPage(); return; }
      const flBtn = e.target.closest('[data-alz-fl]');
      if (flBtn) {
        const fl = Number(flBtn.dataset.alzFl);
        alzadoFilters.fl = alzadoFilters.fl === fl ? null : fl;
        renderAlzadoPage();
        return;
      }
      const refBtn = e.target.closest('[data-alz-ref]');
      if (refBtn) {
        previewRef = refBtn.dataset.alzRef;
        renderAlzadoPage();
        if (window.innerWidth <= 980) {
          requestAnimationFrame(() => {
            root.querySelector('.alz-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
        return;
      }
      const itab = e.target.closest('[data-alz-itab]');
      if (itab) { alzadoInspTab = itab.dataset.alzItab; renderAlzadoPage(); return; }
      if (e.target.closest('#alzResetBtn')) {
        alzadoFilters = { st: 'ALL', h: 0, ori: 'ALL', maxR: 0, fl: null, t: false, g: false, tr: false };
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzInspMedia')) {
        openPhotoLightbox(photos, 0);
      }
    };

    const bindSel = (id, fn) => { const el = $(id); if (el) el.onchange = () => { fn(el.value); renderAlzadoPage(); }; };
    bindSel('alzFSt', val => alzadoFilters.st = val);
    bindSel('alzFH', val => alzadoFilters.h = Number(val));
    bindSel('alzFOri', val => alzadoFilters.ori = val);
    bindSel('alzFMaxR', val => alzadoFilters.maxR = Number(val));

    const incInp = $('alzIncomeInp');
    if (incInp) {
      incInp.oninput = () => {
        alzadoIncome = incInp.value;
        const n = Number(alzadoIncome) || 0;
        const box = $('alzRatioBox');
        if (!box) return;
        if (n <= 0) {
          box.className = 'alz-ratio-box';
          box.textContent = `Introduce tus ingresos netos mensuales para comprobar la solvencia sobre esta vivienda (ingresos mínimos: ${eur(minIncomeForRent(cur.r))}/mes).`;
          return;
        }
        const verdict = solvencyVerdict(cur.r, n);
        box.className = 'alz-ratio-box ' + verdict.cls;
        box.textContent = verdict.text;
      };
    }
  };

  window.renderBuildingExplorer = () => {
    if ($('v-alzado')?.classList.contains('on')) renderAlzadoPage();
  };

  window.applySiteContent = () => {
    const sc = SITE_CONTENT;
    const pubUnits = getPublicUnits();
    const featuredPromo = getFeaturedPromo();
    // Etiqueta general (editable en Admin → Web); la promoción destacada ya se presenta en su tarjeta
    if ($('heroTag') && !HOME_AWAITING_CLOUD) $('heroTag').textContent = sc.heroTag;
    if ($('heroTitle') && !HOME_AWAITING_CLOUD) {
      const ht = $('heroTitle');
      const titleStr = String(sc.heroTitle || '');
      const brandMatch = titleStr.match(/Deltacor Properties/i);
      ht.textContent = '';
      if (brandMatch) {
        const idx = brandMatch.index;
        ht.appendChild(document.createTextNode(titleStr.slice(0, idx)));
        const em = document.createElement('em');
        em.textContent = brandMatch[0];
        ht.appendChild(em);
        ht.appendChild(document.createTextNode(titleStr.slice(idx + brandMatch[0].length)));
      } else {
        ht.textContent = titleStr;
      }
    }
    if ($('heroDesc') && !HOME_AWAITING_CLOUD) $('heroDesc').textContent = sc.heroSubtitle;
    if (!HOME_AWAITING_CLOUD) syncHeroUnitsBtn(pubUnits.length, pubUnits.filter(isUnitBookable).length);
    if ($('promoTitle')) {
      const pname = featuredPromo?.name || sc.promoName;
      $('promoTitle').textContent = `${pname} · Nueva obra, galería y calidades`;
    }
    if ($('promoSub')) { $('promoSub').textContent = sc.promoSubtitle; $('promoSub').hidden = !sc.promoSubtitle; }
    if ($('alzadoTitle')) {
      const pubPromos = getPublicPromos();
      const alzP = pubPromos.find(p => p.id === activeAlzadoPromo) || pubPromos[0];
      $('alzadoTitle').textContent = alzP ? `Alzado Interactivo · ${alzP.name}` : 'Alzado Interactivo · Deltacor Properties';
    }

    const promoPhotos = getPromoPhotos();
    if ($('promoGallery')) {
      const gallerySig = JSON.stringify(promoPhotos.map(ph => [ph.src, ph.caption, ph.file]));
      if ($('promoGallery').dataset.sig !== gallerySig) {
        $('promoGallery').dataset.sig = gallerySig;
        $('promoGallery').innerHTML = promoPhotos.map((ph, idx) => `
          <div class="pg-item ${idx === 0 ? 'pg-main' : ''}" data-lightbox-idx="${idx}">
            <img src="${esc(ph.src)}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
            <div class="pg-cap">
              <span>${esc(ph.caption)}</span>
              ${photoFileLabel(ph.file) ? `<small>${esc(photoFileLabel(ph.file))}</small>` : ''}
            </div>
          </div>`).join('');
      }
    }
    if ($('promoGrid')) {
      $('promoGrid').innerHTML = sc.calidades.map(item => `
        <div class="promo-item">
          <div class="promo-item-hd">${ICO(item.icon || 'pin', 'ico-lg')}<b>${esc(item.title)}</b></div>
          <span>${esc(item.text)}</span>
        </div>`).join('');
    }
    if ($('condList')) {
      $('condList').innerHTML = sc.condiciones.map((c, idx) => `
        <details ${idx === 0 ? 'open' : ''}><summary>${esc(c.title)}</summary><p>${esc(c.text)}</p></details>`).join('');
    }
    if ($('quienesTitle')) $('quienesTitle').textContent = sc.aboutTitle;
    if ($('quienesP1')) $('quienesP1').innerHTML = richTextToHtml(sc.aboutP1);
    if ($('quienesP2')) { $('quienesP2').innerHTML = richTextToHtml(sc.aboutP2); $('quienesP2').hidden = !String(sc.aboutP2 || '').trim(); }
    if ($('quienesList')) {
      const bullets = sc.aboutBullets.filter(b => b.lead || b.text);
      $('quienesList').innerHTML = bullets.map(b => `<li>${b.lead ? `<b>${esc(b.lead)}</b> ` : ''}${esc(b.text)}</li>`).join('');
      $('quienesList').hidden = !bullets.length;
    }
    if ($('oficinaTitle')) $('oficinaTitle').textContent = sc.officeTitle;
    if ($('oficinaDir')) { $('oficinaDir').innerHTML = `${ICO('pin')} <b>Ubicación:</b> ${esc(sc.officeAddress)}`; $('oficinaDir').hidden = !sc.officeAddress; }
    if ($('oficinaHor')) { $('oficinaHor').innerHTML = `${ICO('bolt')} <b>Horario:</b> ${esc(sc.officeHours)}`; $('oficinaHor').hidden = !sc.officeHours; }
    if ($('oficinaEmail')) $('oficinaEmail').innerHTML = `${ICO('file')} <b>Email:</b> ${esc(sc.officeEmail)}`;
    if ($('oficinaTel')) {
      if (sc.officePhone && sc.officePhone.trim()) {
        $('oficinaTel').hidden = false;
        $('oficinaTel').innerHTML = `${ICO('users')} <b>Teléfono:</b> ${esc(sc.officePhone.trim())}`;
      } else {
        $('oficinaTel').hidden = true;
      }
    }
    const getConfiguredWhatsApp = () => {
      const rawWa = String(sc.whatsappPhone || '').trim();
      const rawPh = String(sc.officePhone || '').trim();
      const chosen = rawWa || (/^(\+?34)?\s*[67]\d/.test(rawPh) ? rawPh : '');
      const digits = chosen.replace(/\D/g, '');
      if (digits.length < 9) return '';
      return digits.length === 9 ? '34' + digits : digits;
    };
    const waDigits = getConfiguredWhatsApp();
    const waHref = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent('Hola, me gustaría recibir información sobre las nuevas viviendas en alquiler de Deltacor Properties.')}`
      : '';
    const rawIg = String(sc.instagramUrl !== undefined ? sc.instagramUrl : DEFAULT_SITE_CONTENT.instagramUrl).trim();
    const igHref = cleanInstagramUrl(rawIg);
    if ($('igNavBtn')) {
      if (igHref) {
        $('igNavBtn').href = igHref;
        $('igNavBtn').hidden = false;
      } else {
        $('igNavBtn').hidden = true;
      }
    }
    if ($('footerSocial') && $('igFooterLink')) {
      if (igHref) {
        $('igFooterLink').href = igHref;
        $('footerSocial').hidden = false;
      } else {
        $('footerSocial').hidden = true;
      }
    }
    if ($('waFab')) {
      if (waHref) {
        $('waFab').href = waHref;
        $('waFab').hidden = false;
      } else {
        $('waFab').hidden = true;
      }
    }
    if ($('igFab')) {
      if (igHref) {
        $('igFab').href = igHref;
        $('igFab').hidden = false;
      } else {
        $('igFab').hidden = true;
      }
      $('igFab').classList.toggle('has-wa', Boolean(waHref));
    }
    if ($('fabMenuIg')) {
      if (igHref) {
        $('fabMenuIg').href = igHref;
        $('fabMenuIg').hidden = false;
      } else {
        $('fabMenuIg').hidden = true;
      }
    }
    syncCookieOffset();
    if ($('oficinaWaWrap')) {
      const socialBtns = [];
      if (waHref) socialBtns.push(`<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} Escribir por WhatsApp</a>`);
      if (igHref) socialBtns.push(`<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Instagram</a>`);
      if (socialBtns.length) {
        $('oficinaWaWrap').hidden = false;
        $('oficinaWaWrap').innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">${socialBtns.join('')}</div>`;
      } else {
        $('oficinaWaWrap').hidden = true;
        $('oficinaWaWrap').innerHTML = '';
      }
    }
    document.querySelectorAll('[data-alert-wa-slot]').forEach(slot => {
      const btns = [];
      if (waHref) btns.push(`<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} WhatsApp</a>`);
      if (igHref) btns.push(`<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Seguir en Instagram</a>`);
      if (btns.length) {
        slot.hidden = false;
        slot.innerHTML = `<span class="m" style="font-size:.8rem">¿Prefieres contacto o novedades directas?</span>${btns.join('')}`;
      } else {
        slot.hidden = true;
        slot.innerHTML = '';
      }
    });
    if ($('oficinaMapWrap')) {
      const candidateMap = String(sc.mapUrl || '').trim();
      const safeMap = isSafeMapUrl(candidateMap) ? candidateMap : DEFAULT_SITE_CONTENT.mapUrl;
      const curMapIframe = $('oficinaMapWrap').querySelector('iframe');
      if (!curMapIframe || curMapIframe.getAttribute('src') !== safeMap) {
        $('oficinaMapWrap').innerHTML = `<iframe title="Mapa de ubicación" width="100%" height="210" style="border:0;display:block" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" src="${esc(safeMap)}"></iframe>`;
      }
    }
    if ($('legalBox')) {
      // Títulos principales (I, II…) y subtítulos (1, 2…) que se añaden desde el panel
      $('legalBox').innerHTML = legalDocToHtml(getLegalDoc(sc));
    }
  };

  let lastAlertSubAt = 0;
  let lastAlertSubEmail = '';
  const mountNewHomesAlert = (hostId, originLabel = 'Portada') => {
    const host = $(hostId);
    if (!host) return;
    if (host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';
    const p = hostId;
    const rawWa = String(SITE_CONTENT.whatsappPhone || '').trim();
    const rawPh = String(SITE_CONTENT.officePhone || '').trim();
    const chosenWa = rawWa || (/^(\+?34)?\s*[67]\d/.test(rawPh) ? rawPh : '');
    const waDigits = chosenWa.replace(/\D/g, '');
    const waNum = waDigits.length >= 9 ? (waDigits.length === 9 ? '34' + waDigits : waDigits) : '';
    const waHref = waNum
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('Hola, quiero apuntarme a los avisos de nuevas viviendas de Deltacor Properties.')}`
      : '';
    const rawIg = String(SITE_CONTENT.instagramUrl !== undefined ? SITE_CONTENT.instagramUrl : DEFAULT_SITE_CONTENT.instagramUrl).trim();
    const igHref = cleanInstagramUrl(rawIg);

    const drawForm = () => {
      const card = $(`${p}Card`);
      if (!card) return;
      card.innerHTML = `
        <form id="${p}Form" novalidate>
          <input type="text" name="al_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div class="alert-form-grid">
            <label>Nombre *
              <input id="${p}Name" required minlength="2" maxlength="120" autocomplete="name" autocapitalize="words" placeholder="Tu nombre">
            </label>
            <label>Correo electrónico *
              <input id="${p}Email" type="email" required maxlength="180" autocomplete="email" placeholder="tu@correo.com">
            </label>
          </div>
          <div class="alert-form-grid">
            <label>Dormitorios
              <select id="${p}Rooms">
                <option value="Cualquiera">Cualquiera</option>
                <option value="1 dormitorio">1 dormitorio</option>
                <option value="2 dormitorios">2 dormitorios</option>
                <option value="3 dormitorios">3 dormitorios</option>
                <option value="4 o más dormitorios">4 o más dormitorios</option>
              </select>
            </label>
            <label>Presupuesto máximo
              <select id="${p}Budget">
                <option value="Sin límite">Sin límite</option>
                <option value="Hasta 950 €/mes">Hasta 950 €/mes</option>
                <option value="Hasta 1.150 €/mes">Hasta 1.150 €/mes</option>
                <option value="Hasta 1.350 €/mes">Hasta 1.350 €/mes</option>
                <option value="Hasta 1.600 €/mes">Hasta 1.600 €/mes</option>
                <option value="Más de 1.600 €/mes">Más de 1.600 €/mes</option>
              </select>
            </label>
          </div>
          <label>Teléfono / WhatsApp (opcional)
            <input id="${p}Phone" type="tel" maxlength="24" autocomplete="tel" placeholder="Ej. 600 000 000">
          </label>
          <label class="alert-rgpd">
            <input type="checkbox" id="${p}Rgpd" required>
            <span>Acepto la <a href="#privacidad">Política de Privacidad</a> y recibir avisos prioritarios de nuevas viviendas de Deltacor Properties (baja en cualquier momento).</span>
          </label>
          <div id="${p}Err" style="color:var(--bad-tx);font-size:.79rem;font-weight:600;margin-bottom:10px" hidden></div>
          <button type="submit" class="btn" id="${p}Submit" style="width:100%">${ICO('bell')} Avisarme antes que nadie</button>
        </form>`;

      const form = $(`${p}Form`);
      const errBox = $(`${p}Err`);
      const showErr = msg => {
        if (!errBox) return;
        errBox.textContent = msg;
        errBox.hidden = !msg;
      };

      form.onsubmit = async e => {
        e.preventDefault();
        showErr('');
        if (form.querySelector('[name="al_hp"]')?.value) {
          notify('¡Suscripción registrada!');
          return;
        }
        const nombre = $(`${p}Name`).value.trim();
        const email = $(`${p}Email`).value.trim().toLowerCase();
        const telefono = $(`${p}Phone`).value.trim();
        const habitaciones = $(`${p}Rooms`).value;
        const presupuesto = $(`${p}Budget`).value;
        const rgpdOk = $(`${p}Rgpd`).checked;

        if (nombre.length < 2) { showErr('Introduce tu nombre (mínimo 2 caracteres).'); $(`${p}Name`).focus(); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 180) { showErr('Introduce un correo electrónico válido.'); $(`${p}Email`).focus(); return; }
        if (telefono && telefono.replace(/\D/g, '').length < 9) { showErr('Si indicas teléfono, introduce al menos 9 dígitos.'); $(`${p}Phone`).focus(); return; }
        if (!rgpdOk) { showErr('Debes aceptar la Política de Privacidad para suscribirte.'); $(`${p}Rgpd`).focus(); return; }

        const now = Date.now();
        if (email === lastAlertSubEmail && now - lastAlertSubAt < 30000) {
          showErr('Ya acabas de registrar este correo hace unos segundos.');
          return;
        }

        const btn = $(`${p}Submit`);
        const prevHtml = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = 'Registrando aviso…';

        const randPart = (typeof crypto !== 'undefined' && crypto.getRandomValues)
          ? Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(36)).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
          : Math.random().toString(36).slice(2, 10).toUpperCase();
        const subRecord = {
          id: `SUB-${randPart.padEnd(6, '0')}`,
          fecha: new Date().toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }),
          nombre: nombre.slice(0, 140),
          email: email.slice(0, 180),
          telefono: telefono.slice(0, 24),
          habitaciones: String(habitaciones || 'Cualquiera').slice(0, 40),
          presupuesto: String(presupuesto || 'Sin límite').slice(0, 40),
          origen: String(originLabel || 'Web').slice(0, 60),
          estado: 'Activo'
        };

        const cfg = getCfg();
        const [cloudOk, sheetRes] = await Promise.all([
          cloudSaveSubscriber(subRecord),
          cfg.appsScriptUrl
            ? postToAppsScript(cfg.appsScriptUrl, { action: 'subscribe_alert', ...subRecord }).catch(() => ({ ok: false }))
            : Promise.resolve({ ok: false })
        ]);
        const sheetOk = Boolean(sheetRes && sheetRes.ok && !sheetRes.opaque);

        let fallbackMailOk = false;
        // Fallback automático a Web3Forms solo si Firestore y Apps Script v4.7 aún no están activos (0 consumo en operación normal)
        if (!cloudOk && !sheetOk) {
          const mailRes = await sendWeb3Forms({
            subject: `[Lista Prioritaria] Nueva suscripción · ${subRecord.nombre}`,
            nombre: subRecord.nombre,
            email: subRecord.email,
            telefono: subRecord.telefono || 'No indicado',
            dormitorios: subRecord.habitaciones,
            presupuesto: subRecord.presupuesto,
            origen: subRecord.origen
          });
          fallbackMailOk = Boolean(mailRes && mailRes.ok);
        }

        if (!cloudOk && !sheetOk && !fallbackMailOk) {
          btn.disabled = false;
          btn.innerHTML = prevHtml;
          showErr('No pudimos guardar tu suscripción en este momento. Revisa tu conexión e inténtalo de nuevo.');
          return;
        }

        lastAlertSubAt = Date.now();
        lastAlertSubEmail = email;
        if (isVerifiedAdmin()) {
          SUBS = [subRecord, ...SUBS.filter(x => String(x.email || '').toLowerCase() !== email)];
        }
        notify('¡Apuntado! Te avisaremos antes que nadie de las nuevas viviendas.');
        card.innerHTML = `
          <div class="alert-success">
            <div class="alert-success-ico">${ICO('check')}</div>
            <h3>¡Ya estás en la lista prioritaria!</h3>
            <p>Hemos registrado <b>${esc(subRecord.email)}</b>. En cuanto abramos una nueva promoción o quede disponible una vivienda compatible, te avisaremos antes de publicarla en portales.</p>
            <div class="alert-pref-pills">
              <span>${ICO('building')} ${esc(subRecord.habitaciones)}</span>
              <span>${ICO('sliders')} ${esc(subRecord.presupuesto)}</span>
              ${subRecord.telefono ? `<span>${ICO('whatsapp')} ${esc(subRecord.telefono)}</span>` : ''}
            </div>
            <button type="button" class="btn g sm" id="${p}Again">Registrar otro correo</button>
          </div>`;
        const againBtn = $(`${p}Again`);
        if (againBtn) againBtn.onclick = () => drawForm();
      };
    };

    host.innerHTML = `
      <div class="alert-band" aria-label="Suscripción a alertas de nuevas viviendas">
        <div class="alert-band-inner">
          <div class="alert-copy">
            <div class="alert-kicker">${ICO('bell')} Lista prioritaria · Próximas viviendas</div>
            <h2>Entérate antes que nadie de las nuevas viviendas</h2>
            <p>Suscríbete y recibe un aviso directo en cuanto tengamos pisos, casas, naves o nuevas promociones disponibles que encajen con tus criterios, antes de publicarlos en portales.</p>
            <ul class="alert-perks">
              <li>${ICO('check')} <span><b>Acceso anticipado</b> a nuevos lanzamientos y bajas de viviendas en alquiler directo.</span></li>
              <li>${ICO('check')} <span><b>Solo lo que buscas:</b> filtramos por dormitorios y presupuesto orientativo.</span></li>
              <li>${ICO('check')} <span><b>Sin spam ni intermediarios:</b> trato directo con la propiedad y baja inmediata.</span></li>
            </ul>
            <div class="alert-wa-row" data-alert-wa-slot ${(waHref || igHref) ? '' : 'hidden'}>
              ${(waHref || igHref) ? `<span class="m" style="font-size:.8rem">¿Prefieres contacto o novedades directas?</span>${waHref ? `<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} WhatsApp</a>` : ''}${igHref ? `<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Seguir en Instagram</a>` : ''}` : ''}
            </div>
          </div>
          <div class="alert-form-card" id="${p}Card"></div>
        </div>
      </div>`;
    drawForm();
  };
  window.mountNewHomesAlert = mountNewHomesAlert;

  window.refreshInicio = (opts = {}) => {
    if (HOME_AWAITING_CLOUD) return;
    const sc = SITE_CONTENT;
    const isAdmin = isVerifiedAdmin();
    const promoPhotos = getPromoPhotos();
    const pubPromos = getPublicPromos();
    const featuredPromo = getFeaturedPromo();
    const pubUnits = getPublicUnits();
    const dispNow = pubUnits.filter(isUnitBookable);
    const featUnits = featuredPromo ? getPublicUnits(featuredPromo.id) : [];
    const featDisp = featUnits.filter(isUnitBookable);
    const minNow = dispNow.length ? Math.min(...dispNow.map(v => v.r)) : (pubUnits.length ? Math.min(...pubUnits.map(v => v.r)) : 890);
    const featRoomCounts = [...new Set(featUnits.map(v => Number(v.h)).filter(n => n > 0))].sort((a, b) => a - b);
    const portals = [...new Set(featUnits.map(v => String(v.portal || 'Portal A').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));

    if ($('heroTag')) $('heroTag').textContent = sc.heroTag;
    syncHeroUnitsBtn(pubUnits.length, dispNow.length);
    if ($('homeStats')) {
      // Solo se muestran cifras con valor: un "0" en portada transmite abandono
      const tiles = [];
      if (pubPromos.length) tiles.push([pubPromos.length, pubPromos.length === 1 ? 'Promoción activa' : 'Promociones activas']);
      if (pubUnits.length) {
        tiles.push([pubUnits.length, pubUnits.length === 1 ? 'Vivienda activa' : 'Viviendas activas']);
        if (dispNow.length) tiles.push([dispNow.length, 'Disponibles ahora']);
        tiles.push([`desde ${eur(minNow)}`, 'Renta mensual']);
      } else {
        tiles.push(['Próximamente', 'Nuevas viviendas en preparación']);
      }
      $('homeStats').innerHTML = tiles.map(([b, l]) => `<div><b>${esc(String(b))}</b><span>${esc(l)}</span></div>`).join('');
    }
    if (opts.includePromos !== false) renderPromocionesPage();

    // Sin viviendas disponibles se oculta la sección: el bloque de alertas de debajo ya cubre ese caso
    if ($('homeFeaturedHead')) $('homeFeaturedHead').hidden = !dispNow.length;
    if ($('homeFeatured')) $('homeFeatured').hidden = !dispNow.length;
    if ($('homeFeatured')) {
      $('homeFeatured').innerHTML = dispNow.length
        ? dispNow.slice(0, 4).map(propertyCard).join('')
        : `<div class="panel"><p class="m">Actualmente no hay viviendas disponibles activas. Consulta nuestras promociones para próximos lanzamientos.</p></div>`;
    }
    mountNewHomesAlert('homeAlertBox', 'Portada');
    // Sin viviendas disponibles, la lista prioritaria es lo más útil: se sube justo bajo las promociones.
    // Se mueve el mismo bloque (no se vuelve a crear), así no se pierde lo que el visitante haya escrito.
    {
      const alertBox = $('homeAlertBox');
      const slot = dispNow.length ? $('homeAlertBottomSlot') : $('homeAlertTopSlot');
      if (alertBox && slot && alertBox.parentNode !== slot) slot.appendChild(alertBox);
    }
    // El QR de cartelería es una herramienta interna: solo lo ven los administradores
    if ($('homeQrShowcase') && !isAdmin) {
      $('homeQrShowcase').hidden = true;
      $('homeQrShowcase').innerHTML = '';
      $('homeQrShowcase').dataset.sig = '';
    } else if ($('homeQrShowcase')) {
      $('homeQrShowcase').hidden = false;
      const qrUrl = getCfg().baseUrl + '?qr=1#viviendas';
      const qrSub = featuredPromo ? `${featuredPromo.name.toUpperCase()} · ALQUILER DIRECTO` : 'DELTACOR PROPERTIES · ALQUILER DIRECTO';
      const qrSig = `${qrUrl}|${pubUnits.length}|${qrSub}`;
      if ($('homeQrShowcase').dataset.sig !== qrSig) {
        $('homeQrShowcase').dataset.sig = qrSig;
        $('homeQrShowcase').innerHTML = `
          <div class="qr-box-frame">${makeQrSvg(qrUrl, 'DELTACOR PROPERTIES', `CATÁLOGO ${pubUnits.length} VIVIENDAS`)}</div>
          <div>
            <span class="tag" style="margin-bottom:8px">CÓDIGO QR ESCANEABLE · CARTELERÍA Y FOLLETOS</span>
            <h3 style="font-size:1.4rem;margin-bottom:6px">Acceso móvil directo a Deltacor Properties</h3>
            <p class="m" style="margin-bottom:12px">Este código QR cumple el estándar <b>ISO/IEC 18004</b> y es 100 % escaneable desde cualquier teléfono. Dirige directamente al catálogo actualizado de promociones y viviendas activas.</p>
            <div class="cta">
              <button type="button" class="btn sm" id="homeDlQrPng">${ICO('download')} Descargar PNG Alta Res.</button>
              <button type="button" class="btn g sm" id="homeDlQrSvg">${ICO('file')} Descargar SVG Vectorial</button>
            </div>
          </div>`;
        $('homeDlQrPng').onclick = () => downloadQrPng(qrUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', qrSub);
        $('homeDlQrSvg').onclick = () => downloadQrSvg(qrUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', qrSub);
      }
    }
    if ($('promoGallery')) {
      $('promoGallery').onclick = e => {
        const card = e.target.closest('[data-lightbox-idx]');
        if (card) openPhotoLightbox(getPromoPhotos(), Number(card.dataset.lightboxIdx));
      };
    }
    if ($('homeHeroVisual')) {
      if (!featuredPromo) {
        const emptyHeroSig = `empty|${isAdmin}`;
        if ($('homeHeroVisual').dataset.sig !== emptyHeroSig) {
          $('homeHeroVisual').dataset.sig = emptyHeroSig;
          $('homeHeroVisual').innerHTML = `
            <div class="panel" style="padding:28px;text-align:center;min-height:240px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px">
              <span class="st OFF">SIN PROMOCIONES ACTIVAS</span>
              <h3 style="margin:0">Próximos lanzamientos de Deltacor Properties</h3>
              <p class="m" style="margin:0;max-width:360px">Actualmente no hay promociones visibles en la web pública.</p>
              ${isAdmin ? `<a class="btn sm" href="#admin/promociones" style="margin-top:4px">${ICO('sliders')} Gestionar promociones</a>` : ''}
            </div>`;
        }
      } else {
        const facadeSrc = getPromoCover(featuredPromo) || promoPhotos[0].src;
        const fMeta = getPromoStatusMeta(featuredPromo);
        const featRoomsTxt = featRoomCounts.length ? ` · ${featRoomCounts.join('·')} dorm.` : '';
        const featPortalsTxt = portals.length
          ? (portals.length <= 3 ? portals.join(', ') : `${portals.length} Portales`)
          : (featuredPromo.portalsLabel || 'Obra nueva');
        const heroSig = JSON.stringify([
          featuredPromo.id, featuredPromo.name, featuredPromo.location, featuredPromo.status,
          Boolean(featuredPromo.isNew), featuredPromo.delivery || sc.heroCardCaption,
          facadeSrc, featDisp.length, featUnits.length, featRoomsTxt, featPortalsTxt
        ]);
        if ($('homeHeroVisual').dataset.sig !== heroSig) {
          $('homeHeroVisual').dataset.sig = heroSig;
          const existingMedia = $('heroFacadeClick');
          const existingImg = existingMedia?.querySelector('img');
          const statusCls = `st ${fMeta.cls}`;
          const statusTxt = featuredPromo.isNew ? 'NUEVA · OBRA NUEVA' : fMeta.label;
          const badgeTxt = featDisp.length ? `${featDisp.length} libres · ${featuredPromo.location}` : featuredPromo.location;
          const capSmall = `${featuredPromo.delivery || sc.heroCardCaption}${featUnits.length ? ` · ${featUnits.length} vivienda${featUnits.length === 1 ? '' : 's'} activa${featUnits.length === 1 ? '' : 's'}` : ''}${featRoomsTxt}`;
          if (existingMedia && existingImg && $('heroOpenAlzadoBtn')) {
            if (existingImg.getAttribute('src') !== facadeSrc) existingImg.setAttribute('src', facadeSrc);
            existingImg.setAttribute('alt', featuredPromo.name);
            const topSt = existingMedia.querySelector('.hero-visual-top .st');
            const topBadge = existingMedia.querySelector('.hero-visual-top .ref-badge');
            const capB = existingMedia.querySelector('.hero-visual-cap b');
            const capSm = existingMedia.querySelector('.hero-visual-cap small');
            const metaPortal = $('homeHeroVisual').querySelector('.hero-visual-meta span');
            if (topSt) { topSt.className = statusCls; topSt.textContent = statusTxt; }
            if (topBadge) topBadge.textContent = badgeTxt;
            if (capB) capB.textContent = featuredPromo.name;
            if (capSm) capSm.textContent = capSmall;
            const metaRow = $('homeHeroVisual').querySelector('.hero-visual-meta');
            if (metaRow) {
              metaRow.innerHTML = `
                  <span>${ICO('building')} ${esc(featPortalsTxt)}</span>
                  <span>${ICO('sun')} Terrazas y Áticos</span>
                  <span>${ICO('car')} Garaje + Trastero</span>`;
            } else if (metaPortal) {
              metaPortal.innerHTML = `${ICO('building')} ${esc(featPortalsTxt)}`;
            }
          } else {
            $('homeHeroVisual').innerHTML = `
              <div class="hero-visual-media" id="heroFacadeClick">
                <img src="${esc(facadeSrc)}" alt="${esc(featuredPromo.name)}" decoding="async" fetchpriority="high">
                <div class="hero-visual-top">
                  <span class="${statusCls}">${esc(statusTxt)}</span>
                  <span class="ref-badge">${esc(badgeTxt)}</span>
                </div>
                <div class="hero-visual-cap">
                  <b>${esc(featuredPromo.name)}</b>
                  <small>${esc(capSmall)}</small>
                </div>
              </div>
              <div class="hero-visual-foot">
                <div class="hero-visual-meta">
                  <span>${ICO('building')} ${esc(featPortalsTxt)}</span>
                  <span>${ICO('sun')} Terrazas y Áticos</span>
                  <span>${ICO('car')} Garaje + Trastero</span>
                </div>
                <button type="button" class="btn sm" id="heroOpenAlzadoBtn">Abrir alzado →</button>
              </div>`;
          }
          $('heroFacadeClick').onclick = () => {
            if (featuredPromo.id === 'cadmia') {
              openPhotoLightbox(getPromoPhotos(), 0);
            } else {
              openPhotoLightbox([{ src: facadeSrc, caption: featuredPromo.name, file: featuredPromo.location }], 0);
            }
          };
          $('heroOpenAlzadoBtn').onclick = () => {
            activeAlzadoPromo = featuredPromo.id;
            activePortal = 'ALL';
            location.hash = 'alzado';
          };
        }
      }
    }
  };

  let activeLightboxCleanup = null;
  window.openPhotoLightbox = (photos, startIdx = 0) => {
    if (!Array.isArray(photos) || !photos.length) return;
    if (activeLightboxCleanup) {
      activeLightboxCleanup();
      activeLightboxCleanup = null;
    }
    let idx = Math.max(0, Math.min(photos.length - 1, Number(startIdx) || 0));
    const dlg = $('dlg');
    const step = delta => {
      if (photos.length <= 1) return;
      idx = (idx + delta + photos.length) % photos.length;
      draw();
    };
    const onKey = e => {
      if (!dlg.open) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    };
    const cleanup = () => {
      document.removeEventListener('keydown', onKey);
      dlg.removeEventListener('close', cleanup);
      if (activeLightboxCleanup === cleanup) activeLightboxCleanup = null;
    };
    activeLightboxCleanup = cleanup;
    document.addEventListener('keydown', onKey);
    dlg.addEventListener('close', cleanup, { once: true });

    const draw = () => {
      const ph = photos[idx] || photos[0];
      dlg.classList.add('wide');
      dlg.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px">
          <div style="min-width:0">
            <b style="font-size:.95rem;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ph.caption || 'Imagen')}</b>
            <div class="m" style="font-family:ui-monospace,monospace;font-size:.74rem">${esc(photoFileLabel(ph.file))}${photoFileLabel(ph.file) ? ' · ' : ''}${idx + 1} / ${photos.length}</div>
          </div>
          <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
        </div>
        <div id="lbStage" style="border-radius:6px;overflow:hidden;border:1px solid var(--line);background:#0f171d;touch-action:pan-y">
          <img src="${esc(ph.src)}" alt="${esc(ph.caption || 'Imagen')}" decoding="async" style="width:100%;max-height:66vh;object-fit:contain;display:block;user-select:none">
        </div>
        ${photos.length > 1 ? `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px">
          <button type="button" class="btn g sm" id="lbPrev">← Anterior</button>
          <span class="m" style="font-size:.76rem">${idx + 1} / ${photos.length}</span>
          <button type="button" class="btn g sm" id="lbNext">Siguiente →</button>
        </div>` : ''}`;
      safeShowModal(dlg);
      if ($('lbPrev')) $('lbPrev').onclick = () => step(-1);
      if ($('lbNext')) $('lbNext').onclick = () => step(1);
      const stage = $('lbStage');
      if (stage && photos.length > 1) {
        let touchX = null;
        stage.ontouchstart = e => { touchX = e.touches?.[0]?.clientX ?? null; };
        stage.ontouchend = e => {
          if (touchX === null) return;
          const dx = (e.changedTouches?.[0]?.clientX ?? touchX) - touchX;
          touchX = null;
          if (Math.abs(dx) > 42) step(dx < 0 ? 1 : -1);
        };
      }
    };
    draw();
  };

  window.syncCmpUi = () => {
    document.querySelectorAll('[data-cmp]').forEach(el => {
      const active = CMP.includes(el.dataset.cmp);
      el.classList.toggle('on', active);
      el.setAttribute('aria-pressed', String(active));
      const lbl = el.querySelector('.cmp-lbl');
      if (lbl) lbl.textContent = active ? ' En comparador' : ' Comparar';
    });
  };

  window.renderCompareBar = () => {
    const bar = $('compareBar');
    if (!bar) return;
    if (!CMP.length) {
      bar.hidden = true;
      $('chatFab')?.classList.remove('has-cmp');
      $('waFab')?.classList.remove('has-cmp');
      $('igFab')?.classList.remove('has-cmp');
      $('chatPanel')?.classList.remove('has-cmp');
      syncCookieOffset();
      return;
    }
    bar.hidden = false;
    $('chatFab')?.classList.add('has-cmp');
    $('waFab')?.classList.add('has-cmp');
    $('igFab')?.classList.add('has-cmp');
    $('chatPanel')?.classList.add('has-cmp');
    bar.innerHTML = `
      <span style="font-size:.82rem;font-weight:700">${ICO('columns')} Comparador (${CMP.length}/3):</span>
      <div class="cmp-chips">${CMP.map(r => `<span>${esc(r)}</span>`).join('')}</div>
      <div style="display:flex;gap:6px;margin-left:auto">
        <button type="button" class="btn sm" id="openCmpModalBtn">Comparar</button>
        <button type="button" class="btn g sm" id="clearCmpBtn" style="color:var(--tx)">Limpiar</button>
      </div>`;
    syncCookieOffset();
    $('openCmpModalBtn').onclick = openCompareModal;
    $('clearCmpBtn').onclick = () => {
      CMP = [];
      syncCmpUi();
      renderCompareBar();
    };
  };

  window.openCompareModal = () => {
    const items = CMP.map(r => V.find(v => v.ref === r)).filter(Boolean);
    if (!items.length) return;
    const availIds = items.filter(isUnitBookable).map(v => v.ref);
    const rows = [
      ['Promoción', v => esc(unitOrigin(v))],
      ['Tipo', v => isNaveUnit(v) ? '<span class="st NAVE">Nave</span>' : 'Vivienda'],
      ['Estado', v => { const s = normalizeUnitSt(v.st); return `<span class="st ${s}">${stLabel(s)}</span>`; }],
      ['Ubicación', v => esc(unitPlaceLabel(v))],
      ['Distribución', v => esc(unitDistLabel(v))],
      ['Superficie', v => `${Number(v.m2)} m²`],
      ['Orientación', v => esc(v.ori)],
      ['Terraza / Patio', v => v.t ? (isNaveUnit(v) ? 'Patio / Muelle' : 'Sí') : 'No'],
      ['Garaje / Extras', v => isNaveUnit(v)
        ? `${v.g ? 'Parking/Carga sí' : 'Sin parking'} · ${v.tr ? 'Oficina/Almacén sí' : 'Sin oficina'}`
        : `${v.g ? 'Garaje sí' : 'Sin garaje'} · ${v.tr ? 'Trastero sí' : 'Sin trastero'}`],
      ['Renta mensual', v => `<b style="color:var(--b1)">${eur(v.r)}/mes</b>`],
      ['Fianza legal (1 mes)', v => eur(v.r)],
      [`Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, v => `<b>${eur(minIncomeForRent(v.r))}/mes</b>`]
    ];
    $('dlg').classList.add('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3>Comparativa de Viviendas (${items.length})</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Característica</th>
              ${items.map(v => `<th><a href="#ficha/${encodeURIComponent(v.ref)}" data-close-dlg style="color:var(--b1);text-decoration:none">${esc(v.ref)}</a></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows.map(([label, fn]) => `<tr><td><b>${label}</b></td>${items.map(v => `<td>${fn(v)}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px">
        <button type="button" class="btn g sm" data-close-dlg>Cerrar</button>
        ${availIds.length ? `<button type="button" class="btn sm" id="applyComparedBtn">Solicitar las ${availIds.length} disponibles juntas →</button>` : ''}
      </div>`;
    safeShowModal($('dlg'));
    if ($('applyComparedBtn')) {
      $('applyComparedBtn').onclick = () => {
        const { added, capped } = addUnitsToSelection(availIds);
        $('dlg').close();
        location.hash = 'contacto';
        notify(capped
          ? `Añadidas hasta el máximo de ${MAX_SEL_UNITS} viviendas en tu candidatura única`
          : `${added || availIds.length} vivienda(s) listas en tu candidatura única`);
      };
    }
  };

  const F = { h: 0, kind: 'ALL', onlyU: false, t: false, g: false, tr: false, onlyD: false, onlyFav: false, maxPrice: null, sort: 'avail' };
  window.renderCatalog = () => {
    const pubPromos = getPublicPromos();
    const pubStandalone = getPublicUnits(SIN_PROMO_ID).length;
    if (activeCatalogPromo !== 'ALL' && !pubPromos.some(p => p.id === activeCatalogPromo) && !(activeCatalogPromo === SIN_PROMO_ID && pubStandalone)) {
      activeCatalogPromo = 'ALL';
    }
    const allPubUnits = getPublicUnits('ALL');
    if (PUBLIC_SYNC_DONE) {
      const pubRefSet = new Set(allPubUnits.map(v => v.ref));
      const prunedFavs = FAVS.filter(r => pubRefSet.has(r));
      if (prunedFavs.length !== FAVS.length) {
        FAVS = prunedFavs;
        saveFavs();
      }
    }
    const hasPubNaves = allPubUnits.some(isNaveUnit);
    if ($('naveFilterChip')) {
      $('naveFilterChip').hidden = !hasPubNaves;
      if (!hasPubNaves && F.kind === 'nave') {
        F.kind = 'ALL';
        $('naveFilterChip').classList.remove('on');
        $('ch')?.querySelector('[data-h="0"]')?.classList.add('on');
      }
    }
    const isUsadaUnit = v => getPromoById(v.promoId).status === 'usada';
    const hasPubUsadas = allPubUnits.some(isUsadaUnit);
    if ($('usadaFilterChip')) {
      $('usadaFilterChip').hidden = !hasPubUsadas;
      if (!hasPubUsadas && F.onlyU) {
        F.onlyU = false;
        $('usadaFilterChip').classList.remove('on');
      }
    }
    if ($('favCountChip')) $('favCountChip').textContent = String(FAVS.length);
    if ($('fSort')) $('fSort').value = F.sort;

    const sw = $('catPromoSwitcher');
    if (sw) {
      sw.innerHTML = `
        <button type="button" class="chip ${activeCatalogPromo === 'ALL' ? 'on' : ''}" data-cat-promo="ALL">Todas las promociones</button>
        ${pubPromos.map(p => `<button type="button" class="chip ${activeCatalogPromo === p.id ? 'on' : ''}" data-cat-promo="${esc(p.id)}">
            ${esc(p.name)}
            ${p.status === 'usada' ? '<span class="st U" style="font-size:.58rem;padding:1px 5px;margin-left:4px">USADAS</span>' : (p.isNew ? '<span class="new-tag-inline">NUEVA</span>' : '')}
          </button>`).join('')}
        ${pubStandalone ? `<button type="button" class="chip ${activeCatalogPromo === SIN_PROMO_ID ? 'on' : ''}" data-cat-promo="${SIN_PROMO_ID}">${esc(STANDALONE_GROUP_NAME)}</button>` : ''}`;
      sw.onclick = e => {
        const b = e.target.closest('[data-cat-promo]');
        if (!b) return;
        activeCatalogPromo = b.dataset.catPromo;
        F.maxPrice = null;
        renderCatalog();
      };
    }

    const baseUnits = getPublicUnits(activeCatalogPromo);
    const fPlEl = $('fPl');
    if (fPlEl) {
      const prevVal = fPlEl.value || 'ALL';
      const dynFloors = [...new Set(baseUnits.map(v => Number(v.pl)).filter(Number.isFinite))].sort((a, b) => a - b);
      fPlEl.innerHTML = `<option value="ALL">Todas las plantas</option>` +
        dynFloors.map(p => `<option value="${p}">${p === 0 ? 'Planta Baja (0)' : `Planta ${p}`}</option>`).join('');
      fPlEl.value = prevVal === 'ALL' || dynFloors.includes(Number(prevVal)) ? prevVal : 'ALL';
    }

    const rents = baseUnits.map(v => Number(v.r)).filter(n => Number.isFinite(n) && n > 0);
    const rawMin = rents.length ? Math.min(...rents) : 800;
    const rawMax = rents.length ? Math.max(...rents) : 2000;
    const minBound = Math.max(300, Math.floor(rawMin / 50) * 50);
    const maxBound = Math.max(minBound + 100, Math.ceil(rawMax / 50) * 50);
    const mxEl = $('mx');
    if (mxEl) {
      mxEl.min = String(minBound);
      mxEl.max = String(maxBound);
      const activeVal = (F.maxPrice !== null && F.maxPrice >= minBound && F.maxPrice < maxBound) ? F.maxPrice : maxBound;
      mxEl.value = String(activeVal);
      const pct = maxBound > minBound ? ((activeVal - minBound) / (maxBound - minBound)) * 100 : 100;
      mxEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
      const isUnlimited = activeVal >= maxBound;
      if ($('mxVal')) $('mxVal').textContent = isUnlimited ? `Sin límite (${eur(maxBound)})` : `Hasta ${eur(activeVal)}/mes`;
      if ($('mxReset')) $('mxReset').hidden = isUnlimited;
      if ($('mxMinLbl')) $('mxMinLbl').textContent = eur(minBound);
      if ($('mxMidLbl')) $('mxMidLbl').textContent = eur(Math.round((minBound + maxBound) / 2 / 25) * 25);
      if ($('mxMaxLbl')) $('mxMaxLbl').textContent = eur(maxBound);
    }

    const q = ($('q')?.value || '').trim().toUpperCase();
    const mx = (F.maxPrice !== null && F.maxPrice < maxBound) ? F.maxPrice : Infinity;
    const plRaw = $('fPl')?.value ?? 'ALL';
    const plFilter = plRaw === 'ALL' ? null : Number(plRaw);
    const advCount = (q ? 1 : 0) + (plFilter !== null ? 1 : 0) + (mx < Infinity ? 1 : 0);
    if ($('catAdvCount')) {
      $('catAdvCount').textContent = String(advCount);
      $('catAdvCount').style.display = advCount > 0 ? 'inline-flex' : 'none';
    }
    const res = baseUnits.filter(v =>
      (F.kind === 'ALL' || (F.kind === 'nave' && isNaveUnit(v))) &&
      (!F.onlyU || isUsadaUnit(v)) &&
      (!F.h || (!isNaveUnit(v) && Number(v.h) === F.h)) &&
      (!F.t || v.t) &&
      (!F.g || v.g) &&
      (!F.tr || v.tr) &&
      (!F.onlyD || isUnitBookable(v)) &&
      (!F.onlyFav || FAVS.includes(v.ref)) &&
      (plFilter === null || Number(v.pl) === plFilter) &&
      Number(v.r) <= mx &&
      (String(v.ref || '').toUpperCase().includes(q) || String(v.portal || '').toUpperCase().includes(q) || String(v.nombre || '').toUpperCase().includes(q) || (isNaveUnit(v) ? 'NAVE INDUSTRIAL' : 'PISO VIVIENDA').includes(q) || (isUsadaUnit(v) ? 'USADA USADAS' : '').includes(q) || unitOrigin(v).toUpperCase().includes(q))
    );

    const cmpRef = (a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true });
    res.sort((a, b) => {
      if (F.sort === 'price-asc') return (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'price-desc') return (Number(b.r) - Number(a.r)) || cmpRef(a, b);
      if (F.sort === 'm2-desc') return (Number(b.m2) - Number(a.m2)) || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'pl-desc') return (Number(b.pl) - Number(a.pl)) || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'ref') return cmpRef(a, b);
      const bookDiff = (isUnitBookable(b) ? 1 : 0) - (isUnitBookable(a) ? 1 : 0);
      return bookDiff || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
    });

    const favBanner = $('favBanner');
    if (favBanner) {
      const favUnits = FAVS.map(r => allPubUnits.find(v => v.ref === r)).filter(Boolean);
      if (favUnits.length) {
        const bookableFavs = favUnits.filter(isUnitBookable).map(v => v.ref);
        const refsPreview = favUnits.slice(0, 5).map(v => esc(v.ref)).join(', ') + (favUnits.length > 5 ? ` y ${favUnits.length - 5} más` : '');
        favBanner.hidden = false;
        favBanner.innerHTML = `
          <div>
            <b>${ICO('heart')} ${favUnits.length} vivienda${favUnits.length === 1 ? '' : 's'} favorita${favUnits.length === 1 ? '' : 's'}:</b>
            <span class="m">${refsPreview}</span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            ${bookableFavs.length
              ? `<button type="button" class="btn sm" id="applyFavsBtn">${bookableFavs.length === 1 ? 'Solicitar favorita disponible →' : `Solicitar ${bookableFavs.length} favoritas disponibles juntas →`}</button>`
              : `<span class="m" style="font-size:.78rem">Ninguna libre ahora (usa «Avísame»)</span>`}
            <button type="button" class="btn g sm" id="clearFavsBtn">Limpiar</button>
          </div>`;
        if ($('applyFavsBtn')) {
          $('applyFavsBtn').onclick = () => {
            const { added, capped } = addUnitsToSelection(bookableFavs);
            location.hash = 'contacto';
            notify(capped
              ? `Añadidas hasta el máximo de ${MAX_SEL_UNITS} favoritas en tu candidatura única`
              : `${added || bookableFavs.length} favorita(s) disponible(s) listas en tu candidatura única`);
          };
        }
        if ($('clearFavsBtn')) {
          $('clearFavsBtn').onclick = () => {
            FAVS = [];
            saveFavs();
            if (F.onlyFav) {
              F.onlyFav = false;
              $('favFilterChip')?.classList.remove('on');
            }
            syncFavUi();
            renderCatalog();
            notify('Lista de favoritas limpiada');
          };
        }
      } else {
        favBanner.hidden = true;
        favBanner.innerHTML = '';
      }
    }

    if ($('catCountHint')) {
      $('catCountHint').innerHTML = `Mostrando <b>${res.length}</b> de ${baseUnits.length} vivienda${baseUnits.length === 1 ? '' : 's'} activa${baseUnits.length === 1 ? '' : 's'}`;
    }
    if ($('catSolvHint')) {
      $('catSolvHint').innerHTML = mx < Infinity
        ? `Presupuesto ≤ <b>${eur(mx)}/mes</b> · Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%): <b>${eur(minIncomeForRent(mx))}/mes</b>`
        : `Rango actual: <b>${eur(rawMin)} – ${eur(rawMax)}/mes</b>`;
    }
    $('gr').innerHTML = res.length
      ? res.map(propertyCard).join('')
      : `<div class="panel"><p class="m">${F.onlyFav ? 'No tienes viviendas favoritas que coincidan con los filtros activos. Pulsa el corazón en cualquier vivienda para guardarla aquí.' : 'No hay viviendas activas que coincidan con esos filtros. Prueba a subir el presupuesto máximo o limpiar algún filtro.'}</p></div>`;
  };

  if ($('catAdvToggleBtn') && $('catAdvFilters')) {
    $('catAdvToggleBtn').onclick = () => {
      const wrap = $('catAdvFilters');
      const collapsed = wrap.getAttribute('data-collapsed') !== 'false';
      wrap.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
      $('catAdvToggleBtn').setAttribute('aria-expanded', collapsed ? 'true' : 'false');
    };
  }

  $('ch').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.h !== undefined) {
      F.h = Number(b.dataset.h);
      F.kind = 'ALL';
      [...$('ch').children].forEach(c => {
        if (c.dataset.h !== undefined) c.classList.toggle('on', c === b);
        if (c.dataset.kind !== undefined) c.classList.remove('on');
      });
    } else if (b.dataset.kind !== undefined) {
      F.kind = F.kind === b.dataset.kind ? 'ALL' : b.dataset.kind;
      if (F.kind !== 'ALL') F.h = 0;
      [...$('ch').children].forEach(c => {
        if (c.dataset.kind !== undefined) c.classList.toggle('on', F.kind === c.dataset.kind);
        if (c.dataset.h !== undefined) c.classList.toggle('on', F.kind === 'ALL' && Number(c.dataset.h) === F.h);
      });
    } else {
      const k = b.dataset.x; F[k] = !F[k]; b.classList.toggle('on', F[k]);
    }
    renderCatalog();
  };
  let catSearchTimer = null;
  $('q').oninput = () => {
    clearTimeout(catSearchTimer);
    catSearchTimer = setTimeout(renderCatalog, 120);
  };
  $('fPl').onchange = renderCatalog;
  if ($('fSort')) {
    $('fSort').onchange = () => {
      F.sort = $('fSort').value || 'avail';
      renderCatalog();
    };
  }
  let catSliderRaf = 0;
  $('mx').oninput = () => {
    const val = Number($('mx').value);
    const minB = Number($('mx').min);
    const maxB = Number($('mx').max);
    F.maxPrice = val >= maxB ? null : val;
    const pct = maxB > minB ? ((val - minB) / (maxB - minB)) * 100 : 100;
    $('mx').style.setProperty('--pct', `${pct.toFixed(1)}%`);
    if ($('mxVal')) $('mxVal').textContent = val >= maxB ? `Sin límite (${eur(maxB)})` : `Hasta ${eur(val)}/mes`;
    if (!catSliderRaf) {
      catSliderRaf = requestAnimationFrame(() => {
        catSliderRaf = 0;
        renderCatalog();
      });
    }
  };
  $('mxReset').onclick = () => {
    F.maxPrice = null;
    renderCatalog();
  };

  const updateSim = () => {
    const inc = Math.max(0, Number($('ing').value || 0));
    const maxR = maxRentForIncome(inc);
    $('mxr').textContent = eur(maxR);
    const opts = V.filter(v => isUnitBookable(v) && v.r <= maxR);
    $('sim').innerHTML = opts.length
      ? `Con <b>${eur(inc)}/mes</b> calificas directamente para <b>${opts.length} viviendas disponibles</b>: ${opts.slice(0, 10).map(v => `<a href="#ficha/${encodeURIComponent(v.ref)}" style="color:var(--b1);font-weight:700">${esc(v.ref)}</a>`).join(', ')}${opts.length > 10 ? '…' : ''}`
      : 'Con estos ingresos necesitarías presentar aval bancario o avalista solvente.';
  };
  $('ing').oninput = updateSim; updateSim();
  window.updateCondicionesSim = updateSim;

  window.renderBlogList = () => {
    const isAdmin = isVerifiedAdmin();
    const host = $('blogList');
    if (!host) return;
    host.innerHTML = BLOG.map(b => `
      <details open>
        <summary>
          <span><span class="tag" style="margin:0 8px 0 0">${esc(b.cat)}</span>${esc(b.title)}</span>
          ${isAdmin ? `<button type="button" class="btn g sm" data-pub-edit-blog="${Number(b.id)}" style="margin-left:auto">${ICO('edit')} Editar</button>` : ''}
        </summary>
        ${b.image && isSafeImageSrc(b.image) ? `<img class="blog-cover" src="${esc(b.image)}" alt="${esc(b.title)}" loading="lazy" decoding="async">` : ''}
        <p style="font-size:.78rem;margin-top:6px">Publicado el ${esc(b.date)}</p>
        <div class="rt">${richTextToHtml(b.body)}</div>
      </details>`).join('');
    host.onclick = e => {
      const editBtn = e.target.closest('[data-pub-edit-blog]');
      if (!editBtn) return;
      e.preventDefault();
      e.stopPropagation();
      PENDING_EDIT_BLOG_ID = Number(editBtn.dataset.pubEditBlog);
      location.hash = 'admin/blog';
    };
  };
  renderBlogList();

  $('quickContact').onsubmit = async e => {
    e.preventDefault();
    const fm = e.target;
    if (fm.qc_hp && fm.qc_hp.value) return;
    if (!fm.checkValidity()) { fm.reportValidity(); return; }
    const name = $('qcName').value.trim().slice(0, 100);
    const email = $('qcEmail').value.trim().toLowerCase().slice(0, 160);
    const msg = $('qcMsg').value.trim().slice(0, 1000);
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || msg.length < 4) {
      notify('Completa correctamente tu nombre, email y mensaje');
      return;
    }
    const lim = checkRateLimit('quick-contact', 8000);
    if (!lim.allowed) {
      notify(`Espera ${lim.waitSec}s antes de enviar otra consulta`);
      return;
    }
    const btn = $('qcSubmit');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    const res = await sendContactMessage({
      tipo: 'consulta',
      nombre: name,
      email,
      mensaje: msg,
      origen: 'Formulario de consulta rápida'
    }, {
      subject: `Consulta rápida Web Deltacor Properties - ${name}`,
      name,
      email,
      replyto: email,
      message: msg
    });
    btn.disabled = false;
    btn.textContent = 'Enviar consulta';
    if (res.ok) {
      fm.reset();
      notify('Consulta enviada correctamente al equipo de Deltacor Properties');
    } else {
      notify('No se pudo enviar la consulta ahora. Inténtalo de nuevo.');
    }
  };

  applySiteContent();
}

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

function renderMiSolicitud(subTab = 'solicitudes') {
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
            SOLS = [...remote, ...SOLS.filter(s => s && !s.deleted && !mergedById.has(s.id) && String(s.email || '').trim().toLowerCase() !== curEm)];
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

/* ==========================================================================
   FICHA INDIVIDUAL (#ficha/REF-XX)
   ========================================================================== */
/** Descripción de vivienda: resumen visible + apartados ordenados tras «Ver descripción completa». */
function renderUnitDescriptionHtml(text, idBase = 'unitDesc') {
  const d = structureDescription(text);
  if (!d.lead && !d.sections.length) return '';
  const secHtml = d.sections.map(sec => sec.group
    ? `<h4 class="desc-group">${esc(sec.title)}</h4>`
    : `<section class="desc-sec">
        <h5>${esc(sec.title)}${sec.subtitle ? ` <small>${esc(sec.subtitle)}</small>` : ''}</h5>
        ${sec.items.length > 1 ? `<ul>${sec.items.map(it => `<li>${esc(it)}</li>`).join('')}</ul>` : `<p>${esc(sec.items[0] || '')}</p>`}
      </section>`).join('');
  const titles = d.sections.filter(sec => !sec.group && sec.title !== 'Más detalles').map(sec => sec.title.toLowerCase());
  const hint = titles.length ? `<small>${esc(titles.slice(0, 4).join(' · '))}${titles.length > 4 ? ' · …' : ''}</small>` : '';
  return `
      <div class="desc-block">
        <p class="desc-lead">${esc(d.lead)}</p>
        ${d.sections.length ? `
        <div class="desc-more" id="${idBase}More" hidden>${secHtml}</div>
        <button type="button" class="desc-toggle" data-desc-toggle="${idBase}More" aria-expanded="false" aria-controls="${idBase}More"><span class="desc-toggle-txt"><b>Ver descripción completa</b>${hint}</span><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>` : ''}
      </div>`;
}

function renderFicha(ref) {
  const decodedRef = safeDecodeParam(ref).trim().toUpperCase();
  const isAdmin = isVerifiedAdmin();
  const exactUnit = decodedRef ? V.find(x => String(x.ref || '').toUpperCase() === decodedRef) : null;
  if (decodedRef && !exactUnit) {
    // Referencia renombrada: los enlaces y QR antiguos llevan a la vivienda con su referencia actual
    const aliasUnit = V.find(x => !x.deleted && Array.isArray(x.refAliases) && x.refAliases.some(a => String(a || '').toUpperCase() === decodedRef));
    if (aliasUnit) {
      location.replace(`#ficha/${encodeURIComponent(aliasUnit.ref)}`);
      return;
    }
    document.title = `${decodedRef} · Vivienda no encontrada | Deltacor Properties`;
    $('v-ficha').innerHTML = `
      <div class="ficha-bar">
        <a class="btn g sm" href="#viviendas">← Volver al listado</a>
      </div>
      <div class="panel" style="margin-top:16px;text-align:center;padding:34px 20px">
        <span class="st OFF" style="margin-bottom:10px">REFERENCIA NO ENCONTRADA</span>
        <h2 style="margin:6px 0 8px">No encontramos la vivienda ${esc(decodedRef)}</h2>
        <p class="m" style="max-width:480px;margin:0 auto 18px">Es posible que esta referencia haya sido retirada o que el enlace tenga una errata. Explora nuestras viviendas disponibles en tiempo real.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <a class="btn sm" href="#viviendas">Ver viviendas disponibles</a>
          <a class="btn g sm" href="#promociones">Ver promociones</a>
        </div>
      </div>`;
    return;
  }
  const v = exactUnit || getPublicUnits()[0] || V[0];
  if (!v) return;
  const promo = getPromoById(v.promoId);
  const unitPublic = isUnitPublic(v);
  const bookable = isUnitBookable(v);
  const safeRef = esc(v.ref);
  const safeRefUri = encodeURIComponent(v.ref);
  const safeSt = normalizeUnitSt(v.st);

  if (!unitPublic && !isAdmin) {
    document.title = 'Vivienda no disponible | Deltacor Properties';
    $('v-ficha').innerHTML = `
      <div class="ficha-bar">
        <a class="btn g sm" href="#viviendas">← Volver al listado</a>
      </div>
      <div class="panel" style="margin-top:16px;text-align:center;padding:34px 20px">
        <span class="st OFF" style="margin-bottom:10px">NO DISPONIBLE</span>
        <h2 style="margin:6px 0 8px">Esta vivienda no está disponible actualmente</h2>
        <p class="m" style="max-width:480px;margin:0 auto 18px">La referencia solicitada está oculta o fuera de comercialización en este momento. Explora nuestras viviendas activas disponibles.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <a class="btn sm" href="#viviendas">Ver viviendas disponibles</a>
          <a class="btn g sm" href="#promociones">Ver promociones</a>
        </div>
      </div>`;
    return;
  }

  const isNave = isNaveUnit(v);
  document.title = `${v.ref} · ${v.nombre || unitRoomsShort(v)} · ${promo.name} | Deltacor Properties`;

  STATS.views[v.ref] = (STATS.views[v.ref] || 0) + 1;
  saveStats();

  const photos = getUnitPhotos(v);
  const shareUrl = getCfg().baseUrl + '?qr=1&ref=' + safeRefUri + '#ficha/' + safeRefUri;
  const waText = encodeURIComponent(`Deltacor Properties · ${promo.name} (${v.ref} · ${v.nombre || unitRoomsShort(v)}): ${v.m2} m², ${eur(v.r)}/mes -> ${shareUrl}`);

  const planSvg = buildPlanSvg(v);
  const planImgOk = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const planPdf = normalizePlanPdf(v.planPdf);
  const planPdfUrl = planPdf ? planPdfHref(planPdf) : '';
  const model3d = normalizeModel3dRef(v.model3d);
  const isFav = FAVS.includes(v.ref);
  const certInfo = unitCertInfo(v);
  const elevator = resolveElevator(v);
  const rentVal = Number(v.r) || 0;

  $('v-ficha').innerHTML = `
  <div class="ficha-bar">
    <a class="btn g sm" href="#viviendas">← Volver al listado</a>
    <div class="ficha-share-row">
      ${isAdmin ? `<button type="button" class="vis-toggle ${v.active !== false ? 'is-on' : 'is-off'}" id="fichaToggleActBtn">${v.active !== false ? 'Activa en web' : 'Oculta en web'}</button>` : ''}
      ${isAdmin ? `<button type="button" class="btn sm" id="fichaEditUnitBtn">${ICO('edit')} Editar ${isNave ? 'nave' : 'vivienda'}</button>` : ''}
      <a class="btn g sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${waText}">WhatsApp</a>
      <a class="btn g sm" href="mailto:?subject=${encodeURIComponent(`Deltacor Properties · ${promo.name} · ${v.ref}`)}&body=${waText}">Email</a>
      <button type="button" class="btn g sm" id="copyFichaLink">Copiar enlace</button>
    </div>
  </div>

  ${!unitPublic ? `
  <div class="panel" style="margin-top:14px;border-style:dashed;background:var(--card2);padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <span class="m" style="font-size:.84rem"><b>Aviso:</b> ${isNave ? 'Esta nave' : 'Esta vivienda'} está actualmente <b>desactivada / oculta</b> en el catálogo público (por ejemplo, por encontrarse ocupada o en preparación).</span>
    ${isAdmin ? `<span class="st OFF">Solo visible para administración</span>` : ''}
  </div>` : ''}

  <div class="ficha-hero">
    <div>
      <div class="gallery-stage">
        <div class="gallery-media">
        ${model3d ? `<button type="button" class="v3d-cta" data-v3d-open title="Recorre la vivienda en 3D">${ICO('cube')}<span><b>Ver en 3D</b><small>Recorrido virtual</small></span></button>` : ''}
        <div class="gallery-main" id="galMain" title="Pulsa para ampliar en pantalla completa" style="touch-action:pan-y">
          <img id="galImg" src="${esc(photos[0].src)}" alt="${esc(photos[0].caption)}" decoding="async" fetchpriority="high">
          <div class="gallery-overlay">
            <span class="ref-badge">${safeRef} · ${esc(unitPlaceLabel(v))}</span>
            <span class="st ${safeSt}">${stLabel(safeSt)}</span>
          </div>
          <span class="gallery-counter" id="galCounter">1 / ${photos.length}</span>
        </div>
        </div>
        <div class="gallery-bar">
          <div>
            <b id="galCaption" style="font-size:.86rem;display:block">${esc(photos[0].caption)}</b>
            <small id="galFile">${esc(photoFileLabel(photos[0].file))}</small>
          </div>
          <button type="button" class="btn g sm" id="openLightboxBtn">${ICO('search')} Ampliar</button>
        </div>
      </div>

      <div class="thumb-strip" id="galThumbs">
        ${photos.map((ph, idx) => `
          <button type="button" class="thumb-btn ${idx === 0 ? 'on' : ''}" data-slide="${idx}" title="${esc(ph.caption)}">
            <img src="${esc(ph.src)}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
          </button>`).join('')}
        <button type="button" class="thumb-btn plan-tb" data-slide="plan" title="${planPdf ? 'Ver plano técnico (PDF)' : 'Ver plano arquitectónico'}">
          ${planImgOk
            ? `<img src="${esc(v.customPlanUrl)}" alt="Plano ${safeRef}" loading="lazy" decoding="async" style="opacity:.88">`
            : planPdf
              ? `<span>${ICO('file')}<br>Plano PDF</span>`
              : `<span>${ICO('ruler')}<br>Plano</span>`}
        </button>
        ${model3d ? `<button type="button" class="thumb-btn v3d-tb" data-v3d-open title="Recorrido 3D de la tipología"><span>${ICO('cube')}<br>Ver en 3D</span></button>` : ''}
      </div>
    </div>

    <div class="panel">
      <div class="ficha-head-block">
        <div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px">
            <span class="tag" style="margin:0">${esc(unitOrigin(v).toUpperCase())}</span>
            ${promo.status === 'usada' ? '<span class="st U">USADAS</span>' : (promo.isNew ? '<span class="st NEW">NUEVA · OBRA NUEVA</span>' : '')}
            ${isNave ? '<span class="st NAVE">NAVE</span>' : ''}
            <span class="m" style="font-size:.76rem;font-weight:700">${esc(unitPlaceLabel(v))}</span>
          </div>
          <h2 style="font-size:1.72rem">${safeRef} · ${esc(v.nombre || (isNave ? `Nave · ${Number(v.m2)} m²` : (v.h + ' Habitaciones')))}</h2>
        </div>
        <div class="ficha-price-col">
          <div class="price" style="font-size:1.7rem">${eur(rentVal)}<small class="m">/mes</small></div>
          <span class="cee-badge ${certInfo.pending ? 'pending' : ''}">CEE: ${certInfo.pending ? 'Pendiente' : esc(certInfo.letter || '—')}</span>
        </div>
      </div>

      ${renderUnitDescriptionHtml(v.desc, 'fichaDesc')}

      <div class="specs-grid">
        <div class="spec-box">${isStandaloneUnit(v) ? `<small>Ubicación</small><b>${esc(v.ubicacion || 'Vivienda independiente')}</b>` : `<small>Promoción</small><b>${esc(promo.name)}</b>`}</div>
        <div class="spec-box"><small>Superficie</small><b>${Number(v.m2)} m²</b></div>
        <div class="spec-box"><small>${isNave ? 'Tipo / Distribución' : 'Distribución'}</small><b>${esc(unitDistLabel(v))}</b></div>
        <div class="spec-box"><small>${isNave ? (elevator.manual ? 'Planta / Ascensor' : 'Planta / Acceso') : 'Planta / Ascensor'}</small><b>${isNave && !elevator.manual ? (Number(v.pl) === 0 ? 'Planta baja · Acceso rodado' : floorFullLabel(v.pl)) : `${floorFullLabel(v.pl)} · ${esc(elevator.label)}`}</b></div>
        <div class="spec-box"><small>Orientación</small><b>${esc(v.ori)}</b></div>
        <div class="spec-box"><small>${isNave ? 'Patio / Muelle' : 'Terraza'}</small><b>${v.t ? (isNave ? 'Sí, incluido' : 'Sí, incluida') : 'No'}</b></div>
        <div class="spec-box"><small>${isNave ? 'Parking y Oficina' : 'Garaje y Trastero'}</small><b>${isNave ? `${v.g ? 'Parking sí' : 'Sin parking'} · ${v.tr ? 'Oficina sí' : 'Sin oficina'}` : `${v.g ? 'Garaje sí' : 'Sin garaje'} · ${v.tr ? 'Trastero sí' : 'Sin trastero'}`}</b></div>
        <div class="spec-box"><small>Ingresos mínimos</small><b>${eur(minIncomeForRent(rentVal))}/mes</b></div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
        <button type="button" class="btn g sm btn-fav ${isFav ? 'on' : ''}" data-fav="${safeRef}" aria-pressed="${isFav}" title="${isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}<span class="fav-lbl">${isFav ? ' Guardada' : ' Favorita'}</span></button>
        ${model3d ? `<button type="button" class="btn sm btn-3d" data-v3d-open>${ICO('cube')} Ver en 3D</button>` : ''}
        ${planPdfUrl ? `<a class="btn g sm" href="${esc(planPdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Plano (PDF)</a>` : ''}
        <button type="button" class="btn g sm" id="dlCeeBtn">${ICO('file')} Certificado Energético (${certInfo.pending ? 'pendiente' : esc(certInfo.letter || 'ver')})</button>
        ${bookable
          ? `<button type="button" class="btn sm" id="scrollToFormBtn">Solicitar ${isNave ? 'nave' : 'vivienda'} ↓</button>`
          : unitPublic
            ? `<button type="button" class="btn sm" data-waitlist="${safeRef}">${ICO('bell')} ${waitlistLabel(safeSt)}</button><span class="st ${safeSt}">${stLabel(safeSt)}</span>`
            : `<span class="st ${safeSt}">${isNave ? 'Nave' : 'Vivienda'} oculta en web</span>`}
      </div>

      <div class="unit-qr-box">
        <div class="mini-qr">${makeQrSvg(shareUrl)}</div>
        <div style="flex:1;min-width:0">
          <b style="font-size:.82rem;display:block">Código QR de ${safeRef}</b>
          <span class="m" style="font-size:.76rem;display:block;margin-bottom:6px">Escaneable para abrir esta ficha desde móvil.</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn g sm" id="dlUnitQrPng">${ICO('download')} PNG</button>
            <button type="button" class="btn g sm" id="dlUnitQrSvg">${ICO('file')} SVG</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="ficha-prep-grid" aria-label="Desglose de entrada y documentación">
    <div class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0;font-size:1rem">Desglose orientativo para entrar</h3>
        <span class="st D">0 € comisión agencia</span>
      </div>
      <div class="prep-row"><span>1.ª mensualidad de renta</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row"><span>Fianza legal (1 mes · AVS Madrid)</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row"><span>Garantía adicional (1 mes · recuperable)</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row total"><span>Total estimado a la firma</span><b>${eur(rentVal * 3)}</b></div>
      <div class="prep-row" style="margin-top:4px"><span>Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)</span><b>${eur(minIncomeForRent(rentVal))}/mes</b></div>
      <p class="m" style="font-size:.77rem;margin-top:8px">Arrendamiento directo con la propiedad (Deltacor Properties S.L.). La fianza y la garantía se devuelven al finalizar el contrato conforme a la LAU.</p>
    </div>

    <div class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 style="margin:0;font-size:1rem">Checklist de documentación (Rentger)</h3>
        <span class="doc-progress" id="docProgressBadge">0 / 5 preparados</span>
      </div>
      <p class="m" style="font-size:.78rem;margin-top:4px">Marca lo que ya tienes listo según tu perfil antes de la fase de validación:</p>
      <div class="doc-tabs" id="fichaDocTabs" role="tablist">
        ${Object.entries(DOC_PROFILES).map(([key, prof], idx) => `
          <button type="button" role="tab" class="${idx === 0 ? 'on' : ''}" data-doc-tab="${key}" aria-selected="${idx === 0}">${esc(prof.label)}</button>`).join('')}
      </div>
      <div class="doc-checklist" id="fichaDocChecklist"></div>
      <p class="m" style="font-size:.74rem;margin-top:8px">Se guarda solo en tu navegador como recordatorio. Los archivos se suben en Rentger tras la pre-aprobación.</p>
    </div>
  </div>

  <div class="panel" style="margin-top:24px" id="ficha-form-anchor">
    <div style="margin-bottom:14px">
      <h3>${bookable ? `Solicitar ${isNave ? 'la nave' : 'la vivienda'} ${safeRef}` : (V.some(isUnitBookable) ? 'Solicitar otras unidades disponibles' : `¿Te interesa ${isNave ? 'una nave' : 'una vivienda'} similar?`)}</h3>
      <p class="m">${bookable
        ? `Hemos pre-marcado automáticamente <b>${safeRef}</b> en tu candidatura. Puedes añadir todas las demás referencias que te interesen.`
        : (V.some(isUnitBookable)
          ? `${isNave ? 'La nave' : 'La vivienda'} ${safeRef} no admite nuevas solicitudes actualmente, pero puedes elegir cualquier otra unidad disponible en el selector o apuntarte a la lista de espera arriba.`
          : `${isNave ? 'La nave' : 'La vivienda'} ${safeRef} no admite nuevas solicitudes actualmente y no hay otras unidades libres en este momento. Puedes apuntarte a su lista de espera arriba o activar nuestros avisos prioritarios.`)}</p>
    </div>
    ${renderUniqueForm(bookable ? v.ref : null)}
  </div>
  `;

  bindUniqueForm($('v-ficha'));

  let activeDocProfile = 'asalariado';
  const renderDocChecklist = () => {
    const prof = DOC_PROFILES[activeDocProfile] || DOC_PROFILES.asalariado;
    const saved = loadDocChecks();
    const listEl = $('fichaDocChecklist');
    if (!listEl) return;
    let doneCount = 0;
    listEl.innerHTML = prof.items.map(it => {
      const k = `${activeDocProfile}:${it.id}`;
      const checked = Boolean(saved[k]);
      if (checked) doneCount++;
      return `
        <label class="doc-chk-item ${checked ? 'done' : ''}">
          <input type="checkbox" data-doc-key="${esc(k)}" ${checked ? 'checked' : ''}>
          <span>${esc(it.text)}</span>
        </label>`;
    }).join('');
    if ($('docProgressBadge')) {
      $('docProgressBadge').textContent = `${doneCount} / ${prof.items.length} preparados`;
    }
  };
  if ($('fichaDocTabs')) {
    $('fichaDocTabs').onclick = e => {
      const tab = e.target.closest('[data-doc-tab]');
      if (!tab) return;
      activeDocProfile = tab.dataset.docTab;
      $('fichaDocTabs').querySelectorAll('[data-doc-tab]').forEach(b => {
        const on = b === tab;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      renderDocChecklist();
    };
  }
  if ($('fichaDocChecklist')) {
    $('fichaDocChecklist').onchange = e => {
      const cb = e.target.closest('input[data-doc-key]');
      if (!cb) return;
      const saved = loadDocChecks();
      saved[cb.dataset.docKey] = cb.checked;
      saveDocChecks(saved);
      renderDocChecklist();
    };
  }
  renderDocChecklist();

  const slideOrder = [...photos.map((_, idx) => idx), 'plan'];
  let currentSlide = 0;
  const setSlide = s => {
    [...$('galThumbs').children].forEach(b => b.classList.toggle('on', String(b.dataset.slide) === String(s)));
    // El botón «Ver en 3D» va sobre las fotos; en el plano (imagen o PDF) estorbaría
    const cta3d = $('v-ficha').querySelector('.v3d-cta');
    if (cta3d) cta3d.hidden = s === 'plan';
    if (s === 'plan') {
      currentSlide = 'plan';
      const isPdfOnly = Boolean(!planImgOk && planPdfUrl && isSameOriginHref(planPdfUrl));
      $('galMain').innerHTML = `<div class="plan-wrap ${isPdfOnly ? 'has-pdf-only' : ''}">${planSvg}</div><div class="gallery-overlay"><span class="ref-badge">${safeRef} · PLANO TÉCNICO</span><span class="st ${safeSt}">${stLabel(safeSt)}</span></div><span class="gallery-counter" id="galCounter">${planPdf && !planImgOk ? 'Plano PDF' : 'Plano'}</span>`;
      const hasCustomPlan = Boolean(planImgOk || planPdf);
      $('galCaption').textContent = v.planNote
        ? `Plano Técnico · ${v.ref} — ${v.planNote}`
        : `${hasCustomPlan ? 'Plano Técnico Oficial' : 'Plano Arquitectónico Orientativo'} · ${v.ref} (${v.m2} m²)`;
      $('galFile').textContent = planPdf
        ? planPdf.name
        : hasCustomPlan
          ? `plano_${v.ref.toLowerCase()}_personalizado`
          : `plano_${v.ref.toLowerCase()}_${isNave ? 'nave' : `${v.h}hab`}.svg`;
      if ($('openLightboxBtn')) $('openLightboxBtn').innerHTML = `${ICO('search')} Ampliar y zoom`;
    } else {
      currentSlide = Number(s);
      const ph = photos[currentSlide] || photos[0];
      $('galMain').innerHTML = `<img id="galImg" src="${esc(ph.src)}" alt="${esc(ph.caption)}" decoding="async"><div class="gallery-overlay"><span class="ref-badge">${safeRef} · ${esc(unitPlaceLabel(v))}</span><span class="st ${safeSt}">${stLabel(safeSt)}</span></div><span class="gallery-counter" id="galCounter">${currentSlide + 1} / ${photos.length}</span>`;
      $('galCaption').textContent = ph.caption;
      $('galFile').textContent = photoFileLabel(ph.file);
      if ($('openLightboxBtn')) $('openLightboxBtn').innerHTML = `${ICO('search')} Ampliar`;
    }
  };

  // Recorrido 3D de la tipología: el visor (three.js) solo se descarga al pulsar el botón
  $('v-ficha').querySelectorAll('[data-v3d-open]').forEach(btn => {
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      try {
        const mod = await import('./viewer3d.js');
        await mod.open3dViewer({
          href: model3dHref(model3d),
          title: `${v.ref} · ${v.nombre || unitRoomsShort(v)}`,
          subtitle: model3d.name && model3d.name !== v.nombre ? model3d.name : 'Recorrido 3D de la tipología'
        });
      } catch (err) {
        console.warn('No se pudo abrir el recorrido 3D:', err);
        notify('No se pudo abrir el recorrido 3D. Recarga la página e inténtalo de nuevo.');
      } finally {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
      }
    };
  });

  $('galThumbs').onclick = e => {
    const b = e.target.closest('[data-slide]');
    if (b) setSlide(b.dataset.slide);
  };
  const openFull = () => {
    if (currentSlide === 'plan') {
      openPlanViewerModal(v);
    } else {
      openPhotoLightbox(photos, currentSlide);
    }
  };

  let galTouchX = null;
  let galSwiped = false;
  $('galMain').ontouchstart = e => {
    galTouchX = e.touches?.[0]?.clientX ?? null;
    galSwiped = false;
  };
  $('galMain').ontouchend = e => {
    if (galTouchX === null) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? galTouchX) - galTouchX;
    galTouchX = null;
    if (Math.abs(dx) > 42 && slideOrder.length > 1) {
      galSwiped = true;
      const curPos = slideOrder.indexOf(currentSlide);
      const nextPos = (curPos + (dx < 0 ? 1 : -1) + slideOrder.length) % slideOrder.length;
      setSlide(slideOrder[nextPos]);
    }
  };
  $('galMain').onclick = e => {
    if (galSwiped) { galSwiped = false; return; }
    if (e.target.closest('a, button, iframe')) return;
    openFull();
  };
  $('openLightboxBtn').onclick = openFull;

  $('copyFichaLink').onclick = () => copyTextToClipboard(shareUrl, 'Enlace de ' + v.ref + ' copiado');
  if ($('fichaEditUnitBtn')) {
    $('fichaEditUnitBtn').onclick = () => openUnitEditorModal(v, saved => renderFicha(saved.ref));
  }
  if ($('fichaToggleActBtn')) {
    $('fichaToggleActBtn').onclick = () => {
      if (!isVerifiedAdmin()) return;
      const wantsActive = v.active === false || Boolean(v.needsDetails);
      if (wantsActive) {
        const check = canActivateUnit(v);
        if (!check.ok) {
          notify(`Completa los detalles de ${v.ref} antes de activarla (faltan: ${check.missing.slice(0, 3).join(', ')})`);
          return;
        }
      }
      v.active = wantsActive;
      trackBgOp(cloudSaveUnit(v));
      refreshAllPropertyViews();
      renderFicha(v.ref);
      notify(v.active ? `${v.ref} activada en la web pública` : `${v.ref} ocultada de la web pública`);
    };
  }
  if ($('scrollToFormBtn')) $('scrollToFormBtn').onclick = () => $('ficha-form-anchor')?.scrollIntoView({ behavior: 'smooth' });
  const qrKindLbl = isNave ? 'NAVE' : `${v.h} HAB`;
  $('dlUnitQrPng').onclick = () => downloadQrPng(shareUrl, `QR_${v.ref}_Deltacor`, `DELTACOR · ${v.ref}`, `${unitOrigin(v).toUpperCase()} · ${qrKindLbl} · ${eur(v.r)}/MES`);
  $('dlUnitQrSvg').onclick = () => downloadQrSvg(shareUrl, `QR_${v.ref}_Deltacor`, `DELTACOR · ${v.ref}`, `${unitOrigin(v).toUpperCase()} · ${qrKindLbl} · ${eur(v.r)}/MES`);

  $('dlCeeBtn').onclick = () => {
    const info = unitCertInfo(v);
    const c = info.cert;
    const scale = (label, letter, value, unit) => letter ? `
        <div class="cee-row"><span class="cee-row-lbl">${label}</span>
          <div class="cee-scale" aria-label="${label}: clase ${letter}">${CEE_LETTERS.map(l => `<span class="cee-step cee-${l} ${l === letter ? 'on' : ''}">${l}</span>`).join('')}</div>
          ${value !== null && value !== undefined ? `<span class="m" style="font-size:.8rem">${String(value).replace('.', ',')} ${unit}</span>` : ''}
        </div>` : '';
    const pdfHref = c?.pdf ? certPdfHref(c.pdf) : '';
    $('dlg').classList.remove('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
        <h3>Certificado de Eficiencia Energética · ${safeRef}</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <p class="m" style="margin:6px 0 10px">${esc(promo.name)} · Deltacor Properties S.L.</p>
      ${info.pending
        ? `<div class="cert-pending"><b>Certificado pendiente</b><br><span class="m">El certificado de eficiencia energética de esta vivienda aún no está disponible. Puedes solicitarlo junto con tu candidatura.</span></div>`
        : `<p class="cert-tag-row">${info.source === 'promo' ? '<span class="cert-tag global">Global de la promoción</span>' : info.source === 'unit' ? '<span class="cert-tag own">Certificado individual de la vivienda</span>' : '<span class="cert-tag">Calificación indicada</span>'}${c?.provisional ? ' <span class="cert-tag prov">Provisional</span>' : ''}</p>
        ${scale('Consumo de energía', c?.consumo, c?.consumoValor, 'kWh/m²·año')}
        ${scale('Emisiones de CO₂', c?.emisiones, c?.emisionesValor, 'kg CO₂/m²·año')}
        ${c?.registro || c?.fecha ? `<p class="m" style="font-size:.8rem;margin-top:8px">${c.registro ? `Nº de registro: <b>${esc(c.registro)}</b>` : ''}${c.registro && c.fecha ? ' · ' : ''}${c.fecha ? `Fecha: <b>${esc(new Date(`${c.fecha}T12:00:00`).toLocaleDateString('es-ES'))}</b>` : ''}</p>` : ''}
        ${info.source === 'promo' ? '<p class="m" style="font-size:.78rem;margin-top:8px">Certificado común a las viviendas de la promoción.</p>' : ''}
        ${pdfHref
          ? `<div class="cta" style="margin-top:12px"><a class="btn sm" href="${esc(pdfHref)}" target="_blank" rel="noopener">${ICO('file')} Ver certificado (PDF)</a><a class="btn g sm" href="${esc(pdfHref)}" download="${esc(c.pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a></div>`
          : '<p class="m" style="margin-top:10px;font-size:.8rem">El documento del certificado se facilita junto con el contrato de arrendamiento o bajo petición.</p>'}`}
      <div style="margin-top:14px;text-align:right"><button type="button" class="btn g sm" data-close-dlg>Cerrar</button></div>`;
    safeShowModal($('dlg'));
  };
}

let PENDING_EDIT_BLOG_ID = null;

/* ==========================================================================
   CARGA BAJO DEMANDA DEL PANEL DE ADMINISTRACIÓN (assets/js/admin.js)
   No se descarga ni ejecuta en la carga inicial para visitantes públicos.
   ========================================================================== */
const ADMIN_BRIDGE = {
  state: {
    get AUTH_INITIALIZED() { return AUTH_INITIALIZED; }, set AUTH_INITIALIZED(v) { AUTH_INITIALIZED = v; },
    get BLOG() { return BLOG; }, set BLOG(v) { BLOG = v; },
    get CLOUD_ADMINS() { return CLOUD_ADMINS; }, set CLOUD_ADMINS(v) { CLOUD_ADMINS = v; },
    get CMP() { return CMP; }, set CMP(v) { CMP = v; },
    get CURRENT_USER() { return CURRENT_USER; }, set CURRENT_USER(v) { CURRENT_USER = v; },
    get FAVS() { return FAVS; }, set FAVS(v) { FAVS = v; },
    get FB_DB_ONLINE() { return FB_DB_ONLINE; }, set FB_DB_ONLINE(v) { FB_DB_ONLINE = v; },
    get LAST_APPS_SCRIPT_CHECK() { return LAST_APPS_SCRIPT_CHECK; }, set LAST_APPS_SCRIPT_CHECK(v) { LAST_APPS_SCRIPT_CHECK = v; },
    get LOCAL_WRITE_EPOCH() { return LOCAL_WRITE_EPOCH; }, set LOCAL_WRITE_EPOCH(v) { LOCAL_WRITE_EPOCH = v; },
    get PENDING_EDIT_BLOG_ID() { return PENDING_EDIT_BLOG_ID; }, set PENDING_EDIT_BLOG_ID(v) { PENDING_EDIT_BLOG_ID = v; },
    get PROMOS() { return PROMOS; }, set PROMOS(v) { PROMOS = v; },
    get SEL() { return SEL; }, set SEL(v) { SEL = v; },
    get SITE_CONTENT() { return SITE_CONTENT; }, set SITE_CONTENT(v) { SITE_CONTENT = v; },
    get SOLS() { return SOLS; }, set SOLS(v) { SOLS = v; },
    get SUBS() { return SUBS; }, set SUBS(v) { SUBS = v; },
    get V() { return V; }, set V(v) { V = v; },
    get VISITS_LOADED() { return VISITS_LOADED; }, set VISITS_LOADED(v) { VISITS_LOADED = v; },
    get VISITS_LOADED_AT() { return VISITS_LOADED_AT; }, set VISITS_LOADED_AT(v) { VISITS_LOADED_AT = v; },
    get VISITS_LOAD_ERROR() { return VISITS_LOAD_ERROR; }, set VISITS_LOAD_ERROR(v) { VISITS_LOAD_ERROR = v; },
    get VISIT_INVITES() { return VISIT_INVITES; }, set VISIT_INVITES(v) { VISIT_INVITES = v; },
    get VISIT_SLOTS() { return VISIT_SLOTS; }, set VISIT_SLOTS(v) { VISIT_SLOTS = v; },
    get activeAlzadoPromo() { return activeAlzadoPromo; }, set activeAlzadoPromo(v) { activeAlzadoPromo = v; },
    get activeCatalogPromo() { return activeCatalogPromo; }, set activeCatalogPromo(v) { activeCatalogPromo = v; },
    get activePortal() { return activePortal; }, set activePortal(v) { activePortal = v; },
    get adminInvPromo() { return adminInvPromo; }, set adminInvPromo(v) { adminInvPromo = v; },
    get adminInvVis() { return adminInvVis; }, set adminInvVis(v) { adminInvVis = v; },
    get adminTab() { return adminTab; }, set adminTab(v) { adminTab = v; },
    get alzadoShowInactive() { return alzadoShowInactive; }, set alzadoShowInactive(v) { alzadoShowInactive = v; },
    get previewRef() { return previewRef; }, set previewRef(v) { previewRef = v; },
    get sheetFlushTimer() { return sheetFlushTimer; }, set sheetFlushTimer(v) { sheetFlushTimer = v; }
  },
  $, DEFAULT_SITE_CONTENT, DEMO_PHOTOS, FIRESTORE_PROMO_IDS, ICO, SHEET_PENDING_QUEUE, bookVisitSlot, buildPlanSvg, cancelVisitBooking, ceeShort, certPdfHref, checkAppsScriptVersion, closeSolVisitInvites, closeVisitInvite, cloudAddAdmin, cloudDeleteBlog, cloudDeletePromo, cloudDeleteSubscriber, cloudDeleteUnit, cloudKeepClientHistory, cloudRemoveAdmin, cloudSaveBlog, cloudSaveConfig, cloudSavePromo, cloudSaveSiteContent, cloudSaveSol, cloudSaveSubscriber, cloudSaveUnit, cloudSeedAll, commitFirestoreOpsBatched, copyTextToClipboard, downloadQrPng, downloadQrSvg, enqueueSheetOp, ensureVisitInvite, eur, fbAuth, fbDb, floorShortLabel, fmtPct, formatWaPhone, getActiveSols, getAllPromoUnits, getArchivedSols, getAutoEmailEnabled, getCfg, getClientInviteFor, getNextUnitRef, getPendingSheetSols, getPromoById, getPromoCover, getPromoPhotos, getPromoStatusMeta, getPublicPromos, getSlotById, getSolPromoLabel, getSolSheetNames, getUnitCustomPhotos, hasLiveSyncForVisits, isPromoPublic, isUnitBookable, isUnitOpenSt, isValidDocKey, isVerifiedAdmin, loadAppsScriptTemplate, loadVisitsForAdmin, makeQrSvg, mergeSiteContent, normalizePromo, notify, planPdfHref, postToAppsScript, queueSheetUpsert, reconcileVisitStatuses, refreshAllPropertyViews, renderScriptVersionBanner, reportCloudWriteError, safeShowModal, saveFavs, savePromos, saveSiteContent, saveV, sendStatusChangeEmail, setAutoEmailEnabled, setFeaturedPromo, solToSheetRow, solvencyPct, sortPromos, stLabel, stripUndefinedDeep, syncFavUi, syncToGoogleSheets, trackBgOp, unitCertInfo, unitDistLabel, unitOrigin, unitPlaceLabel, unitRoomsShort, updateMailQuotaBadge, updateSheetSyncBadge, visitDocData, visitGroupInfo, visitGroupsForAdmin, visitsLoadErrorHtml
};

let _adminMod = null;
let _adminModPromise = null;
let _pendingAdminSubTab = null;

async function loadAdminModule() {
  if (_adminMod) return _adminMod;
  if (!_adminModPromise) {
    _adminModPromise = import('./admin.js').then(mod => {
      mod.initAdminBridge(ADMIN_BRIDGE);
      _adminMod = mod;
      return mod;
    }).catch(err => {
      _adminModPromise = null;
      console.error('Error cargando módulo de administración:', err);
      notify('No se pudo cargar el panel de administración. Recarga la página e inténtalo de nuevo.');
      throw err;
    });
  }
  return _adminModPromise;
}

function renderAdmin(subTab) {
  if (!isVerifiedAdmin()) {
    if (!AUTH_INITIALIZED) {
      const sec = $('v-admin');
      if (sec) {
        sec.innerHTML = `<div class="panel" style="max-width:480px;margin:32px auto;text-align:center;padding:28px 20px">
          <h3 style="margin-bottom:6px">Verificando sesión…</h3>
          <p class="m">Restaurando tu sesión de administrador de forma segura.</p>
        </div>`;
      }
      return;
    }
    notify('Inicia sesión con una cuenta de administrador para acceder');
    location.hash = 'mi-solicitud';
    return;
  }
  if (_adminMod) return _adminMod.renderAdmin(subTab);
  _pendingAdminSubTab = subTab;
  const sec = $('v-admin');
  if (sec && !sec.querySelector('#admTabs')) {
    sec.innerHTML = `<div class="panel" style="max-width:480px;margin:32px auto;text-align:center;padding:28px 20px">
      <h3 style="margin-bottom:6px">Cargando panel de administración…</h3>
      <p class="m">Preparando herramientas de gestión de forma segura.</p>
    </div>`;
  }
  return loadAdminModule().then(mod => {
    if ($('v-admin')?.classList.contains('on')) {
      mod.renderAdmin(_pendingAdminSubTab);
    }
  }).catch(() => {});
}

function openPromoEditorModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openPromoEditorModal(...args);
  return loadAdminModule().then(mod => mod.openPromoEditorModal(...args)).catch(() => {});
}

function openBulkUnitsModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openBulkUnitsModal(...args);
  return loadAdminModule().then(mod => mod.openBulkUnitsModal(...args)).catch(() => {});
}

function openUnitEditorModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openUnitEditorModal(...args);
  return loadAdminModule().then(mod => mod.openUnitEditorModal(...args)).catch(() => {});
}

function admTabLabelHtml(idOrKey, count = null) {
  return _adminMod ? _adminMod.admTabLabelHtml(idOrKey, count) : '';
}
/* ==========================================================================
   ENRUTADOR SPA (ALLOWED_ROUTES y ROUTE_TITLES importados desde src/config.js)
   ========================================================================== */
let LAST_ROUTE_NAME = '';
let LAST_ROUTE_KEY = '';

function route(opts = {}) {
  const silent = Boolean(opts && typeof opts === 'object' && opts.silent);
  const raw = location.hash.slice(1) || 'inicio';
  const [rawName, rawParam] = raw.split('/');
  const routeName = ALLOWED_ROUTES.has(rawName) ? rawName : 'inicio';
  const isClientRoute = routeName === 'area-clientes' || routeName === 'mi-solicitud';
  const param = safeDecodeParam(rawParam || '');
  const routeKey = `${isClientRoute ? 'area-clientes' : routeName}/${param}`;

  if (routeName !== 'ficha') {
    document.title = (isClientRoute && param === 'historial')
      ? 'Área de clientes · Historial | Deltacor Properties'
      : (isClientRoute && param === 'visitas')
        ? 'Área de clientes · Mis visitas | Deltacor Properties'
        : (ROUTE_TITLES[routeName] || ROUTE_TITLES.inicio);
  }

  const targetEl = $(isClientRoute ? 'v-mi-solicitud' : ('v-' + routeName)) || $('v-inicio');
  const sameView = Boolean(targetEl && targetEl.classList.contains('on'));
  const sameRouteKey = LAST_ROUTE_KEY === routeKey;
  const isInitialBoot = !LAST_ROUTE_NAME;

  document.querySelectorAll('.view').forEach(v => {
    if (v !== targetEl) v.classList.remove('on', 'no-anim');
  });
  if (targetEl && !sameView) {
    targetEl.classList.toggle('no-anim', Boolean(silent || isInitialBoot));
    targetEl.classList.add('on');
  }

  const navActiveRoute = isClientRoute ? 'area-clientes' : routeName;
  document.querySelectorAll('.links a').forEach(a => a.classList.toggle('on', a.dataset.r === navActiveRoute));
  const mobTabActive = routeName === 'ficha' ? 'viviendas' : routeName;
  document.querySelectorAll('#mobTabbar .mob-tab').forEach(a => a.classList.toggle('on', a.dataset.r === mobTabActive));

  if (!silent) {
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    closeClientMenu();
  }

  // Evita duplicación de #fm y libera DOM pesado de vistas inactivas
  if (routeName !== 'ficha' && $('v-ficha')) $('v-ficha').innerHTML = '';
  if (routeName !== 'contacto' && $('mainFormContainer')) $('mainFormContainer').innerHTML = '';
  if (routeName !== 'admin' && $('v-admin')) $('v-admin').innerHTML = '';
  if (routeName !== 'viviendas' && $('gr')) $('gr').innerHTML = '';
  if (routeName !== 'alzado' && $('alzadoApp')) $('alzadoApp').innerHTML = '';
  if (!isClientRoute && $('v-mi-solicitud')) $('v-mi-solicitud').innerHTML = '';
  if (routeName !== 'promociones') {
    if ($('promosPageGrid')) $('promosPageGrid').innerHTML = '';
    if ($('promosAlertBox')) { $('promosAlertBox').innerHTML = ''; delete $('promosAlertBox').dataset.mounted; }
  }

  if (!silent && !isInitialBoot && (!sameRouteKey || !sameView)) {
    if ($('dlg')?.open) $('dlg').close();
    scrollTo({ top: 0 });
  }

  if (routeName === 'ficha') {
    renderFicha(param);
  } else if (routeName === 'promociones') {
    renderPromocionesPage();
  } else if (routeName === 'admin') {
    renderAdmin(param || 'promociones');
  } else if (routeName === 'contacto') {
    const host = $('mainFormContainer');
    if (host && (!silent || !host.querySelector('#fm'))) {
      host.innerHTML = renderUniqueForm();
      bindUniqueForm(host);
    }
  } else if (routeName === 'viviendas') {
    renderCatalog();
  } else if (routeName === 'alzado') {
    renderAlzadoPage();
  } else if (routeName === 'condiciones') {
    if (window.updateCondicionesSim) window.updateCondicionesSim();
  } else if (isClientRoute) {
    renderMiSolicitud(param);
  } else if (routeName === 'inicio' || !targetEl) {
    refreshInicio();
  }
  LAST_ROUTE_NAME = routeName;
  LAST_ROUTE_KEY = routeKey;
  syncFavUi();
  if (window.syncCmpUi) syncCmpUi();
  renderCompareBar();
}

document.addEventListener('click', e => {
  const descBtn = e.target.closest('[data-desc-toggle]');
  if (descBtn) {
    const box = document.getElementById(descBtn.dataset.descToggle);
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    descBtn.setAttribute('aria-expanded', String(open));
    descBtn.querySelector('.desc-toggle-txt b').textContent = open ? 'Ocultar descripción' : 'Ver descripción completa';
    const hintEl = descBtn.querySelector('.desc-toggle-txt small');
    if (hintEl) hintEl.hidden = open;
    if (!open) descBtn.closest('.desc-block')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const applyBtn = e.target.closest('[data-quick-apply]');
  if (applyBtn) {
    const ref = applyBtn.dataset.quickApply;
    const { capped } = addUnitsToSelection(ref);
    if (capped) notify(`Ya tienes el máximo de ${MAX_SEL_UNITS} viviendas en tu candidatura`);
    location.hash = 'contacto';
    return;
  }
  const favBtn = e.target.closest('[data-fav]');
  if (favBtn) {
    e.preventDefault();
    toggleFav(favBtn.dataset.fav);
    return;
  }
  const wlBtn = e.target.closest('[data-waitlist]');
  if (wlBtn) {
    e.preventDefault();
    const ref = wlBtn.dataset.waitlist;
    const unit = V.find(v => v.ref === ref);
    if (unit) openWaitlistModal(unit);
    return;
  }
  const planZoomEl = e.target.closest('[data-open-plan-zoom]');
  if (planZoomEl) {
    if (e.target.closest('a, iframe')) return;
    e.preventDefault();
    const ref = planZoomEl.dataset.openPlanZoom;
    const unit = V.find(v => v.ref === ref);
    if (unit) openPlanViewerModal(unit, { initialMode: planZoomEl.dataset.planMode || '' });
    return;
  }
  const cmpBtn = e.target.closest('[data-cmp]');
  if (cmpBtn) {
    const ref = cmpBtn.dataset.cmp;
    if (CMP.includes(ref)) {
      CMP = CMP.filter(r => r !== ref);
    } else {
      if (CMP.length >= 3) { notify('Puedes comparar un máximo de 3 viviendas a la vez'); return; }
      CMP.push(ref);
    }
    if (window.syncCmpUi) syncCmpUi();
    else cmpBtn.classList.toggle('on', CMP.includes(ref));
    renderCompareBar();
  }
});

$('bur').onclick = e => {
  e.stopPropagation();
  window.__closeFloatingChat?.();
  closeClientMenu();
  $('userMenu')?.classList.remove('open');
  $('userBtn')?.setAttribute('aria-expanded', 'false');
  const open = $('nl').classList.toggle('open');
  $('bur').setAttribute('aria-expanded', String(open));
};
addEventListener('hashchange', () => route());

/* ==========================================================================
   ASISTENTE FLOTANTE: CHATBOT CALCULADORA + CONSULTAS RÁPIDAS (WEB3FORMS)
   ========================================================================== */
const CHAT_STORAGE_KEY = 'inv-chat-history-v1';
const CHAT_USER_KEY = 'inv-chat-user-v1';
const CALC_STORAGE_KEY = 'inv-calc-history-v1';
const CHAT_QUICK_PROMPTS = [
  '¿Cuáles son los requisitos de solvencia y documentación para alquilar?',
  '¿Las viviendas incluyen plaza de garaje y terraza?',
  '¿Cuándo son las próximas visitas y la fecha prevista de entrega?',
  '¿Qué pisos de 2 o 3 habitaciones siguen disponibles ahora mismo?'
];
const CALC_QUICK_ACTIONS = [
  { label: 'Cobro 2.400 € en 14 pagas, ¿qué piso encaja?', query: 'Cobro 2.400 € en 14 pagas' },
  { label: 'Gastos de entrada y fianza para 1.100 €/mes', query: 'Entrada para 1.100 €' },
  { label: 'Dividir 1.250 €/mes entre 2 + 140 € gastos', query: 'Dividir 1.250 € entre 2 con 140 € de gastos' },
  { label: 'Comparar pisos libres de 2, 3 y 4 hab.', query: 'Comparar pisos disponibles por habitaciones' }
];

function stripEsThousands(str) {
  let prev;
  let out = String(str || '');
  do {
    prev = out;
    out = out.replace(/(\d)\.(\d{3})(?=\D|$)/g, '$1$2');
  } while (out !== prev);
  return out;
}

/* Evaluador aritmético seguro (sin eval / Function) con límite de profundidad */
function safeEvalMath(raw) {
  const src = String(raw || '');
  if (src.length > 140) return null;
  let cleaned = stripEsThousands(
    src
      .replace(/€/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
  )
    .replace(/,/g, '.')
    .trim();

  // Soporta "15% de 1200" -> "(15/100)*1200"
  const pctOf = cleaned.match(/^(\d+(?:\.\d+)?)\s*%\s*de\s*(\d+(?:\.\d+)?)$/i);
  if (pctOf) {
    cleaned = `(${pctOf[1]}/100)*${pctOf[2]}`;
  } else {
    // Soporta "1100 + 10%" o "1100 - 15%"
    cleaned = cleaned.replace(/(\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)%/g, '($1 $2 ($1 * $3 / 100))');
  }

  if (!cleaned || cleaned.length > 200 || !/^[0-9+\-*/().\s]+$/.test(cleaned)) return null;
  if (!/[+\-*/]/.test(cleaned)) return null;

  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
  if (!tokens || tokens.length > 80 || tokens.join('') !== cleaned.replace(/\s+/g, '')) return null;

  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr() {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }
  function parseTerm() {
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('div0');
        val /= rhs;
      } else {
        val *= rhs;
      }
    }
    return val;
  }
  function parseFactor() {
    if (++depth > 16) throw new Error('depth');
    try {
      if (peek() === '+') { consume(); return parseFactor(); }
      if (peek() === '-') { consume(); return -parseFactor(); }
      if (peek() === '(') {
        consume();
        const val = parseExpr();
        if (consume() !== ')') throw new Error('paren');
        return val;
      }
      const tok = consume();
      const num = Number(tok);
      if (!Number.isFinite(num)) throw new Error('nan');
      return num;
    } finally {
      depth--;
    }
  }

  try {
    const result = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

function extractCalcAmounts(text) {
  const normalized = stripEsThousands(
    String(text || '')
      .replace(/\bref[-\s]?\d{1,3}\b/gi, ' ')
      .replace(/\b(?:12|14)\s*pagas?\b/gi, ' ')
      .replace(/\b[1-9]\s*(?:hab(?:itaciones)?|dorm(?:itorios)?|cuartos?)\b/gi, ' ')
      .replace(/\b(?:entre|para)\s*\d+\s*(?:personas?|inquilinos?|titulares?|compa[nñ]eros?)?\b/gi, ' ')
      .replace(/\b\d+\s*(?:personas?|inquilinos?|titulares?|meses)\b/gi, ' ')
  ).replace(/(\d),(\d{1,2})(?=\D|$)/g, '$1.$2');
  const matches = normalized.match(/\d+(?:\.\d+)?/g) || [];
  return matches.map(Number).filter(n => Number.isFinite(n) && n > 0);
}

function fmtCalcNum(n) {
  const rounded = Math.round(n * 100) / 100;
  return fmtNum(rounded, { maximumFractionDigits: 2 });
}

function initFloatingChat() {
  const fab = $('chatFab');
  const panel = $('chatPanel');
  const backdrop = $('chatBackdrop');
  const closeBtn = $('chatClose');
  const clearBtn = $('chatClear');
  const titleEl = $('chatTitle');
  const subEl = $('chatSubtitle');
  const tabCalc = $('chatTabCalc');
  const tabMail = $('chatTabMail');
  const paneCalc = $('chatPaneCalc');
  const paneMail = $('chatPaneMail');
  const calcBody = $('calcBody');
  const calcForm = $('calcForm');
  const calcInput = $('calcInput');
  const calcSimBox = $('calcSimBox');
  const calcSimToggle = $('calcSimToggle');
  const calcSimForm = $('calcSimForm');
  const simIncome = $('simIncome');
  const simPagas = $('simPagas');
  const simPeople = $('simPeople');
  const simHabs = $('simHabs');
  const body = $('chatBody');
  const form = $('chatForm');
  const nameIn = $('chatName');
  const emailIn = $('chatEmail');
  const phoneIn = $('chatPhone');
  const msgIn = $('chatMsg');
  const sendBtn = $('chatSend');
  const errBox = $('chatErr');
  const idSummary = $('chatIdSummary');
  const idSummaryText = $('chatIdSummaryText');
  const editIdBtn = $('chatEditId');
  const idFields = $('chatIdFields');
  const ctxBar = $('chatCtx');
  const ctxText = $('chatCtxText');
  const ctxUnlink = $('chatCtxUnlink');
  const chatLogo = $('chatLogo');
  if (!fab || !panel || !form || !calcForm) return;

  if (chatLogo) chatLogo.innerHTML = LOGO();

  let isOpen = false;
  let activeTab = 'calc';
  let isSending = false;
  let linkedRef = '';
  let unlinkedManually = false;
  let editingIdentity = true;
  let lastCalcIncome = 0;

  const ALLOWED_CHAT_ROLES = new Set(['user', 'ok', 'err', 'bot']);
  const loadHistory = () => {
    const parsed = safeGetJson(sessionStorage, CHAT_STORAGE_KEY, []);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && typeof item.text === 'string' && ALLOWED_CHAT_ROLES.has(item.role))
      .slice(-20)
      .map(item => ({ role: item.role, text: item.text.slice(0, 1500), time: typeof item.time === 'string' ? item.time.slice(0, 16) : '' }));
  };
  let history = loadHistory();

  const loadCalcHistory = () => {
    const parsed = safeGetJson(sessionStorage, CALC_STORAGE_KEY, []);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && (item.role === 'user' || item.role === 'calc')).slice(-24);
  };
  let calcHistory = loadCalcHistory();

  const saveHistory = () => safeSetItem(sessionStorage, CHAT_STORAGE_KEY, JSON.stringify(history.slice(-20)));
  const saveCalcHistory = () => safeSetItem(sessionStorage, CALC_STORAGE_KEY, JSON.stringify(calcHistory.slice(-24)));
  const loadSavedContact = () => safeGetJson(sessionStorage, CHAT_USER_KEY, {});

  const prefillIdentity = () => {
    const saved = loadSavedContact();
    if (!nameIn.value.trim()) nameIn.value = saved.name || (CURRENT_USER?.name || '');
    if (!emailIn.value.trim()) emailIn.value = saved.email || (CURRENT_USER?.email || '');
    if (!phoneIn.value.trim() && saved.phone) phoneIn.value = saved.phone;
    if (history.some(m => m.role === 'user') && nameIn.value.trim() && emailIn.value.trim()) {
      editingIdentity = false;
    }
    syncIdentityView();
  };

  const syncIdentityView = () => {
    const hasContact = Boolean(nameIn.value.trim() && emailIn.value.trim());
    const compact = !editingIdentity && hasContact;
    idSummary.hidden = !compact;
    idFields.hidden = compact;
    if (compact) {
      idSummaryText.textContent = `${nameIn.value.trim()} · ${emailIn.value.trim()}`;
    }
  };

  const formatNow = () => {
    const d = new Date();
    return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };

  const syncFloatingOffsets = () => {
    const cmpBar = $('compareBar');
    const waFab = $('waFab');
    const igFab = $('igFab');
    const cmpActive = Boolean(cmpBar && !cmpBar.hidden);
    fab.classList.toggle('has-cmp', cmpActive);
    waFab?.classList.toggle('has-cmp', cmpActive);
    igFab?.classList.toggle('has-cmp', cmpActive);
    panel.classList.toggle('has-cmp', cmpActive);
    syncCookieOffset();
  };

  const syncClearButton = () => {
    clearBtn.hidden = activeTab === 'calc' ? calcHistory.length === 0 : history.length === 0;
  };

  const setActiveTab = tab => {
    activeTab = tab === 'mail' ? 'mail' : 'calc';
    const isCalc = activeTab === 'calc';
    tabCalc.classList.toggle('on', isCalc);
    tabMail.classList.toggle('on', !isCalc);
    tabCalc.setAttribute('aria-selected', String(isCalc));
    tabMail.setAttribute('aria-selected', String(!isCalc));
    paneCalc.hidden = !isCalc;
    paneMail.hidden = isCalc;
    titleEl.textContent = isCalc ? 'Calculadora · Deltacor' : 'Consultas · Deltacor';
    subEl.textContent = isCalc
      ? 'Solvencia (renta ≤ 40 %), pagas, fianza y cuotas al instante'
      : 'Respuesta directa por correo · Alquiler directo';
    syncClearButton();
    if (isOpen) {
      setTimeout(() => {
        if (isCalc) {
          calcBody.scrollTop = calcHistory.length ? calcBody.scrollHeight : 0;
          if (window.innerWidth > 768) calcInput.focus();
        } else {
          body.scrollTop = history.length ? body.scrollHeight : 0;
          if (window.innerWidth > 768) {
            if (!editingIdentity) msgIn.focus();
            else if (!nameIn.value.trim()) nameIn.focus();
            else if (!emailIn.value.trim()) emailIn.focus();
            else msgIn.focus();
          }
        }
      }, 40);
    }
  };

  const syncRouteContext = () => {
    const raw = location.hash.slice(1) || 'inicio';
    const [routeName, rawParam] = raw.split('/');
    const param = safeDecodeParam(rawParam || '').trim().toUpperCase();
    if (routeName === 'ficha' && param) {
      const unit = V.find(v => String(v.ref || '').toUpperCase() === param);
      if (unit && (isUnitPublic(unit) || isVerifiedAdmin()) && (!unlinkedManually || linkedRef !== unit.ref)) {
        if (linkedRef !== unit.ref) unlinkedManually = false;
        linkedRef = unit.ref;
        ctxText.textContent = '';
        const prefix = document.createTextNode('Vivienda activa: ');
        const strong = document.createElement('b');
        strong.textContent = `${unit.ref} · ${unitRoomsShort(unit)} (${eur(unit.r)}/mes)`;
        ctxText.append(prefix, strong);
        ctxBar.hidden = false;
        return;
      }
    }
    if (routeName !== 'ficha') {
      linkedRef = '';
      unlinkedManually = false;
      ctxBar.hidden = true;
    }
  };

  const setError = msg => {
    if (!msg) {
      errBox.textContent = '';
      errBox.hidden = true;
    } else {
      errBox.textContent = msg;
      errBox.hidden = false;
    }
  };

  const handoffToMail = summaryText => {
    msgIn.value = summaryText;
    setError('');
    setActiveTab('mail');
  };

  /* Simulación completa por ingresos (soporta 12 pagas, 14 pagas, anual, personas y filtro habitaciones) */
  function buildIncomeSimulation({ rawAmount, pagasMode = '12', people = 1, habFilter = 0, labelOverride = '' }) {
    const availAll = V.filter(isUnitBookable).sort((a, b) => a.r - b.r);
    const availUnits = habFilter ? availAll.filter(v => v.h === habFilter) : availAll;

    let monthlyIncome = rawAmount;
    let sourceLabel = labelOverride || 'Ingresos netos mensuales (12 pagas)';
    if (pagasMode === '14') {
      monthlyIncome = (rawAmount * 14) / 12;
      sourceLabel = `${eur(Math.round(rawAmount))}/mes en 14 pagas (prorrateado)`;
    } else if (pagasMode === 'anual') {
      monthlyIncome = rawAmount / 12;
      sourceLabel = `${eur(Math.round(rawAmount))}/año (÷ 12 meses)`;
    }

    const monthlyRounded = Math.round(monthlyIncome);
    lastCalcIncome = monthlyRounded;

    const maxDirect = maxRentForIncome(monthlyRounded);
    const matching = availUnits.filter(v => meetsSolvency(monthlyRounded, v.r));
    const refRent = matching.length ? matching[matching.length - 1].r : maxDirect;

    const rows = [
      { label: sourceLabel, value: `${eur(monthlyRounded)}/mes` },
      { label: `Renta máxima (${SOLVENCY_MAX_RENT_PCT}% de tus ingresos)`, value: `${eur(maxDirect)}/mes`, em: true },
      { label: 'Entrada estimada (1.er mes + fianza + garantía)', value: eur(refRent * 3) },
      { label: 'Margen libre mensual tras renta máx.', value: `${eur(monthlyRounded - maxDirect)}/mes` }
    ];

    if (people > 1) {
      rows.push({
        label: `Cuota orientativa por persona (${people} pers.)`,
        value: `${fmtCalcNum(refRent / people)} €/mes · entrada ${fmtCalcNum((refRent * 3) / people)} €`
      });
    }

    rows.push({
      label: habFilter ? `Disponibles de ${habFilter} hab. compatibles` : 'Viviendas disponibles compatibles',
      value: `${matching.length}`
    });

    let status;
    if (matching.length > 0) {
      status = {
        cls: 'ok',
        text: `Cumples la solvencia en ${matching.length} ${matching.length === 1 ? 'vivienda disponible' : 'viviendas disponibles'}${habFilter ? ` de ${habFilter} hab.` : ''} (desde ${eur(matching[0].r)}/mes): la renta no supera el ${SOLVENCY_MAX_RENT_PCT}% de tus ingresos.`
      };
    } else {
      const cheapest = availUnits[0] || availAll[0];
      status = {
        cls: cheapest ? 'warn' : 'bad',
        text: cheapest
          ? `Tu renta máxima es ${eur(maxDirect)}/mes. La vivienda libre más económica${habFilter && availUnits.length ? ` de ${habFilter} hab.` : ''} es ${cheapest.ref} (${eur(cheapest.r)}/mes) y requiere ingresos de al menos ${eur(minIncomeForRent(cheapest.r))}/mes: puedes sumarlos con un cotitular o aportar aval.`
          : 'Actualmente no hay viviendas libres en ese rango.'
      };
    }

    const bestUnits = matching.slice(0, 4).map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
    return {
      title: habFilter ? `Simulación de solvencia · ${habFilter} habitaciones` : 'Simulación de solvencia y cuotas',
      rows,
      status,
      units: bestUnits,
      handoff: `Hola, con unos ingresos equivalentes a ${eur(monthlyRounded)}/mes (renta máxima del ${SOLVENCY_MAX_RENT_PCT}%: ${eur(maxDirect)}/mes${people > 1 ? `, para ${people} personas` : ''}${habFilter ? `, buscando ${habFilter} habitaciones` : ''}) me gustaría consultar las viviendas disponibles que mejor encajan.`
    };
  }

  /* Motor instantáneo de cálculos inmobiliarios y aritméticos (100% local, sin dependencias externas) */
  function evaluateCalcQuery(rawQuery) {
    const q = String(rawQuery || '').trim();
    const low = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const activeUnit = linkedRef ? V.find(v => v.ref === linkedRef) : null;
    const availUnits = V.filter(isUnitBookable).sort((a, b) => a.r - b.r);

    // 1. Expresión aritmética pura o porcentaje (ej: "1200 * 12", "(1800 + 1600) / 3", "15% de 1200")
    const mathVal = safeEvalMath(q);
    if (mathVal !== null) {
      const rows = [
        { label: 'Operación', value: q },
        { label: 'Resultado', value: fmtCalcNum(mathVal), em: true }
      ];
      if (mathVal >= 1500 && mathVal <= 25000) {
        rows.push({ label: `Si son ingresos/mes → renta máx. (${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(maxRentForIncome(mathVal))}/mes` });
      } else if (mathVal >= 600 && mathVal < 1500) {
        rows.push({ label: 'Coste anual (× 12 meses)', value: eur(Math.round(mathVal * 12)) });
        rows.push({ label: 'Entrada a la firma (× 3 meses)', value: eur(Math.round(mathVal * 3)) });
        rows.push({ label: `Si es la renta → ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(mathVal))}/mes` });
      }
      return {
        title: 'Resultado del cálculo',
        rows,
        handoff: `Hola, he realizado el cálculo (${q} = ${fmtCalcNum(mathVal)}) y me gustaría consultar opciones disponibles en Deltacor Properties.`
      };
    }

    // 2. Referencia concreta (REF-XX o referencias personalizadas de cualquier promoción) y habitaciones
    const visibleUnits = V.filter(v => isUnitPublic(v) || isVerifiedAdmin());
    const qUpper = q.toUpperCase();
    let foundUnit = null;
    let qForAmounts = q;
    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byRefLen = [...visibleUnits].sort((a, b) => String(b.ref || '').length - String(a.ref || '').length);
    for (const u of byRefLen) {
      const refKey = String(u.ref || '').trim().toUpperCase();
      if (!refKey) continue;
      const re = new RegExp(`(^|[^A-Z0-9])${escRe(refKey)}($|[^A-Z0-9])`, 'i');
      if (re.test(qUpper)) {
        foundUnit = u;
        qForAmounts = q.replace(new RegExp(escRe(refKey), 'ig'), ' ');
        break;
      }
    }
    if (!foundUnit) {
      const refMatch = q.match(/\bREF[-\s]?(\d{1,3})\b/i);
      if (refMatch) {
        const refRawNum = String(Number(refMatch[1]));
        const refPadded = `REF-${refRawNum.padStart(2, '0')}`;
        const refExact = `REF-${refRawNum}`;
        foundUnit = visibleUnits.find(v => v.ref === refPadded || v.ref === refExact) || null;
      }
    }
    const habMatch = low.match(/\b([1-9])\s*(?:hab(?:itaciones)?|dorm(?:itorios)?|cuartos?)\b/);
    const targetH = habMatch ? Number(habMatch[1]) : 0;
    const has14Pagas = /\b14\s*pagas?\b/.test(low);
    const isAnnual = /\b(anual|anuales|al ano|al año|por ano|por año)\b/.test(low);

    // 3. Reparto entre varias personas (con soporte de gastos/suministros opcionales)
    const splitMatch = low.match(/(?:entre|para|dividir\s+entre|compartir\s+entre)\s*(\d+)\b/);
    if (splitMatch || /\b(dividir|compartir|por persona|compañer|companer)\b/.test(low)) {
      const people = Math.min(8, Math.max(2, Number(splitMatch ? splitMatch[1] : 2)));
      const nums = extractCalcAmounts(qForAmounts);
      const rentNums = nums.filter(n => n >= 400);
      const extraNums = nums.filter(n => n >= 20 && n < 400);
      const targetUnit = foundUnit || activeUnit || availUnits[0];
      const rent = rentNums[0] || (targetUnit ? targetUnit.r : 1150);
      const extras = /\b(gasto|suministr|luz|agua|internet|wifi|factura)\b/.test(low) ? (extraNums[0] || 0) : 0;
      const totalMonthly = rent + extras;
      const perPerson = totalMonthly / people;
      const totalEntry = rent * 3;
      const entryPerPerson = totalEntry / people;
      const rows = [
        { label: 'Alquiler mensual total', value: `${eur(rent)}/mes` },
        ...(extras ? [{ label: 'Suministros / gastos añadidos', value: `${eur(extras)}/mes` }] : []),
        { label: `Cuota mensual por persona (${people} pers.)`, value: `${fmtCalcNum(perPerson)} €/mes`, em: true },
        { label: 'Total a la firma (1.er mes + fianza + garantía)', value: eur(totalEntry) },
        { label: 'Entrada inicial por persona', value: `${fmtCalcNum(entryPerPerson)} €` },
        { label: `Ingresos conjuntos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(rent))}/mes · ${fmtCalcNum(minIncomeForRent(rent) / people)} € por persona` }
      ];
      return {
        title: `Reparto de ${eur(rent)}/mes entre ${people} personas`,
        rows,
        units: targetUnit && !rentNums[0] ? [{ ref: targetUnit.ref, h: targetUnit.h, m2: targetUnit.m2, r: targetUnit.r }] : [],
        handoff: `Hola, estamos valorando compartir un alquiler de ${eur(rent)}/mes entre ${people} personas (${fmtCalcNum(perPerson)} €/persona${extras ? ` incluyendo ${eur(extras)} de gastos` : ''}). ¿Qué viviendas disponibles nos recomendáis?`
      };
    }

    // 4. Comparación directa ingresos vs alquiler concreto (ej: "gano 3000 y el piso cuesta 1050")
    const allNums = extractCalcAmounts(qForAmounts);
    if (!foundUnit && allNums.length >= 2 && /\b(sobra|queda|esfuerzo|cuesta|piso de|alquiler de|renta de)\b/.test(low)) {
      const sorted = [...allNums].sort((a, b) => b - a);
      const incomeRaw = sorted[0];
      const rentVal = sorted[sorted.length - 1];
      if (incomeRaw >= 1200 && rentVal >= 500 && rentVal < incomeRaw) {
        const income = has14Pagas ? Math.round((incomeRaw * 14) / 12) : (isAnnual && incomeRaw > 12000 ? Math.round(incomeRaw / 12) : incomeRaw);
        const verdict = solvencyVerdict(rentVal, income);
        const leftover = income - rentVal;
        const req = minIncomeForRent(rentVal);
        return {
          title: `Esfuerzo financiero · ${eur(rentVal)}/mes`,
          rows: [
            { label: has14Pagas ? 'Ingresos mensuales prorrateados (14 pagas)' : 'Ingresos netos mensuales', value: `${eur(income)}/mes` },
            { label: 'Renta mensual del alquiler', value: `${eur(rentVal)}/mes` },
            { label: 'Porcentaje de esfuerzo', value: `${fmtPct(verdict.pct)} de tus ingresos (máx. ${SOLVENCY_MAX_RENT_PCT}%)`, em: true },
            { label: 'Te sobra al mes tras alquiler', value: `${eur(leftover)}/mes`, em: true },
            { label: 'Coste entrada a la firma (3 meses)', value: eur(rentVal * 3) },
            { label: `Ingresos mínimos para esta renta (≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(req)}/mes` }
          ],
          status: { cls: verdict.cls, text: verdict.text },
          handoff: `Hola, con unos ingresos de ${eur(income)}/mes estoy valorando un alquiler de ${eur(rentVal)}/mes (esfuerzo ${fmtPct(verdict.pct)}). ¿Qué viviendas disponibles encajan?`
        };
      }
    }

    // 5. Ficha o simulación de una referencia concreta (REF-XX o vivienda activa)
    if (foundUnit || (activeUnit && /\b(esta vivienda|este piso|ficha|encaj|solvencia|entrada|fianza|gano|cobro|sueldo|ingres)\b/.test(low))) {
      const unit = foundUnit || activeUnit;
      const nums = extractCalcAmounts(qForAmounts).filter(n => n >= 500);
      let income = nums.length ? nums.reduce((a, b) => a + b, 0) : lastCalcIncome;
      if (nums.length) {
        if (has14Pagas) income = Math.round((income * 14) / 12);
        else if (isAnnual && income > 10000) income = Math.round(income / 12);
        lastCalcIncome = income;
      }
      const entrada = unit.r * 3; // 1.er mes + fianza + garantía (no es la solvencia)
      const reqIncome = minIncomeForRent(unit.r);
      const pm2 = unit.m2 > 0 ? (unit.r / unit.m2).toFixed(1) : '0.0';
      const rows = [
        { label: isNaveUnit(unit) ? 'Nave' : 'Vivienda', value: [unitPlaceLabel(unit), unitRoomsShort(unit), `${unit.m2} m²`].filter(Boolean).join(' · ') },
        { label: unit.g ? 'Renta mensual (garaje incl.)' : 'Renta mensual', value: `${eur(unit.r)}/mes (${pm2} €/m²)`, em: true },
        { label: 'Firma (1.er mes + fianza + garantía)', value: eur(entrada) },
        { label: 'Coste anual (12 meses)', value: eur(unit.r * 12) },
        { label: `Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(reqIncome)}/mes` }
      ];
      let status = null;
      if (income > 0) {
        const verdict = solvencyVerdict(unit.r, income);
        rows.push({ label: `Esfuerzo con ${eur(income)}/mes`, value: `${fmtPct(verdict.pct)} · sobran ${eur(income - unit.r)}/mes`, em: true });
        status = { cls: verdict.cls, text: verdict.text };
      }
      return {
        title: `${unit.ref} · ${stLabel(unit.st)}`,
        rows,
        status,
        units: [{ ref: unit.ref, h: unit.h, m2: unit.m2, r: unit.r }],
        handoff: `Hola, he calculado las condiciones de ${unit.ref} (${eur(unit.r)}/mes, entrada ${eur(entrada)})${income ? ` con ingresos de ${eur(income)}/mes` : ''} y me gustaría recibir más información.`
      };
    }

    // 6. Gastos de entrada, fianza, garantía o coste anual
    if (/\b(entrada|fianza|garantia|firma|inicial|deposito|desembolso)\b/.test(low)) {
      const nums = extractCalcAmounts(qForAmounts).filter(n => n >= 400);
      const unitForEntry = !nums.length ? (activeUnit || availUnits[0]) : null;
      const rent = nums[0] || (unitForEntry ? unitForEntry.r : 1100);
      const total = rent * 3;
      const nearUnits = availUnits.filter(u => Math.abs(u.r - rent) <= 120).slice(0, 3).map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
      return {
        title: `Desglose de entrada para ${eur(rent)}/mes`,
        rows: [
          { label: '1.ª mensualidad', value: eur(rent) },
          { label: 'Fianza legal (1 mes · AVS Madrid)', value: eur(rent) },
          { label: 'Garantía adicional (1 mes)', value: eur(rent) },
          { label: 'Total estimado a la firma (3 meses)', value: eur(total), em: true },
          { label: 'Coste anual de renta (12 meses)', value: eur(rent * 12) },
          { label: `Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(rent))}/mes`, em: true }
        ],
        units: unitForEntry ? [{ ref: unitForEntry.ref, h: unitForEntry.h, m2: unitForEntry.m2, r: unitForEntry.r }] : nearUnits,
        handoff: `Hola, he calculado los gastos de entrada para una renta de ${eur(rent)}/mes (total estimado ${eur(total)}) y me gustaría confirmar condiciones.`
      };
    }

    // 7. Comparativa de viviendas disponibles por habitaciones (cuando no se indica salario)
    if ((targetH || /\b(habitacion|dormitorio|precio|barat|disponible|catalogo|compar)\b/.test(low)) && !allNums.some(n => n >= 600)) {
      const dynGroups = [...new Set(availUnits.map(v => Number(v.h)).filter(n => n > 0))].sort((a, b) => a - b);
      const groups = targetH ? [targetH] : (dynGroups.length ? dynGroups : [2, 3, 4]);
      const rows = [];
      groups.forEach(h => {
        const list = availUnits.filter(v => Number(v.h) === h);
        if (list.length) {
          const minR = list[0].r;
          const maxR = list[list.length - 1].r;
          const avgR = Math.round(list.reduce((s, u) => s + u.r, 0) / list.length);
          const range = minR === maxR ? `${eur(minR)}/mes` : `${eur(minR)} – ${eur(maxR)}/mes`;
          rows.push({
            label: `${h} hab. (${list.length} libres · media ${eur(avgR)})`,
            value: `${range} · ingresos desde ${eur(minIncomeForRent(minR))}`
          });
        } else {
          rows.push({ label: `${h} hab.`, value: 'Sin unidades libres ahora' });
        }
      });
      const sample = (targetH ? availUnits.filter(v => Number(v.h) === targetH) : availUnits)
        .slice(0, 4)
        .map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
      return {
        title: targetH ? `Disponibles de ${targetH} habitaciones` : 'Comparativa de viviendas disponibles',
        text: 'Precios en vivo de las viviendas activas de Deltacor Properties:',
        rows,
        units: sample,
        handoff: `Hola, he revisado los precios de viviendas ${targetH ? `de ${targetH} habitaciones` : 'disponibles'} en Deltacor Properties y me gustaría consultar disponibilidad.`
      };
    }

    // 8. Ingresos mensuales / 14 pagas / salario anual -> Simulación completa de solvencia (renta ≤ 40 %)
    if (allNums.length > 0) {
      const totalRaw = allNums.reduce((sum, n) => sum + n, 0);
      if (totalRaw < 400) {
        return {
          title: 'Indica tus ingresos o una renta',
          text: 'Usa el simulador superior o escribe tus ingresos netos (ej: "2.400 en 14 pagas", "3.200 €" o "1.800 + 1.500").'
        };
      }
      const pagasMode = has14Pagas ? '14' : (isAnnual || totalRaw >= 15000 ? 'anual' : '12');
      const labelOverride = allNums.length > 1 && pagasMode === '12'
        ? `Ingresos sumados (${allNums.map(eur).join(' + ')})`
        : '';
      return buildIncomeSimulation({
        rawAmount: totalRaw,
        pagasMode,
        people: allNums.length > 1 ? allNums.length : 1,
        habFilter: targetH,
        labelOverride
      });
    }

    // 9. Guía rápida de ejemplos
    return {
      title: '¿Qué puedes calcular aquí?',
      text: 'Usa el simulador rápido de arriba o escribe cualquier consulta:',
      rows: [
        { label: 'Ingresos 12 o 14 pagas', value: '"2.400 en 14 pagas" o "36.000 anual"' },
        { label: 'Varios titulares', value: '"1.800 + 1.500" o "3.300 € 3 hab"' },
        { label: 'Gastos de entrada', value: '"Entrada para 1.100 €"' },
        { label: 'Compartir piso', value: '"1.250 entre 2 con 140 gastos"' },
        { label: 'Vivienda concreta', value: '"REF-05 con 3.400 €"' },
        { label: 'Cuentas y porcentajes', value: '"(1800+1500)/3" o "15% de 1200"' }
      ]
    };
  }

  const renderCalcMessages = () => {
    calcBody.textContent = '';

    const welcome = document.createElement('div');
    welcome.className = 'chat-msg bot';
    welcome.textContent = 'Calcula al instante tu renta máxima (40 % de tus ingresos), prorrateo de 14 pagas, gastos de entrada, cuota por persona o cualquier operación para nuestras viviendas.';
    calcBody.appendChild(welcome);

    calcHistory.forEach(item => {
      if (item.role === 'user') {
        const el = document.createElement('div');
        el.className = 'chat-msg user';
        el.textContent = item.text;
        if (item.time) {
          const meta = document.createElement('span');
          meta.className = 'chat-msg-meta';
          meta.textContent = item.time;
          el.appendChild(meta);
        }
        calcBody.appendChild(el);
        return;
      }

      const card = document.createElement('div');
      card.className = 'chat-msg bot';
      const data = item.data || {};
      if (data.title) {
        const t = document.createElement('span');
        t.className = 'calc-title';
        t.textContent = data.title;
        card.appendChild(t);
      }
      if (data.text) {
        const p = document.createElement('div');
        p.textContent = data.text;
        card.appendChild(p);
      }
      if (Array.isArray(data.rows) && data.rows.length) {
        const rowsWrap = document.createElement('div');
        rowsWrap.className = 'calc-rows';
        data.rows.forEach(r => {
          const rowEl = document.createElement('div');
          rowEl.className = 'calc-row' + (r.em ? ' em' : '');
          const lbl = document.createElement('span');
          lbl.textContent = r.label;
          const val = document.createElement('b');
          val.textContent = r.value;
          rowEl.append(lbl, val);
          rowsWrap.appendChild(rowEl);
        });
        card.appendChild(rowsWrap);
      }
      if (data.status && data.status.text) {
        const st = document.createElement('div');
        const cls = ['ok', 'warn', 'bad'].includes(data.status.cls) ? data.status.cls : 'ok';
        st.className = `calc-status ${cls}`;
        st.textContent = data.status.text;
        card.appendChild(st);
      }
      if (Array.isArray(data.units) && data.units.length) {
        const links = document.createElement('div');
        links.className = 'calc-links';
        data.units.forEach(u => {
          if (!u || !u.ref) return;
          const a = document.createElement('a');
          a.className = 'calc-unit-link';
          a.href = `#ficha/${encodeURIComponent(u.ref)}`;
          a.onclick = () => { if (window.innerWidth <= 768) closeChat(); };
          const fullU = V.find(x => x.ref === u.ref) || u;
          const left = document.createElement('span');
          left.textContent = `${u.ref} · ${unitRoomsShort(fullU)} · ${u.m2} m²`;
          const right = document.createElement('small');
          right.textContent = `${eur(u.r)}/mes →`;
          a.append(left, right);
          links.appendChild(a);
        });
        card.appendChild(links);
      }
      if (data.handoff) {
        const acts = document.createElement('div');
        acts.className = 'calc-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-link-btn';
        btn.textContent = 'Consultar esto por correo →';
        btn.onclick = () => handoffToMail(data.handoff);
        acts.appendChild(btn);
        card.appendChild(acts);
      }
      if (item.time) {
        const meta = document.createElement('span');
        meta.className = 'chat-msg-meta';
        meta.textContent = item.time;
        card.appendChild(meta);
      }
      calcBody.appendChild(card);
    });

    if (!calcHistory.length) {
      const quickWrap = document.createElement('div');
      quickWrap.className = 'chat-quick';
      const lbl = document.createElement('span');
      lbl.className = 'chat-quick-lbl';
      lbl.textContent = 'Cálculos rápidos';
      const grid = document.createElement('div');
      grid.className = 'chat-quick-grid';

      CALC_QUICK_ACTIONS.forEach(act => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-quick-btn';
        const txt = document.createElement('span');
        txt.textContent = act.label;
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        btn.append(txt, arrow);
        btn.onclick = () => runCalcPrompt(act.query);
        grid.appendChild(btn);
      });

      quickWrap.append(lbl, grid);
      calcBody.appendChild(quickWrap);
    }

    syncClearButton();
    calcBody.scrollTop = calcHistory.length ? calcBody.scrollHeight : 0;
  };

  const pushCalcEntry = (userLabel, resultData) => {
    const now = formatNow();
    calcHistory.push({ role: 'user', text: userLabel, time: now });
    calcHistory.push({ role: 'calc', data: resultData, time: now });
    saveCalcHistory();
    renderCalcMessages();
  };

  const runCalcPrompt = text => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const result = evaluateCalcQuery(clean);
    pushCalcEntry(clean, result);
  };

  if (calcSimToggle && calcSimBox) {
    calcSimToggle.onclick = () => {
      const collapsed = calcSimBox.dataset.collapsed === 'true';
      calcSimBox.dataset.collapsed = String(!collapsed);
      calcSimToggle.textContent = collapsed ? 'Ocultar' : 'Mostrar';
    };
  }

  if (calcSimForm) {
    calcSimForm.onsubmit = e => {
      e.preventDefault();
      const rawVal = Number(simIncome?.value || 0);
      if (!Number.isFinite(rawVal) || rawVal < 300 || rawVal > 10000000) {
        notify('Introduce unos ingresos válidos (mínimo 300 €)');
        simIncome?.focus();
        return;
      }
      const pagasMode = simPagas?.value || '12';
      const people = Math.max(1, Math.min(8, Number(simPeople?.value || 1)));
      const habFilter = Number(simHabs?.value || 0);
      const pagasTxt = pagasMode === '14' ? 'en 14 pagas' : pagasMode === 'anual' ? 'anuales' : 'al mes';
      const summaryLabel = `Simulación: ${eur(rawVal)} ${pagasTxt}${people > 1 ? ` · ${people} pers.` : ''}${habFilter ? ` · ${habFilter} hab.` : ''}`;
      const result = buildIncomeSimulation({ rawAmount: rawVal, pagasMode, people, habFilter });
      pushCalcEntry(summaryLabel, result);
      if (calcSimBox) {
        calcSimBox.dataset.collapsed = 'true';
        if (calcSimToggle) calcSimToggle.textContent = 'Mostrar';
      }
    };
  }

  // El saludo cuenta las viviendas activas. Al abrir la web solo están las de ejemplo o las guardadas:
  // refreshChatWelcome() lo actualiza cuando llegan los datos reales (refreshAllPropertyViews)
  const chatWelcomeText = () => `Hola. Escríbenos cualquier duda rápida sobre las ${getPublicUnits().length} viviendas activas de Deltacor Properties y te responderemos directamente por correo electrónico.`;
  const renderMessages = () => {
    body.textContent = '';

    const welcome = document.createElement('div');
    welcome.className = 'chat-msg bot chat-welcome';
    welcome.textContent = chatWelcomeText();
    body.appendChild(welcome);

    history.forEach(item => {
      const el = document.createElement('div');
      el.className = `chat-msg ${item.role}`;
      el.textContent = item.text;
      if (item.time) {
        const meta = document.createElement('span');
        meta.className = 'chat-msg-meta';
        meta.textContent = item.time;
        el.appendChild(meta);
      }
      body.appendChild(el);
    });

    if (!history.some(m => m.role === 'user')) {
      const quickWrap = document.createElement('div');
      quickWrap.className = 'chat-quick';
      const lbl = document.createElement('span');
      lbl.className = 'chat-quick-lbl';
      lbl.textContent = 'Preguntas frecuentes rápidas';
      const grid = document.createElement('div');
      grid.className = 'chat-quick-grid';

      CHAT_QUICK_PROMPTS.forEach(promptText => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-quick-btn';
        const txt = document.createElement('span');
        txt.textContent = promptText;
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        btn.append(txt, arrow);
        btn.onclick = () => {
          msgIn.value = promptText;
          setError('');
          if (!nameIn.value.trim()) nameIn.focus();
          else if (!emailIn.value.trim()) emailIn.focus();
          else msgIn.focus();
        };
        grid.appendChild(btn);
      });

      quickWrap.append(lbl, grid);
      body.appendChild(quickWrap);
    }

    syncClearButton();
    body.scrollTop = history.length ? body.scrollHeight : 0;
  };

  const openChat = () => {
    isOpen = true;
    closeClientMenu();
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
    prefillIdentity();
    syncRouteContext();
    syncFloatingOffsets();
    panel.hidden = false;
    if (backdrop) backdrop.hidden = false;
    requestAnimationFrame(() => {
      panel.classList.add('open');
      backdrop?.classList.add('open');
    });
    fab.setAttribute('aria-expanded', 'true');
    setActiveTab(activeTab);
  };

  const closeChat = () => {
    isOpen = false;
    panel.classList.remove('open');
    backdrop?.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      if (!isOpen) {
        panel.hidden = true;
        if (backdrop) backdrop.hidden = true;
      }
    }, 190);
  };

  // Botón «Contacto»: si el panel está abierto lo cierra; si no, despliega el menú de opciones
  const fabMenu = $('fabMenu');
  let fabMenuOpen = false;
  const placeFabMenu = () => {
    const r = fab.getBoundingClientRect();
    fabMenu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    fabMenu.style.bottom = `${Math.max(8, Math.round(window.innerHeight - r.top + 8))}px`;
  };
  const closeFabMenu = (focusFab = false) => {
    if (!fabMenuOpen) return;
    fabMenuOpen = false;
    fabMenu.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    if (focusFab) fab.focus();
  };
  const openFabMenu = () => {
    const wa = $('waFab');
    const menuWa = $('fabMenuWa');
    if (menuWa) {
      const waHref = wa && !wa.hidden ? wa.getAttribute('href') : '';
      menuWa.hidden = !waHref || waHref === '#';
      if (!menuWa.hidden) menuWa.setAttribute('href', waHref);
    }
    const ig = $('igFab');
    if (ig && $('fabMenuIg')) $('fabMenuIg').setAttribute('href', ig.getAttribute('href'));
    fabMenu.hidden = false;
    placeFabMenu();
    fabMenuOpen = true;
    fab.setAttribute('aria-expanded', 'true');
    fabMenu.querySelector('.fab-menu-item:not([hidden])')?.focus();
  };
  fab.onclick = () => {
    if (isOpen) { closeChat(); return; }
    if (fabMenuOpen) closeFabMenu(); else openFabMenu();
  };
  fabMenu.onclick = e => {
    const item = e.target.closest('.fab-menu-item');
    if (!item) return;
    const act = item.dataset.fabAct;
    closeFabMenu();
    if (act === 'calc' || act === 'mail') {
      setActiveTab(act);
      openChat();
    }
  };
  fabMenu.onkeydown = e => {
    const items = [...fabMenu.querySelectorAll('.fab-menu-item:not([hidden])')];
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(idx + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(idx - 1 + items.length) % items.length]?.focus(); }
  };
  document.addEventListener('click', e => {
    if (fabMenuOpen && !e.target.closest('#fabMenu') && !e.target.closest('#chatFab')) closeFabMenu();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && fabMenuOpen) closeFabMenu(true);
  });
  window.addEventListener('resize', () => { if (fabMenuOpen) placeFabMenu(); });
  addEventListener('hashchange', () => closeFabMenu());
  closeBtn.onclick = closeChat;
  if (backdrop) backdrop.onclick = closeChat;
  tabCalc.onclick = () => setActiveTab('calc');
  tabMail.onclick = () => setActiveTab('mail');

  clearBtn.onclick = () => {
    if (activeTab === 'calc') {
      calcHistory = [];
      lastCalcIncome = 0;
      saveCalcHistory();
      if (calcSimBox) {
        calcSimBox.dataset.collapsed = 'false';
        if (calcSimToggle) calcSimToggle.textContent = 'Ocultar';
      }
      renderCalcMessages();
      calcInput.focus();
    } else {
      history = [];
      saveHistory();
      editingIdentity = true;
      syncIdentityView();
      setError('');
      renderMessages();
    }
  };

  editIdBtn.onclick = () => {
    editingIdentity = true;
    syncIdentityView();
    nameIn.focus();
  };

  ctxUnlink.onclick = () => {
    linkedRef = '';
    unlinkedManually = true;
    ctxBar.hidden = true;
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen) {
      closeChat();
      fab.focus();
    }
  });

  calcForm.onsubmit = e => {
    e.preventDefault();
    const val = calcInput.value.trim();
    if (!val) return;
    calcInput.value = '';
    runCalcPrompt(val);
    if (window.innerWidth > 768) calcInput.focus();
  };

  msgIn.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.onsubmit = async e => {
    e.preventDefault();
    if (isSending) return;
    setError('');

    if ($('chatBotcheck')?.value) return;

    const name = nameIn.value.trim();
    const email = emailIn.value.trim();
    const phone = phoneIn.value.trim();
    const message = msgIn.value.trim();

    if (name.length < 2 || name.length > 120) {
      editingIdentity = true;
      syncIdentityView();
      setError('Indica tu nombre para poder dirigirnos a ti.');
      nameIn.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 180) {
      editingIdentity = true;
      syncIdentityView();
      setError('Introduce un correo electrónico válido para recibir respuesta.');
      emailIn.focus();
      return;
    }
    if (message.length < 5 || message.length > 1500) {
      setError('Escribe tu consulta (mínimo 5 caracteres).');
      msgIn.focus();
      return;
    }

    const lim = checkRateLimit('chat-mail', 8000);
    if (!lim.allowed) {
      setError(`Espera ${lim.waitSec}s antes de enviar otra consulta.`);
      return;
    }

    isSending = true;
    sendBtn.disabled = true;
    sendBtn.textContent = 'Enviando…';

    try {
      sessionStorage.setItem(CHAT_USER_KEY, JSON.stringify({ name, email, phone }));
    } catch {}

    const activeUnit = linkedRef ? V.find(v => v.ref === linkedRef) : null;
    const unitTag = activeUnit ? ` [${activeUnit.ref}]` : '';
    const unitDetails = activeUnit
      ? [activeUnit.ref, unitOrigin(activeUnit), unitPlaceLabel(activeUnit, floorFullLabel), unitRoomsShort(activeUnit), `${eur(activeUnit.r)}/mes`].filter(Boolean).join(' · ')
      : 'Consulta general Deltacor Properties';

    history.push({ role: 'user', text: message, time: formatNow() });
    saveHistory();
    renderMessages();

    const res = await sendContactMessage({
      tipo: 'chat',
      nombre: name,
      email,
      telefono: phone || '',
      referencia: activeUnit ? unitDetails : '',
      mensaje: message,
      origen: `Chat de la web (${location.hash || '#inicio'})`
    }, {
      subject: `Consulta Deltacor Properties${unitTag} - ${name}`,
      name,
      email,
      replyto: email,
      telefono: phone || 'No indicado',
      vivienda_consultada: unitDetails,
      origen: 'Widget consulta · Deltacor Properties',
      seccion_web: location.hash || '#inicio',
      message
    });

    isSending = false;
    sendBtn.disabled = false;
    sendBtn.textContent = 'Enviar';

    if (res.ok) {
      msgIn.value = '';
      editingIdentity = false;
      syncIdentityView();
      history.push({
        role: 'ok',
        text: `Consulta recibida. Te responderemos al correo ${email} lo antes posible.`,
        time: formatNow()
      });
      saveHistory();
      renderMessages();
      notify('Consulta enviada por correo al equipo de Deltacor Properties');
    } else {
      history.push({
        role: 'err',
        text: 'No se pudo completar el envío ahora mismo. Comprueba tu conexión o inténtalo de nuevo en unos segundos.',
        time: formatNow()
      });
      saveHistory();
      renderMessages();
      setError('Error al enviar con Web3Forms. Puedes volver a intentarlo.');
    }
  };

  addEventListener('hashchange', syncRouteContext);
  const floatObserver = new MutationObserver(syncFloatingOffsets);
  if ($('compareBar')) floatObserver.observe($('compareBar'), { attributes: true, attributeFilter: ['hidden'] });
  if ($('cookieBar')) floatObserver.observe($('cookieBar'), { attributes: true, attributeFilter: ['hidden'] });
  if ($('waFab')) floatObserver.observe($('waFab'), { attributes: true, attributeFilter: ['hidden'] });

  renderCalcMessages();
  renderMessages();
  syncRouteContext();
  syncFloatingOffsets();
  window.__syncFloatingChatUser = prefillIdentity;
  window.__refreshChatWelcome = () => {
    const welcome = body.querySelector('.chat-welcome');
    if (welcome) welcome.textContent = chatWelcomeText();
  };
  window.__closeFloatingChat = () => { if (isOpen) closeChat(); };
}

ensureCadmiaUnitsAndPromos({ persistToCloud: false });
renderApp();
updateUserHeader();
route();
initFloatingChat();
syncPublicData();

const AUTH_INIT_TIMER = setTimeout(() => {
  if (!AUTH_INITIALIZED) {
    AUTH_INITIALIZED = true;
    updateUserHeader();
    if (location.hash.startsWith('#admin') || isClientAreaHash(location.hash)) route({ silent: true });
  }
}, 4500);

onAuthStateChanged(fbAuth, async fbUser => {
  clearTimeout(AUTH_INIT_TIMER);
  const firstInit = !AUTH_INITIALIZED;
  AUTH_INITIALIZED = true;
  if (AUTH_BUSY) {
    updateUserHeader();
    return;
  }
  if (!fbUser) {
    const hadUser = Boolean(CURRENT_USER);
    const wasAdmin = CURRENT_USER?.role === 'admin';
    setSession(null, { preserveGuestReceipts: !hadUser });
    if (wasAdmin) refreshAllPropertyViews();
    if (hadUser || firstInit) {
      if (location.hash.startsWith('#admin')) {
        notify('Inicia sesión con una cuenta de administrador para acceder');
        location.hash = 'mi-solicitud';
      } else if (hadUser || isClientAreaHash(location.hash)) {
        route({ silent: true });
      }
    }
    return;
  }
  const em = (fbUser.email || '').toLowerCase();
  const emailVerified = fbUser.emailVerified === true;
  const h = location.hash || '';
  const needsRouteRefresh = h.startsWith('#admin') || isClientAreaHash(h) || h.startsWith('#ficha');
  if (CURRENT_USER && CURRENT_USER.uid === fbUser.uid && CURRENT_USER.emailVerified === emailVerified) {
    updateUserHeader();
    if (emailVerified) triggerBackgroundSync();
    if (firstInit && needsRouteRefresh) route({ silent: true });
    return;
  }
  const role = emailVerified ? await resolveUserRoleFast(em, true, fbUser) : 'candidate';
  setSession({ uid: fbUser.uid, email: em, name: fbUser.displayName || em.split('@')[0], role, emailVerified, isFirebase: true });
  if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
  if (role === 'admin') refreshAllPropertyViews();
  if (emailVerified) triggerBackgroundSync();
  if (needsRouteRefresh) route({ silent: true });
});

