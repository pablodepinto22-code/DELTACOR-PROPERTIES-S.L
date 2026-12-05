/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Carga del panel (assets/js/app/panel.js)
   Puente con assets/js/admin.js, que solo se descarga cuando entra un administrador.
   ========================================================================== */
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './ficha.js';
import {
  AUTH_INITIALIZED, CLOUD_ADMINS, FB_DB_ONLINE, fbAuth, fbDb, FIRESTORE_PROMO_IDS, LOCAL_WRITE_EPOCH,
  setAuthInitialized, setCloudAdmins, setFbDbOnline, setLocalWriteEpoch
} from './firebase.js';
import {
  checkAppsScriptVersion, enqueueSheetOp, getActiveSols, getArchivedSols, getAutoEmailEnabled,
  getPendingSheetSols, getSolPromoLabel, getSolSheetNames, LAST_APPS_SCRIPT_CHECK, loadAppsScriptTemplate,
  postToAppsScript, queueSheetUpsert, renderScriptVersionBanner, sendStatusChangeEmail, setAutoEmailEnabled,
  setLastAppsScriptCheck, setSheetFlushTimer, SHEET_PENDING_QUEUE, sheetFlushTimer, solToSheetRow,
  syncToGoogleSheets, trackBgOp, updateMailQuotaBadge, updateSheetSyncBadge
} from './integraciones.js';
import { $, copyTextToClipboard, eur, fmtPct, getCfg, notify, safeShowModal, solvencyPct } from './utilidades.js';
import { DEMO_PHOTOS, ICO } from './tema-y-cookies.js';
import { CURRENT_USER, isVerifiedAdmin, setCurrentUser } from './sesion.js';
import {
  BLOG, ceeShort, certPdfHref, DEFAULT_SITE_CONTENT, getAllPromoUnits, getNextUnitRef, getPromoById,
  getPromoCover, getPromoPhotos, getPromoStatusMeta, getPublicPromos, getUnitCustomPhotos, isPromoPublic,
  isUnitBookable, isUnitOpenSt, mergeSiteContent, normalizePromo, planPdfHref, PROMOS, refreshAllPropertyViews,
  savePromos, saveSiteContent, setBlog, setFeaturedPromo, setPromos, setSiteContent, setSols, setSubs, setV,
  SITE_CONTENT, SOLS, sortPromos, SUBS, unitCertInfo, unitDistLabel, unitOrigin, unitPlaceLabel,
  unitRoomsShort, V
} from './catalogo.js';
import {
  cloudAddAdmin, cloudDeleteBlog, cloudDeletePromo, cloudDeleteSubscriber, cloudDeleteUnit,
  cloudKeepClientHistory, cloudRemoveAdmin, cloudSaveBlog, cloudSaveConfig, cloudSavePromo,
  cloudSaveSiteContent, cloudSaveSol, cloudSaveSubscriber, cloudSaveUnit, cloudSeedAll,
  commitFirestoreOpsBatched, isValidDocKey, reportCloudWriteError, saveV, stripUndefinedDeep
} from './nube.js';
import {
  bookVisitSlot, cancelVisitBooking, closeSolVisitInvites, closeVisitInvite, ensureVisitInvite,
  getClientInviteFor, getSlotById, hasLiveSyncForVisits, loadVisitsForAdmin, reconcileVisitStatuses,
  setVisitInvites, setVisitsLoaded, setVisitsLoadedAt, setVisitsLoadError, setVisitSlots, VISIT_INVITES,
  VISIT_SLOTS, visitDocData, visitGroupInfo, visitGroupsForAdmin, VISITS_LOAD_ERROR, VISITS_LOADED,
  VISITS_LOADED_AT, visitsLoadErrorHtml
} from './visitas.js';
import { downloadQrPng, downloadQrSvg, makeQrSvg } from './qr.js';
import {
  activeAlzadoPromo, activeCatalogPromo, activePortal, adminInvPromo, adminInvVis, adminTab,
  alzadoShowInactive, CMP, FAVS, formatWaPhone, previewRef, saveFavs, SEL, setActiveAlzadoPromo,
  setActiveCatalogPromo, setActivePortal, setAdminInvPromo, setAdminInvVis, setAdminTab, setAlzadoShowInactive,
  setCmp, setFavs, setPreviewRef, setSel, syncFavUi
} from './navegacion.js';
import { buildPlanSvg } from './planos.js';
import { floorShortLabel, stLabel } from './tarjetas.js';

export let PENDING_EDIT_BLOG_ID = null;

/* ==========================================================================
   CARGA BAJO DEMANDA DEL PANEL DE ADMINISTRACIÓN (assets/js/admin.js)
   No se descarga ni ejecuta en la carga inicial para visitantes públicos.
   ========================================================================== */
const ADMIN_BRIDGE = {
  state: {
    get AUTH_INITIALIZED() { return AUTH_INITIALIZED; }, set AUTH_INITIALIZED(v) { setAuthInitialized(v); },
    get BLOG() { return BLOG; }, set BLOG(v) { setBlog(v); },
    get CLOUD_ADMINS() { return CLOUD_ADMINS; }, set CLOUD_ADMINS(v) { setCloudAdmins(v); },
    get CMP() { return CMP; }, set CMP(v) { setCmp(v); },
    get CURRENT_USER() { return CURRENT_USER; }, set CURRENT_USER(v) { setCurrentUser(v); },
    get FAVS() { return FAVS; }, set FAVS(v) { setFavs(v); },
    get FB_DB_ONLINE() { return FB_DB_ONLINE; }, set FB_DB_ONLINE(v) { setFbDbOnline(v); },
    get LAST_APPS_SCRIPT_CHECK() { return LAST_APPS_SCRIPT_CHECK; }, set LAST_APPS_SCRIPT_CHECK(v) { setLastAppsScriptCheck(v); },
    get LOCAL_WRITE_EPOCH() { return LOCAL_WRITE_EPOCH; }, set LOCAL_WRITE_EPOCH(v) { setLocalWriteEpoch(v); },
    get PENDING_EDIT_BLOG_ID() { return PENDING_EDIT_BLOG_ID; }, set PENDING_EDIT_BLOG_ID(v) { PENDING_EDIT_BLOG_ID = v; },
    get PROMOS() { return PROMOS; }, set PROMOS(v) { setPromos(v); },
    get SEL() { return SEL; }, set SEL(v) { setSel(v); },
    get SITE_CONTENT() { return SITE_CONTENT; }, set SITE_CONTENT(v) { setSiteContent(v); },
    get SOLS() { return SOLS; }, set SOLS(v) { setSols(v); },
    get SUBS() { return SUBS; }, set SUBS(v) { setSubs(v); },
    get V() { return V; }, set V(v) { setV(v); },
    get VISITS_LOADED() { return VISITS_LOADED; }, set VISITS_LOADED(v) { setVisitsLoaded(v); },
    get VISITS_LOADED_AT() { return VISITS_LOADED_AT; }, set VISITS_LOADED_AT(v) { setVisitsLoadedAt(v); },
    get VISITS_LOAD_ERROR() { return VISITS_LOAD_ERROR; }, set VISITS_LOAD_ERROR(v) { setVisitsLoadError(v); },
    get VISIT_INVITES() { return VISIT_INVITES; }, set VISIT_INVITES(v) { setVisitInvites(v); },
    get VISIT_SLOTS() { return VISIT_SLOTS; }, set VISIT_SLOTS(v) { setVisitSlots(v); },
    get activeAlzadoPromo() { return activeAlzadoPromo; }, set activeAlzadoPromo(v) { setActiveAlzadoPromo(v); },
    get activeCatalogPromo() { return activeCatalogPromo; }, set activeCatalogPromo(v) { setActiveCatalogPromo(v); },
    get activePortal() { return activePortal; }, set activePortal(v) { setActivePortal(v); },
    get adminInvPromo() { return adminInvPromo; }, set adminInvPromo(v) { setAdminInvPromo(v); },
    get adminInvVis() { return adminInvVis; }, set adminInvVis(v) { setAdminInvVis(v); },
    get adminTab() { return adminTab; }, set adminTab(v) { setAdminTab(v); },
    get alzadoShowInactive() { return alzadoShowInactive; }, set alzadoShowInactive(v) { setAlzadoShowInactive(v); },
    get previewRef() { return previewRef; }, set previewRef(v) { setPreviewRef(v); },
    get sheetFlushTimer() { return sheetFlushTimer; }, set sheetFlushTimer(v) { setSheetFlushTimer(v); }
  },
  $, DEFAULT_SITE_CONTENT, DEMO_PHOTOS, FIRESTORE_PROMO_IDS, ICO, SHEET_PENDING_QUEUE, bookVisitSlot, buildPlanSvg, cancelVisitBooking, ceeShort, certPdfHref, checkAppsScriptVersion, closeSolVisitInvites, closeVisitInvite, cloudAddAdmin, cloudDeleteBlog, cloudDeletePromo, cloudDeleteSubscriber, cloudDeleteUnit, cloudKeepClientHistory, cloudRemoveAdmin, cloudSaveBlog, cloudSaveConfig, cloudSavePromo, cloudSaveSiteContent, cloudSaveSol, cloudSaveSubscriber, cloudSaveUnit, cloudSeedAll, commitFirestoreOpsBatched, copyTextToClipboard, downloadQrPng, downloadQrSvg, enqueueSheetOp, ensureVisitInvite, eur, fbAuth, fbDb, floorShortLabel, fmtPct, formatWaPhone, getActiveSols, getAllPromoUnits, getArchivedSols, getAutoEmailEnabled, getCfg, getClientInviteFor, getNextUnitRef, getPendingSheetSols, getPromoById, getPromoCover, getPromoPhotos, getPromoStatusMeta, getPublicPromos, getSlotById, getSolPromoLabel, getSolSheetNames, getUnitCustomPhotos, hasLiveSyncForVisits, isPromoPublic, isUnitBookable, isUnitOpenSt, isValidDocKey, isVerifiedAdmin, loadAppsScriptTemplate, loadVisitsForAdmin, makeQrSvg, mergeSiteContent, normalizePromo, notify, planPdfHref, postToAppsScript, queueSheetUpsert, reconcileVisitStatuses, refreshAllPropertyViews, renderScriptVersionBanner, reportCloudWriteError, safeShowModal, saveFavs, savePromos, saveSiteContent, saveV, sendStatusChangeEmail, setAutoEmailEnabled, setFeaturedPromo, solToSheetRow, solvencyPct, sortPromos, stLabel, stripUndefinedDeep, syncFavUi, syncToGoogleSheets, trackBgOp, unitCertInfo, unitDistLabel, unitOrigin, unitPlaceLabel, unitRoomsShort, updateMailQuotaBadge, updateSheetSyncBadge, visitDocData, visitGroupInfo, visitGroupsForAdmin, visitsLoadErrorHtml
};

let _adminMod = null;
let _adminModPromise = null;
let _pendingAdminSubTab = null;

async function loadAdminModule() {
  if (_adminMod) return _adminMod;
  if (!_adminModPromise) {
    _adminModPromise = import('../admin.js').then(mod => {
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

export function renderAdmin(subTab) {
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

export function openPromoEditorModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openPromoEditorModal(...args);
  return loadAdminModule().then(mod => mod.openPromoEditorModal(...args)).catch(() => {});
}

export function openBulkUnitsModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openBulkUnitsModal(...args);
  return loadAdminModule().then(mod => mod.openBulkUnitsModal(...args)).catch(() => {});
}

export function openUnitEditorModal(...args) {
  if (!isVerifiedAdmin()) return;
  if (_adminMod) return _adminMod.openUnitEditorModal(...args);
  return loadAdminModule().then(mod => mod.openUnitEditorModal(...args)).catch(() => {});
}

export function admTabLabelHtml(idOrKey, count = null) {
  return _adminMod ? _adminMod.admTabLabelHtml(idOrKey, count) : '';
}

// Asignación desde otros módulos (un import solo se puede leer)
export function setPendingEditBlogId(value) { PENDING_EDIT_BLOG_ID = value; return value; }
