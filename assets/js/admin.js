/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Módulo de Administración (assets/js/admin.js)
   Cargado dinámicamente bajo demanda solo cuando un administrador accede al
   panel (#admin) o abre un modal de edición de promociones/viviendas.
   ========================================================================== */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  Timestamp,
  query,
  where,
  runTransaction
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  FIREBASE_CONFIG,
  SHEET_HEADERS,
  ARCHIVE_SHEET_NAME,
  SOLVENCY_MAX_RENT_PCT,
  maxRentForIncome,
  meetsSolvency
} from "../../src/config.js";
import {
  esc,
  isSafeHttpUrl,
  cleanInstagramUrl,
  isSafeMapUrl,
  isSafeImageSrc,
  sanitizeSheetCell,
  sanitizeSheetName,
  isAllowedImageExtension,
  verifyImageMagicBytes,
  validateImageDimensions,
  richTextToHtml,
  normalizeRichText,
  toggleRichBullets,
  getLegalDoc,
  legalDocToHtml,
  normalizeLegalDoc,
  parseLegalOutline,
  stripLegalNumber,
  toRoman
} from "../../src/security.js";
import {
  normSolStatus,
  getSolOverallStatus,
  solStatusLabel,
  isVisitStatus,
  SOL_STATES
} from "../../src/solicitations.js";
import {
  INVITE_STATES,
  inviteIdFor,
  buildDaySlots,
  groupSlotsByDate,
  formatVisitDate,
  inviteDisplayStatus,
  isInviteOpen,
  slotStartMs,
  VISIT_DEFAULT_DURATION
} from "../../src/visits.js";
import {
  isNaveUnit,
  canActivateUnit,
  computeNextStartNumber,
  generateBulkDraftUnits,
  planPromoDeletion,
  planBulkUnitEdit,
  buildSequentialRefs,
  parseElevatorChoice,
  CEE_LETTERS,
  normalizeEnergyCert,
  normalizeCertPdf,
  normalizePlanPdf,
  isPdfLinkUrl,
  SIN_PROMO_ID,
  STANDALONE_GROUP_NAME,
  isStandaloneUnit,
  visitGroupIdFor,
  isStandaloneVisitGroup,
  UNIT_ORIENTATIONS
} from "../../src/units.js";
import {
  MODEL3D_MAX_BYTES,
  parseModel3dText,
  summarizeModel3d,
  normalizeModel3dRef
} from "../../src/model3d.js";
import {
  ALL_COLLECTIONS,
  ALL_CONFIG_DOCS,
  toBackupValue,
  buildBackup,
  validateBackup,
  backupFileName,
  backupSummary
} from "../../src/backup.js";

// Puente de estado y servicios compartido con assets/js/app.js (sin import circular)
let S;
let $, DEFAULT_SITE_CONTENT, DEMO_PHOTOS, FIRESTORE_PROMO_IDS, ICO, SHEET_PENDING_QUEUE, bookVisitSlot, buildPlanSvg, cancelVisitBooking, ceeShort, certPdfHref, checkAppsScriptVersion, closeSolVisitInvites, closeVisitInvite, cloudAddAdmin, cloudDeleteBlog, cloudDeletePromo, cloudDeleteSubscriber, cloudDeleteUnit, cloudKeepClientHistory, cloudRemoveAdmin, cloudSaveBlog, cloudSaveConfig, cloudSavePromo, cloudSaveSiteContent, cloudSaveSol, cloudSaveSubscriber, cloudSaveUnit, cloudSeedAll, commitFirestoreOpsBatched, copyTextToClipboard, downloadQrPng, downloadQrSvg, enqueueSheetOp, ensureVisitInvite, eur, fbAuth, fbDb, floorShortLabel, fmtPct, formatWaPhone, getActiveSols, getAllPromoUnits, getArchivedSols, getAutoEmailEnabled, getCfg, getClientInviteFor, getNextUnitRef, getPendingSheetSols, getPromoById, getPromoCover, getPromoPhotos, getPromoStatusMeta, getPublicPromos, getSlotById, getSolPromoLabel, getSolSheetNames, getUnitCustomPhotos, hasLiveSyncForVisits, isPromoPublic, isUnitBookable, isUnitOpenSt, isValidDocKey, isVerifiedAdmin, loadAppsScriptTemplate, loadVisitsForAdmin, makeQrSvg, mergeSiteContent, normalizePromo, notify, planPdfHref, postToAppsScript, queueSheetUpsert, reconcileVisitStatuses, refreshAllPropertyViews, renderScriptVersionBanner, reportCloudWriteError, safeShowModal, saveFavs, savePromos, saveSiteContent, saveV, sendStatusChangeEmail, setAutoEmailEnabled, setFeaturedPromo, solToSheetRow, solvencyPct, sortPromos, stLabel, stripUndefinedDeep, syncFavUi, syncToGoogleSheets, trackBgOp, unitCertInfo, unitDistLabel, unitOrigin, unitPlaceLabel, unitRoomsShort, updateMailQuotaBadge, updateSheetSyncBadge, visitDocData, visitGroupInfo, visitGroupsForAdmin, visitsLoadErrorHtml;

export function initAdminBridge(ctx) {
  S = ctx.state;
  ({ $, DEFAULT_SITE_CONTENT, DEMO_PHOTOS, FIRESTORE_PROMO_IDS, ICO, SHEET_PENDING_QUEUE, bookVisitSlot, buildPlanSvg, cancelVisitBooking, ceeShort, certPdfHref, checkAppsScriptVersion, closeSolVisitInvites, closeVisitInvite, cloudAddAdmin, cloudDeleteBlog, cloudDeletePromo, cloudDeleteSubscriber, cloudDeleteUnit, cloudKeepClientHistory, cloudRemoveAdmin, cloudSaveBlog, cloudSaveConfig, cloudSavePromo, cloudSaveSiteContent, cloudSaveSol, cloudSaveSubscriber, cloudSaveUnit, cloudSeedAll, commitFirestoreOpsBatched, copyTextToClipboard, downloadQrPng, downloadQrSvg, enqueueSheetOp, ensureVisitInvite, eur, fbAuth, fbDb, floorShortLabel, fmtPct, formatWaPhone, getActiveSols, getAllPromoUnits, getArchivedSols, getAutoEmailEnabled, getCfg, getClientInviteFor, getNextUnitRef, getPendingSheetSols, getPromoById, getPromoCover, getPromoPhotos, getPromoStatusMeta, getPublicPromos, getSlotById, getSolPromoLabel, getSolSheetNames, getUnitCustomPhotos, hasLiveSyncForVisits, isPromoPublic, isUnitBookable, isUnitOpenSt, isValidDocKey, isVerifiedAdmin, loadAppsScriptTemplate, loadVisitsForAdmin, makeQrSvg, mergeSiteContent, normalizePromo, notify, planPdfHref, postToAppsScript, queueSheetUpsert, reconcileVisitStatuses, refreshAllPropertyViews, renderScriptVersionBanner, reportCloudWriteError, safeShowModal, saveFavs, savePromos, saveSiteContent, saveV, sendStatusChangeEmail, setAutoEmailEnabled, setFeaturedPromo, solToSheetRow, solvencyPct, sortPromos, stLabel, stripUndefinedDeep, syncFavUi, syncToGoogleSheets, trackBgOp, unitCertInfo, unitDistLabel, unitOrigin, unitPlaceLabel, unitRoomsShort, updateMailQuotaBadge, updateSheetSyncBadge, visitDocData, visitGroupInfo, visitGroupsForAdmin, visitsLoadErrorHtml } = ctx);
}

// Valida el archivo (tipo, extensión, tamaño, magic bytes y dimensiones) y lo carga como imagen
async function loadValidatedImage(file) {
  if (!file || !/^image\/(jpeg|jpg|png|webp)$/i.test(String(file.type || ''))) {
    throw new Error('Selecciona una imagen JPG, PNG o WebP válida');
  }
  if (!isAllowedImageExtension(file.name)) {
    throw new Error('Extensión de archivo no permitida (usa .jpg, .jpeg, .png o .webp)');
  }
  if (file.size <= 0 || file.size > 15 * 1024 * 1024) {
    throw new Error('La imagen debe ocupar entre 1 byte y 15 MB');
  }
  if (typeof file.slice === 'function') {
    const headerBuf = await file.slice(0, 16).arrayBuffer();
    const detectedMime = verifyImageMagicBytes(headerBuf);
    if (!detectedMime) {
      throw new Error('El contenido binario del archivo no corresponde a una imagen JPG, PNG o WebP auténtica');
    }
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no compatible'));
      img.onload = () => {
        if (!validateImageDimensions(img.width, img.height)) {
          reject(new Error('Las dimensiones de la imagen exceden el límite seguro permitido'));
          return;
        }
        resolve(img);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Redimensiona sobre fondo blanco. Redibujar en canvas elimina también los metadatos (EXIF/GPS).
function drawImageScaled(img, maxWidth, maxHeight = Infinity) {
  const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

// Sistema actual: imagen comprimida como Data URL que se guarda dentro del documento de Firestore
async function compressImageFile(file, maxWidth = 1200, quality = 0.78) {
  const img = await loadValidatedImage(file);
  const canvas = drawImageScaled(img, maxWidth);
  let mime = 'image/jpeg';
  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (dataUrl.startsWith('data:image/webp')) {
    mime = 'image/webp';
  } else {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > 260000) {
    dataUrl = canvas.toDataURL(mime, 0.62);
  }
  return dataUrl;
}

const canvasToBlob = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(b => resolve(b), type, quality));

// Versión de alta calidad para el almacenamiento en la nube (WebP o, si el navegador no lo admite, JPEG)
async function compressImageFileToBlob(file, maxSide = 2560, quality = 0.86) {
  const img = await loadValidatedImage(file);
  const canvas = drawImageScaled(img, maxSide, maxSide);
  let blob = await canvasToBlob(canvas, 'image/webp', quality);
  if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  if (!blob) throw new Error('No se pudo procesar la imagen en este navegador');
  return blob;
}

/* --------------------------------------------------------------------------
   Subida de fotos a Cloudflare R2 (functions/api/upload.js)
   Si la web está en Cloudflare Pages con el almacenamiento R2 configurado, las fotos del panel
   se suben en alta calidad y en el documento solo se guarda su URL (sin el límite de ~750 KB).
   En cualquier otro hosting (GitHub Pages, OVH...) se usa automáticamente el sistema actual.
   -------------------------------------------------------------------------- */
const PHOTO_UPLOAD_ENDPOINT = './api/upload';
let photoUploadStatusPromise = null;
let photoUploadFallbackNotified = false;

function checkPhotoUploadAvailable() {
  if (!photoUploadStatusPromise) {
    photoUploadStatusPromise = fetch(PHOTO_UPLOAD_ENDPOINT, { cache: 'no-store', credentials: 'same-origin' })
      .then(async res => {
        if (!String(res.headers.get('content-type') || '').includes('application/json')) return false;
        const data = await res.json().catch(() => null);
        return Boolean(res.ok && data && data.ok === true && data.service === 'deltacor-photo-upload');
      })
      .catch(() => {
        // Error de red: se vuelve a comprobar en la siguiente foto en lugar de recordar el fallo
        setTimeout(() => { photoUploadStatusPromise = null; }, 0);
        return false;
      });
  }
  return photoUploadStatusPromise;
}

async function prepareImageForUpload(file, maxWidth = 1200, quality = 0.78, kind = 'otro') {
  const canUseCloud = isVerifiedAdmin() && fbAuth.currentUser && await checkPhotoUploadAvailable();
  if (canUseCloud) {
    // Un archivo no válido debe mostrar su error al administrador (no se oculta tras el respaldo)
    const blob = await compressImageFileToBlob(file);
    try {
      const idToken = await fbAuth.currentUser.getIdToken();
      const fd = new FormData();
      fd.append('file', blob, blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg');
      fd.append('idToken', idToken);
      fd.append('kind', kind);
      const res = await fetch(PHOTO_UPLOAD_ENDPOINT, { method: 'POST', body: fd, credentials: 'same-origin' });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok && isSafeImageSrc(data.url)) return data.url;
      console.warn('Subida a la nube rechazada:', res.status, data?.error || '', data?.reason || '');
    } catch (err) {
      console.warn('Subida a la nube no disponible:', err);
    }
    if (!photoUploadFallbackNotified) {
      photoUploadFallbackNotified = true;
      notify('No se pudo subir la foto al almacenamiento en la nube. Se guardará comprimida como hasta ahora.');
    }
  }
  return compressImageFile(file, maxWidth, quality);
}

/* --------------------------------------------------------------------------
   Certificados de eficiencia energética · PDF en Cloudflare R2 (mismo servicio que las fotos)
   En Firestore solo se guardan los metadatos y el enlace del PDF (nunca su contenido).
   -------------------------------------------------------------------------- */
const CERT_PDF_MAX_BYTES = 15 * 1024 * 1024;
let pdfUploadCapsPromise = null;

function checkPdfUploadCaps() {
  if (!pdfUploadCapsPromise) {
    pdfUploadCapsPromise = fetch(PHOTO_UPLOAD_ENDPOINT, { cache: 'no-store', credentials: 'same-origin' })
      .then(async res => {
        if (!String(res.headers.get('content-type') || '').includes('application/json')) return { pdf: false, planPdf: false, model3d: false };
        const data = await res.json().catch(() => null);
        const ok = Boolean(res.ok && data && data.ok === true && data.service === 'deltacor-photo-upload');
        return { pdf: Boolean(ok && data.pdf === true), planPdf: Boolean(ok && data.planPdf === true), model3d: Boolean(ok && data.model3d === true) };
      })
      .catch(() => {
        setTimeout(() => { pdfUploadCapsPromise = null; }, 0);
        return { pdf: false, planPdf: false, model3d: false };
      });
  }
  return pdfUploadCapsPromise;
}

const checkCertUploadAvailable = async () => (await checkPdfUploadCaps()).pdf;
const checkPlanPdfUploadAvailable = async () => (await checkPdfUploadCaps()).planPdf;

const formatFileSize = n => (n >= 1048576 ? `${(n / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Comprobación en el navegador (el servidor vuelve a validarlo todo): extensión, tipo, tamaño y cabecera %PDF-. */
async function validateCertPdfFile(file) {
  if (!file) return 'Selecciona un archivo PDF.';
  if (!/\.pdf$/i.test(file.name || '')) return 'El archivo debe tener extensión .pdf.';
  if (file.type && file.type !== 'application/pdf') return 'El archivo no es un PDF (tipo no válido).';
  if (file.size <= 0) return 'El archivo está vacío.';
  if (file.size > CERT_PDF_MAX_BYTES) return `El PDF ocupa ${formatFileSize(file.size)}: el máximo es ${formatFileSize(CERT_PDF_MAX_BYTES)}. Comprímelo o reduce su resolución.`;
  const head = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
  if (!head.includes('%PDF-')) return 'El archivo no es un PDF válido.';
  return '';
}

const CERT_UPLOAD_ERRORS = {
  admin_auth_required: 'Tu sesión de administrador no se pudo verificar. Vuelve a iniciar sesión.',
  file_too_large: 'El PDF supera el tamaño máximo permitido (15 MB).',
  invalid_pdf: 'El archivo no es un PDF válido.',
  storage_not_configured: 'El almacenamiento de documentos no está configurado en el servidor.',
  forbidden_origin: 'Subida rechazada por seguridad (origen no permitido).'
};

async function uploadPdfDocument(file, { kind, checkAvailable, normalize, authErr }) {
  if (!isVerifiedAdmin() || !fbAuth.currentUser) throw new Error(authErr);
  const invalid = await validateCertPdfFile(file);
  if (invalid) throw new Error(invalid);
  if (!await checkAvailable()) {
    throw new Error('La subida de PDF usa el almacenamiento en la nube (Cloudflare R2), que se activa al publicar la web en Cloudflare. Mientras tanto puedes pegar un enlace https al PDF.');
  }
  const fd = new FormData();
  fd.append('file', file, file.name);
  fd.append('idToken', await fbAuth.currentUser.getIdToken());
  fd.append('kind', kind);
  const res = await fetch(PHOTO_UPLOAD_ENDPOINT, { method: 'POST', body: fd, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.ok) throw new Error(CERT_UPLOAD_ERRORS[data?.error] || `No se pudo subir el PDF (error ${res.status}).`);
  // Mismo origen → ruta relativa a la raíz (funciona igual tras recargar y con cualquier dominio)
  let url = String(data.url || '');
  if (url.startsWith(`${location.origin}/`)) url = url.slice(location.origin.length);
  const pdf = normalize({ url, key: data.key, name: data.name || file.name, size: data.bytes || file.size, uploadedAt: new Date().toISOString(), uploadedBy: data.uploadedBy || S.CURRENT_USER?.email || '', source: 'r2' });
  if (!pdf) throw new Error('El servidor devolvió un enlace no válido para el PDF.');
  return pdf;
}

function uploadCertPdf(file) {
  return uploadPdfDocument(file, {
    kind: 'certificado',
    checkAvailable: checkCertUploadAvailable,
    normalize: normalizeCertPdf,
    authErr: 'Solo un administrador verificado puede subir certificados.'
  });
}

function uploadPlanPdf(file) {
  return uploadPdfDocument(file, {
    kind: 'plano_pdf',
    checkAvailable: checkPlanPdfUploadAvailable,
    normalize: normalizePlanPdf,
    authErr: 'Solo un administrador verificado puede subir planos en PDF.'
  });
}

/* --------------------------------------------------------------------------
   Recorridos 3D por tipología · el modelo (JSON) se guarda en R2 y cada vivienda solo guarda
   la referencia { key, name, summary, size, uploadedAt } en el campo model3d.
   -------------------------------------------------------------------------- */
const MODEL3D_DEMO_REF = Object.freeze({
  key: 'assets/modelos/demo-piso-2-dormitorios.json',
  name: 'Ejemplo · Piso de 2 dormitorios con terraza',
  summary: 'Modelo de demostración incluido en la web'
});
const MODEL3D_UPLOAD_ERRORS = {
  admin_auth_required: 'Tu sesión de administrador no se pudo verificar. Vuelve a iniciar sesión.',
  file_too_large: 'El modelo supera el tamaño máximo (1 MB).',
  invalid_model: 'El archivo no es un modelo 3D válido.',
  storage_not_configured: 'El almacenamiento en la nube no está configurado en el servidor.',
  forbidden_origin: 'Subida rechazada por seguridad (origen no permitido).'
};
const model3dSessionLibrary = new Map(); // modelos subidos en esta sesión (aún sin asignar)

async function readModel3dFile(file) {
  if (!file) return { ok: false, errors: ['Selecciona un archivo .json.'] };
  if (!/\.json$/i.test(file.name || '')) return { ok: false, errors: ['El archivo debe tener extensión .json.'] };
  if (file.size <= 0) return { ok: false, errors: ['El archivo está vacío.'] };
  if (file.size > MODEL3D_MAX_BYTES) return { ok: false, errors: [`El modelo ocupa ${formatFileSize(file.size)}: el máximo es ${formatFileSize(MODEL3D_MAX_BYTES)}.`] };
  return parseModel3dText(await file.text());
}

async function uploadModel3dFile(file) {
  if (!isVerifiedAdmin() || !fbAuth.currentUser) throw new Error('Solo un administrador verificado puede subir modelos 3D.');
  const parsed = await readModel3dFile(file);
  if (!parsed.ok) throw new Error(parsed.errors.slice(0, 4).join(' · '));
  if (!(await checkPdfUploadCaps()).model3d) {
    throw new Error('La subida de modelos 3D usa el almacenamiento en la nube (Cloudflare R2), que solo está disponible en la web publicada en Cloudflare.');
  }
  const fd = new FormData();
  fd.append('file', file, file.name);
  fd.append('idToken', await fbAuth.currentUser.getIdToken());
  fd.append('kind', 'modelo3d');
  const res = await fetch(PHOTO_UPLOAD_ENDPOINT, { method: 'POST', body: fd, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.ok) {
    const details = Array.isArray(data?.details) && data.details.length ? `: ${data.details.slice(0, 3).join(' · ')}` : '';
    throw new Error(`${MODEL3D_UPLOAD_ERRORS[data?.error] || `No se pudo subir el modelo (error ${res.status})`}${details}`);
  }
  const ref = normalizeModel3dRef({ key: data.key, name: data.name || parsed.model.nombre, summary: data.summary || summarizeModel3d(parsed.model), size: data.bytes || file.size, uploadedAt: new Date().toISOString() });
  if (!ref) throw new Error('El servidor devolvió una referencia no válida para el modelo.');
  return ref;
}

/** Lo que se guarda en la vivienda (campo model3d): solo la referencia, nunca el modelo. */
function model3dStoredRef(ref) {
  const n = normalizeModel3dRef(ref);
  return n ? { key: n.key, name: n.name, summary: n.summary, size: n.size, uploadedAt: n.uploadedAt } : null;
}

/** Pone (o quita, con ref = null) el mismo modelo 3D en varias viviendas: una escritura por vivienda. */
async function writeModel3dToUnits(units, ref) {
  const stored = model3dStoredRef(ref);
  units.forEach(u => { if (stored) u.model3d = { ...stored }; else delete u.model3d; });
  saveV();
  S.LOCAL_WRITE_EPOCH++;
  await commitFirestoreOpsBatched(units.map(u => {
    const clean = stripUndefinedDeep(u);
    delete clean.deleted;
    return { type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: clean };
  }));
  S.FB_DB_ONLINE = true;
}

/** Abre el visor 3D. Desde un diálogo abierto se inserta dentro de él para que quede por encima. */
async function previewModel3d(ref, { container = null, subtitle = 'Previsualización', onClose = null } = {}) {
  const n = normalizeModel3dRef(ref);
  if (!n) return;
  try {
    const mod = await import('./viewer3d.js');
    await mod.open3dViewer({ href: `./${n.key}`, title: n.name, subtitle, container, onClose });
  } catch (err) {
    console.warn('No se pudo abrir el visor 3D:', err);
    notify('No se pudo abrir el visor 3D.');
  }
}

// ---------------------------------------------------------------------------
// Editores de texto con formato sencillo (aviso legal, quiénes somos, consejos).
// Cada <textarea data-rich> recibe altura automática, botón «Viñetas», botón
// «Ordenar texto» (quita espacios sobrantes y unifica viñetas) y vista previa con
// el mismo formato que la web pública (richTextToHtml de src/security.js).
// ---------------------------------------------------------------------------
const RICH_HINT = 'Lista: empieza cada línea con «- ». Párrafo nuevo: deja una línea en blanco. «Etiqueta:» al principio sale en negrita.';

function autosizeRichTextarea(ta) {
  const min = Number(ta.dataset.minRows) || 3;
  const lines = ta.value.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 90)), 0);
  ta.rows = Math.min(18, Math.max(min, lines + 1));
  if (ta.offsetParent) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight + 2, 640)}px`;
  }
}

function enhanceRichTextareas(root) {
  if (!root) return;
  root.querySelectorAll('textarea[data-rich]').forEach(ta => {
    if (ta.dataset.richReady) return;
    ta.dataset.richReady = '1';
    ta.dataset.minRows = ta.getAttribute('rows') || '3';
    const tools = document.createElement('div');
    tools.className = 'rt-tools';
    tools.innerHTML = `
      <button type="button" class="btn g sm" data-rt="bullets" title="Pone o quita «- » al principio de las líneas seleccionadas (o de todas si no hay selección)">• Viñetas</button>
      <button type="button" class="btn g sm" data-rt="tidy" title="Quita espacios sobrantes, unifica las viñetas y deja una sola línea en blanco entre párrafos">Ordenar texto</button>
      <button type="button" class="btn g sm" data-rt="preview" aria-expanded="false">Vista previa</button>
      <span class="rt-hint">${esc(RICH_HINT)}</span>`;
    const preview = document.createElement('div');
    preview.className = 'rt-preview';
    preview.hidden = true;
    preview.innerHTML = '<span class="rt-preview-tag">Así se verá en la web</span><div class="rt"></div>';
    (ta.closest('label') || ta).after(tools, preview);
    const previewBody = preview.querySelector('.rt');
    const refresh = () => {
      autosizeRichTextarea(ta);
      if (!preview.hidden) previewBody.innerHTML = richTextToHtml(ta.value) || '<p><em>(vacío)</em></p>';
    };
    const setValue = (value, selStart, selEnd) => {
      ta.value = value;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      if (selStart !== undefined) ta.setSelectionRange(selStart, selEnd);
    };
    tools.addEventListener('click', e => {
      const btn = e.target.closest('[data-rt]');
      if (!btn) return;
      e.preventDefault();
      const kind = btn.dataset.rt;
      if (kind === 'preview') {
        preview.hidden = !preview.hidden;
        btn.setAttribute('aria-expanded', String(!preview.hidden));
        btn.textContent = preview.hidden ? 'Vista previa' : 'Ocultar vista previa';
        refresh();
      } else if (kind === 'tidy') {
        setValue(normalizeRichText(ta.value));
      } else if (kind === 'bullets') {
        const v = ta.value;
        let a = ta.selectionStart ?? 0;
        let b = ta.selectionEnd ?? 0;
        if (a === b) { a = 0; b = v.length; } // sin selección: todo el texto
        a = a > 0 ? v.lastIndexOf('\n', a - 1) + 1 : 0;
        const endNl = v.indexOf('\n', Math.max(a, b - 1));
        b = endNl === -1 ? v.length : endNl;
        const middle = toggleRichBullets(v.slice(a, b));
        setValue(v.slice(0, a) + middle + v.slice(b), a, a + middle.length);
      }
    });
    ta.addEventListener('input', refresh);
    ta.addEventListener('focus', () => autosizeRichTextarea(ta));
    autosizeRichTextarea(ta);
  });
}

const model3dDate = iso => {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
/** Nombre para mostrar: si dos modelos se llaman igual, se añade la fecha de subida para distinguirlos. */
function model3dLabels(lib) {
  const count = new Map();
  lib.forEach(m => count.set(m.name, (count.get(m.name) || 0) + 1));
  return new Map(lib.map(m => [m.key, count.get(m.name) > 1 && model3dDate(m.uploadedAt) ? `${m.name} (${model3dDate(m.uploadedAt)})` : m.name]));
}

/** Biblioteca: el ejemplo, los modelos ya asignados a alguna vivienda y los subidos en esta sesión. */
function model3dLibrary() {
  const lib = new Map();
  const add = r => { const n = normalizeModel3dRef(r); if (n && !lib.has(n.key)) lib.set(n.key, n); };
  model3dSessionLibrary.forEach(add);
  S.V.forEach(u => { if (!u.deleted) add(u.model3d); });
  add(MODEL3D_DEMO_REF);
  return [...lib.values()];
}

function model3dUnitGroups() {
  const groups = new Map();
  S.V.filter(u => !u.deleted && isValidDocKey(u.ref)).forEach(u => {
    const promoName = isStandaloneUnit(u) ? STANDALONE_GROUP_NAME : (getPromoById(u.promoId)?.name || u.promoId || 'Sin promoción');
    const typo = String(u.nombre || unitRoomsShort(u) || 'Sin tipología').trim();
    const gk = `${promoName}\u0000${typo}`;
    if (!groups.has(gk)) groups.set(gk, { promoName, typo, units: [] });
    groups.get(gk).units.push(u);
  });
  return [...groups.values()].sort((a, b) => a.promoName.localeCompare(b.promoName, 'es') || a.typo.localeCompare(b.typo, 'es', { numeric: true }));
}

/**
 * Admin → Inventario → «Recorridos 3D»: sube el modelo de una tipología y asígnalo a sus viviendas.
 * La asignación se guarda al pulsar «Guardar asignación» (una escritura por vivienda cambiada).
 */
function openModel3dManager(state = null) {
  if (!isVerifiedAdmin()) return;
  const lib = model3dLibrary();
  const st = state || { selected: '', checked: null };
  if (!lib.some(m => m.key === st.selected)) st.selected = lib[0]?.key || '';
  if (!st.checked) st.checked = new Set(S.V.filter(u => normalizeModel3dRef(u.model3d)?.key === st.selected).map(u => u.ref));
  const sel = lib.find(m => m.key === st.selected);
  const unitsWith = key => S.V.filter(u => !u.deleted && isValidDocKey(u.ref) && normalizeModel3dRef(u.model3d)?.key === key);
  const usage = key => unitsWith(key).length;
  const labels = model3dLabels(lib);
  const nameOf = key => labels.get(key) || 'otro modelo';
  const groups = model3dUnitGroups();

  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.add('wide');
  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
      <h3>Recorridos 3D por tipología</h3>
      <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
    </div>
    <p class="m" style="margin:0 0 12px;font-size:.84rem">Sube el modelo 3D (.json) de una tipología y márcalo en sus viviendas: en la ficha aparecerá el botón <b>«Ver en 3D»</b> con la vista de maqueta y el paseo virtual.</p>

    <div class="m3d-lib" role="radiogroup" aria-label="Modelos 3D">
      ${lib.map(m => `
        <label class="m3d-item ${m.key === st.selected ? 'on' : ''}">
          <input type="radio" name="m3dSel" value="${esc(m.key)}" ${m.key === st.selected ? 'checked' : ''}>
          <span class="m3d-info"><b>${esc(m.name)}</b><small>${esc(m.summary || '')}${m.source === 'demo' ? ' · ejemplo' : ''}${m.source === 'r2' && model3dDate(m.uploadedAt) ? ` · subido ${esc(model3dDate(m.uploadedAt))}` : ''} · ${usage(m.key)} vivienda(s)</small></span>
          <span class="m3d-actions">
            <button type="button" class="btn g sm" data-m3d-preview="${esc(m.key)}">Previsualizar</button>
            ${m.source === 'r2' ? `<button type="button" class="btn g sm m3d-del" data-m3d-del="${esc(m.key)}" aria-label="Eliminar el modelo ${esc(nameOf(m.key))}">Eliminar</button>` : ''}
          </span>
        </label>`).join('')}
    </div>

    <div class="m3d-upload">
      <label class="btn g sm" style="cursor:pointer">Subir modelo (.json)<input type="file" id="m3dFile" accept=".json,application/json" hidden></label>
      <span class="m" id="m3dUploadMsg" role="status" style="font-size:.8rem">Máx. 1 MB. Se comprueba antes de subirlo.</span>
    </div>

    ${sel ? `
    <h4 style="margin:16px 0 6px;font-size:.92rem">Viviendas con «${esc(nameOf(sel.key))}»</h4>
    <div class="m3d-units" id="m3dUnits">
      ${groups.length ? groups.map((g, gi) => `
        <fieldset class="m3d-group">
          <legend><label><input type="checkbox" data-m3d-group="${gi}" ${g.units.every(u => st.checked.has(u.ref)) ? 'checked' : ''}> <b>${esc(g.typo)}</b> <span class="m">· ${esc(g.promoName)} · ${g.units.length}</span></label></legend>
          <div class="m3d-refs">
            ${g.units.map(u => {
              const cur = normalizeModel3dRef(u.model3d);
              const other = cur && cur.key !== st.selected ? ` <small class="m" title="Se sustituirá si la marcas">(tiene ${esc(nameOf(cur.key))})</small>` : '';
              return `<label><input type="checkbox" data-m3d-ref="${esc(u.ref)}" data-m3d-g="${gi}" ${st.checked.has(u.ref) ? 'checked' : ''}> ${esc(u.ref)}${other}</label>`;
            }).join('')}
          </div>
        </fieldset>`).join('') : '<p class="m">No hay viviendas en el inventario.</p>'}
    </div>` : ''}

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap">
      <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
      ${sel ? '<button type="button" class="btn sm" id="m3dSaveBtn">Guardar asignación</button>' : ''}
    </div>`;
  if (!dlg.open) safeShowModal(dlg);

  dlg.querySelectorAll('input[name="m3dSel"]').forEach(r => {
    r.onchange = () => openModel3dManager({ selected: r.value, checked: null });
  });
  dlg.querySelectorAll('[data-m3d-preview]').forEach(btn => {
    btn.onclick = async e => {
      e.preventDefault();
      const ref = lib.find(m => m.key === btn.dataset.m3dPreview);
      if (ref) await previewModel3d(ref, { container: dlg });
    };
  });
  dlg.querySelectorAll('[data-m3d-del]').forEach(btn => {
    btn.onclick = async e => {
      e.preventDefault();
      e.stopPropagation();
      const ref = lib.find(m => m.key === btn.dataset.m3dDel);
      if (!ref || ref.source !== 'r2') return;
      const label = nameOf(ref.key);
      const inUse = unitsWith(ref.key);
      // «En uso» = las viviendas marcadas ahora en la lista (si es el modelo abierto) o las que lo tienen guardado
      const marked = ref.key === st.selected ? [...st.checked] : inUse.map(u => u.ref);
      const refsTxt = marked.length > 8 ? `${marked.slice(0, 8).join(', ')}… (+${marked.length - 8})` : marked.join(', ');
      const msg = marked.length
        ? `⚠ El modelo «${label}» está en uso en ${marked.length} vivienda${marked.length === 1 ? '' : 's'}: ${refsTxt}.\n\nSi lo eliminas, ${marked.length === 1 ? 'esa vivienda dejará' : 'esas viviendas dejarán'} de mostrar «Ver en 3D».\n\n¿Eliminarlo de todas formas?`
        : `¿Eliminar el modelo «${label}»?\n\nSe borrará el archivo de la nube. No se puede deshacer.`;
      if (!window.confirm(msg)) return;
      btn.disabled = true;
      btn.textContent = 'Eliminando…';
      try {
        // Primero se quita de las viviendas; así ninguna queda apuntando a un archivo borrado
        if (inUse.length) await writeModel3dToUnits(inUse, null);
      } catch (err) {
        reportCloudWriteError('la eliminación del modelo 3D', err);
        openModel3dManager(st);
        return;
      }
      const fileDeleted = await deleteCertPdfObject(ref.key);
      model3dSessionLibrary.delete(ref.key);
      if (inUse.length) refreshAllPropertyViews();
      notify(fileDeleted
        ? `Modelo «${label}» eliminado${inUse.length ? ` y quitado de ${inUse.length} vivienda${inUse.length === 1 ? '' : 's'}` : ''}`
        : `Modelo quitado de las viviendas, pero no se pudo borrar el archivo de la nube. Inténtalo más tarde.`);
      openModel3dManager(ref.key === st.selected ? { selected: '', checked: null } : st);
    };
  });
  const units = $('m3dUnits');
  if (units) {
    units.onchange = e => {
      const t = e.target;
      if (t.dataset.m3dGroup !== undefined) {
        units.querySelectorAll(`[data-m3d-g="${t.dataset.m3dGroup}"]`).forEach(cb => {
          cb.checked = t.checked;
          if (t.checked) st.checked.add(cb.dataset.m3dRef); else st.checked.delete(cb.dataset.m3dRef);
        });
      } else if (t.dataset.m3dRef) {
        if (t.checked) st.checked.add(t.dataset.m3dRef); else st.checked.delete(t.dataset.m3dRef);
        const all = [...units.querySelectorAll(`[data-m3d-g="${t.dataset.m3dG}"]`)];
        const head = units.querySelector(`[data-m3d-group="${t.dataset.m3dG}"]`);
        if (head) head.checked = all.every(cb => cb.checked);
      }
    };
  }
  $('m3dFile').onchange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const msg = $('m3dUploadMsg');
    msg.textContent = 'Comprobando y subiendo el modelo…';
    try {
      const ref = await uploadModel3dFile(file);
      model3dSessionLibrary.set(ref.key, ref);
      notify(`Modelo «${ref.name}» subido. Marca sus viviendas y pulsa «Guardar asignación».`);
      openModel3dManager({ selected: ref.key, checked: null });
    } catch (err) {
      msg.textContent = err.message || 'No se pudo subir el modelo.';
      msg.style.color = 'var(--err, #b42318)';
    }
  };
  const saveBtn = $('m3dSaveBtn');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const toAdd = [];
      const toRemove = [];
      S.V.forEach(u => {
        if (u.deleted || !isValidDocKey(u.ref)) return;
        const has = normalizeModel3dRef(u.model3d)?.key === sel.key;
        const want = st.checked.has(u.ref);
        if (want && !has) toAdd.push(u);
        else if (!want && has) toRemove.push(u);
      });
      const total = toAdd.length + toRemove.length;
      if (!total) { notify('No hay cambios que guardar'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando…';
      try {
        if (toAdd.length) await writeModel3dToUnits(toAdd, sel);
        if (toRemove.length) await writeModel3dToUnits(toRemove, null);
        model3dSessionLibrary.delete(sel.key);
        notify(`Recorrido 3D actualizado en ${total} vivienda(s)`);
        dlg.close();
        refreshAllPropertyViews();
      } catch (err) {
        reportCloudWriteError('la asignación de recorridos 3D', err);
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar asignación';
      }
    };
  }
}

/** Borra del almacenamiento un PDF que ya no se usa (sustituido, eliminado o subido y no guardado). */
async function deleteCertPdfObject(key) {
  if (!key) return true;
  try {
    if (!fbAuth.currentUser) return false;
    const res = await fetch(PHOTO_UPLOAD_ENDPOINT, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, idToken: await fbAuth.currentUser.getIdToken() })
    });
    if (!res.ok) console.warn('No se pudo borrar el PDF antiguo del almacenamiento:', key, res.status);
    return res.ok;
  } catch (err) {
    console.warn('No se pudo borrar el PDF antiguo del almacenamiento:', key, err);
    return false;
  }
}

/**
 * Editor de certificado energético reutilizable (promoción = global, vivienda = individual).
 * Los cambios de PDF quedan en espera hasta «Guardar»: commit() borra los PDF sustituidos o
 * eliminados; rollback() borra los subidos que no llegaron a guardarse. Así no quedan archivos
 * huérfanos ni datos a medias si algo falla.
 */
function createCertEditor(prefix, initialCert, { scope = 'unit' } = {}) {
  const init = normalizeEnergyCert(initialCert, scope);
  let pdf = init?.pdf || null;
  let persistedKey = pdf?.source === 'r2' ? pdf.key : '';
  const sessionUploads = new Set();
  let busy = false;
  let pdfChanged = false;
  const opt = (cur, l) => `<option value="${l}" ${cur === l ? 'selected' : ''}>${l}</option>`;
  const num = v => (v === null || v === undefined ? '' : String(v));
  const html = `
    <div class="cert-fields">
      <div class="edit-grid">
        <label>Calificación de consumo
          <select id="${prefix}Consumo"><option value="">— Sin indicar —</option>${CEE_LETTERS.map(l => opt(init?.consumo || '', l)).join('')}</select>
        </label>
        <label>Consumo de energía (kWh/m²·año)
          <input id="${prefix}ConsumoVal" type="number" min="0" max="9999" step="0.01" value="${esc(num(init?.consumoValor))}" placeholder="Opcional">
        </label>
        <label>Calificación de emisiones
          <select id="${prefix}Emisiones"><option value="">— Sin indicar —</option>${CEE_LETTERS.map(l => opt(init?.emisiones || '', l)).join('')}</select>
        </label>
        <label>Emisiones (kg CO₂/m²·año)
          <input id="${prefix}EmisionesVal" type="number" min="0" max="9999" step="0.01" value="${esc(num(init?.emisionesValor))}" placeholder="Opcional">
        </label>
      </div>
      <div class="edit-grid">
        <label>Nº de registro (opcional)
          <input id="${prefix}Registro" maxlength="80" value="${esc(init?.registro || '')}" placeholder="Ej. 2026/12345">
        </label>
        <label>Fecha de emisión (opcional)
          <input id="${prefix}Fecha" type="date" value="${esc(init?.fecha || '')}">
        </label>
      </div>
      <div class="edit-checks"><label><input type="checkbox" id="${prefix}Prov" ${init?.provisional ? 'checked' : ''}> Certificado <b>provisional</b> (en proyecto o en construcción)</label></div>
      <div class="cert-pdf" id="${prefix}PdfBox" aria-live="polite"></div>
    </div>`;

  const renderPdf = (msg = '', isErr = false) => {
    const box = $(`${prefix}PdfBox`);
    if (!box) return;
    const note = msg ? `<p class="cert-pdf-msg ${isErr ? 'err' : ''}">${esc(msg)}</p>` : '';
    if (busy) {
      box.innerHTML = `<div class="cert-pdf-row"><span class="cert-spinner" aria-hidden="true"></span><b>Subiendo PDF…</b></div>`;
      return;
    }
    if (pdf) {
      const href = certPdfHref(pdf);
      box.innerHTML = `
        <div class="cert-pdf-row">
          <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
          <div class="cert-pdf-info"><b>${esc(pdf.name)}</b><small>${pdf.source === 'link' ? 'Enlace externo' : `Documento subido${pdf.size ? ` · ${formatFileSize(pdf.size)}` : ''}`}${pdfChanged ? ' · <em>se guardará al pulsar Guardar</em>' : ''}</small></div>
        </div>
        <div class="cert-pdf-actions">
          <a class="btn g sm" href="${esc(href)}" target="_blank" rel="noopener">Ver</a>
          <a class="btn g sm" href="${esc(href)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">Descargar</a>
          <label class="btn g sm" style="margin:0;cursor:pointer">Sustituir PDF<input type="file" id="${prefix}PdfFile" accept="application/pdf,.pdf" hidden></label>
          <button type="button" class="btn bad sm" id="${prefix}PdfDel">Eliminar PDF</button>
        </div>${note}`;
    } else {
      box.innerHTML = `
        <div class="cert-pdf-actions">
          <label class="btn sm" style="margin:0;cursor:pointer">${ICO('download')} Subir PDF del certificado<input type="file" id="${prefix}PdfFile" accept="application/pdf,.pdf" hidden></label>
          <span class="m" style="font-size:.76rem">Máx. 15 MB</span>
        </div>
        <div class="cert-pdf-link">
          <input type="url" id="${prefix}PdfUrl" placeholder="o pega un enlace https al PDF (opcional)">
          <button type="button" class="btn g sm" id="${prefix}PdfUrlBtn">Usar enlace</button>
        </div>${note}`;
    }
    const fileIn = $(`${prefix}PdfFile`);
    if (fileIn) fileIn.onchange = async ev => {
      const f = ev.target.files?.[0];
      ev.target.value = '';
      if (!f || busy) return;
      busy = true;
      renderPdf();
      try {
        const up = await uploadCertPdf(f);
        sessionUploads.add(up.key);
        pdf = up;
        pdfChanged = true;
        busy = false;
        renderPdf('PDF subido correctamente.');
      } catch (err) {
        busy = false;
        renderPdf(err.message || 'No se pudo subir el PDF.', true);
      }
    };
    const delBtn = $(`${prefix}PdfDel`);
    if (delBtn) delBtn.onclick = () => {
      if (!window.confirm(`¿Eliminar el PDF «${pdf.name}» del certificado?\n\nEl archivo se borrará definitivamente al pulsar «Guardar». Si cancelas la edición, se conservará.`)) return;
      pdf = null;
      pdfChanged = true;
      renderPdf('PDF quitado: se eliminará al guardar.');
    };
    const urlBtn = $(`${prefix}PdfUrlBtn`);
    if (urlBtn) urlBtn.onclick = () => {
      const val = $(`${prefix}PdfUrl`).value.trim();
      const linkPdf = normalizeCertPdf({ url: val, name: decodeURIComponent(val.split('/').pop().split('?')[0] || '') || 'certificado-energetico.pdf', source: 'link', uploadedAt: new Date().toISOString(), uploadedBy: S.CURRENT_USER?.email || '' });
      if (!linkPdf || !/^https:\/\//i.test(val)) { renderPdf('El enlace debe ser una dirección https:// válida.', true); return; }
      pdf = linkPdf;
      pdfChanged = true;
      renderPdf('Enlace añadido: se guardará al pulsar Guardar.');
    };
  };

  const fieldValue = id => $(`${prefix}${id}`)?.value ?? '';
  return {
    html,
    bind() { renderPdf(); },
    isBusy: () => busy,
    /** Certificado tal como se guardará (null si no hay ningún dato). */
    getValue() {
      return normalizeEnergyCert({
        provisional: Boolean($(`${prefix}Prov`)?.checked),
        consumo: fieldValue('Consumo'),
        emisiones: fieldValue('Emisiones'),
        consumoValor: fieldValue('ConsumoVal'),
        emisionesValor: fieldValue('EmisionesVal'),
        registro: fieldValue('Registro'),
        fecha: fieldValue('Fecha'),
        pdf
      }, scope);
    },
    /** Tras guardar en Firestore: borra los PDF que ya no se usan. keepPdf=false → el certificado se dejó de usar. */
    async commit({ keepPdf = true } = {}) {
      const currentKey = keepPdf && pdf?.source === 'r2' ? pdf.key : '';
      const stale = [...sessionUploads, persistedKey].filter(k => k && k !== currentKey);
      sessionUploads.clear();
      persistedKey = currentKey;
      pdfChanged = false;
      await Promise.all([...new Set(stale)].map(deleteCertPdfObject));
    },
    /** Sin guardar: borra solo los PDF subidos en esta edición (el guardado anterior queda intacto). */
    async rollback() {
      const stale = [...sessionUploads].filter(k => k && k !== persistedKey);
      sessionUploads.clear();
      await Promise.all(stale.map(deleteCertPdfObject));
    }
  };
}

/** Resumen de un certificado (para mostrar el heredado de la promoción dentro del editor de vivienda). */
function certSummaryHtml(cert) {
  if (!cert) return '<span class="m">La promoción todavía no tiene certificado global: la vivienda se mostrará como <b>certificado pendiente</b>.</span>';
  const parts = [
    cert.consumo ? `Consumo <b class="cee-letter cee-${cert.consumo}">${cert.consumo}</b>${cert.consumoValor !== null ? ` ${String(cert.consumoValor).replace('.', ',')} kWh/m²·año` : ''}` : '',
    cert.emisiones ? `Emisiones <b class="cee-letter cee-${cert.emisiones}">${cert.emisiones}</b>${cert.emisionesValor !== null ? ` ${String(cert.emisionesValor).replace('.', ',')} kg CO₂/m²·año` : ''}` : ''
  ].filter(Boolean);
  return `${parts.join(' · ') || 'Sin calificación indicada'}${cert.pdf ? ` · <a href="${esc(certPdfHref(cert.pdf))}" target="_blank" rel="noopener">Ver PDF</a>` : ' · <span class="m">sin PDF</span>'}`;
}

function estimateInlinePhotoBytes(photos) {
  return (photos || []).reduce((sum, p) => {
    const src = String(p?.src || '');
    return sum + (src.startsWith('data:') ? src.length : 0);
  }, 0);
}

let VISITS_REFRESH_TRIED_AT = 0;   // último intento de refresco automático (evita bucles si falla)

/** Admin: asigna un hueco a una vivienda de una candidatura (crea la invitación si no existe). */
async function openAdminAssignSlotModal(sol, ref, onDone = null) {
  if (!isVerifiedAdmin() || !sol) return;
  await loadVisitsForAdmin();   // huecos libres reales en este momento
  const inv = await ensureVisitInvite(sol, ref);
  if (!inv) return;
  const nowMs = Date.now();
  const free = S.VISIT_SLOTS
    .filter(sl => sl.promoId === inv.promoId && !sl.booked && slotStartMs(sl) > nowMs)
    .sort((a, b) => slotStartMs(a) - slotStartMs(b));
  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.remove('wide');
  const byDay = groupSlotsByDate(free);
  dlg.innerHTML = `
    <h3>Asignar visita · ${esc(inv.ref)}</h3>
    <p class="m" style="margin-top:6px">${esc(sol.nombre || '')} · ${esc(inv.unitLabel || '')}${inv.slotLabel ? `<br>Visita actual: <b>${esc(inv.slotLabel)}</b>` : ''}</p>
    ${free.length ? `
      <label style="margin-top:10px">Hueco libre
        <select id="assignSlotSel">${[...byDay.entries()].map(([date, list]) => `<optgroup label="${esc(formatVisitDate(date))}">${list.map(sl => `<option value="${esc(sl.id)}">${esc(sl.time)}</option>`).join('')}</optgroup>`).join('')}</select>
      </label>
      ${hasLiveSyncForVisits() && sol.email ? `<label class="confirm-check"><input type="checkbox" id="assignSendMail" ${getAutoEmailEnabled() ? 'checked' : ''}><span>Enviar confirmación por correo a <b>${esc(sol.email)}</b></span></label>` : ''}`
      : `<p class="m" style="margin-top:10px">No hay huecos libres en esta promoción. Créalos en <a href="#admin/visitas" data-close-dlg>Visitas</a>.</p>`}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
      <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
      ${free.length ? '<button type="button" class="btn sm" id="assignSlotBtn">Asignar visita</button>' : ''}
    </div>`;
  safeShowModal(dlg);
  const btn = $('assignSlotBtn');
  if (!btn) return;
  btn.onclick = async () => {
    const slot = getSlotById($('assignSlotSel').value);
    if (!slot) return;
    btn.disabled = true;
    try {
      await bookVisitSlot(inv, slot);
    } catch (err) {
      if (err?.code === 'visit-conflict') {
        notify(err.message);
        await loadVisitsForAdmin();
        dlg.close();
        if (typeof onDone === 'function') onDone();
      } else {
        btn.disabled = false;
        reportCloudWriteError('la reserva de la visita', err);
      }
      return;
    }
    const sel = (sol.selecciones || []).find(x => String(x.ref).toUpperCase() === String(ref).toUpperCase());
    if (sel) {
      sel.estado = SOL_STATES.VISIT_SCHEDULED;
      trackBgOp(cloudSaveSol(sol));
      if (getCfg().appsScriptUrl) {
        const viviendasEstados = (sol.selecciones || []).map(x => `${x.ref} (${normSolStatus(x.estado)})`).join(' | ');
        queueSheetUpsert(sol, { 6: getSolOverallStatus(sol), 14: viviendasEstados });
      }
    }
    if ($('assignSendMail')?.checked) {
      const prop = S.V.find(v => String(v.ref).toUpperCase() === String(ref).toUpperCase()) || null;
      sendStatusChangeEmail(sol, { ref, status: SOL_STATES.VISIT_SCHEDULED, prop });
    }
    dlg.close();
    notify(`Visita asignada: ${inv.slotLabel}`);
    if (typeof onDone === 'function') onDone();
  };
}

function buildCandidateReplyMessage(sol) {
  const firstName = String(sol?.nombre || '').trim().split(/\s+/)[0] || 'hola';
  const refs = (sol?.selecciones || []).map(x => x.ref).filter(Boolean).join(', ') || 'tu solicitud';
  const st = getSolOverallStatus(sol);
  const promo = getSolPromoLabel(sol);
  const base = getCfg().baseUrl;
  if (st === 'Aprobado') {
    return `Hola ${firstName}, somos el equipo de Deltacor Properties (${promo}). Tu candidatura ${sol.id} (${refs}) ha sido PRE-APROBADA. Ya tienes activo el acceso para subir tu documentación en Rentger desde «Área de clientes → Mis solicitudes» (${base}#area-clientes). ¿Tienes alguna duda?`;
  }
  return `Hola ${firstName}, somos el equipo de Deltacor Properties (${promo}). Hemos recibido tu candidatura ${sol.id} para ${refs} y estamos revisando tu solicitud. Te avisaremos en cuanto tengamos novedad. Puedes consultar el estado en ${base}#area-clientes.`;
}

let invBulkMode = false;            // Admin → Inventario: modo «Editar varias»
const invBulkDraft = new Map();     // referencia original → { campo: valor } pendientes de guardar

let visitAdminPromo = '';   // Admin → Visitas: promoción seleccionada
let visitAdminMonth = '';   // 'YYYY-MM'
let visitAdminDay = '';     // 'YYYY-MM-DD'
let visitGenPrefs = { start: '10:00', end: '13:00', step: String(VISIT_DEFAULT_DURATION), dur: String(VISIT_DEFAULT_DURATION), repeat: '0' };  // último horario usado en el generador

/* ==========================================================================
   MODALES DE GESTIÓN DE PROMOCIONES (Solo Admin)
   ========================================================================== */
function openPromoEditorModal(existingPromo = null, onSaved = null) {
  if (!isVerifiedAdmin()) return;
  const isNew = !existingPromo;
  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.add('wide');

  const curStatus = existingPromo?.status || 'nueva';
  const curIsNew = existingPromo ? Boolean(existingPromo.isNew) : true;
  const curFeatured = existingPromo ? Boolean(existingPromo.isFeatured) : false;
  const curVisible = existingPromo ? isPromoPublic(existingPromo) : true;
  let coverUrl = existingPromo?.coverUrl && isSafeImageSrc(existingPromo.coverUrl) ? existingPromo.coverUrl : '';
  const promoCertEd = createCertEditor('peCert', existingPromo?.energyCert, { scope: 'promo' });
  const inheritingUnits = existingPromo ? getAllPromoUnits(existingPromo.id).filter(u => u.ceeMode !== 'own').length : 0;

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
      <div>
        <h3>${isNew ? 'Añadir nueva promoción' : `Editar promoción · ${esc(existingPromo.name)}`}</h3>
        <p class="m" style="margin-top:2px">Organiza promociones actuales y futuras de Deltacor Properties, marca lanzamientos de obra nueva y elige cuál destaca en la portada de Inicio.</p>
      </div>
      <button type="button" class="icon-btn" id="peCloseX" aria-label="Cerrar">✕</button>
    </div>

    <form id="promoEditorForm" novalidate>
      <div class="edit-grid">
        <label>Nombre de la promoción *
          <input id="peName" required value="${esc(existingPromo?.name || '')}" placeholder="Ej. Residencial Alcorcón Norte">
        </label>
        <label>Ubicación / Municipio *
          <input id="peLocation" required value="${esc(existingPromo?.location || '')}" placeholder="Ej. Móstoles (Madrid)">
        </label>
        <label>Estado de comercialización *
          <select id="peStatus">
            <option value="nueva" ${curStatus === 'nueva' ? 'selected' : ''}>Nueva · Obra nueva</option>
            <option value="activa" ${curStatus === 'activa' ? 'selected' : ''}>En comercialización</option>
            <option value="usada" ${curStatus === 'usada' ? 'selected' : ''}>Usadas</option>
            <option value="construccion" ${curStatus === 'construccion' ? 'selected' : ''}>En preparación / Próximamente</option>
            <option value="oculta" ${curStatus === 'oculta' ? 'selected' : ''}>Oculta / Desactivada</option>
          </select>
        </label>
      </div>

      <div class="edit-grid">
        <label>Texto de entrega / fase
          <input id="peDelivery" value="${esc(existingPromo?.delivery || '')}" placeholder="Ej. Obra nueva · Entrega 2026">
        </label>
        <label>Bloques / tipologías (opcional)
          <input id="pePortals" value="${esc(existingPromo?.portalsLabel || '')}" placeholder="Ej. 3 Portales · 2, 3 y 4 dorm.">
        </label>
      </div>

      <div class="edit-checks">
        <label><input type="checkbox" id="peIsNew" ${curIsNew ? 'checked' : ''}> Anunciar como <b>NUEVA · OBRA NUEVA</b></label>
        <label><input type="checkbox" id="peFeatured" ${curFeatured ? 'checked' : ''}> ★ Marcar como <b>portada principal (Inicio)</b></label>
        <label><input type="checkbox" id="peVisible" ${curVisible ? 'checked' : ''}> Visible en la web pública y alzado</label>
      </div>

      <label>Resumen corto (aparece en la tarjeta de promoción, opcional)
        <textarea id="peSummary" rows="2" placeholder="Breve presentación comercial de esta promoción (si se deja vacío se genera uno automáticamente)...">${esc(existingPromo?.summary || '')}</textarea>
      </label>

      <label>Descripción ampliada (opcional)
        <textarea id="peDesc" rows="2" placeholder="Detalles sobre zonas comunes, ubicación, comunicaciones o memoria de calidades...">${esc(existingPromo?.description || '')}</textarea>
      </label>

      <div class="photo-mgr">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b style="font-size:.86rem">Imagen de portada de la promoción</b>
            <div class="m" style="font-size:.76rem">Sube un render o foto de fachada, o pega una URL. Si queda vacío se usará la fachada corporativa.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <label class="btn sm" style="margin:0;cursor:pointer">
              ${ICO('download')} Subir portada
              <input type="file" id="peCoverFile" accept="image/*" hidden>
            </label>
            <button type="button" class="btn g sm" id="peCoverReset">Usar imagen por defecto</button>
          </div>
        </div>
        <div style="margin-top:10px">
          <input type="url" id="peCoverUrl" value="${esc(coverUrl && !coverUrl.startsWith('data:') ? coverUrl : '')}" placeholder="https://... (URL de imagen de portada, opcional)" style="margin:0;padding:7px 10px;font-size:.8rem">
        </div>
        <div id="peCoverPreview" style="margin-top:10px"></div>
      </div>

      <fieldset class="cert-box cert-global">
        <legend>Certificado de eficiencia energética <span class="cert-tag global">Global de la promoción</span></legend>
        <p class="m" style="font-size:.78rem;margin:0 0 10px">Se aplica a todas las viviendas de la promoción que no tengan certificado individual${inheritingUnits ? ` (ahora: <b>${inheritingUnits}</b> vivienda${inheritingUnits === 1 ? '' : 's'})` : ''}. Al cambiarlo, se actualizan todas automáticamente.</p>
        ${promoCertEd.html}
      </fieldset>

      <div id="peError" style="color:var(--bad-tx);font-size:.82rem;font-weight:600;margin:10px 0" hidden></div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
        <button type="button" class="btn g sm" id="peCancelBtn">Cancelar</button>
        <button type="submit" class="btn sm" id="peSubmitBtn">${isNew ? 'Crear promoción' : 'Guardar promoción'}</button>
      </div>
    </form>`;

  safeShowModal(dlg);
  promoCertEd.bind();
  // Si se cierra sin guardar (Cancelar, ✕ o Esc), se borran los PDF subidos en esta edición
  let promoCertCommitted = false;
  dlg.addEventListener('close', () => { if (!promoCertCommitted) promoCertEd.rollback(); }, { once: true });

  const renderCoverPreview = () => {
    const src = coverUrl && isSafeImageSrc(coverUrl) ? coverUrl : (getPromoPhotos()[0]?.src || '');
    $('peCoverPreview').innerHTML = src
      ? `<img src="${esc(src)}" alt="Vista previa portada" decoding="async" style="width:100%;max-height:190px;object-fit:cover;border-radius:4px;border:1px solid var(--line);display:block">`
      : '';
  };
  renderCoverPreview();

  $('peStatus').onchange = () => {
    const st = $('peStatus').value;
    if (st === 'oculta') $('peVisible').checked = false;
    else $('peVisible').checked = true;
    if (st === 'nueva') $('peIsNew').checked = true;
    else if (st === 'usada') $('peIsNew').checked = false;
  };
  $('peIsNew').onchange = () => {
    if (!$('peIsNew').checked && $('peStatus').value === 'nueva') {
      $('peStatus').value = 'activa';
    } else if ($('peIsNew').checked && $('peStatus').value === 'usada') {
      $('peStatus').value = 'nueva';
    }
  };

  $('peCoverFile').onchange = async e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const dataUrl = await prepareImageForUpload(f, 1280, 0.8, 'promocion');
      if (dataUrl.length > 650000) {
        $('peError').textContent = 'La imagen supera el límite recomendado (~650 KB). Prueba otra imagen o pega una URL.';
        $('peError').hidden = false;
        return;
      }
      $('peError').hidden = true;
      coverUrl = dataUrl;
      $('peCoverUrl').value = '';
      renderCoverPreview();
      notify('Portada cargada');
    } catch (err) {
      $('peError').textContent = err.message || 'No se pudo procesar la imagen';
      $('peError').hidden = false;
    }
  };

  let peCoverTimer = 0;
  $('peCoverUrl').oninput = () => {
    const val = $('peCoverUrl').value.trim();
    if (!val) { if (!coverUrl.startsWith('data:')) coverUrl = ''; }
    else if (isSafeImageSrc(val)) coverUrl = val;
    clearTimeout(peCoverTimer);
    peCoverTimer = setTimeout(renderCoverPreview, 220);
  };

  $('peCoverReset').onclick = () => {
    coverUrl = '';
    $('peCoverUrl').value = '';
    renderCoverPreview();
  };

  const closePromoModal = () => { dlg.classList.remove('wide'); dlg.close(); };
  $('peCloseX').onclick = closePromoModal;
  $('peCancelBtn').onclick = closePromoModal;

  let savingPromo = false;
  let assignedPromoId = existingPromo?.id || null;
  const prevPromoName = existingPromo ? String(existingPromo.name || '').trim() : '';

  $('promoEditorForm').onsubmit = async e => {
    e.preventDefault();
    if (savingPromo) return;
    $('peError').hidden = true;
    const name = $('peName').value.trim();
    const location = $('peLocation').value.trim();
    const status = $('peStatus').value;
    const delivery = $('peDelivery').value.trim();
    const portalsLabel = $('pePortals').value.trim();
    const isNewLaunch = status === 'usada' ? false : $('peIsNew').checked;
    const isFeatured = Boolean($('peFeatured')?.checked);
    const visible = status === 'oculta' ? false : $('peVisible').checked;
    const rawSummary = $('peSummary').value.trim();
    const summary = rawSummary || (status === 'usada' ? `Inmuebles usados en alquiler directo en ${location}.` : `Promoción residencial de obra nueva en ${location}.`);
    const description = $('peDesc').value.trim();
    const urlInput = $('peCoverUrl').value.trim();
    const finalCover = urlInput ? urlInput : coverUrl;

    if (name.length < 2) { $('peError').textContent = 'Indica el nombre de la promoción.'; $('peError').hidden = false; $('peName').focus(); return; }
    if (location.length < 2) { $('peError').textContent = 'Indica la ubicación de la promoción.'; $('peError').hidden = false; $('peLocation').focus(); return; }
    if (finalCover && !isSafeImageSrc(finalCover)) { $('peError').textContent = 'La URL de portada debe empezar por https:// o http://'; $('peError').hidden = false; return; }
    if (promoCertEd.isBusy()) { $('peError').textContent = 'Espera a que termine de subirse el PDF del certificado.'; $('peError').hidden = false; return; }
    const energyCert = promoCertEd.getValue();

    let promoId = assignedPromoId;
    if (!promoId) {
      if (/cadmia/i.test(name) && !S.PROMOS.some(p => p.id === 'cadmia')) {
        promoId = 'cadmia';
      } else {
        const baseSlug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28).replace(/-+$/g, '') || 'promo';
        promoId = baseSlug;
        let idx = 2;
        while (S.PROMOS.some(p => p.id === promoId)) { promoId = `${baseSlug}-${idx++}`; }
      }
      assignedPromoId = promoId;
    }

    const baseExisting = S.PROMOS.find(p => p.id === promoId) || existingPromo;
    const maxOrder = S.PROMOS.reduce((m, p) => Math.max(m, Number(p.order) || 0), 0);
    const updated = normalizePromo({
      ...(baseExisting || {}),
      id: promoId,
      name,
      location,
      status: visible ? status : 'oculta',
      isNew: isNewLaunch,
      isFeatured,
      visible,
      delivery,
      portalsLabel,
      summary,
      description,
      coverUrl: finalCover,
      energyCert,
      order: baseExisting ? Number(baseExisting.order || 1) : (maxOrder + 1)
    });
    delete updated.deleted;

    const toSave = new Map();
    if (isFeatured) {
      S.PROMOS.forEach(p => {
        if (p.id !== promoId && p.isFeatured) {
          p.isFeatured = false;
          toSave.set(p.id, p);
        }
      });
    }

    const existingIdx = S.PROMOS.findIndex(p => p.id === promoId);
    let savedPromo;
    if (existingIdx >= 0) {
      Object.assign(S.PROMOS[existingIdx], updated);
      if (!updated.energyCert) delete S.PROMOS[existingIdx].energyCert;
      savedPromo = S.PROMOS[existingIdx];
    } else {
      S.PROMOS.push(updated);
      savedPromo = updated;
    }
    sortPromos(S.PROMOS);
    savePromos();

    toSave.set(savedPromo.id, savedPromo);
    // Garantizar que promociones previas (como Residencial Cadmia) también existan en Cloud Firestore
    S.PROMOS.forEach(p => {
      if (!FIRESTORE_PROMO_IDS.has(String(p.id))) {
        toSave.set(p.id, p);
      }
    });

    savingPromo = true;
    const subBtn = $('peSubmitBtn');
    const prevBtnTxt = subBtn ? subBtn.textContent : '';
    if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Guardando…'; }

    const saveResults = await Promise.all([...toSave.values()].map(async p => ({ id: p.id, ok: await cloudSavePromo(p) })));
    const mainSavedOk = Boolean(saveResults.find(r => r.id === savedPromo.id)?.ok);

    savingPromo = false;
    if (subBtn) { subBtn.disabled = false; subBtn.textContent = prevBtnTxt; }

    refreshAllPropertyViews();
    if (typeof onSaved === 'function') onSaved(savedPromo);

    if (!mainSavedOk) {
      $('peError').textContent = 'Guardado en este navegador, pero no se pudo escribir en Cloud Firestore. Revisa tu conexión o permisos de administrador y pulsa de nuevo para reintentar.';
      $('peError').hidden = false;
      return;
    }

    // Guardado en Firestore: ahora sí se borran los PDF sustituidos o eliminados
    promoCertCommitted = true;
    promoCertEd.commit();
    closePromoModal();
    notify(isNew
      ? `Promoción «${name}» creada y guardada en Firestore${isFeatured ? ' (portada)' : ''}`
      : `Promoción «${name}» guardada en Firestore${isFeatured ? ' (portada)' : ''}`);

    if (getCfg().appsScriptUrl) {
      const cleanNew = sanitizeSheetName(name);
      const cleanPrev = prevPromoName ? sanitizeSheetName(prevPromoName) : '';
      const renamed = !isNew && Boolean(cleanPrev) && cleanPrev.toLowerCase() !== cleanNew.toLowerCase();
      if (isNew || renamed) {
        enqueueSheetOp('ensure_promo_sheet', cleanNew, renamed ? { oldName: cleanPrev } : {}, sheetRes => {
          if (!sheetRes || sheetRes.skipped) return;
          if (sheetRes.outdatedScript) {
            notify('Promoción guardada, pero actualiza Google Apps Script a v5.0 («Nueva versión») para crear/renombrar/borrar hojas por promoción automáticamente.');
          } else if (sheetRes.ok) {
            if (sheetRes.data?.renamed) {
              notify(`Pestaña de Excel renombrada automáticamente a «${cleanNew}»`);
            } else if (renamed && sheetRes.data && Number(sheetRes.data.version || 0) < 4.3) {
              notify(`Hoja «${cleanNew}» creada en Excel (actualiza Apps Script a v5.0 para renombrado, borrado y emails automáticos)`);
            } else if (isNew || sheetRes.data?.created) {
              notify(`Hoja «${cleanNew}» creada automáticamente en Google Sheets`);
            }
          }
        });
      }
    }
  };
}

function openDeletePromoModal(promo, onDeleted = null) {
  if (!isVerifiedAdmin() || !promo) return;
  if (S.PROMOS.length <= 1) {
    notify('Debe existir al menos una promoción activa en el portal.');
    return;
  }
  const linkedUnits = getAllPromoUnits(promo.id);
  const otherPromos = S.PROMOS.filter(p => p.id !== promo.id);
  const cleanSheetToDelete = sanitizeSheetName(promo.name);
  const hasSheetsSync = Boolean(getCfg().appsScriptUrl);
  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.remove('wide');
  const uWord = linkedUnits.length === 1 ? 'vivienda' : 'viviendas';
  dlg.innerHTML = `
    <h3>Eliminar promoción · ${esc(promo.name)}</h3>
    <p class="m" style="margin-top:6px">Se eliminará la promoción <b>${esc(promo.name)}</b> (${esc(promo.location)})${hasSheetsSync ? ` y su pestaña <b>«${esc(cleanSheetToDelete)}»</b> en Google Sheets` : ''}.</p>
    ${linkedUnits.length ? `
      <div style="margin:12px 0;padding:12px;border-radius:6px;background:var(--card2);border:1px solid var(--line);font-size:.83rem">
        <div style="font-weight:700;margin-bottom:8px;color:var(--tx)">Esta promoción tiene ${linkedUnits.length} ${uWord} asociada${linkedUnits.length === 1 ? '' : 's'}. ¿Qué quieres hacer con ellas?</div>
        <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;margin:0 0 8px;font-weight:600;color:var(--tx)">
          <input type="radio" name="delPromoUnitsAction" id="delPromoOptMove" value="move" checked style="width:auto;margin-top:3px">
          <span>Añadir / mover las ${linkedUnits.length} ${uWord} a otra promoción</span>
        </label>
        <div id="delPromoTargetWrap" style="margin:0 0 10px 24px">
          <select id="delPromoTarget" style="margin:0;background:var(--card);color:var(--tx)">
            ${otherPromos.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.location)})</option>`).join('')}
            <option value="${SIN_PROMO_ID}">Dejarlas como viviendas independientes (sin promoción)</option>
          </select>
        </div>
        <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;margin:0;font-weight:600;color:var(--bad-tx)">
          <input type="radio" name="delPromoUnitsAction" id="delPromoOptDelete" value="delete" style="width:auto;margin-top:3px">
          <span>Eliminar también todas las ${linkedUnits.length} ${uWord} de esta promoción</span>
        </label>
        <div id="delPromoDeleteWarn" hidden style="margin:8px 0 0 24px;padding:8px 10px;border-radius:4px;background:var(--bad-bg);color:var(--bad-tx);font-size:.78rem">
          Atención: las ${linkedUnits.length} ${uWord} se eliminarán definitivamente del inventario y de Cloud Firestore.
        </div>
      </div>` : ''}
    <label class="confirm-check" style="background:var(--bad-bg);color:var(--bad-tx);padding:9px 10px;border-radius:4px;border:1px solid rgba(239,68,68,.3)">
      <input type="checkbox" id="delPromoVerifyChk">
      <span id="delPromoConfirmText">Confirmo que deseo eliminar esta promoción${linkedUnits.length ? ` y mover sus ${linkedUnits.length} ${uWord} a otra promoción` : ''}${hasSheetsSync ? ' y borrar su hoja del Excel' : ''}.</span>
    </label>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
      <button type="button" class="btn g sm" id="delPromoCancelBtn">Cancelar</button>
      <button type="button" class="btn bad sm" id="delPromoConfirmBtn" disabled>Eliminar promoción</button>
    </div>`;
  safeShowModal(dlg);

  const getUnitsAction = () => ($('delPromoOptDelete')?.checked ? 'delete' : 'move');
  const syncDeletePromoChoiceUi = (resetCheck = false) => {
    const mode = getUnitsAction();
    if ($('delPromoTargetWrap')) $('delPromoTargetWrap').hidden = mode === 'delete';
    if ($('delPromoTarget')) $('delPromoTarget').disabled = mode === 'delete';
    if ($('delPromoDeleteWarn')) $('delPromoDeleteWarn').hidden = mode !== 'delete';
    if ($('delPromoConfirmText') && linkedUnits.length) {
      const targetOpt = $('delPromoTarget')?.selectedOptions?.[0]?.textContent || 'la promoción seleccionada';
      $('delPromoConfirmText').textContent = mode === 'delete'
        ? `Confirmo que deseo eliminar esta promoción y borrar definitivamente sus ${linkedUnits.length} ${uWord}${hasSheetsSync ? ' (y su hoja del Excel)' : ''}.`
        : `Confirmo que deseo eliminar esta promoción y añadir sus ${linkedUnits.length} ${uWord} a ${targetOpt}${hasSheetsSync ? ' (y borrar su hoja del Excel)' : ''}.`;
    }
    if (resetCheck && $('delPromoVerifyChk')) {
      $('delPromoVerifyChk').checked = false;
      $('delPromoConfirmBtn').disabled = true;
    }
  };
  if ($('delPromoOptMove')) $('delPromoOptMove').onchange = () => syncDeletePromoChoiceUi(true);
  if ($('delPromoOptDelete')) $('delPromoOptDelete').onchange = () => syncDeletePromoChoiceUi(true);
  if ($('delPromoTarget')) $('delPromoTarget').onchange = () => syncDeletePromoChoiceUi(false);
  syncDeletePromoChoiceUi(false);

  $('delPromoVerifyChk').onchange = () => { $('delPromoConfirmBtn').disabled = !$('delPromoVerifyChk').checked; };
  $('delPromoCancelBtn').onclick = () => dlg.close();
  $('delPromoConfirmBtn').onclick = async () => {
    if (!$('delPromoVerifyChk').checked) return;
    const btn = $('delPromoConfirmBtn');
    btn.disabled = true;
    btn.textContent = 'Eliminando…';
    const unitsAction = getUnitsAction();
    const targetId = $('delPromoTarget')?.value || otherPromos[0]?.id || SIN_PROMO_ID;
    const targetPromoName = targetId === SIN_PROMO_ID ? STANDALONE_GROUP_NAME : (otherPromos.find(p => p.id === targetId)?.name || 'la promoción seleccionada');
    const plan = planPromoDeletion({
      promoId: promo.id,
      units: S.V,
      action: unitsAction,
      targetPromoId: targetId
    });
    const reassignedRefs = new Set();
    const ops = [];
    if (plan.mode === 'delete' && plan.deletedUnits.length) {
      plan.deletedUnits.forEach(u => {
        if (isValidDocKey(u.ref)) {
          ops.push({ type: 'delete', ref: doc(fbDb, 'viviendas', String(u.ref)) });
        }
      });
      S.V = plan.nextUnits;
      S.SEL = S.SEL.filter(r => !plan.deletedRefs.has(r));
      S.CMP = S.CMP.filter(r => !plan.deletedRefs.has(r));
      if (S.FAVS.some(r => plan.deletedRefs.has(r))) {
        S.FAVS = S.FAVS.filter(r => !plan.deletedRefs.has(r));
        saveFavs();
      }
      saveV();
    } else if (plan.mode === 'move' && plan.reassignedUnits.length) {
      linkedUnits.forEach(u => {
        u.promoId = targetId;
        // Como independientes conservan la ubicación que tenían por la promoción
        if (targetId === SIN_PROMO_ID && !String(u.ubicacion || '').trim()) u.ubicacion = String(promo.location || '').trim();
        reassignedRefs.add(String(u.ref || '').toUpperCase());
        if (isValidDocKey(u.ref)) {
          const clean = stripUndefinedDeep(u);
          delete clean.deleted;
          ops.push({ type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: clean });
        }
      });
      saveV();
    }
    S.PROMOS = S.PROMOS.filter(p => p.id !== promo.id);
    if (promo.isFeatured && S.PROMOS.length && !S.PROMOS.some(p => p.isFeatured)) {
      const fallback = S.PROMOS.find(p => p.id === targetId) || getPublicPromos()[0] || S.PROMOS[0];
      if (fallback) {
        fallback.isFeatured = true;
        if (isValidDocKey(fallback.id)) {
          const clean = stripUndefinedDeep(fallback);
          delete clean.deleted;
          ops.push({ type: 'set', ref: doc(fbDb, 'promociones', String(fallback.id)), data: clean });
        }
      }
    }
    S.PROMOS.forEach(p => {
      if (!FIRESTORE_PROMO_IDS.has(String(p.id)) && isValidDocKey(p.id)) {
        const clean = stripUndefinedDeep(p);
        delete clean.deleted;
        ops.push({ type: 'set', ref: doc(fbDb, 'promociones', String(p.id)), data: clean });
      }
    });
    savePromos();
    if (ops.length) {
      S.LOCAL_WRITE_EPOCH++;
      try {
        await commitFirestoreOpsBatched(ops);
        S.PROMOS.forEach(p => FIRESTORE_PROMO_IDS.add(String(p.id)));
      } catch (err) {
        reportCloudWriteError(plan.mode === 'delete' ? 'la eliminación de viviendas' : 'la reasignación de viviendas', err);
      }
    }
    await cloudDeletePromo(promo.id, promo);
    const orphanCertKeys = [
      promo.energyCert?.pdf?.source === 'r2' ? promo.energyCert.pdf.key : '',
      ...(plan.mode === 'delete'
        ? plan.deletedUnits.flatMap(u => [
            u.energyCert?.pdf?.source === 'r2' ? u.energyCert.pdf.key : '',
            u.planPdf?.source === 'r2' ? u.planPdf.key : ''
          ])
        : [])
    ].filter(Boolean);
    if (orphanCertKeys.length) {
      trackBgOp(Promise.all([...new Set(orphanCertKeys)].map(deleteCertPdfObject)));
    }
    if (S.activeCatalogPromo === promo.id) S.activeCatalogPromo = 'ALL';
    if (S.activeAlzadoPromo === promo.id) S.activeAlzadoPromo = targetId;
    if (S.adminInvPromo === promo.id) S.adminInvPromo = 'ALL';
    dlg.close();
    if (plan.mode === 'delete') {
      if (window.syncFavUi) syncFavUi();
      if (window.syncCmpUi) syncCmpUi();
      if (window.renderCompareBar) renderCompareBar();
    }
    refreshAllPropertyViews();
    if (typeof onDeleted === 'function') onDeleted(promo, plan);
    if (linkedUnits.length) {
      notify(plan.mode === 'delete'
        ? `Promoción «${promo.name}» y sus ${linkedUnits.length} ${uWord} eliminadas`
        : `Promoción «${promo.name}» eliminada y ${linkedUnits.length} ${uWord} añadidas a «${targetPromoName}»`);
    } else {
      notify(`Promoción «${promo.name}» eliminada`);
    }

    if (getCfg().appsScriptUrl && cleanSheetToDelete) {
      enqueueSheetOp('delete_promo_sheet', cleanSheetToDelete, {}, sheetRes => {
        if (!sheetRes || sheetRes.skipped) return;
        if (sheetRes.outdatedScript) {
          notify('Promoción borrada en la web. Actualiza Google Apps Script a v5.0 («Nueva versión») para borrar automáticamente su pestaña del Excel.');
        } else if (sheetRes.ok) {
          if (sheetRes.data?.deleted) {
            notify(`Pestaña «${cleanSheetToDelete}» eliminada automáticamente de Google Sheets`);
          } else if (sheetRes.data?.reason === 'last_sheet') {
            notify(`No se pudo eliminar «${cleanSheetToDelete}» en Excel porque es la única hoja del documento.`);
          }
        }
      });
      if (reassignedRefs.size) {
        const affectedSols = getActiveSols().filter(s =>
          Array.isArray(s.selecciones) && s.selecciones.some(x => reassignedRefs.has(String(x.ref || '').toUpperCase()))
        );
        if (affectedSols.length) {
          enqueueSheetOp('upsert_batch', affectedSols);
        }
      }
    }
  };
}

/* ==========================================================================
   MODAL DE ALTA MASIVA DE VIVIENDAS / NAVES EN BORRADOR (Solo Admin)
   Crea múltiples inmuebles asignados a una promoción en estado oculto/pendiente;
   no pueden activarse en la web pública hasta completar todos sus detalles.
   ========================================================================== */
function openBulkUnitsModal(defaultPromoId = null, onCreated = null) {
  if (!isVerifiedAdmin()) return;
  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.add('wide');

  const curPromoId = defaultPromoId && S.PROMOS.some(p => p.id === defaultPromoId)
    ? defaultPromoId
    : (S.PROMOS[0]?.id || 'cadmia');
  const existingRefs = S.V.map(u => u.ref);
  const initStart = computeNextStartNumber(existingRefs, 'REF-');

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
      <div>
        <h3>Crear varias viviendas o naves en lote</h3>
        <p class="m" style="margin-top:2px">Crea varias referencias de golpe en una promoción para rellenar sus detalles después.</p>
      </div>
      <button type="button" class="icon-btn" id="buCloseX" aria-label="Cerrar">✕</button>
    </div>

    <div style="margin-bottom:12px;padding:10px 12px;border-radius:6px;background:var(--warn-bg);color:var(--warn-tx);border:1px solid rgba(245,158,11,.45);font-size:.82rem">
      <b>Modo borrador seguro:</b> todas las viviendas creadas en lote se guardarán como <b>ocultas / pendientes de detalles</b> y <b>no se podrán activar en la web pública</b> hasta completar su ficha (nombre, portal, planta, renta, superficie y descripción).
    </div>

    <form id="bulkUnitsForm" novalidate>
      <div class="edit-grid">
        <label>Promoción destino *
          <select id="buPromo">
            ${S.PROMOS.map(p => `<option value="${esc(p.id)}" ${curPromoId === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.location)})</option>`).join('')}
            <option value="${SIN_PROMO_ID}" ${curPromoId === SIN_PROMO_ID ? 'selected' : ''}>— Sin promoción (viviendas independientes) —</option>
          </select>
        </label>
        <label>Tipo de inmueble *
          <select id="buTipo">
            <option value="piso" selected>Piso / Vivienda</option>
            <option value="nave">Nave</option>
          </select>
        </label>
        <label>Cantidad a crear (1–100) *
          <input id="buCount" type="number" min="1" max="100" step="1" required value="5">
        </label>
      </div>

      <div class="edit-grid">
        <label>Prefijo de referencia *
          <input id="buPrefix" required maxlength="14" value="REF-" placeholder="Ej. REF- o NAVE-">
        </label>
        <label>Número inicial *
          <input id="buStartNum" type="number" min="1" max="99999" step="1" required value="${initStart}">
        </label>
        <label>Estado inicial
          <select id="buSt">
            <option value="D" selected>Disponible</option>
            <option value="C">En preparación</option>
            <option value="P">Próximamente</option>
            <option value="R">Reservada</option>
          </select>
        </label>
      </div>

      <div class="edit-grid">
        <label><span id="buPortalLbl">Portal / Bloque común (opcional)</span>
          <input id="buPortal" maxlength="60" placeholder="Dejar vacío para rellenar luego">
        </label>
        <label>Planta común (opcional)
          <input id="buPlanta" type="number" min="0" max="30" step="1" placeholder="Opcional (0 = Bajo)">
        </label>
        <label><span id="buHabsLbl">Habitaciones comunes (opcional)</span>
          <input id="buHabs" type="number" min="1" max="10" step="1" placeholder="Opcional">
        </label>
      </div>

      <div id="buPreview" style="margin:10px 0;padding:10px 12px;border-radius:6px;background:var(--card2);border:1px solid var(--line);font-size:.8rem"></div>
      <div id="buError" style="color:var(--bad-tx);font-size:.82rem;font-weight:600;margin-bottom:10px" hidden></div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
        <button type="button" class="btn g sm" id="buCancelBtn">Cancelar</button>
        <button type="submit" class="btn sm" id="buSubmitBtn">${ICO('plus')} Crear borradores en lote</button>
      </div>
    </form>`;

  safeShowModal(dlg);

  let prefixTouched = false;
  let startTouched = false;

  const showErr = msg => {
    $('buError').textContent = msg;
    $('buError').hidden = !msg;
  };

  const renderPreview = () => {
    showErr('');
    const promoName = S.PROMOS.find(p => p.id === $('buPromo').value)?.name || 'Promoción';
    const tipo = $('buTipo').value === 'nave' ? 'nave' : 'piso';
    const count = Number($('buCount').value);
    const prefix = $('buPrefix').value.trim();
    const startNum = Number($('buStartNum').value);
    try {
      const preview = generateBulkDraftUnits({
        promoId: $('buPromo').value,
        count,
        prefix,
        startNum,
        existingRefs: S.V.map(u => u.ref),
        tipoInmueble: tipo,
        portal: $('buPortal').value,
        pl: $('buPlanta').value,
        h: $('buHabs').value,
        st: $('buSt').value
      });
      const sampleRefs = preview.length <= 6
        ? preview.map(u => u.ref).join(', ')
        : `${preview.slice(0, 4).map(u => u.ref).join(', ')} … ${preview[preview.length - 1].ref}`;
      $('buPreview').innerHTML = `Se crearán <b>${preview.length} ${tipo === 'nave' ? (preview.length === 1 ? 'nave' : 'naves') : (preview.length === 1 ? 'vivienda' : 'viviendas')} en borrador oculto</b> en <b>${esc(promoName)}</b>:<br><span style="color:var(--b1);font-weight:700">${esc(sampleRefs)}</span>`;
    } catch (err) {
      $('buPreview').innerHTML = `<span style="color:var(--bad-tx)">${esc(err.message)}</span>`;
    }
  };

  $('buTipo').onchange = () => {
    const isNave = $('buTipo').value === 'nave';
    $('buPortalLbl').textContent = isNave ? 'Nave / Módulo común (opcional)' : 'Portal / Bloque común (opcional)';
    $('buHabsLbl').textContent = isNave ? 'Despachos comunes (opcional)' : 'Habitaciones comunes (opcional)';
    $('buHabs').min = isNave ? '0' : '1';
    $('buHabs').max = isNave ? '20' : '10';
    if (!prefixTouched) {
      const nextPref = isNave ? 'NAVE-' : 'REF-';
      $('buPrefix').value = nextPref;
      if (!startTouched) $('buStartNum').value = String(computeNextStartNumber(S.V.map(u => u.ref), nextPref));
    }
    renderPreview();
  };
  $('buPrefix').oninput = () => {
    prefixTouched = true;
    if (!startTouched) {
      $('buStartNum').value = String(computeNextStartNumber(S.V.map(u => u.ref), $('buPrefix').value));
    }
    renderPreview();
  };
  $('buStartNum').oninput = () => { startTouched = true; renderPreview(); };
  $('buCount').oninput = renderPreview;
  $('buPromo').onchange = renderPreview;
  $('buPortal').oninput = renderPreview;
  $('buPlanta').oninput = renderPreview;
  $('buHabs').oninput = renderPreview;
  $('buSt').onchange = renderPreview;
  renderPreview();

  $('buCloseX').onclick = () => dlg.close();
  $('buCancelBtn').onclick = () => dlg.close();

  $('bulkUnitsForm').onsubmit = async e => {
    e.preventDefault();
    showErr('');
    const promoId = $('buPromo').value;
    const tipoInmueble = $('buTipo').value === 'nave' ? 'nave' : 'piso';
    const count = Number($('buCount').value);
    const prefix = $('buPrefix').value.trim();
    const startNum = Number($('buStartNum').value);
    const portal = $('buPortal').value.trim();
    const plRaw = $('buPlanta').value.trim();
    const hRaw = $('buHabs').value.trim();
    const st = $('buSt').value;

    let created;
    try {
      created = generateBulkDraftUnits({
        promoId,
        count,
        prefix,
        startNum,
        existingRefs: S.V.map(u => u.ref),
        tipoInmueble,
        portal,
        pl: plRaw === '' ? null : Number(plRaw),
        h: hRaw === '' ? null : Number(hRaw),
        st
      });
    } catch (err) {
      showErr(err.message);
      return;
    }

    const btn = $('buSubmitBtn');
    const prevTxt = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Creando lote…';

    const ops = [];
    const linkedPromo = S.PROMOS.find(p => p.id === promoId);
    if (linkedPromo && !FIRESTORE_PROMO_IDS.has(String(linkedPromo.id)) && isValidDocKey(linkedPromo.id)) {
      const cleanPromo = stripUndefinedDeep(linkedPromo);
      delete cleanPromo.deleted;
      ops.push({ type: 'set', ref: doc(fbDb, 'promociones', String(linkedPromo.id)), data: cleanPromo });
    }
    created.forEach(u => {
      if (isValidDocKey(u.ref)) {
        ops.push({ type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: stripUndefinedDeep(u) });
      }
    });

    S.V.push(...created);
    S.V.sort((a, b2) => String(a.ref || '').localeCompare(String(b2.ref || ''), 'es', { numeric: true }));
    saveV();

    let cloudOk = true;
    if (ops.length) {
      S.LOCAL_WRITE_EPOCH++;
      try {
        await commitFirestoreOpsBatched(ops);
        if (linkedPromo) FIRESTORE_PROMO_IDS.add(String(linkedPromo.id));
        S.FB_DB_ONLINE = true;
      } catch (err) {
        cloudOk = false;
        reportCloudWriteError('el lote de viviendas', err);
      }
    }

    btn.disabled = false;
    btn.innerHTML = prevTxt;

    refreshAllPropertyViews();
    if (typeof onCreated === 'function') onCreated(created, promoId);

    if (!cloudOk) {
      showErr('El lote se guardó en este navegador, pero falló la escritura en Cloud Firestore. Revisa tu conexión o permisos.');
      return;
    }

    dlg.close();
    const promoName = linkedPromo?.name || 'la promoción';
    notify(`${created.length} ${tipoInmueble === 'nave' ? 'naves' : 'viviendas'} creadas en borrador en «${promoName}». Completa sus detalles para activarlas.`);
  };
}

/* ==========================================================================
   MODAL COMPLETO DE EDICIÓN / ALTA DE VIVIENDAS (Solo Admin)
   ========================================================================== */
function openUnitEditorModal(existingUnit = null, onSaved = null, defaultPromoId = null) {
  if (!isVerifiedAdmin()) return;
  const isNew = !existingUnit;
  const isDraft = Boolean(existingUnit?.needsDetails);
  const baseRef = isNew ? getNextUnitRef() : existingUnit.ref;
  const unitPhotos = isNew ? [] : getUnitCustomPhotos(existingUnit).map(p => ({ ...p }));
  let clearToDemo = false;

  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.add('wide');

  const curPromoId = existingUnit?.promoId || defaultPromoId || (S.adminInvPromo !== 'ALL' ? S.adminInvPromo : (S.PROMOS[0]?.id || 'cadmia'));
  const curTipo = existingUnit && isNaveUnit(existingUnit) ? 'nave' : 'piso';
  const curOri = existingUnit?.ori || 'Sur';
  const curSt = existingUnit?.st || 'D';
  const curAsc = existingUnit?.asc === true ? 'si' : existingUnit?.asc === false ? 'no' : '';
  // Certificado: modo guardado; en registros antiguos se hereda el global si la promoción lo tiene
  const curPromoCert = normalizeEnergyCert(getPromoById(existingUnit?.promoId || 'cadmia')?.energyCert, 'promo');
  const curCeeMode = existingUnit?.ceeMode === 'own' || existingUnit?.ceeMode === 'promo'
    ? existingUnit.ceeMode
    : (existingUnit && !curPromoCert && existingUnit.cee ? 'own' : 'promo');
  const unitCertEd = createCertEditor('ueCert',
    existingUnit?.ceeMode === 'own' ? existingUnit.energyCert : (existingUnit?.cee ? { consumo: existingUnit.cee } : null),
    { scope: 'unit' });
  const curActive = existingUnit ? (isDraft ? false : existingUnit.active !== false) : true;
  const orientations = ['Sur', 'Sureste', 'Suroeste', 'Este', 'Oeste', 'Norte', 'Noreste', 'Noroeste'];

  const initRentVal = existingUnit && Number(existingUnit.r) > 0 ? Number(existingUnit.r) : '';
  const initHabsVal = existingUnit
    ? (curTipo === 'nave'
        ? (isDraft && Number(existingUnit.h) === 0 ? '' : Number(existingUnit.h))
        : (Number(existingUnit.h) > 0 ? Number(existingUnit.h) : ''))
    : '';
  const initBanosVal = existingUnit
    ? (curTipo === 'nave'
        ? (isDraft && Number(existingUnit.b) === 0 ? '' : Number(existingUnit.b))
        : (Number(existingUnit.b) > 0 ? Number(existingUnit.b) : ''))
    : '';
  const initM2Val = existingUnit && Number(existingUnit.m2) > 0 ? Number(existingUnit.m2) : '';
  const initPlVal = existingUnit && existingUnit.pl !== null && existingUnit.pl !== undefined && existingUnit.pl !== ''
    ? Number(existingUnit.pl)
    : '';
  const initPortalVal = existingUnit
    ? String(existingUnit.portal || '')
    : (curTipo === 'nave' ? 'Nave 1' : 'Portal A');

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
      <div>
        <h3 id="ueTitle">${isNew ? 'Añadir nueva vivienda o nave' : (isDraft ? `Completar detalles · ${esc(existingUnit.ref)}` : `Editar ${curTipo === 'nave' ? 'nave' : 'vivienda'} · ${esc(existingUnit.ref)}`)}</h3>
        <p class="m" style="margin-top:2px">${isNew ? 'Elige si es un piso/vivienda o una nave, asigna su promoción y decide si ya está activa en la web.' : (isDraft ? 'Rellena todos los campos obligatorios para finalizar este borrador y poder publicarlo en la web.' : 'Modifica cualquier dato, tipo de inmueble, promoción, estado, visibilidad en web, plano o fotografía.')}</p>
      </div>
      <button type="button" class="icon-btn" id="unitEdCloseX" aria-label="Cerrar">✕</button>
    </div>

    ${isDraft ? `
      <div style="margin-bottom:12px;padding:10px 12px;border-radius:6px;background:var(--warn-bg);color:var(--warn-tx);border:1px solid rgba(245,158,11,.45);font-size:.82rem">
        <b>Borrador pendiente de detalles:</b> este inmueble está oculto en la web pública. Completa sus detalles obligatorios y marca <b>Activa / Visible en web pública</b> si deseas publicarlo al guardar.
      </div>` : ''}

    <form id="unitEditorForm" novalidate>
      <div class="edit-grid">
        <label>Promoción *
          <select id="uePromo">
            ${S.PROMOS.map(p => `<option value="${esc(p.id)}" ${curPromoId === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.location)})</option>`).join('')}
            <option value="${SIN_PROMO_ID}" ${curPromoId === SIN_PROMO_ID ? 'selected' : ''}>— Sin promoción (vivienda independiente) —</option>
          </select>
        </label>
        <label id="ueUbicacionWrap" ${curPromoId === SIN_PROMO_ID ? '' : 'hidden'}>Ubicación / dirección *
          <input id="ueUbicacion" maxlength="140" value="${esc(existingUnit?.ubicacion || '')}" placeholder="Ej. Calle Mayor 12, Alcorcón (Madrid)">
          <small class="m" style="display:block;font-size:.72rem;margin-top:3px">Se muestra en la ficha y en el catálogo en lugar de la ubicación de una promoción.</small>
        </label>
        <label>Tipo de inmueble *
          <select id="ueTipo">
            <option value="piso" ${curTipo === 'piso' ? 'selected' : ''}>Piso / Vivienda</option>
            <option value="nave" ${curTipo === 'nave' ? 'selected' : ''}>Nave</option>
          </select>
        </label>
        <label>Referencia *
          <input id="ueRef" required value="${esc(baseRef)}" placeholder="Ej. REF-46" maxlength="24" autocomplete="off" style="text-transform:uppercase">
          ${isNew ? '' : '<small class="m" style="display:block;font-size:.72rem;margin-top:3px">Si la cambias, se actualizan sus candidaturas y los enlaces/QR antiguos redirigen a la nueva.</small>'}
        </label>
        <label>Nombre / Tipología *
          <input id="ueNombre" required value="${esc(existingUnit?.nombre || '')}" placeholder="Ej. Ático Mirador · 3D">
        </label>
        <label><span id="uePortalLbl">Portal / Bloque *</span>
          <input id="uePortal" required value="${esc(initPortalVal)}" placeholder="Ej. Portal C">
        </label>
        <label>Estado *
          <select id="ueSt">
            <option value="D" ${curSt === 'D' ? 'selected' : ''}>Disponible</option>
            <option value="R" ${curSt === 'R' ? 'selected' : ''}>Reservada</option>
            <option value="A" ${curSt === 'A' ? 'selected' : ''}>Alquilada</option>
            <option value="C" ${curSt === 'C' ? 'selected' : ''}>En preparación</option>
            <option value="P" ${curSt === 'P' ? 'selected' : ''}>Próximamente</option>
          </select>
        </label>
      </div>

      <div class="edit-grid">
        <label>Renta mensual (€/mes) *
          <input id="ueRent" type="number" min="100" max="20000" step="10" required value="${initRentVal}" placeholder="Ej. 1180">
        </label>
        <label><span id="ueHabsLbl">Habitaciones *</span>
          <input id="ueHabs" type="number" min="1" max="10" required value="${initHabsVal}" placeholder="Ej. 3">
        </label>
        <label><span id="ueBanosLbl">Baños *</span>
          <input id="ueBanos" type="number" min="1" max="6" required value="${initBanosVal}" placeholder="Ej. 2">
        </label>
        <label>Superficie (m²) *
          <input id="ueM2" type="number" min="15" max="999" required value="${initM2Val}" placeholder="Ej. 92">
        </label>
      </div>

      <div class="edit-grid">
        <label><span id="uePlantaLbl">Planta (0 = Bajo) *</span>
          <input id="uePlanta" type="number" min="0" max="30" required value="${initPlVal}" placeholder="Ej. 2">
        </label>
        <label>Orientación *
          <select id="ueOri">
            ${orientations.map(o => `<option value="${o}" ${curOri === o ? 'selected' : ''}>${o}</option>`).join('')}
          </select>
        </label>
        <label>Enlace Rentger (opcional)
          <input id="ueRentger" type="url" value="${esc(existingUnit?.rentgerUrl || '')}" placeholder="https://app.rentger.com/...">
        </label>
      </div>

      <div class="edit-checks">
        <label><input type="checkbox" id="ueActive" ${curActive ? 'checked' : ''}> <b>Activa / Visible en web pública</b></label>
        <label><input type="checkbox" id="ueTerraza" ${existingUnit?.t ? 'checked' : ''}> <span id="ueTerrazaLbl">Terraza</span></label>
        <label><input type="checkbox" id="ueGaraje" ${existingUnit ? (existingUnit.g ? 'checked' : '') : 'checked'}> <span id="ueGarajeLbl">Plaza de garaje</span></label>
        <label><input type="checkbox" id="ueTrastero" ${existingUnit?.tr ? 'checked' : ''}> <span id="ueTrasteroLbl">Trastero</span></label>
        <div class="seg-field" role="radiogroup" aria-label="Ascensor">
          <span>Ascensor</span>
          <label><input type="radio" name="ueAsc" value="" ${curAsc === '' ? 'checked' : ''}> Sin indicar</label>
          <label><input type="radio" name="ueAsc" value="si" ${curAsc === 'si' ? 'checked' : ''}> Sí</label>
          <label><input type="radio" name="ueAsc" value="no" ${curAsc === 'no' ? 'checked' : ''}> No</label>
        </div>
      </div>

      <fieldset class="cert-box">
        <legend>Certificado de eficiencia energética</legend>
        <div class="seg-field" role="radiogroup" aria-label="Certificado que utiliza">
          <label><input type="radio" name="ueCeeMode" value="promo" ${curCeeMode === 'promo' ? 'checked' : ''}> <span id="ueCeeModePromoLbl">Usar el <b>global de la promoción</b></span></label>
          <label><input type="radio" name="ueCeeMode" value="own" ${curCeeMode === 'own' ? 'checked' : ''}> <b>Certificado individual</b> de esta vivienda</label>
        </div>
        <div id="ueCeeInherited" class="cert-inherit"></div>
        <div id="ueCeeOwn"><p class="cert-tag-row"><span class="cert-tag own">Individual de la vivienda</span> <span class="m" style="font-size:.76rem">Tiene prioridad sobre el global y no lo modifica.</span></p>${unitCertEd.html}</div>
      </fieldset>

      <label><span id="ueDescLbl">Descripción completa de la vivienda *</span>
        <textarea id="ueDesc" rows="5" required placeholder="Describe distribución, calidades, luminosidad, equipamiento y extras...">${esc(existingUnit?.desc || '')}</textarea>
        <small class="m" style="display:block;margin-top:4px;font-size:.76rem;line-height:1.45">Consejo: las 1–2 primeras frases se muestran como resumen. Para crear apartados en la ficha, empieza con un título y dos puntos, p. ej. <b>«Baños: …»</b>, <b>«Zona de día (Orientación Oeste): …»</b> o <b>«Calidades: …»</b>.</small>
      </label>

      <div class="photo-mgr" id="uePhotoBox">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b style="font-size:.86rem">Fotografías del inmueble ${isNew ? '* (mínimo 1 obligatoria)' : ''}</b>
            <div class="m" style="font-size:.76rem">Sube imágenes desde tu dispositivo (se optimizan automáticamente) o añade enlaces URL. La primera será la portada.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <label class="btn sm" style="margin:0;cursor:pointer">
              ${ICO('download')} Subir fotos
              <input type="file" id="uePhotoFiles" accept="image/*" multiple hidden>
            </label>
            ${!isNew ? `<button type="button" class="btn g sm" id="ueUseDemoBtn" title="Quitar fotos personalizadas y volver a las fotos demo">Usar fotos demo</button>` : ''}
          </div>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
          <input type="url" id="uePhotoUrlIn" placeholder="https://... (pegar URL de fotografía)" style="flex:2;min-width:200px;margin:0;padding:7px 10px;font-size:.8rem">
          <input type="text" id="uePhotoCapIn" placeholder="Pie de foto (ej. Salón comedor)" style="flex:1;min-width:140px;margin:0;padding:7px 10px;font-size:.8rem">
          <button type="button" class="btn g sm" id="ueAddPhotoUrlBtn">+ Añadir URL</button>
        </div>

        <div id="uePhotoStatus" class="m" style="font-size:.77rem;margin-top:7px"></div>
        <div class="photo-list" id="uePhotoList"></div>
      </div>

      <div class="photo-mgr" id="uePlanBox" style="margin-top:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b style="font-size:.86rem">${ICO('ruler')} Plano técnico del inmueble</b>
            <div class="m" style="font-size:.76rem">Sube el plano real en <b>imagen (JPG/PNG/WebP)</b> y/o <b>PDF</b> (máx. 15 MB), pega una URL o personaliza las estancias del plano automático.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <label class="btn sm" style="margin:0;cursor:pointer">
              ${ICO('download')} Subir foto o PDF
              <input type="file" id="uePlanFile" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" multiple hidden>
            </label>
            <button type="button" class="btn g sm" id="uePlanImgRemoveBtn" hidden>Quitar imagen</button>
            <button type="button" class="btn g sm" id="uePlanReset">Usar plano automático</button>
          </div>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
          <input type="url" id="uePlanUrl" value="${esc(existingUnit?.customPlanUrl && !String(existingUnit.customPlanUrl).startsWith('data:') ? existingUnit.customPlanUrl : '')}" placeholder="https://... (URL de imagen o PDF del plano, opcional)" style="flex:2;min-width:220px;margin:0;padding:7px 10px;font-size:.8rem">
          <input type="text" id="uePlanNote" value="${esc(existingUnit?.planNote || '')}" placeholder="Nota / pie del plano (ej. Superficie útil 78 m² + terraza 12 m²)" style="flex:2;min-width:200px;margin:0;padding:7px 10px;font-size:.8rem">
        </div>

        <div class="edit-grid" style="margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
          <label style="margin:0;font-size:.74rem">Salón / Zona principal (m²)
            <input type="number" id="uePlanSalonM2" min="5" max="50000" value="${existingUnit?.planSalonM2 ? Number(existingUnit.planSalonM2) : ''}" placeholder="Automático" style="padding:6px 8px;font-size:.78rem">
          </label>
          <label style="margin:0;font-size:.74rem">Estancia inf. izq. (plano auto.)
            <input type="text" id="uePlanLeftLabel" value="${esc(existingUnit?.planLeftLabel || '')}" placeholder="Ej. TERRAZA 14 m²" style="padding:6px 8px;font-size:.78rem">
          </label>
          <label style="margin:0;font-size:.74rem">Dormitorio / Oficina (plano auto.)
            <input type="text" id="uePlanSuiteLabel" value="${esc(existingUnit?.planSuiteLabel || '')}" placeholder="Ej. SUITE PRINCIPAL" style="padding:6px 8px;font-size:.78rem">
          </label>
        </div>

        <div class="cert-pdf" id="uePlanPdfBox" aria-live="polite" hidden></div>
        <div id="uePlanStatus" class="m" style="font-size:.77rem;margin-top:8px"></div>
        <div id="uePlanPreview" style="margin-top:10px;padding:10px;background:var(--card);border:1px solid var(--line);border-radius:6px;text-align:center"></div>
      </div>

      <div class="photo-mgr" id="ue3dBox" style="margin-top:12px">
        <b style="font-size:.86rem">${ICO('cube')} Modelo 3D</b>
        <div class="m" style="font-size:.76rem">Recorrido virtual de la tipología: archivo <b>.json</b> (máx. 1 MB). Con modelo, la ficha muestra el botón <b>«Ver en 3D»</b>.</div>
        <div class="ue3d-row">
          <label class="btn sm" style="margin:0;cursor:pointer">${ICO('download')} Subir .json<input type="file" id="ue3dFile" accept=".json,application/json" hidden></label>
          <select id="ue3dLib" aria-label="Usar un modelo 3D ya subido"></select>
        </div>
        <div class="cert-pdf" id="ue3dCur" aria-live="polite" hidden></div>
        <label class="ue3d-same" id="ue3dSameWrap" hidden><input type="checkbox" id="ue3dSame"> <span id="ue3dSameTxt"></span></label>
        <div id="ue3dStatus" class="m" role="status" style="font-size:.77rem;margin-top:8px"></div>
      </div>

      <div id="ueError" style="color:var(--bad-tx);font-size:.82rem;font-weight:600;margin-bottom:10px" hidden></div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
        <button type="button" class="btn g sm" id="ueCancelBtn">Cancelar</button>
        <button type="submit" class="btn sm" id="ueSaveBtn">${isNew ? (curTipo === 'nave' ? 'Crear nave' : 'Crear vivienda') : 'Guardar cambios'}</button>
      </div>
    </form>`;

  safeShowModal(dlg);
  unitCertEd.bind();
  let unitCertCommitted = false;
  dlg.addEventListener('close', () => { if (!unitCertCommitted) unitCertEd.rollback(); }, { once: true });
  let planPdf = normalizePlanPdf(existingUnit?.planPdf);
  const persistedPlanPdfKey = planPdf?.source === 'r2' ? planPdf.key : '';
  const uploadedPlanPdfKeys = [];
  let planPdfBusy = false;
  let planPdfChanged = false;
  let unitPlanPdfCommitted = false;
  const commitPlanPdf = async finalPdf => {
    const keepKey = finalPdf?.source === 'r2' ? finalPdf.key : '';
    const stale = uploadedPlanPdfKeys.filter(k => k && k !== keepKey);
    if (persistedPlanPdfKey && persistedPlanPdfKey !== keepKey) stale.push(persistedPlanPdfKey);
    uploadedPlanPdfKeys.length = 0;
    planPdfChanged = false;
    if (stale.length) await Promise.all([...new Set(stale)].map(deleteCertPdfObject));
  };
  const rollbackPlanPdf = async () => {
    const stale = [...new Set(uploadedPlanPdfKeys)].filter(k => k && k !== persistedPlanPdfKey);
    uploadedPlanPdfKeys.length = 0;
    if (stale.length) await Promise.all(stale.map(deleteCertPdfObject));
  };
  dlg.addEventListener('close', () => { if (!unitPlanPdfCommitted) rollbackPlanPdf(); }, { once: true });
  const syncCeeMode = () => {
    const mode = dlg.querySelector('input[name="ueCeeMode"]:checked')?.value || 'promo';
    const promoNow = getPromoById($('uePromo')?.value || 'cadmia');
    const promoCert = normalizeEnergyCert(promoNow?.energyCert, 'promo');
    $('ueCeeOwn').hidden = mode !== 'own';
    $('ueCeeInherited').hidden = mode !== 'promo';
    // Vivienda independiente: no hay certificado global que heredar
    const standaloneNow = promoNow?.id === SIN_PROMO_ID;
    $('ueCeeModePromoLbl').innerHTML = standaloneNow ? 'Sin certificado todavía (<b>pendiente</b>)' : 'Usar el <b>global de la promoción</b>';
    $('ueUbicacionWrap').hidden = !standaloneNow;
    if (standaloneNow) {
      $('ueCeeInherited').innerHTML = '<p style="margin:0;font-size:.84rem">Las viviendas independientes no tienen certificado global. Se mostrará como <b>certificado pendiente</b> hasta que añadas uno <b>individual</b>.</p>';
      return;
    }
    $('ueCeeInherited').innerHTML = `<p class="cert-tag-row"><span class="cert-tag global">Global de la promoción</span>${promoCert?.provisional ? ' <span class="cert-tag prov">Provisional</span>' : ''}</p>
      <p style="margin:6px 0 0;font-size:.84rem">${certSummaryHtml(promoCert)}</p>
      ${promoCert ? `<p class="m" style="margin:6px 0 0;font-size:.76rem">El documento y la calificación proceden de «${esc(promoNow?.name || '')}». Si se actualiza el certificado de la promoción, esta vivienda lo reflejará automáticamente.</p>` : ''}
      <p class="m" style="margin:8px 0 0;font-size:.76rem">El certificado global y su PDF se gestionan desde la promoción.</p>
      <button type="button" class="btn g sm" id="ueOpenPromoCert" style="margin-top:6px">${ICO('file')} ${promoCert ? 'Gestionar el certificado global y su PDF' : 'Añadir certificado global y PDF a la promoción'} →</button>`;
    const goBtn = $('ueOpenPromoCert');
    if (goBtn && promoNow) goBtn.onclick = () => {
      if (!window.confirm(`Se abrirá la edición de «${promoNow.name}» para gestionar su certificado global.\n\nLos cambios sin guardar de esta ${isNew ? 'nueva vivienda' : 'vivienda'} se perderán. ¿Continuar?`)) return;
      // Se abre la promoción cuando este diálogo termine de cerrarse (así cada editor limpia sus PDF sin guardar)
      dlg.addEventListener('close', () => setTimeout(() => openPromoEditorModal(promoNow, () => {
        // Tras guardar la promoción (y cerrarse su ventana) se vuelve a esta vivienda con el certificado al día
        dlg.addEventListener('close', () => setTimeout(() => {
          const fresh = existingUnit ? (S.V.find(x => x.ref === existingUnit.ref) || existingUnit) : null;
          openUnitEditorModal(fresh, onSaved, promoNow.id);
        }, 0), { once: true });
      }), 0), { once: true });
      dlg.classList.remove('wide');
      dlg.close();
    };
  };
  dlg.querySelectorAll('input[name="ueCeeMode"]').forEach(r => r.addEventListener('change', syncCeeMode));
  $('uePromo')?.addEventListener('change', () => {
    // Una vivienda independiente no tiene portal: se quita el «Portal A»/«Nave 1» sugerido por defecto
    if (isNew && $('uePromo').value === SIN_PROMO_ID && ['Portal A', 'Nave 1'].includes($('uePortal').value.trim())) $('uePortal').value = '';
    syncCeeMode();
    syncUnitKindUi();
  });
  syncCeeMode();

  const errBox = $('ueError');
  const photoBox = $('uePhotoBox');
  const photoStatus = $('uePhotoStatus');
  const photoListEl = $('uePhotoList');
  let customPlanUrl = existingUnit?.customPlanUrl && isSafeImageSrc(existingUnit.customPlanUrl) ? String(existingUnit.customPlanUrl).trim() : '';

  const showErr = msg => {
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  const getTotalInlineBytes = () => estimateInlinePhotoBytes(unitPhotos) + (customPlanUrl.startsWith('data:') ? customPlanUrl.length : 0);

  const renderPlanPdfBox = () => {
    const box = $('uePlanPdfBox');
    if (!box) return;
    if (planPdfBusy) {
      box.hidden = false;
      box.innerHTML = `<div class="cert-pdf-row"><span class="cert-spinner" aria-hidden="true"></span><b>Subiendo plano en PDF…</b></div>`;
      return;
    }
    if (!planPdf) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    const href = planPdfHref(planPdf);
    box.hidden = false;
    box.innerHTML = `
      <div class="cert-pdf-row">
        <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
        <div class="cert-pdf-info"><b>${esc(planPdf.name)}</b><small>${planPdf.source === 'link' ? 'Enlace externo' : `Plano PDF subido${planPdf.size ? ` · ${formatFileSize(planPdf.size)}` : ''}`}${planPdfChanged ? ' · <em>se guardará al pulsar Guardar</em>' : ''}</small></div>
      </div>
      <div class="cert-pdf-actions">
        <a class="btn sm" href="${esc(href)}" target="_blank" rel="noopener">Ver PDF</a>
        <a class="btn g sm" href="${esc(href)}" download="${esc(planPdf.name)}" target="_blank" rel="noopener">Descargar</a>
        <button type="button" class="btn g sm" id="uePlanPdfRemoveBtn" style="color:var(--bad-tx)">Quitar PDF</button>
      </div>`;
    if ($('uePlanPdfRemoveBtn')) {
      $('uePlanPdfRemoveBtn').onclick = () => {
        planPdf = null;
        planPdfChanged = true;
        renderPlanPreview();
        notify('PDF del plano retirado (se aplicará al guardar)');
      };
    }
  };

  /* Modelo 3D: solo se guarda la referencia al pulsar «Guardar» (el .json ya queda en R2 al subirlo) */
  let model3d = normalizeModel3dRef(existingUnit?.model3d);
  const initialModel3dKey = model3d?.key || '';
  let model3dBusy = false;
  const model3dSiblings = () => {
    const promoId = $('uePromo')?.value || '';
    const nombre = String($('ueNombre')?.value || '').trim().toLowerCase();
    if (!nombre || promoId === SIN_PROMO_ID) return [];
    const own = new Set([String(existingUnit?.ref || ''), String($('ueRef')?.value || '')].map(r => r.trim().toUpperCase()).filter(Boolean));
    return S.V.filter(u => !u.deleted && isValidDocKey(u.ref) && !own.has(String(u.ref).toUpperCase())
      && (u.promoId || '') === promoId && String(u.nombre || '').trim().toLowerCase() === nombre);
  };
  /** Viviendas de la misma tipología a las que «Aplicar también» cambiaría el modelo. */
  const model3dSiblingTargets = () => model3dSiblings().filter(u => (normalizeModel3dRef(u.model3d)?.key || '') !== (model3d?.key || ''));
  const render3dBox = () => {
    const box = $('ue3dCur');
    const status = $('ue3dStatus');
    if (!box || !status) return;
    status.style.color = '';
    const changed = (model3d?.key || '') !== initialModel3dKey;
    if (model3dBusy) {
      box.hidden = false;
      box.innerHTML = '<div class="cert-pdf-row"><span class="cert-spinner" aria-hidden="true"></span><b>Comprobando y subiendo el modelo 3D…</b></div>';
      status.textContent = '';
    } else if (model3d) {
      box.hidden = false;
      box.innerHTML = `
        <div class="cert-pdf-row">
          <span class="cert-pdf-ico ue3d-ico" aria-hidden="true">3D</span>
          <div class="cert-pdf-info"><b>${esc(model3d.name)}</b><small>${esc(model3d.summary || 'Recorrido 3D')}${model3d.size ? ` · ${formatFileSize(model3d.size)}` : ''}${model3d.source === 'demo' ? ' · ejemplo' : ''}${changed ? ' · <em>se guardará al pulsar Guardar</em>' : ''}</small></div>
        </div>
        <div class="cert-pdf-actions">
          <button type="button" class="btn sm" id="ue3dPreviewBtn">${ICO('cube')} Previsualizar</button>
          <button type="button" class="btn g sm" id="ue3dRemoveBtn" style="color:var(--bad-tx)">Quitar modelo</button>
        </div>`;
      status.textContent = '';
      $('ue3dPreviewBtn').onclick = () => previewModel3d(model3d, { container: dlg });
      $('ue3dRemoveBtn').onclick = () => {
        model3d = null;
        render3dBox();
        notify('Modelo 3D retirado (se aplicará al guardar)');
      };
    } else {
      box.hidden = true;
      box.innerHTML = '';
      status.innerHTML = initialModel3dKey ? 'Sin modelo 3D · <em>se quitará al pulsar Guardar</em>' : 'Esta vivienda aún no tiene modelo 3D.';
    }
    const lib = model3dLibrary();
    const labels = model3dLabels(lib);
    $('ue3dLib').innerHTML = `<option value="">${lib.length ? 'o elige uno ya subido…' : 'No hay modelos subidos'}</option>`
      + lib.map(m => `<option value="${esc(m.key)}"${m.key === model3d?.key ? ' disabled' : ''}>${esc(labels.get(m.key))}${m.source === 'demo' ? ' (ejemplo)' : ''}</option>`).join('');
    // «Aplicar también» a las demás viviendas de la tipología (misma promoción y mismo nombre)
    const targets = model3d || changed ? model3dSiblingTargets() : [];
    const wrap = $('ue3dSameWrap');
    wrap.hidden = !targets.length;
    if (targets.length) {
      const refs = targets.map(u => u.ref);
      const list = refs.length > 6 ? `${refs.slice(0, 6).join(', ')}… (+${refs.length - 6})` : refs.join(', ');
      $('ue3dSameTxt').innerHTML = `${model3d ? 'Poner este modelo también' : 'Quitar el modelo también'} en ${refs.length === 1 ? 'la otra vivienda' : `las otras ${refs.length} viviendas`} de «${esc($('ueNombre').value.trim())}»: <b>${esc(list)}</b>`;
    } else {
      $('ue3dSame').checked = false;
    }
  };

  const renderPlanPreview = () => {
    const tipoInmueble = $('ueTipo').value === 'nave' ? 'nave' : 'piso';
    const isNave = tipoInmueble === 'nave';
    const rawH = $('ueHabs').value.trim();
    const rawB = $('ueBanos').value.trim();
    const validImgUrl = customPlanUrl && isSafeImageSrc(customPlanUrl) ? customPlanUrl : '';
    const validPdf = normalizePlanPdf(planPdf);
    const previewUnit = {
      ref: $('ueRef').value.trim().toUpperCase() || baseRef,
      tipoInmueble,
      m2: Number($('ueM2').value) || Number(existingUnit?.m2) || (isNave ? 450 : 85),
      h: rawH !== '' ? Number(rawH) : (existingUnit ? Number(existingUnit.h) : (isNave ? 0 : 3)),
      b: rawB !== '' ? Number(rawB) : (existingUnit ? Number(existingUnit.b) : (isNave ? 1 : 2)),
      ori: $('ueOri').value || 'Sur',
      t: $('ueTerraza').checked,
      g: $('ueGaraje').checked,
      tr: $('ueTrastero').checked,
      customPlanUrl: validImgUrl,
      planPdf: validPdf,
      planNote: $('uePlanNote').value.trim(),
      planSalonM2: Number($('uePlanSalonM2').value) || 0,
      planLeftLabel: $('uePlanLeftLabel').value.trim(),
      planSuiteLabel: $('uePlanSuiteLabel').value.trim()
    };
    if ($('uePlanImgRemoveBtn')) $('uePlanImgRemoveBtn').hidden = !validImgUrl;
    renderPlanPdfBox();
    const planKb = validImgUrl.startsWith('data:') ? Math.round(validImgUrl.length / 1024) : 0;
    const statusParts = [];
    if (validImgUrl) statusParts.push(planKb > 0 ? `imagen subida (${planKb} KB optimizados)` : 'imagen cargada');
    if (validPdf) statusParts.push(`PDF «${validPdf.name}»`);
    $('uePlanStatus').textContent = statusParts.length
      ? `Plano real activo (${statusParts.join(' + ')}). Se mostrará en la ficha y en el alzado.`
      : 'Plano esquemático automático activo. Puedes subir un plano en foto y/o PDF o personalizar los textos de las estancias.';
    $('uePlanPreview').innerHTML = buildPlanSvg(previewUnit, { allowZoomBtn: false });
  };

  const syncUnitKindUi = (fromChange = false) => {
    const isNave = $('ueTipo').value === 'nave';
    const standaloneNow = $('uePromo')?.value === SIN_PROMO_ID;
    $('uePortalLbl').textContent = `${isNave ? 'Nave / Módulo' : 'Portal / Bloque'}${standaloneNow ? ' (opcional)' : ' *'}`;
    $('ueHabsLbl').textContent = isNave ? 'Despachos / Estancias (0 = diáfana)' : 'Habitaciones *';
    $('ueBanosLbl').textContent = isNave ? 'Aseos / Vestuarios' : 'Baños *';
    $('uePlantaLbl').textContent = isNave ? 'Planta (0 = Pie de calle) *' : 'Planta (0 = Bajo) *';
    $('ueTerrazaLbl').textContent = isNave ? 'Patio / Muelle de carga' : 'Terraza';
    $('ueGarajeLbl').textContent = isNave ? 'Parking / Zona de carga' : 'Plaza de garaje';
    $('ueTrasteroLbl').textContent = isNave ? 'Oficina / Almacén' : 'Trastero';
    $('ueDescLbl').textContent = isNave ? 'Descripción completa de la nave *' : 'Descripción completa de la vivienda *';
    $('ueNombre').placeholder = isNave ? 'Ej. Nave logística diáfana · 450 m²' : 'Ej. Ático Mirador · 3D';
    $('uePortal').placeholder = isNave ? 'Ej. Nave 1 / Módulo A' : 'Ej. Portal C';
    $('ueRent').max = isNave ? '100000' : '20000';
    $('ueRent').placeholder = isNave ? 'Ej. 2400' : 'Ej. 1180';
    $('ueHabs').min = isNave ? '0' : '1';
    $('ueHabs').max = isNave ? '20' : '10';
    $('ueHabs').required = !isNave;
    $('ueHabs').placeholder = isNave ? 'Ej. 0 (diáfana) o 2' : 'Ej. 3';
    $('ueBanos').min = isNave ? '0' : '1';
    $('ueBanos').max = isNave ? '10' : '6';
    $('ueBanos').required = !isNave;
    $('ueBanos').placeholder = isNave ? 'Ej. 1' : 'Ej. 2';
    $('ueM2').max = isNave ? '50000' : '999';
    $('ueM2').placeholder = isNave ? 'Ej. 450' : 'Ej. 92';
    $('uePlanta').placeholder = isNave ? '0' : 'Ej. 2';
    $('ueDesc').placeholder = isNave
      ? 'Describe altura libre, accesos rodados, muelle de carga, instalación eléctrica, oficinas y extras...'
      : 'Describe distribución, calidades, luminosidad, equipamiento y extras...';
    if (isNew && $('ueSaveBtn')) $('ueSaveBtn').textContent = isNave ? 'Crear nave' : 'Crear vivienda';
    if (fromChange && isNew) {
      if (isNave) {
        if ($('uePortal').value.trim() === 'Portal A') $('uePortal').value = 'Nave 1';
        if ($('uePlanta').value.trim() === '') $('uePlanta').value = '0';
        if ($('ueHabs').value.trim() === '') $('ueHabs').value = '0';
        if ($('ueBanos').value.trim() === '') $('ueBanos').value = '1';
      } else {
        if ($('uePortal').value.trim() === 'Nave 1') $('uePortal').value = 'Portal A';
        if ($('ueHabs').value.trim() === '0') $('ueHabs').value = '';
      }
    }
    renderPlanPreview();
  };

  const renderPhotoList = () => {
    photoBox.classList.remove('err');
    if (!unitPhotos.length) {
      photoListEl.innerHTML = '';
      photoStatus.textContent = isNew
        ? 'Todavía no has añadido ninguna fotografía. Sube al menos una foto o pega una URL.'
        : (clearToDemo
          ? 'Se usarán las fotografías de demostración de la promoción.'
          : 'Actualmente usa las fotografías de demostración. Sube o añade URLs para sustituirlas.');
      return;
    }
    const kb = Math.round(estimateInlinePhotoBytes(unitPhotos) / 1024);
    photoStatus.textContent = `${unitPhotos.length} fotografía${unitPhotos.length > 1 ? 's' : ''} cargada${unitPhotos.length > 1 ? 's' : ''}${kb > 0 ? ` (${kb} KB optimizados)` : ''}. La #1 aparece como portada.`;
    photoListEl.innerHTML = unitPhotos.map((ph, idx) => `
      <div class="photo-item" data-pidx="${idx}">
        <img src="${esc(ph.src)}" alt="${esc(ph.caption || '')}" loading="lazy" decoding="async">
        <div class="photo-item-meta">
          <input type="text" data-pcap="${idx}" value="${esc(ph.caption || '')}" placeholder="Pie de foto">
          <div class="photo-item-acts">
            ${idx === 0 ? '<span class="photo-cover-tag">Portada</span>' : `<button type="button" class="btn g sm" style="padding:3px 7px;font-size:.7rem" data-pcover="${idx}">Portada</button>`}
            <button type="button" class="btn bad sm" style="padding:3px 7px;font-size:.7rem" data-pdel="${idx}">Quitar</button>
          </div>
        </div>
      </div>`).join('');
  };

  $('ueTipo').onchange = () => syncUnitKindUi(true);
  renderPhotoList();
  syncUnitKindUi(false);

  photoListEl.oninput = e => {
    if (e.target.dataset.pcap !== undefined) {
      const idx = Number(e.target.dataset.pcap);
      if (unitPhotos[idx]) unitPhotos[idx].caption = e.target.value;
    }
  };

  photoListEl.onclick = e => {
    const delBtn = e.target.closest('[data-pdel]');
    if (delBtn) {
      unitPhotos.splice(Number(delBtn.dataset.pdel), 1);
      renderPhotoList();
      return;
    }
    const covBtn = e.target.closest('[data-pcover]');
    if (covBtn) {
      const idx = Number(covBtn.dataset.pcover);
      if (idx > 0 && unitPhotos[idx]) {
        const [moved] = unitPhotos.splice(idx, 1);
        unitPhotos.unshift(moved);
        renderPhotoList();
      }
    }
  };

  $('uePhotoFiles').onchange = async e => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    showErr('');
    photoStatus.textContent = 'Optimizando fotografías…';
    let added = 0;
    for (const f of files) {
      try {
        const dataUrl = await prepareImageForUpload(f, 1200, 0.78, 'vivienda');
        if (getTotalInlineBytes() + dataUrl.length > 760000) {
          showErr('Límite de tamaño alcanzado para imágenes subidas directamente (máx. ~750 KB por vivienda entre fotos y plano). Para añadir más puedes pegar enlaces URL.');
          break;
        }
        const cleanName = String(f.name || `foto_${unitPhotos.length + 1}.jpg`).replace(/\.[^.]+$/, '');
        unitPhotos.push({
          file: f.name || `foto_${unitPhotos.length + 1}.jpg`,
          caption: cleanName || `Fotografía ${unitPhotos.length + 1}`,
          src: dataUrl
        });
        clearToDemo = false;
        added++;
      } catch (err) {
        showErr(err.message || 'No se pudo procesar una de las imágenes');
      }
    }
    renderPhotoList();
    if (added > 0) notify(`${added} fotografía${added > 1 ? 's' : ''} añadida${added > 1 ? 's' : ''}`);
  };

  $('ueAddPhotoUrlBtn').onclick = () => {
    const url = $('uePhotoUrlIn').value.trim();
    const cap = $('uePhotoCapIn').value.trim();
    if (!isSafeImageSrc(url)) {
      showErr('Introduce una URL de imagen válida que empiece por https:// o http://');
      $('uePhotoUrlIn').focus();
      return;
    }
    showErr('');
    unitPhotos.push({
      file: `foto_${unitPhotos.length + 1}.jpg`,
      caption: cap || `Fotografía ${unitPhotos.length + 1}`,
      src: url
    });
    clearToDemo = false;
    $('uePhotoUrlIn').value = '';
    $('uePhotoCapIn').value = '';
    renderPhotoList();
  };

  if ($('ueUseDemoBtn')) {
    $('ueUseDemoBtn').onclick = () => {
      unitPhotos.length = 0;
      clearToDemo = true;
      renderPhotoList();
    };
  }

  $('uePlanFile').onchange = async e => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    showErr('');
    let imgAdded = false;
    let pdfAdded = false;
    for (const f of files) {
      const isPdf = /\.pdf$/i.test(f.name || '') || String(f.type || '').toLowerCase() === 'application/pdf';
      if (isPdf) {
        planPdfBusy = true;
        renderPlanPdfBox();
        $('uePlanStatus').textContent = 'Subiendo plano en PDF…';
        try {
          const up = await uploadPlanPdf(f);
          if (up.key) uploadedPlanPdfKeys.push(up.key);
          planPdf = up;
          planPdfChanged = true;
          pdfAdded = true;
        } catch (err) {
          showErr(err.message || 'No se pudo subir el PDF del plano');
        } finally {
          planPdfBusy = false;
        }
      } else {
        $('uePlanStatus').textContent = 'Optimizando imagen del plano…';
        try {
          const dataUrl = await prepareImageForUpload(f, 1400, 0.82, 'plano');
          const withoutCurrentPlan = estimateInlinePhotoBytes(unitPhotos);
          if (dataUrl.startsWith('data:') && withoutCurrentPlan + dataUrl.length > 760000) {
            showErr('El plano junto con las fotos supera el límite (~750 KB por vivienda). Puedes reducir fotos o enlazar el plano por URL.');
            continue;
          }
          customPlanUrl = dataUrl;
          $('uePlanUrl').value = dataUrl.startsWith('data:') ? '' : dataUrl;
          imgAdded = true;
        } catch (err) {
          showErr(err.message || 'No se pudo cargar la imagen del plano');
        }
      }
    }
    renderPlanPreview();
    if (imgAdded && pdfAdded) notify('Imagen y PDF del plano cargados en la vista previa');
    else if (pdfAdded) notify('Plano en PDF cargado en la vista previa');
    else if (imgAdded) notify('Imagen del plano cargada en la vista previa');
  };

  const makeLinkPlanPdf = val => normalizePlanPdf({
    url: val,
    name: (() => { try { return decodeURIComponent(new URL(val, location.origin).pathname.split('/').pop() || ''); } catch { return ''; } })() || 'plano-tecnico.pdf',
    source: 'link',
    uploadedAt: new Date().toISOString(),
    uploadedBy: S.CURRENT_USER?.email || ''
  });

  let uePlanTimer = 0;
  $('uePlanUrl').oninput = () => {
    const val = $('uePlanUrl').value.trim();
    if (!val) {
      if (!customPlanUrl.startsWith('data:')) customPlanUrl = '';
    } else if (isPdfLinkUrl(val)) {
      const linkPdf = makeLinkPlanPdf(val);
      if (linkPdf) {
        planPdf = linkPdf;
        planPdfChanged = true;
        $('uePlanUrl').value = customPlanUrl && !customPlanUrl.startsWith('data:') ? customPlanUrl : '';
        renderPlanPreview();
        notify('Enlace PDF del plano añadido');
        return;
      }
    } else if (isSafeImageSrc(val)) {
      customPlanUrl = val;
    }
    clearTimeout(uePlanTimer);
    uePlanTimer = setTimeout(renderPlanPreview, 220);
  };

  if ($('uePlanImgRemoveBtn')) {
    $('uePlanImgRemoveBtn').onclick = () => {
      customPlanUrl = '';
      $('uePlanUrl').value = '';
      renderPlanPreview();
      notify('Imagen del plano retirada');
    };
  }

  $('uePlanReset').onclick = () => {
    customPlanUrl = '';
    planPdf = null;
    planPdfChanged = true;
    $('uePlanUrl').value = '';
    renderPlanPreview();
    notify('Restaurado al plano esquemático automático');
  };

  ['ueRef', 'ueM2', 'ueHabs', 'ueBanos', 'ueOri', 'ueTerraza', 'ueGaraje', 'ueTrastero', 'uePlanNote', 'uePlanSalonM2', 'uePlanLeftLabel', 'uePlanSuiteLabel'].forEach(id => {
    const el = $(id);
    if (!el) return;
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', renderPlanPreview);
  });

  $('ue3dFile').onchange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || model3dBusy) return;
    model3dBusy = true;
    render3dBox();
    let errMsg = '';
    try {
      const ref = await uploadModel3dFile(file);
      model3dSessionLibrary.set(ref.key, ref);
      model3d = ref;
      notify(`Modelo 3D «${ref.name}» subido: se guardará al pulsar Guardar`);
    } catch (err) {
      errMsg = err.message || 'No se pudo subir el modelo 3D.';
    } finally {
      model3dBusy = false;
      render3dBox();
    }
    if (errMsg) {
      $('ue3dStatus').textContent = errMsg;
      $('ue3dStatus').style.color = 'var(--bad-tx)';
    }
  };
  $('ue3dLib').onchange = () => {
    const ref = model3dLibrary().find(m => m.key === $('ue3dLib').value);
    if (!ref) return;
    model3d = ref;
    render3dBox();
  };
  ['ueNombre', 'uePromo', 'ueRef'].forEach(id => $(id)?.addEventListener(id === 'uePromo' ? 'change' : 'input', render3dBox));
  render3dBox();

  const closeModal = () => {
    dlg.classList.remove('wide');
    dlg.close();
  };
  $('ueCancelBtn').onclick = closeModal;
  $('unitEdCloseX').onclick = closeModal;

  let savingUnit = false;
  let savedNewRef = null;
  // Referencia guardada actualmente (al editar): permite renombrar y reintentar sin duplicar
  let currentRef = existingUnit ? String(existingUnit.ref || '').trim().toUpperCase() : '';

  $('unitEditorForm').onsubmit = async e => {
    e.preventDefault();
    if (savingUnit) return;
    showErr('');

    const promoId = $('uePromo').value || (S.PROMOS[0]?.id || 'cadmia');
    const tipoInmueble = $('ueTipo').value === 'nave' ? 'nave' : 'piso';
    const isNave = tipoInmueble === 'nave';
    const ref = $('ueRef').value.trim().toUpperCase();
    const nombre = $('ueNombre').value.trim();
    const portal = $('uePortal').value.trim();
    const st = $('ueSt').value;
    const active = $('ueActive').checked;
    const r = Number($('ueRent').value);
    const rawH = $('ueHabs').value.trim();
    const rawB = $('ueBanos').value.trim();
    const h = isNave && rawH === '' ? 0 : Number(rawH);
    const b = isNave && rawB === '' ? 0 : Number(rawB);
    const m2 = Number($('ueM2').value);
    const rawPl = $('uePlanta').value.trim();
    const pl = rawPl === '' ? Number.NaN : Number(rawPl);
    const ori = $('ueOri').value;
    const ascChoice = parseElevatorChoice(dlg.querySelector('input[name="ueAsc"]:checked')?.value || '');
    const ceeMode = dlg.querySelector('input[name="ueCeeMode"]:checked')?.value === 'own' ? 'own' : 'promo';
    const ownCert = ceeMode === 'own' ? unitCertEd.getValue() : null;
    const rentgerUrl = $('ueRentger').value.trim();
    const t = $('ueTerraza').checked;
    const g = $('ueGaraje').checked;
    const tr = $('ueTrastero').checked;
    const desc = $('ueDesc').value.trim();
    const planUrlInput = $('uePlanUrl').value.trim();
    const inputIsPdf = Boolean(planUrlInput && isPdfLinkUrl(planUrlInput));
    const finalPlanUrl = inputIsPdf ? customPlanUrl : (planUrlInput ? planUrlInput : customPlanUrl);
    const finalPlanPdf = inputIsPdf ? makeLinkPlanPdf(planUrlInput) : normalizePlanPdf(planPdf);
    const planNote = $('uePlanNote').value.trim();
    const planSalonM2 = Number($('uePlanSalonM2').value) || 0;
    const planLeftLabel = $('uePlanLeftLabel').value.trim();
    const planSuiteLabel = $('uePlanSuiteLabel').value.trim();

    if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(ref)) { showErr('Referencia no válida: usa solo letras, números y guiones (ej. REF-46).'); $('ueRef').focus(); return; }
    if (isNew && savedNewRef !== ref && S.V.some(x => String(x.ref).toUpperCase() === ref)) {
      showErr(`Ya existe un inmueble con la referencia ${ref}. Elige otra referencia.`);
      $('ueRef').focus();
      return;
    }
    const renaming = !isNew && Boolean(currentRef) && ref !== currentRef;
    if (renaming && S.V.some(x => !x.deleted && String(x.ref).toUpperCase() === ref)) {
      showErr(`Ya existe un inmueble con la referencia ${ref}. Elige otra referencia.`);
      $('ueRef').focus();
      return;
    }
    if (nombre.length < 3) { showErr(`Indica el nombre o tipología de ${isNave ? 'la nave' : 'la vivienda'}.`); $('ueNombre').focus(); return; }
    const standalone = promoId === SIN_PROMO_ID;
    const ubicacion = standalone ? $('ueUbicacion').value.trim() : '';
    if (standalone && ubicacion.length < 3) { showErr(`Indica la ubicación o dirección de ${isNave ? 'la nave' : 'la vivienda'} independiente.`); $('ueUbicacion').focus(); return; }
    if (!portal && !standalone) { showErr(isNave ? 'Indica la nave o módulo.' : 'Indica el portal o bloque de la vivienda.'); $('uePortal').focus(); return; }
    const maxR = isNave ? 100000 : 50000;
    if (!Number.isFinite(r) || r < 100 || r > maxR) { showErr(`Introduce una renta mensual válida (entre 100 € y ${maxR.toLocaleString('es-ES')} €).`); $('ueRent').focus(); return; }
    if (isNave) {
      if (!Number.isInteger(h) || h < 0 || h > 20) { showErr('Indica el número de despachos/estancias (0 para diáfana, hasta 20).'); $('ueHabs').focus(); return; }
      if (!Number.isInteger(b) || b < 0 || b > 10) { showErr('Indica el número de aseos (0 a 10).'); $('ueBanos').focus(); return; }
      if (!Number.isFinite(m2) || m2 < 15 || m2 > 50000) { showErr('Indica la superficie en m² (entre 15 y 50.000 m²).'); $('ueM2').focus(); return; }
    } else {
      if (!Number.isInteger(h) || h < 1 || h > 10) { showErr('Indica el número de habitaciones (1 a 10).'); $('ueHabs').focus(); return; }
      if (!Number.isInteger(b) || b < 1 || b > 6) { showErr('Indica el número de baños (1 a 6).'); $('ueBanos').focus(); return; }
      if (!Number.isFinite(m2) || m2 < 15 || m2 > 999) { showErr('Indica la superficie en m² (entre 15 y 999 m²).'); $('ueM2').focus(); return; }
    }
    if (!Number.isInteger(pl) || pl < 0 || pl > 30) { showErr('Indica la planta (0 para bajo / pie de calle).'); $('uePlanta').focus(); return; }
    if (rentgerUrl && !isSafeHttpUrl(rentgerUrl)) { showErr('La URL de Rentger debe ser una dirección web válida (https://...)'); $('ueRentger').focus(); return; }
    if (finalPlanUrl && !isSafeImageSrc(finalPlanUrl)) { showErr('La URL del plano debe empezar por https:// o http:// (o subir una imagen/PDF desde tu dispositivo).'); $('uePlanUrl').focus(); return; }
    if (desc.length < 10) { showErr(`Completa la descripción de ${isNave ? 'la nave' : 'la vivienda'} (mínimo 10 caracteres).`); $('ueDesc').focus(); return; }
    if (unitCertEd.isBusy()) { showErr('Espera a que termine de subirse el PDF del certificado.'); return; }
    if (planPdfBusy) { showErr('Espera a que termine de subirse el PDF del plano.'); return; }
    if (model3dBusy) { showErr('Espera a que termine de subirse el modelo 3D.'); return; }
    if (ceeMode === 'own' && !ownCert) { showErr('Certificado individual: indica al menos la calificación o sube el PDF, o elige «Usar el global de la promoción».'); return; }
    if (isNew && unitPhotos.length === 0) {
      photoBox.classList.add('err');
      showErr(`Para añadir ${isNave ? 'una nave nueva' : 'una vivienda nueva'} debes subir o añadir al menos 1 fotografía.`);
      return;
    }

    const sanitizedPhotos = unitPhotos
      .filter(p => p && isSafeImageSrc(p.src))
      .map((p, idx) => ({
        file: p.file || `${ref.toLowerCase()}_foto_${idx + 1}.jpg`,
        caption: String(p.caption || `${ref} · Fotografía ${idx + 1}`).trim(),
        src: String(p.src).trim()
      }));

    const lookupRef = renaming ? currentRef : ref;
    const existingIdx = S.V.findIndex(x => String(x.ref).toUpperCase() === lookupRef);
    const baseUnit = existingIdx >= 0 ? S.V[existingIdx] : existingUnit;
    const affectedSols = renaming
      ? S.SOLS.filter(sol => !sol.deleted && (sol.selecciones || []).some(sel => String(sel.ref || '').toUpperCase() === currentRef))
      : [];
    if (renaming) {
      const confirmMsg = `¿Cambiar la referencia ${currentRef} por ${ref}?\n\n` +
        (affectedSols.length
          ? `Se actualizarán ${affectedSols.length} candidatura${affectedSols.length === 1 ? '' : 's'} que la incluye${affectedSols.length === 1 ? '' : 'n'} (también en Google Sheets).\n`
          : 'No hay candidaturas con esta referencia.\n') +
        `Los enlaces y códigos QR con ${currentRef} seguirán funcionando: redirigen a ${ref}.`;
      if (!window.confirm(confirmMsg)) return;
    }
    const updatedUnit = {
      ...(baseUnit || {}),
      promoId,
      tipoInmueble,
      active,
      ref,
      nombre,
      portal,
      h,
      pl,
      m2,
      b,
      t,
      g,
      tr,
      ori,
      r,
      st,
      ceeMode,
      photoIdx: baseUnit?.photoIdx || ((S.V.length % 5) + 1),
      customPhotoUrl: sanitizedPhotos[0]?.src || '',
      customPhotos: sanitizedPhotos,
      customPlanUrl: finalPlanUrl || '',
      planNote,
      planSalonM2,
      planLeftLabel,
      planSuiteLabel,
      rentgerUrl,
      desc
    };
    if (renaming) {
      // Referencias anteriores: los enlaces/QR antiguos (#ficha/REF-ANTIGUA) redirigen a la nueva
      const prevAliases = Array.isArray(baseUnit?.refAliases) ? baseUnit.refAliases : [];
      updatedUnit.refAliases = [...new Set([...prevAliases, currentRef].map(x => String(x || '').trim().toUpperCase()))]
        .filter(x => x && x !== ref)
        .slice(-10);
    }
    delete updatedUnit.deleted;
    delete updatedUnit.needsDetails;
    // Ascensor: solo se guarda si el administrador lo indica (sin valor = sin campo en Firestore)
    if (ascChoice === undefined) delete updatedUnit.asc; else updatedUnit.asc = ascChoice;
    // Plano en PDF: solo se guarda si existe referencia válida (metadatos + enlace; nunca el binario)
    if (finalPlanPdf) updatedUnit.planPdf = finalPlanPdf; else delete updatedUnit.planPdf;
    // Recorrido 3D: referencia al modelo (.json en R2 o el ejemplo); sin modelo = sin campo
    const finalModel3d = model3dStoredRef(model3d);
    if (finalModel3d) updatedUnit.model3d = finalModel3d; else delete updatedUnit.model3d;
    const model3dSiblingUnits = !$('ue3dSameWrap').hidden && $('ue3dSame').checked ? model3dSiblingTargets() : [];
    // Se aplica a las demás viviendas de la tipología solo después de guardar esta
    const applyModel3dToSiblings = () => {
      if (!model3dSiblingUnits.length) return;
      const n = model3dSiblingUnits.length;
      trackBgOp(writeModel3dToUnits(model3dSiblingUnits, finalModel3d)
        .then(() => {
          refreshAllPropertyViews();
          notify(`Modelo 3D ${finalModel3d ? 'aplicado' : 'quitado'} también en ${n} vivienda${n === 1 ? '' : 's'} de la tipología`);
        })
        .catch(err => reportCloudWriteError('el modelo 3D de la tipología', err)));
    };
    // Certificado individual: solo en modo «individual»; al heredar, la vivienda no guarda copia del global
    if (ownCert) {
      updatedUnit.energyCert = ownCert;
      updatedUnit.cee = ownCert.consumo || ownCert.emisiones || '';
      if (!updatedUnit.cee) delete updatedUnit.cee;
    } else {
      delete updatedUnit.energyCert;
      delete updatedUnit.cee;
    }
    // Vivienda independiente: guarda su propia ubicación (en una promoción se usa la de la promoción)
    if (standalone) updatedUnit.ubicacion = ubicacion; else delete updatedUnit.ubicacion;
    const UNIT_OPTIONAL_KEYS = ['asc', 'energyCert', 'cee', 'ubicacion', 'planPdf', 'model3d'];

    if (renaming) {
      savingUnit = true;
      const saveBtnR = $('ueSaveBtn');
      const prevTxtR = saveBtnR ? saveBtnR.textContent : '';
      if (saveBtnR) { saveBtnR.disabled = true; saveBtnR.textContent = 'Cambiando referencia…'; }
      const oldRef = currentRef;
      // 1) Se guarda primero con la referencia nueva; solo si funciona se retira la antigua
      const savedNew = await cloudSaveUnit(updatedUnit);
      if (!savedNew) {
        savingUnit = false;
        if (saveBtnR) { saveBtnR.disabled = false; saveBtnR.textContent = prevTxtR; }
        showErr(`No se pudo guardar ${ref} en Cloud Firestore. La vivienda sigue como ${oldRef}; revisa tu conexión y vuelve a intentarlo.`);
        return;
      }
      if (existingIdx >= 0) {
        Object.keys(S.V[existingIdx]).forEach(k => { delete S.V[existingIdx][k]; });
        Object.assign(S.V[existingIdx], updatedUnit);
      } else {
        S.V.push(updatedUnit);
      }
      S.V.sort((a, b2) => String(a.ref || '').localeCompare(String(b2.ref || ''), 'es', { numeric: true }));
      saveV();
      await cloudDeleteUnit(oldRef, { ...updatedUnit, ref: oldRef });
      currentRef = ref;

      // 2) Candidaturas (Firestore + Sheets si siguen activas), favoritas, comparador y selección
      propagateUnitRefRenames(new Map([[oldRef, ref]]));

      savingUnit = false;
      if (saveBtnR) { saveBtnR.disabled = false; saveBtnR.textContent = prevTxtR; }
      if (!standalone) S.activeAlzadoPromo = promoId;
      S.previewRef = ref;
      refreshAllPropertyViews();
      if (typeof onSaved === 'function') onSaved(S.V.find(x => x.ref === ref) || updatedUnit);
      unitCertCommitted = true;
      unitCertEd.commit({ keepPdf: ceeMode === 'own' });
      unitPlanPdfCommitted = true;
      commitPlanPdf(finalPlanPdf);
      applyModel3dToSiblings();
      closeModal();
      notify(`Referencia cambiada: ${oldRef} → ${ref}${affectedSols.length ? ` · ${affectedSols.length} candidatura${affectedSols.length === 1 ? '' : 's'} actualizada${affectedSols.length === 1 ? '' : 's'}` : ''}`);
      return;
    }

    let targetUnit;
    if (existingIdx >= 0) {
      Object.assign(S.V[existingIdx], updatedUnit);
      delete S.V[existingIdx].needsDetails;
      UNIT_OPTIONAL_KEYS.forEach(k => { if (!(k in updatedUnit)) delete S.V[existingIdx][k]; });
      targetUnit = S.V[existingIdx];
    } else {
      S.V.push(updatedUnit);
      S.V.sort((a, b2) => String(a.ref || '').localeCompare(String(b2.ref || ''), 'es', { numeric: true }));
      targetUnit = updatedUnit;
      savedNewRef = ref;
    }
    if (!standalone) S.activeAlzadoPromo = promoId;
    S.previewRef = ref;
    if (S.activePortal !== 'ALL' && S.activePortal !== portal) S.activePortal = 'ALL';

    savingUnit = true;
    const saveBtn = $('ueSaveBtn');
    const prevTxt = saveBtn ? saveBtn.textContent : '';
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Guardando…'; }

    const linkedPromo = S.PROMOS.find(p => p.id === promoId);
    if (linkedPromo && !FIRESTORE_PROMO_IDS.has(String(linkedPromo.id))) {
      await cloudSavePromo(linkedPromo);
    }
    const savedOk = await cloudSaveUnit(targetUnit);

    savingUnit = false;
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = prevTxt; }

    refreshAllPropertyViews();
    if (typeof onSaved === 'function') onSaved(targetUnit);

    if (!savedOk) {
      showErr('Guardado en este navegador, pero no se pudo escribir en Cloud Firestore. Revisa tu conexión o permisos y pulsa de nuevo para reintentar.');
      return;
    }

    unitCertCommitted = true;
    unitCertEd.commit({ keepPdf: ceeMode === 'own' });
    unitPlanPdfCommitted = true;
    commitPlanPdf(finalPlanPdf);
    applyModel3dToSiblings();
    if (standalone) ensureStandaloneSheet();
    closeModal();
    if (isDraft) {
      const remDrafts = getAllPromoUnits(promoId).filter(u => u.needsDetails).length;
      notify(`${isNave ? 'Nave' : 'Vivienda'} ${ref} completada${active ? ' y activada en la web' : ' (lista para activar)'}${remDrafts ? ` · quedan ${remDrafts} borrador${remDrafts === 1 ? '' : 'es'}` : ''}`);
    } else {
      notify(isNew ? `${isNave ? 'Nave' : 'Vivienda'} ${ref} creada y guardada en ${getPromoById(promoId).name}` : `${isNave ? 'Nave' : 'Vivienda'} ${ref} guardada en Firestore`);
    }
  };
}

let standaloneSheetEnsured = false;
function ensureStandaloneSheet() {
  if (standaloneSheetEnsured || !getCfg().appsScriptUrl) return;
  standaloneSheetEnsured = true;
  enqueueSheetOp('ensure_promo_sheet', sanitizeSheetName(STANDALONE_GROUP_NAME), {});
}

/**
 * Migra en Firestore (y en memoria) las invitaciones de visita abiertas cuya vivienda se renombró,
 * actualizando también el enlace inviteId en el hueco reservado si procede.
 */
async function migrateRenamedVisitInvites(renames) {
  if (!renames || !renames.size || !isVerifiedAdmin()) return;
  if (!S.VISITS_LOADED) {
    try { await loadVisitsForAdmin({ reconcile: false }); } catch (_) { return; }
  }
  const mapRef = r => renames.get(String(r || '').toUpperCase()) || r;
  const affected = S.VISIT_INVITES.filter(inv => inv && isInviteOpen(inv) && renames.has(String(inv.ref || '').toUpperCase()));
  if (!affected.length) return;
  const ops = [];
  const nextInvites = [];
  const oldIds = new Set();
  const slotUpdates = [];
  for (const inv of affected) {
    const nextRef = String(mapRef(inv.ref)).toUpperCase();
    const nextId = inviteIdFor(inv.solId, nextRef);
    const prop = S.V.find(v => String(v.ref || '').toUpperCase() === nextRef) || null;
    const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
    const nextPromoId = (prop && isStandaloneUnit(prop) && isStandaloneVisitGroup(inv.promoId))
      ? visitGroupIdFor(prop)
      : inv.promoId;
    const nextUnitLabel = [nextRef, prop ? unitOrigin(prop) : promo?.name, prop?.portal].filter(Boolean).join(' · ');
    const migrated = {
      ...inv,
      id: nextId,
      ref: nextRef,
      promoId: nextPromoId,
      unitLabel: nextUnitLabel || nextRef,
      updatedAt: Timestamp.now()
    };
    if (isValidDocKey(nextId)) {
      ops.push({ type: 'set', ref: doc(fbDb, 'visitInvites', nextId), data: stripUndefinedDeep(migrated) });
      if (inv.id && inv.id !== nextId && isValidDocKey(inv.id)) {
        ops.push({ type: 'delete', ref: doc(fbDb, 'visitInvites', inv.id) });
      }
      if (inv.slotId && inv.id !== nextId && isValidDocKey(inv.slotId)) {
        const sl = getSlotById(inv.slotId);
        if (sl && sl.booked && sl.inviteId === inv.id) {
          ops.push({ type: 'set', merge: true, ref: doc(fbDb, 'visitSlots', inv.slotId), data: { inviteId: nextId } });
          slotUpdates.push({ slot: sl, nextId });
        }
      }
      oldIds.add(inv.id);
      nextInvites.push(migrated);
    }
  }
  if (!ops.length) return;
  try {
    await commitFirestoreOpsBatched(ops);
    S.VISIT_INVITES = [...S.VISIT_INVITES.filter(i => !oldIds.has(i.id)), ...nextInvites];
    slotUpdates.forEach(({ slot, nextId }) => { slot.inviteId = nextId; });
  } catch (err) {
    reportCloudWriteError('la actualización de visitas tras renombrar referencias', err);
  }
}

/**
 * Propaga cambios de referencia (antigua → nueva) a candidaturas (Firestore + Sheets si no están
 * archivadas), visitas abiertas y a favoritas/comparador/selección de este navegador. Devuelve cuántas candidaturas cambian.
 */
function propagateUnitRefRenames(renames) {
  if (!renames || !renames.size) return 0;
  const mapRef = r => renames.get(String(r || '').toUpperCase()) || r;
  let updated = 0;
  S.SOLS.forEach(sol => {
    if (!sol || sol.deleted) return;
    const sels = sol.selecciones || [];
    if (!sels.some(sel => renames.has(String(sel.ref || '').toUpperCase()))) return;
    sol.selecciones = sels.map(sel => ({ ...sel, ref: mapRef(sel.ref) }));
    trackBgOp(cloudSaveSol(sol));
    if (!sol.archived) enqueueSheetOp('upsert', sol);
    updated++;
  });
  trackBgOp(migrateRenamedVisitInvites(renames));
  if (S.FAVS.some(x => renames.has(String(x).toUpperCase()))) { S.FAVS = S.FAVS.map(mapRef); saveFavs(); }
  S.CMP = S.CMP.map(mapRef);
  S.SEL = S.SEL.map(mapRef);
  return updated;
}

function countSolsWithRefs(refs) {
  const set = new Set([...refs].map(r => String(r || '').toUpperCase()));
  return S.SOLS.filter(sol => sol && !sol.deleted && (sol.selecciones || []).some(sel => set.has(String(sel.ref || '').toUpperCase()))).length;
}

function openDeleteUnitModal(unit, onDeleted = null) {
  if (!isVerifiedAdmin() || !unit) return;
  const dlg = $('dlg');
  dlg.oncancel = null;
  dlg.classList.remove('wide');
  const placeSummary = [String(unit.portal || '').trim() || (isStandaloneUnit(unit) ? String(unit.ubicacion || '').trim() : ''), `${eur(unit.r)}/mes`].filter(Boolean).join(', ');
  dlg.innerHTML = `
    <h3>Eliminar vivienda ${esc(unit.ref)}</h3>
    <p class="m" style="margin-top:6px">Se eliminará <b>${esc(unit.ref)} · ${esc(unit.nombre || '')}</b> (${esc(placeSummary)}) del catálogo y de Firestore.</p>
    <label class="confirm-check" style="background:var(--bad-bg);color:var(--bad-tx);padding:9px 10px;border-radius:4px;border:1px solid rgba(239,68,68,.3)">
      <input type="checkbox" id="delUnitVerifyChk">
      <span>Confirmo que deseo eliminar esta vivienda del inventario.</span>
    </label>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
      <button type="button" class="btn g sm" id="delUnitCancelBtn">Cancelar</button>
      <button type="button" class="btn bad sm" id="delUnitConfirmBtn" disabled>Eliminar vivienda</button>
    </div>`;
  safeShowModal(dlg);
  $('delUnitVerifyChk').onchange = () => { $('delUnitConfirmBtn').disabled = !$('delUnitVerifyChk').checked; };
  $('delUnitCancelBtn').onclick = () => dlg.close();
  $('delUnitConfirmBtn').onclick = () => {
    if (!$('delUnitVerifyChk').checked) return;
    S.V = S.V.filter(x => x.ref !== unit.ref);
    S.SEL = S.SEL.filter(r => r !== unit.ref);
    S.CMP = S.CMP.filter(r => r !== unit.ref);
    if (S.FAVS.includes(unit.ref)) {
      S.FAVS = S.FAVS.filter(r => r !== unit.ref);
      saveFavs();
    }
    dlg.close();
    trackBgOp(cloudDeleteUnit(unit.ref, unit));
    if (unit.energyCert?.pdf?.source === 'r2' && unit.energyCert.pdf.key) {
      trackBgOp(deleteCertPdfObject(unit.energyCert.pdf.key));
    }
    if (unit.planPdf?.source === 'r2' && unit.planPdf.key) {
      trackBgOp(deleteCertPdfObject(unit.planPdf.key));
    }
    if (window.syncFavUi) syncFavUi();
    if (window.syncCmpUi) syncCmpUi();
    if (window.renderCompareBar) renderCompareBar();
    refreshAllPropertyViews();
    if (typeof onDeleted === 'function') onDeleted(unit);
    notify(`Vivienda ${unit.ref} eliminada del inventario`);
  };
}

/* ==========================================================================
   VISTAS DE ADMINISTRACIÓN (Solo accesibles si isVerifiedAdmin())
   ========================================================================== */
const ALLOWED_ADMIN_TABS = new Set([
  'promociones', 'inventario', 'candidatos', 'visitas', 'archivo', 'suscriptores', 'qrs', 'blog', 'web', 'usuarios', 'config'
]);

/* Panel de administración: secciones agrupadas (solo presentación; rutas e IDs no cambian) */
const ADMIN_SECTIONS = [
  { group: 'Catálogo', items: [
    { key: 'promociones', id: 'admTabPromos', icon: 'building', label: 'Promociones', title: 'Promociones', desc: 'Crea y edita promociones, elige cuál aparece en la portada de Inicio y controla su visibilidad y su certificado energético.' },
    { key: 'inventario', id: 'admTabInv', icon: 'building', label: 'Inventario', title: 'Inventario de viviendas', desc: 'Añade, edita, activa o desactiva viviendas y naves. Usa «Editar varias» para cambios en bloque.' }
  ] },
  { group: 'Clientes', items: [
    { key: 'candidatos', id: 'admTabCand', icon: 'users', label: 'Candidaturas', title: 'Candidaturas y solvencia', desc: 'Revisa las solicitudes, cambia el estado de cada vivienda y avisa a los candidatos por correo.' },
    { key: 'visitas', id: 'admTabVisits', icon: 'clock', label: 'Visitas', title: 'Visitas', desc: 'Abre huecos de visita por promoción y gestiona las reservas de los candidatos.' },
    { key: 'archivo', id: 'admTabArch', icon: 'file', label: 'Archivo', title: 'Archivo', desc: 'Operaciones alquiladas y candidaturas rechazadas que decidiste conservar.' },
    { key: 'suscriptores', id: 'admTabSubs', icon: 'bell', label: 'Suscriptores', title: 'Suscriptores (lista prioritaria)', desc: 'Personas apuntadas para enterarse antes que nadie de las nuevas viviendas.' }
  ] },
  { group: 'Contenido', items: [
    { key: 'web', id: 'admTabWeb', icon: 'file', label: 'Web / Textos', title: 'Contenido de la web', desc: 'Textos, fotos y datos de contacto que se muestran en la web pública.' },
    { key: 'blog', id: 'admTabBlog', icon: 'edit', label: 'Consejos / Blog', title: 'Consejos / Blog', desc: 'Publica y edita los artículos de la sección Consejos.' },
    { key: 'qrs', id: 'admTabQr', icon: 'qr', label: 'Códigos QR', title: 'Códigos QR', desc: 'Genera códigos QR para carteles, folletos y fichas de vivienda.' }
  ] },
  { group: 'Ajustes', items: [
    { key: 'usuarios', id: 'admTabUsers', icon: 'lock', label: 'Usuarios y Roles', title: 'Usuarios y roles', desc: 'Gestiona quién tiene acceso de administrador al panel.' },
    { key: 'config', id: 'admTabCfg', icon: 'sliders', label: 'Integraciones', title: 'Integraciones', desc: 'Google Sheets, Apps Script, correos automáticos y dominio de los códigos QR.' }
  ] }
];
const ADMIN_SECTION_BY_KEY = new Map(ADMIN_SECTIONS.flatMap(g => g.items).map(it => [it.key, it]));
const ADMIN_SECTION_BY_ID = new Map(ADMIN_SECTIONS.flatMap(g => g.items).map(it => [it.id, it]));
/** Contenido de una pestaña del panel (icono, nombre y contador accesible). */
function admTabLabelHtml(idOrKey, count = null) {
  const it = ADMIN_SECTION_BY_ID.get(idOrKey) || ADMIN_SECTION_BY_KEY.get(idOrKey);
  if (!it) return '';
  const n = count === null || count === undefined ? '' : Number(count);
  return `${ICO(it.icon)} <span>${esc(it.label)}</span>${n === '' ? '' : ` <span class="adm-count">${n}</span>`}`;
}
let ADMIN_FOCUS_TITLE = false; // tras elegir una sección con el teclado o el ratón, el foco va a su título

function renderAdmin(subTab) {
  if (!isVerifiedAdmin()) {
    if (!S.AUTH_INITIALIZED) {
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

  if (subTab) S.adminTab = ALLOWED_ADMIN_TABS.has(subTab) ? subTab : 'promociones';
  else if (!ALLOWED_ADMIN_TABS.has(S.adminTab)) S.adminTab = 'promociones';
  const sec = $('v-admin');
  const activeWebUnits = S.V.filter(v => v.active !== false).length;
  const hiddenWebUnits = S.V.length - activeWebUnits;
  const activeSols = getActiveSols();
  const archivedSols = getArchivedSols();
  const activeSubsCount = S.SUBS.filter(s => s && s.estado !== 'Baja').length;

  const curSection = ADMIN_SECTION_BY_KEY.get(S.adminTab) || ADMIN_SECTION_BY_KEY.get('promociones');
  const upcomingVisits = S.VISITS_LOADED ? S.VISIT_INVITES.filter(i => i.status === INVITE_STATES.BOOKED && slotStartMs({ startsAt: i.slotStartsAt }) > Date.now()).length : null;
  const tabCounts = {
    promociones: S.PROMOS.length, inventario: S.V.length, candidatos: activeSols.length, visitas: upcomingVisits,
    archivo: archivedSols.length, suscriptores: activeSubsCount
  };
  sec.innerHTML = `
  <a class="adm-skip" href="#admBody" data-adm-skip>Saltar al contenido de «${esc(curSection.title)}»</a>
  <div class="head">
    <div>
      <div class="adm-head-meta">
        <span class="tag" style="margin:0">MODO ADMINISTRADOR · ${esc(S.CURRENT_USER.email)}</span>
        <span class="st ${S.FB_DB_ONLINE ? 'D' : 'R'}" role="status">${S.FB_DB_ONLINE ? 'Firestore conectado' : 'Modo local (Firestore pendiente)'}</span>
      </div>
      <h2 class="adm-title" id="admTitle" tabindex="-1">${esc(curSection.title)}</h2>
      <p class="adm-section-desc">${esc(curSection.desc)}</p>
    </div>
  </div>

  <div class="stats" style="margin-bottom:20px" role="list" aria-label="Resumen del panel">
    <div role="listitem"><a class="adm-stat" href="#admin/promociones"><b id="admStatPromos">${getPublicPromos().length} / ${S.PROMOS.length}</b><span>Promociones activas / total</span><small aria-hidden="true">Ver promociones →</small></a></div>
    <div role="listitem"><a class="adm-stat" href="#admin/inventario"><b id="admStatInv">${activeWebUnits} / ${hiddenWebUnits}</b><span>Viviendas activas / ocultas</span><small aria-hidden="true">Ver inventario →</small></a></div>
    <div role="listitem"><a class="adm-stat" href="#admin/candidatos"><b id="admStatActive">${activeSols.length}</b><span>Candidaturas activas</span><small aria-hidden="true">Ver candidaturas →</small></a></div>
    <div role="listitem"><a class="adm-stat" href="#admin/archivo"><b id="admStatArch">${archivedSols.length}</b><span>En Archivo</span><small aria-hidden="true">Ver archivo →</small></a></div>
  </div>

  <nav class="tabs adm-nav" id="admTabs" aria-label="Secciones del panel de administración">
    ${ADMIN_SECTIONS.map((g, gi) => `
    <div class="adm-nav-group" role="group" aria-labelledby="admNavG${gi}">
      <span class="adm-nav-label" id="admNavG${gi}">${esc(g.group)}</span>
      <div class="adm-nav-items">
        ${g.items.map(it => `<a class="chip ${S.adminTab === it.key ? 'on' : ''}" id="${it.id}" href="#admin/${it.key}" data-adm-nav ${S.adminTab === it.key ? 'aria-current="page"' : ''}>${admTabLabelHtml(it.id, tabCounts[it.key] ?? null)}</a>`).join('')}
      </div>
    </div>`).join('')}
  </nav>
  <section id="admBody" aria-labelledby="admTitle" tabindex="-1"></section>`;
  document.title = `${curSection.title} · Panel de administración | Deltacor Properties`;
  // Navegación: al elegir sección, el foco pasa a su título (lectores de pantalla y teclado)
  $('admTabs').addEventListener('click', e => { if (e.target.closest('[data-adm-nav]')) ADMIN_FOCUS_TITLE = true; });
  sec.querySelector('[data-adm-skip]').addEventListener('click', e => { e.preventDefault(); $('admBody').focus(); });
  // Móvil (navegación con desplazamiento lateral): la sección actual siempre a la vista
  const navEl = $('admTabs');
  const curChip = navEl.querySelector('[aria-current="page"]');
  if (curChip && navEl.scrollWidth > navEl.clientWidth) {
    navEl.scrollLeft = Math.max(0, curChip.offsetLeft - navEl.offsetLeft - (navEl.clientWidth - curChip.offsetWidth) / 2);
  }
  if (ADMIN_FOCUS_TITLE) {
    ADMIN_FOCUS_TITLE = false;
    $('admTitle').focus({ preventScroll: true });
    $('admTitle').scrollIntoView({ block: 'nearest' });
  }

  const refreshAdminHeaderCounts = () => {
    const actWeb = S.V.filter(v => v.active !== false).length;
    const hidWeb = S.V.length - actWeb;
    const actNow = getActiveSols().length;
    const archNow = getArchivedSols().length;
    const subsNow = S.SUBS.filter(s => s && s.estado !== 'Baja').length;
    if ($('admStatPromos')) $('admStatPromos').textContent = `${getPublicPromos().length} / ${S.PROMOS.length}`;
    if ($('admStatInv')) $('admStatInv').textContent = `${actWeb} / ${hidWeb}`;
    if ($('admStatActive')) $('admStatActive').textContent = String(actNow);
    if ($('admStatArch')) $('admStatArch').textContent = String(archNow);
    if ($('admTabPromos')) $('admTabPromos').innerHTML = admTabLabelHtml('admTabPromos', S.PROMOS.length);
    if ($('admTabInv')) $('admTabInv').innerHTML = admTabLabelHtml('admTabInv', S.V.length);
    if ($('admTabCand')) $('admTabCand').innerHTML = admTabLabelHtml('admTabCand', actNow);
    if ($('admTabArch')) $('admTabArch').innerHTML = admTabLabelHtml('admTabArch', archNow);
    if ($('admTabSubs')) $('admTabSubs').innerHTML = admTabLabelHtml('admTabSubs', subsNow);
    updateSheetSyncBadge();
  };

  const removeCardSmoothly = (cardEl, containerId, emptyHtml) => {
    if (!cardEl) return;
    cardEl.classList.add('card-leaving');
    setTimeout(() => {
      cardEl.remove();
      const wrap = $(containerId);
      if (wrap && !wrap.querySelector('[data-sol-card],[data-arch-card]')) {
        wrap.innerHTML = emptyHtml;
      }
    }, 150);
  };

  const body = $('admBody');
  body.onclick = null;
  body.onchange = null;
  body.oninput = null;

  /* TAB 0: PROMOCIONES */
  if (S.adminTab === 'promociones') {
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
        <p class="m" style="margin:0">Crea nuevas promociones (activas o en preparación), elige cuál aparece en la <b>portada de Inicio</b> y controla su visibilidad en web y alzado.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn g sm" type="button" id="admSyncCloudBtn">${ICO('check')} Sincronizar Firestore (45 viv. Cadmia)</button>
          <button class="btn g sm" type="button" id="admBulkAddUnitsBtn">${ICO('plus')} Crear varias viviendas</button>
          <button class="btn sm" type="button" id="admAddPromoBtn">${ICO('plus')} Añadir nueva promoción</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Promoción</th><th>Ubicación / Fase</th><th>Estado</th><th>Viviendas</th><th>Portada / Web</th><th>Acciones</th></tr></thead>
          <tbody id="admPromosRows"></tbody>
        </table>
      </div>`;

    const drawPromos = () => {
      $('admPromosRows').innerHTML = S.PROMOS.map(p => {
        const meta = getPromoStatusMeta(p);
        const allU = getAllPromoUnits(p.id);
        const actU = allU.filter(u => u.active !== false && !u.needsDetails).length;
        const dispU = allU.filter(u => u.active !== false && !u.needsDetails && isUnitOpenSt(u.st)).length;
        const pendU = allU.filter(u => u.needsDetails).length;
        const isVis = isPromoPublic(p);
        const isFeat = Boolean(p.isFeatured);
        return `
          <tr class="${isVis ? '' : 'row-inactive'}">
            <td>
              <div style="display:flex;align-items:center;gap:10px">
                <img src="${esc(getPromoCover(p))}" alt="${esc(p.name)}" loading="lazy" decoding="async" style="width:54px;height:38px;object-fit:cover;border-radius:4px;border:1px solid var(--line);flex-shrink:0">
                <div>
                  <b>${esc(p.name)}</b> ${isFeat ? '<span class="st FEAT" style="margin-left:4px">★ Portada</span>' : ''}
                  <div class="m" style="font-size:.73rem">${esc(p.delivery || p.portalsLabel || p.id)}</div>
                </div>
              </div>
            </td>
            <td>
              <b>${esc(p.location)}</b>
              <div class="m" style="font-size:.73rem">${p.isNew ? 'Destacada como NUEVA' : 'Promoción estándar'}</div>
            </td>
            <td><span class="st ${meta.cls}">${esc(meta.label)}</span></td>
            <td>
              <b>${actU}</b> activas / ${allU.length} total
              <div class="m" style="font-size:.73rem">${dispU} disponible${dispU === 1 ? '' : 's'}${pendU ? ` · <span style="color:var(--warn-tx);font-weight:700">${pendU} borrador${pendU === 1 ? '' : 'es'}</span>` : ''}</div>
            </td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                <button type="button" class="vis-toggle ${isVis ? 'is-on' : 'is-off'}" data-adm-promo-toggle="${esc(p.id)}">${isVis ? 'Activa en web' : 'Oculta en web'}</button>
                <button type="button" class="feat-btn ${isFeat ? 'is-on' : ''}" data-adm-promo-feature="${esc(p.id)}" title="${isFeat ? 'Promoción actual en portada de Inicio' : 'Marcar como promoción de portada en Inicio'}">${isFeat ? '★ Portada' : '☆ Hacer portada'}</button>
              </div>
            </td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:nowrap">
                <button type="button" class="btn sm" data-adm-promo-edit="${esc(p.id)}">${ICO('edit')} Editar</button>
                <button type="button" class="btn g sm" data-adm-promo-alz="${esc(p.id)}">Alzado</button>
                <button type="button" class="btn g sm" data-adm-promo-units="${esc(p.id)}">Viviendas (${allU.length})</button>
                <button type="button" class="btn bad sm" data-adm-promo-del="${esc(p.id)}" ${S.PROMOS.length <= 1 ? 'disabled style="opacity:.45;cursor:not-allowed"' : ''} title="Eliminar promoción">✕</button>
              </div>
            </td>
          </tr>`;
      }).join('');
    };
    drawPromos();

    $('admSyncCloudBtn').onclick = async () => {
      const btn = $('admSyncCloudBtn');
      if (btn) { btn.disabled = true; btn.textContent = 'Sincronizando…'; }
      await cloudSeedAll();
      if (btn) { btn.disabled = false; btn.innerHTML = `${ICO('check')} Sincronizar Firestore (45 viv. Cadmia)`; }
      drawPromos();
      refreshAdminHeaderCounts();
    };

    $('admBulkAddUnitsBtn').onclick = () => {
      openBulkUnitsModal(S.PROMOS[0]?.id || 'cadmia', (_created, promoId) => {
        S.adminInvPromo = promoId;
        S.adminInvVis = 'PENDING';
        drawPromos();
        refreshAdminHeaderCounts();
      });
    };

    $('admAddPromoBtn').onclick = () => {
      openPromoEditorModal(null, () => {
        drawPromos();
        refreshAdminHeaderCounts();
      });
    };

    body.onclick = e => {
      const togBtn = e.target.closest('[data-adm-promo-toggle]');
      if (togBtn) {
        const p = S.PROMOS.find(x => x.id === togBtn.dataset.admPromoToggle);
        if (!p) return;
        const currentlyVis = isPromoPublic(p);
        p.visible = !currentlyVis;
        if (p.visible && p.status === 'oculta') p.status = p.isNew ? 'nueva' : 'activa';
        if (!p.visible) p.status = 'oculta';
        savePromos();
        trackBgOp(cloudSavePromo(p));
        refreshAllPropertyViews();
        drawPromos();
        refreshAdminHeaderCounts();
        notify(p.visible ? `Promoción «${p.name}» activada en web y alzado` : `Promoción «${p.name}» ocultada de web y alzado`);
        return;
      }
      const featBtn = e.target.closest('[data-adm-promo-feature]');
      if (featBtn) {
        const p = setFeaturedPromo(featBtn.dataset.admPromoFeature);
        if (!p) return;
        refreshAllPropertyViews();
        drawPromos();
        refreshAdminHeaderCounts();
        notify(isPromoPublic(p)
          ? `«${p.name}» ahora es la promoción de portada en Inicio`
          : `«${p.name}» marcada como portada (actívala para mostrarla en Inicio)`);
        return;
      }
      const editBtn = e.target.closest('[data-adm-promo-edit]');
      if (editBtn) {
        const p = S.PROMOS.find(x => x.id === editBtn.dataset.admPromoEdit);
        if (p) openPromoEditorModal(p, () => { drawPromos(); refreshAdminHeaderCounts(); });
        return;
      }
      const alzBtn = e.target.closest('[data-adm-promo-alz]');
      if (alzBtn) {
        const pid = alzBtn.dataset.admPromoAlz;
        const p = S.PROMOS.find(x => x.id === pid);
        if (p && !isPromoPublic(p)) S.alzadoShowInactive = true;
        S.activeAlzadoPromo = pid;
        S.activePortal = 'ALL';
        location.hash = 'alzado';
        return;
      }
      const unitsBtn = e.target.closest('[data-adm-promo-units]');
      if (unitsBtn) {
        S.adminInvPromo = unitsBtn.dataset.admPromoUnits;
        location.hash = 'admin/inventario';
        return;
      }
      const delBtn = e.target.closest('[data-adm-promo-del]');
      if (delBtn) {
        const p = S.PROMOS.find(x => x.id === delBtn.dataset.admPromoDel);
        if (p) openDeletePromoModal(p, () => { drawPromos(); refreshAdminHeaderCounts(); });
      }
    };
  }

  /* TAB 1: INVENTARIO */
  if (S.adminTab === 'inventario') {
    if (S.adminInvPromo !== 'ALL' && S.adminInvPromo !== SIN_PROMO_ID && !S.PROMOS.some(p => p.id === S.adminInvPromo)) S.adminInvPromo = 'ALL';
    const pendingDraftsCount = S.V.filter(v => v.needsDetails).length;
    body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;flex:1">
        <select id="admInvPromoSel" style="max-width:240px;margin:0;padding:8px 10px">
          <option value="ALL" ${S.adminInvPromo === 'ALL' ? 'selected' : ''}>Todas las promociones (${S.V.length})</option>
          ${S.PROMOS.map(p => `<option value="${esc(p.id)}" ${S.adminInvPromo === p.id ? 'selected' : ''}>${esc(p.name)} (${getAllPromoUnits(p.id).length})</option>`).join('')}
          <option value="${SIN_PROMO_ID}" ${S.adminInvPromo === SIN_PROMO_ID ? 'selected' : ''}>${esc(STANDALONE_GROUP_NAME)} (${getAllPromoUnits(SIN_PROMO_ID).length})</option>
        </select>
        <select id="admInvVisSel" style="max-width:230px;margin:0;padding:8px 10px">
          <option value="ALL" ${S.adminInvVis === 'ALL' ? 'selected' : ''}>Todas (activas y ocultas)</option>
          <option value="ACTIVE" ${S.adminInvVis === 'ACTIVE' ? 'selected' : ''}>Solo activas en web</option>
          <option value="INACTIVE" ${S.adminInvVis === 'INACTIVE' ? 'selected' : ''}>Solo ocultas / desactivadas</option>
          <option value="PENDING" ${S.adminInvVis === 'PENDING' ? 'selected' : ''}>Pendientes de detalles (${pendingDraftsCount})</option>
          <option value="ST_D" ${S.adminInvVis === 'ST_D' ? 'selected' : ''}>Estado: Disponibles</option>
          <option value="ST_C" ${S.adminInvVis === 'ST_C' ? 'selected' : ''}>Estado: En preparación</option>
          <option value="ST_P" ${S.adminInvVis === 'ST_P' ? 'selected' : ''}>Estado: Próximamente</option>
          <option value="ST_A" ${S.adminInvVis === 'ST_A' ? 'selected' : ''}>Estado: Alquiladas</option>
        </select>
        <input id="admSearch" placeholder="Buscar REF-01, nave, tipología, portal..." style="max-width:250px;margin:0">
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn g sm" type="button" id="inv3dBtn">${ICO('cube')} Recorridos 3D</button>
        <button class="btn g sm" type="button" id="bulkEditToggleBtn">${ICO('edit')} ${invBulkMode ? 'Salir de editar varias' : 'Editar varias'}</button>
        <button class="btn g sm" type="button" id="bulkAddUnitsBtn">${ICO('plus')} Crear varias viviendas</button>
        <button class="btn sm" type="button" id="addUnitBtn">${ICO('plus')} Añadir vivienda / nave</button>
      </div>
    </div>

    <div class="inv-bulk-bar" id="invBulkBar" ${invBulkMode ? '' : 'hidden'}>
      <div class="inv-bulk-head">
        <b>Editar varias viviendas</b>
        <span class="m">Cambia lo que necesites en la tabla (las celdas modificadas se resaltan) y pulsa «Guardar cambios». Se aplica a las viviendas filtradas.</span>
      </div>
      <div class="inv-bulk-tools">
        <span class="inv-bulk-tool">
          <label>Renombrar en serie
            <span style="display:flex;gap:6px"><input id="bulkRefPrefix" value="REF-" maxlength="14" style="width:84px;text-transform:uppercase" aria-label="Prefijo"><input id="bulkRefStart" type="number" min="0" value="1" style="width:64px" aria-label="Número inicial"></span>
          </label>
          <button type="button" class="btn g sm" id="bulkRefApplyBtn">Aplicar</button>
        </span>
        <span class="inv-bulk-tool">
          <label>Promoción para todas
            <select id="bulkPromoAll">${S.PROMOS.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}<option value="${SIN_PROMO_ID}">Sin promoción (independiente)</option></select>
          </label>
          <button type="button" class="btn g sm" id="bulkPromoApplyBtn">Aplicar</button>
        </span>
        <span class="inv-bulk-tool">
          <label>Portal para todas
            <input id="bulkPortalAll" placeholder="Ej. Portal B" maxlength="60" style="width:120px">
          </label>
          <button type="button" class="btn g sm" id="bulkPortalApplyBtn">Aplicar</button>
        </span>
        <span class="inv-bulk-tool">
          <label>Estado para todas
            <select id="bulkStAll"><option value="D">Disponible</option><option value="R">Reservada</option><option value="A">Alquilada</option><option value="C">En preparación</option><option value="P">Próximamente</option></select>
          </label>
          <button type="button" class="btn g sm" id="bulkStApplyBtn">Aplicar</button>
        </span>
      </div>
      <div class="inv-bulk-errors" id="bulkErrors" hidden></div>
      <div class="inv-bulk-actions">
        <button type="button" class="btn sm" id="bulkSaveBtn" disabled>Guardar cambios (0)</button>
        <button type="button" class="btn g sm" id="bulkDiscardBtn">Descartar cambios</button>
      </div>
    </div>

    <div id="invQuickActs" ${invBulkMode ? 'hidden' : ''} style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:10px 12px;background:var(--card2);border:1px solid var(--line);border-radius:4px">
      <span class="m" style="font-size:.77rem;font-weight:700">Acciones rápidas de publicación:</span>
      <button type="button" class="btn g sm" id="bulkActivateBtn">Activar filtradas en web</button>
      <button type="button" class="btn g sm" id="bulkHideOccupiedBtn">Ocultar ocupadas (Alquiladas)</button>
      <button type="button" class="btn g sm" id="bulkHideBuildBtn">Ocultar en preparación</button>
    </div>

    <div class="tbl-wrap${invBulkMode ? ' bulk-wrap' : ''}">
      <table class="${invBulkMode ? 'bulk-tbl' : ''}">
        <thead>${invBulkMode
          ? '<tr><th>Ref.</th><th>Promoción</th><th>Nombre / tipología</th><th>Portal</th><th>Planta</th><th>Hab.</th><th>Baños</th><th>m²</th><th>Orient.</th><th>Renta €</th><th>Estado</th><th>Terraza · Garaje · Trastero</th><th>Web</th></tr>'
          : '<tr><th>Ref.</th><th>Promoción / Tipología</th><th>Características</th><th>Renta/mes</th><th>Estado</th><th>Web pública</th><th>Acciones</th></tr>'}</thead>
        <tbody id="invRows"></tbody>
      </table>
    </div>`;

    const getFilteredInv = () => {
      const q = ($('admSearch')?.value || '').trim().toLowerCase();
      return S.V.filter(v => {
        if (S.adminInvPromo !== 'ALL' && (v.promoId || 'cadmia') !== S.adminInvPromo) return false;
        if (S.adminInvVis === 'ACTIVE' && (v.active === false || v.needsDetails)) return false;
        if (S.adminInvVis === 'INACTIVE' && v.active !== false && !v.needsDetails) return false;
        if (S.adminInvVis === 'PENDING' && !v.needsDetails) return false;
        if (S.adminInvVis === 'ST_D' && v.st !== 'D') return false;
        if (S.adminInvVis === 'ST_C' && v.st !== 'C') return false;
        if (S.adminInvVis === 'ST_P' && v.st !== 'P') return false;
        if (S.adminInvVis === 'ST_A' && v.st !== 'A') return false;
        if (!q) return true;
        const pr = getPromoById(v.promoId);
        const kindTxt = isNaveUnit(v) ? 'nave industrial' : 'piso vivienda';
        const promoStTxt = pr.status === 'usada' ? 'usada usadas' : '';
        const draftTxt = v.needsDetails ? 'borrador pendiente detalles' : '';
        return `${v.ref} ${v.nombre || ''} ${v.portal || ''} ${v.ori || ''} ${pr.name} ${kindTxt} ${promoStTxt} ${draftTxt}`.toLowerCase().includes(q);
      });
    };

    const refreshVisPendingOption = () => {
      const opt = $('admInvVisSel')?.querySelector('option[value="PENDING"]');
      if (opt) opt.textContent = `Pendientes de detalles (${S.V.filter(v => v.needsDetails).length})`;
    };

    // ----- Modo «Editar varias» -----
    const bulkOrig = v => ({
      ref: String(v.ref || ''),
      promoId: String(v.promoId || 'cadmia'),
      nombre: String(v.nombre || ''),
      portal: String(v.portal || ''),
      pl: (v.pl === null || v.pl === undefined || v.pl === '' || Number.isNaN(Number(v.pl))) ? '' : String(Number(v.pl)),
      h: Number(v.h) > 0 || (isNaveUnit(v) && v.h === 0) ? String(Number(v.h)) : '',
      b: Number(v.b) > 0 || (isNaveUnit(v) && v.b === 0) ? String(Number(v.b)) : '',
      m2: Number(v.m2) > 0 ? String(Number(v.m2)) : '',
      ori: String(v.ori || 'Sur'),
      r: Number(v.r) > 0 ? String(Number(v.r)) : '',
      st: ['D', 'R', 'A', 'C', 'P'].includes(v.st) ? v.st : 'D',
      t: Boolean(v.t),
      g: Boolean(v.g),
      tr: Boolean(v.tr),
      active: v.active !== false && !v.needsDetails
    });
    const bulkVal = (v, k) => {
      const d = invBulkDraft.get(v.ref);
      return d && Object.prototype.hasOwnProperty.call(d, k) ? d[k] : bulkOrig(v)[k];
    };
    const bulkChanged = (v, k) => Boolean(invBulkDraft.get(v.ref) && Object.prototype.hasOwnProperty.call(invBulkDraft.get(v.ref), k));
    const setBulkField = (v, k, raw) => {
      const orig = bulkOrig(v)[k];
      const same = typeof orig === 'boolean'
        ? Boolean(raw) === orig
        : (k === 'ref' ? String(raw).trim().toUpperCase() === orig.toUpperCase() : String(raw).trim() === orig);
      const d = { ...(invBulkDraft.get(v.ref) || {}) };
      if (same) delete d[k]; else d[k] = typeof orig === 'boolean' ? Boolean(raw) : String(raw);
      if (Object.keys(d).length) invBulkDraft.set(v.ref, d); else invBulkDraft.delete(v.ref);
    };
    const updateBulkSaveBtn = () => {
      const btn = $('bulkSaveBtn');
      if (!btn) return;
      btn.textContent = `Guardar cambios (${invBulkDraft.size})`;
      btn.disabled = invBulkDraft.size === 0;
    };
    const bulkInput = (v, k, extra = '') => `<input data-bref="${esc(v.ref)}" data-bf="${k}" value="${esc(bulkVal(v, k))}" ${extra}>`;
    const bulkRow = v => {
      const vNave = isNaveUnit(v);
      const td = (k, html) => `<td class="${bulkChanged(v, k) ? 'bulk-chg' : ''}">${html}</td>`;
      const chk = (k, label) => `<label class="bulk-chk ${bulkChanged(v, k) ? 'bulk-chg' : ''}"><input type="checkbox" data-bref="${esc(v.ref)}" data-bf="${k}" ${bulkVal(v, k) ? 'checked' : ''}> ${label}</label>`;
      return `
        <tr>
          ${td('ref', bulkInput(v, 'ref', 'maxlength="24" style="width:92px;text-transform:uppercase" aria-label="Referencia"'))}
          ${td('promoId', `<select data-bref="${esc(v.ref)}" data-bf="promoId" style="width:150px" aria-label="Promoción">${S.PROMOS.map(p => `<option value="${esc(p.id)}" ${bulkVal(v, 'promoId') === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="${SIN_PROMO_ID}" ${bulkVal(v, 'promoId') === SIN_PROMO_ID ? 'selected' : ''}>Sin promoción</option></select>`)}
          ${td('nombre', bulkInput(v, 'nombre', 'maxlength="120" style="width:170px" aria-label="Nombre"'))}
          ${td('portal', bulkInput(v, 'portal', 'maxlength="60" style="width:92px" aria-label="Portal"'))}
          ${td('pl', bulkInput(v, 'pl', 'type="number" min="0" max="30" step="1" style="width:58px" aria-label="Planta"'))}
          ${td('h', bulkInput(v, 'h', `type="number" min="${vNave ? 0 : 1}" max="${vNave ? 20 : 10}" step="1" style="width:54px" aria-label="${vNave ? 'Despachos' : 'Habitaciones'}"`))}
          ${td('b', bulkInput(v, 'b', `type="number" min="${vNave ? 0 : 1}" max="${vNave ? 10 : 6}" step="1" style="width:54px" aria-label="${vNave ? 'Aseos' : 'Baños'}"`))}
          ${td('m2', bulkInput(v, 'm2', 'type="number" min="15" step="any" style="width:66px" aria-label="Superficie m²"'))}
          ${td('ori', `<select data-bref="${esc(v.ref)}" data-bf="ori" style="width:102px" aria-label="Orientación">${UNIT_ORIENTATIONS.map(o => `<option ${bulkVal(v, 'ori') === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`)}
          ${td('r', bulkInput(v, 'r', 'type="number" min="100" step="1" style="width:78px" aria-label="Renta mensual"'))}
          ${td('st', `<select data-bref="${esc(v.ref)}" data-bf="st" style="width:122px" aria-label="Estado"><option value="D" ${bulkVal(v, 'st') === 'D' ? 'selected' : ''}>Disponible</option><option value="R" ${bulkVal(v, 'st') === 'R' ? 'selected' : ''}>Reservada</option><option value="A" ${bulkVal(v, 'st') === 'A' ? 'selected' : ''}>Alquilada</option><option value="C" ${bulkVal(v, 'st') === 'C' ? 'selected' : ''}>En preparación</option><option value="P" ${bulkVal(v, 'st') === 'P' ? 'selected' : ''}>Próximamente</option></select>`)}
          <td style="white-space:nowrap">${chk('t', vNave ? 'Patio' : 'Terraza')} ${chk('g', vNave ? 'Parking' : 'Garaje')} ${chk('tr', vNave ? 'Oficina' : 'Trastero')}</td>
          <td>${chk('active', 'Activa')}</td>
        </tr>`;
    };

    const drawRows = () => {
      refreshVisPendingOption();
      const list = getFilteredInv();
      if (invBulkMode) {
        $('invRows').innerHTML = list.length
          ? list.map(bulkRow).join('')
          : `<tr><td colspan="13" class="m" style="text-align:center;padding:22px">No hay viviendas que coincidan con los filtros seleccionados.</td></tr>`;
        updateBulkSaveBtn();
        return;
      }
      $('invRows').innerHTML = list.length ? list.map(v => {
        const pr = getPromoById(v.promoId);
        const isPending = Boolean(v.needsDetails);
        const isAct = v.active !== false && !isPending;
        const actCheck = canActivateUnit(v);
        const vNave = isNaveUnit(v);
        const extras = vNave
          ? [v.t ? 'Patio/Muelle' : '', v.g ? 'Parking/Carga' : '', v.tr ? 'Oficina/Almacén' : ''].filter(Boolean).join(' · ')
          : [v.t ? 'Terraza' : '', v.g ? 'Garaje' : '', v.tr ? 'Trastero' : ''].filter(Boolean).join(' · ');
        const plTxt = (v.pl === null || v.pl === undefined || v.pl === '') ? 'Planta pend.' : (Number(v.pl) === 0 ? 'Bajo' : 'P' + Number(v.pl));
        const m2Txt = Number(v.m2) > 0 ? `${Number(v.m2)} m²` : '<span style="color:var(--warn-tx)">m² pend.</span>';
        const distTxt = (isPending && !vNave && !Number(v.h) && !Number(v.b)) ? '<span style="color:var(--warn-tx)">Distribución pend.</span>' : esc(unitDistLabel(v));
        const rentVal = Number(v.r) > 0 ? String(Number(v.r)) : '';
        const placeRowTxt = isStandaloneUnit(v)
          ? ([String(v.ubicacion || '').trim() || 'Ubicación pend.', String(v.portal || '').trim()].filter(Boolean).join(' · '))
          : String(v.portal || 'Portal pend.');
        return `
        <tr style="${isAct ? '' : 'opacity:.82'}">
          <td><b>${esc(v.ref)}</b></td>
          <td>
            <div style="font-size:.7rem;font-weight:800;color:var(--b1);text-transform:uppercase;letter-spacing:.04em">${esc(pr.name)}${vNave ? ' <span class="st NAVE" style="font-size:.58rem;padding:1px 5px;margin-left:4px">NAVE</span>' : ''}${isPending ? ' <span class="st R" style="font-size:.58rem;padding:1px 6px;margin-left:4px">PENDIENTE DETALLES</span>' : ''}</div>
            ${v.nombre ? `<b>${esc(v.nombre)}</b>` : '<span class="m" style="font-style:italic">Sin nombre (completar detalles)</span>'}
            <div class="m" style="font-size:.74rem">${esc(placeRowTxt)} · ${plTxt} · ${esc(v.ori || 'Sur')} · CEE ${esc(ceeShort(v))}${v.ceeMode === 'own' ? ' (individual)' : unitCertInfo(v).source === 'promo' ? ' (global)' : ''}</div>
          </td>
          <td>
            ${distTxt} · ${m2Txt}
            ${extras ? `<div class="m" style="font-size:.73rem">${extras}</div>` : ''}
          </td>
          <td><input type="number" value="${rentVal}" placeholder="Pend." data-rent="${esc(v.ref)}" style="width:88px;margin:0;padding:5px 8px"> €</td>
          <td>
            <select data-st="${esc(v.ref)}" style="width:142px;margin:0;padding:5px 8px">
              <option value="D" ${v.st === 'D' ? 'selected' : ''}>Disponible</option>
              <option value="R" ${v.st === 'R' ? 'selected' : ''}>Reservada</option>
              <option value="A" ${v.st === 'A' ? 'selected' : ''}>Alquilada</option>
              <option value="C" ${v.st === 'C' ? 'selected' : ''}>En preparación</option>
              <option value="P" ${v.st === 'P' ? 'selected' : ''}>Próximamente</option>
            </select>
          </td>
          <td>
            ${(!isAct && !actCheck.ok)
              ? `<button type="button" class="vis-toggle is-off" data-toggle-act="${esc(v.ref)}" style="background:var(--warn-bg);color:var(--warn-tx);border-color:rgba(245,158,11,.45)" title="Completa los detalles obligatorios antes de activar: ${esc(actCheck.missing.join(', '))}">Pendiente</button>`
              : `<button type="button" class="vis-toggle ${isAct ? 'is-on' : 'is-off'}" data-toggle-act="${esc(v.ref)}" title="Activar o desactivar esta vivienda en el catálogo público">${isAct ? 'Activa' : 'Oculta'}</button>`}
          </td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:nowrap">
              <button type="button" class="btn sm" data-edit-unit="${esc(v.ref)}">${ICO('edit')} ${isPending ? 'Completar detalles' : 'Editar'}</button>
              <a class="btn g sm" href="#ficha/${encodeURIComponent(v.ref)}">Ver</a>
              <button type="button" class="btn bad sm" data-del-unit="${esc(v.ref)}" title="Eliminar vivienda">✕</button>
            </div>
          </td>
        </tr>`;
      }).join('') : `<tr><td colspan="7" class="m" style="text-align:center;padding:22px">No hay viviendas que coincidan con los filtros seleccionados.</td></tr>`;
    };
    drawRows();
    let admSearchTimer = null;
    $('admSearch').oninput = () => {
      clearTimeout(admSearchTimer);
      admSearchTimer = setTimeout(drawRows, 120);
    };
    $('admInvPromoSel').onchange = () => { S.adminInvPromo = $('admInvPromoSel').value; drawRows(); };
    $('admInvVisSel').onchange = () => { S.adminInvVis = $('admInvVisSel').value; drawRows(); };

    $('inv3dBtn').onclick = () => openModel3dManager();

    // ----- Editar varias: entrar/salir, cambios por celda, herramientas en serie y guardado conjunto -----
    $('bulkEditToggleBtn').onclick = () => {
      if (invBulkMode && invBulkDraft.size && !window.confirm(`Tienes ${invBulkDraft.size} vivienda(s) con cambios sin guardar. ¿Salir y descartarlos?`)) return;
      invBulkMode = !invBulkMode;
      invBulkDraft.clear();
      renderAdmin('inventario');
    };
    const onBulkCell = e => {
      const el = e.target;
      const k = el?.dataset?.bf;
      const ref = el?.dataset?.bref;
      if (!invBulkMode || !k || !ref) return;
      const v = S.V.find(x => x.ref === ref);
      if (!v) return;
      setBulkField(v, k, el.type === 'checkbox' ? el.checked : el.value);
      const cell = el.closest(k === 't' || k === 'g' || k === 'tr' || k === 'active' ? 'label' : 'td');
      if (cell) cell.classList.toggle('bulk-chg', bulkChanged(v, k));
      updateBulkSaveBtn();
    };
    $('invRows').addEventListener('input', onBulkCell);
    $('invRows').addEventListener('change', onBulkCell);

    if (invBulkMode) {
      const applyToFiltered = (k, valueFor) => {
        const list = getFilteredInv();
        if (!list.length) { notify('No hay viviendas filtradas'); return; }
        list.forEach((v, idx) => setBulkField(v, k, valueFor(v, idx)));
        drawRows();
        notify(`Aplicado a ${list.length} vivienda(s). Revisa la tabla y pulsa «Guardar cambios».`);
      };
      $('bulkRefApplyBtn').onclick = () => {
        const list = getFilteredInv();
        const refs = buildSequentialRefs(list.length, $('bulkRefPrefix').value, $('bulkRefStart').value);
        applyToFiltered('ref', (_v, idx) => refs[idx]);
      };
      $('bulkPromoApplyBtn').onclick = () => applyToFiltered('promoId', () => $('bulkPromoAll').value);
      $('bulkPortalApplyBtn').onclick = () => {
        const val = $('bulkPortalAll').value.trim();
        if (!val) { notify('Escribe el portal que quieres aplicar'); return; }
        applyToFiltered('portal', () => val);
      };
      $('bulkStApplyBtn').onclick = () => applyToFiltered('st', () => $('bulkStAll').value);
      $('bulkDiscardBtn').onclick = () => {
        if (invBulkDraft.size && !window.confirm('¿Descartar todos los cambios sin guardar?')) return;
        invBulkDraft.clear();
        $('bulkErrors').hidden = true;
        drawRows();
      };

      $('bulkSaveBtn').onclick = async () => {
        const errBox = $('bulkErrors');
        errBox.hidden = true;
        if (!isVerifiedAdmin()) { notify('Sesión de administrador no verificada. Vuelve a iniciar sesión para guardar.'); return; }
        const numericKeys = new Set(['pl', 'h', 'b', 'm2', 'r']);
        const edits = [...invBulkDraft.entries()].map(([origRef, d]) => ({
          origRef,
          fields: Object.fromEntries(Object.entries(d).map(([k, val]) => [k, numericKeys.has(k) ? (String(val).trim() === '' ? Number.NaN : Number(val)) : val]))
        }));
        const plan = planBulkUnitEdit({ units: S.V, edits, promoIds: new Set([...S.PROMOS.map(p => p.id), SIN_PROMO_ID]) });
        if (plan.errors.length) {
          errBox.innerHTML = `<b>Revisa estos datos antes de guardar:</b><ul>${plan.errors.slice(0, 12).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${plan.errors.length > 12 ? `<span>… y ${plan.errors.length - 12} más</span>` : ''}`;
          errBox.hidden = false;
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        if (!plan.updatedUnits.length) { notify('No hay cambios que guardar'); return; }
        const affected = countSolsWithRefs(plan.renames.keys());
        const msg = `¿Guardar los cambios de ${plan.updatedUnits.length} vivienda(s)?` +
          (plan.renames.size ? `\n\n• ${plan.renames.size} cambio(s) de referencia. Los enlaces y QR antiguos seguirán funcionando.` : '') +
          (affected ? `\n• Se actualizarán ${affected} candidatura(s) que incluyen esas referencias (también en Google Sheets).` : '');
        if (!window.confirm(msg)) return;

        const saveBtn = $('bulkSaveBtn');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando…';
        // Un único lote: se guardan las viviendas con su referencia final y se borran los documentos
        // de las referencias antiguas que ya no usa nadie (o todo se aplica, o nada)
        const ops = [
          ...plan.updatedUnits.map(u => {
            const clean = stripUndefinedDeep(u);
            delete clean.deleted;
            return { type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: clean };
          }),
          ...plan.deleteRefs.map(r => ({ type: 'delete', ref: doc(fbDb, 'viviendas', String(r)) }))
        ];
        S.LOCAL_WRITE_EPOCH++;
        try {
          await commitFirestoreOpsBatched(ops);
          S.FB_DB_ONLINE = true;
        } catch (err) {
          reportCloudWriteError('la edición masiva de viviendas', err);
          updateBulkSaveBtn();
          return;
        }
        const origOf = new Map([...plan.renames].map(([oldRef, newRef]) => [newRef, oldRef]));
        plan.updatedUnits.forEach(u => {
          const origRef = origOf.get(u.ref) || u.ref;
          const idx = S.V.findIndex(x => String(x.ref).toUpperCase() === origRef);
          if (idx >= 0) S.V[idx] = u; else S.V.push(u);
        });
        S.V.sort((a, b2) => String(a.ref || '').localeCompare(String(b2.ref || ''), 'es', { numeric: true }));
        saveV();
        const solsUpdated = propagateUnitRefRenames(plan.renames);
        if (plan.updatedUnits.some(isStandaloneUnit)) ensureStandaloneSheet();
        invBulkDraft.clear();
        refreshAdminHeaderCounts();
        refreshAllPropertyViews();
        refreshInvPromoOptions();
        drawRows();
        notify(`${plan.updatedUnits.length} vivienda(s) guardadas${plan.renames.size ? ` · ${plan.renames.size} referencia(s) cambiada(s)` : ''}${solsUpdated ? ` · ${solsUpdated} candidatura(s) actualizada(s)` : ''}`);
      };
    }

    const refreshInvPromoOptions = () => {
      const sel = $('admInvPromoSel');
      if (!sel) return;
      sel.innerHTML = `<option value="ALL" ${S.adminInvPromo === 'ALL' ? 'selected' : ''}>Todas las promociones (${S.V.length})</option>` +
        S.PROMOS.map(p => `<option value="${esc(p.id)}" ${S.adminInvPromo === p.id ? 'selected' : ''}>${esc(p.name)} (${getAllPromoUnits(p.id).length})</option>`).join('') + `<option value="${SIN_PROMO_ID}" ${S.adminInvPromo === SIN_PROMO_ID ? 'selected' : ''}>${esc(STANDALONE_GROUP_NAME)} (${getAllPromoUnits(SIN_PROMO_ID).length})</option>`;
      refreshVisPendingOption();
    };

    const persistUnitsBatch = async (targets) => {
      saveV();
      const ops = [];
      targets.forEach(u => {
        if (isValidDocKey(u.ref)) {
          const clean = stripUndefinedDeep(u);
          delete clean.deleted;
          ops.push({ type: 'set', ref: doc(fbDb, 'viviendas', String(u.ref)), data: clean });
        }
      });
      if (!ops.length) return true;
      S.LOCAL_WRITE_EPOCH++;
      try {
        await commitFirestoreOpsBatched(ops);
        S.FB_DB_ONLINE = true;
        return true;
      } catch (err) {
        reportCloudWriteError('la actualización masiva de viviendas', err);
        return false;
      }
    };

    const applyBulkVisibility = (predicate, nextActive, label) => {
      const scope = S.adminInvPromo === 'ALL' ? S.V : S.V.filter(v => (v.promoId || 'cadmia') === S.adminInvPromo);
      const targets = scope.filter(v => predicate(v) && (v.active !== false) !== nextActive && (!nextActive || canActivateUnit(v).ok));
      if (!targets.length) { notify('No hay viviendas que necesiten cambios'); return; }
      targets.forEach(v => { v.active = nextActive; });
      trackBgOp(persistUnitsBatch(targets));
      refreshAdminHeaderCounts();
      refreshAllPropertyViews();
      drawRows();
      notify(`${targets.length} vivienda(s) ${label}`);
    };

    $('bulkActivateBtn').onclick = () => {
      const inactive = getFilteredInv().filter(v => v.active === false || v.needsDetails);
      if (!inactive.length) { notify('Todas las viviendas filtradas ya están activas'); return; }
      const ready = inactive.filter(v => canActivateUnit(v).ok);
      const skipped = inactive.length - ready.length;
      if (!ready.length) {
        notify(`No se puede activar: las ${skipped} vivienda(s) filtradas tienen detalles pendientes de completar.`);
        return;
      }
      ready.forEach(v => { v.active = true; });
      trackBgOp(persistUnitsBatch(ready));
      refreshAdminHeaderCounts();
      refreshAllPropertyViews();
      drawRows();
      notify(`${ready.length} vivienda(s) activadas en la web pública${skipped ? ` (${skipped} omitidas por detalles pendientes)` : ''}`);
    };
    $('bulkHideOccupiedBtn').onclick = () => applyBulkVisibility(v => v.st === 'A', false, 'ocupadas ocultadas de la web');
    $('bulkHideBuildBtn').onclick = () => applyBulkVisibility(v => v.st === 'C', false, 'en preparación ocultadas de la web');

    body.onchange = e => {
      if (e.target.dataset.st) {
        const v = S.V.find(x => x.ref === e.target.dataset.st);
        const val = e.target.value;
        if (v && ['D', 'R', 'A', 'C', 'P'].includes(val)) {
          v.st = val;
          refreshAdminHeaderCounts();
          refreshAllPropertyViews();
          trackBgOp(cloudSaveUnit(v));
          notify(`${v.ref} actualizada a ${stLabel(v.st)}`);
        }
      } else if (e.target.dataset.rent) {
        const v = S.V.find(x => x.ref === e.target.dataset.rent);
        const nextRent = Number(e.target.value);
        if (v) {
          const maxR = isNaveUnit(v) ? 100000 : 50000;
          if (!Number.isFinite(nextRent) || nextRent < 100 || nextRent > maxR) {
            e.target.value = Number(v.r) > 0 ? String(v.r) : '';
            notify(`La renta debe estar entre 100 € y ${maxR.toLocaleString('es-ES')} €`);
            return;
          }
          v.r = Math.round(nextRent);
          refreshAllPropertyViews();
          trackBgOp(cloudSaveUnit(v));
          notify(`Renta de ${v.ref} guardada`);
        }
      }
    };

    body.onclick = e => {
      const togBtn = e.target.closest('[data-toggle-act]');
      if (togBtn) {
        const v = S.V.find(x => x.ref === togBtn.dataset.toggleAct);
        if (v) {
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
          refreshAdminHeaderCounts();
          refreshAllPropertyViews();
          drawRows();
          notify(v.active ? `${v.ref} activada en la web pública` : `${v.ref} ocultada de la web pública`);
        }
        return;
      }
      const editBtn = e.target.closest('[data-edit-unit]');
      if (editBtn) {
        const v = S.V.find(x => x.ref === editBtn.dataset.editUnit);
        if (v) {
          openUnitEditorModal(v, () => {
            refreshInvPromoOptions();
            drawRows();
            refreshAdminHeaderCounts();
          });
        }
        return;
      }
      const delBtn = e.target.closest('[data-del-unit]');
      if (delBtn) {
        const v = S.V.find(x => x.ref === delBtn.dataset.delUnit);
        if (v) {
          openDeleteUnitModal(v, () => {
            refreshInvPromoOptions();
            drawRows();
            refreshAdminHeaderCounts();
          });
        }
      }
    };

    $('bulkAddUnitsBtn').onclick = () => {
      openBulkUnitsModal(S.adminInvPromo !== 'ALL' ? S.adminInvPromo : (S.PROMOS[0]?.id || 'cadmia'), (_created, promoId) => {
        S.adminInvPromo = promoId;
        S.adminInvVis = 'PENDING';
        if ($('admInvPromoSel')) $('admInvPromoSel').value = promoId;
        if ($('admInvVisSel')) $('admInvVisSel').value = 'PENDING';
        refreshInvPromoOptions();
        drawRows();
        refreshAdminHeaderCounts();
      });
    };

    $('addUnitBtn').onclick = () => {
      openUnitEditorModal(null, () => {
        refreshInvPromoOptions();
        drawRows();
        refreshAdminHeaderCounts();
      }, S.adminInvPromo !== 'ALL' ? S.adminInvPromo : null);
    };
  }

  /* TAB 2: CANDIDATURAS ACTIVAS Y CRUCE DE SOLVENCIA */
  if (S.adminTab === 'candidatos') {
    const c = getCfg();
    const safeSheetHref = isSafeHttpUrl(c.googleSheetUrl, ['docs.google.com']) ? c.googleSheetUrl : '';
    const hasSheetLink = Boolean(safeSheetHref);
    const hasLiveSync = Boolean(c.appsScriptUrl);
    const pendingCount = getPendingSheetSols(activeSols).length;
    const statusCls = st => {
      const n = normSolStatus(st);
      return n === 'Aprobado' ? 'st-ok' : n === 'Vendido' ? 'st-sold' : isVisitStatus(n) ? 'st-visit' : 'st-rev';
    };

    body.innerHTML = `
    <div id="candScriptBanner"></div>
    <div class="panel" style="margin-bottom:16px;padding:16px 18px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <div>
          <b style="font-size:.95rem">Resumen de candidaturas en Google Sheets</b>
          <div class="m" style="margin-top:2px">
            ${hasLiveSync
              ? '<span class="dot ok"></span>Sincronización activa por promoción: una hoja por promoción y columna «Promoción» automática en «Archivo».'
              : hasSheetLink
              ? '<span class="dot warn"></span>Hoja enlazada. Puedes abrirla aquí o activar el volcado automático en Integraciones.'
              : 'Conecta un único enlace de Google Sheets para ver siempre todas las candidaturas actualizadas sin descargar archivos Excel.'}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          ${hasSheetLink
            ? `<a class="btn ok sm" href="${esc(safeSheetHref)}" target="_blank" rel="noopener noreferrer">${ICO('file')} Abrir Google Sheets</a>`
            : `<button class="btn ok sm" type="button" id="quickLinkSheetBtn">${ICO('file')} Conectar enlace Google Sheets</button>`}
          ${hasLiveSync
            ? `<button class="btn sm" type="button" id="syncSheetsBtn">${ICO('check')} ${pendingCount > 0 ? `Sincronizar cambios (${pendingCount})` : 'Sincronizar pendientes'}</button>
               <button class="btn g sm" type="button" id="rebuildSheetsBtn" title="Reconstruye todas las hojas de promociones en bloque">Reconstruir hojas</button>`
            : ''}
          <button class="btn g sm" type="button" id="copySheetsBtn">${ICO('columns')} Copiar tabla</button>
          <button class="btn g sm" type="button" id="exportCsvBtn">${ICO('download')} CSV</button>
        </div>
      </div>
      <div id="quickSheetBox" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)" ${hasSheetLink ? 'hidden' : ''}>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
          <label style="flex:1;min-width:240px;margin:0">Enlace de tu hoja de Google Sheets
            <input id="quickSheetUrl" type="url" value="${esc(c.googleSheetUrl)}" placeholder="https://docs.google.com/spreadsheets/d/...">
          </label>
          <button class="btn sm" type="button" id="saveQuickSheetBtn">Guardar enlace</button>
          <a class="btn g sm" href="#admin/config">Integraciones →</a>
        </div>
      </div>
      ${hasLiveSync ? `
      <div class="auto-mail-bar">
        <label class="auto-mail-toggle">
          <input type="checkbox" id="autoEmailToggle" ${getAutoEmailEnabled() ? 'checked' : ''}>
          <span>Avisar automáticamente por email al candidato al cambiar de estado (Apps Script v5.0)</span>
        </label>
        <span class="m" id="mailQuotaBadge" style="font-size:.76rem;font-weight:700"></span>
      </div>` : ''}
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
      <p class="m" style="margin:0">Cruce automático de solvencia (renta ≤ ${SOLVENCY_MAX_RENT_PCT}% de los ingresos). Estados: <b style="color:var(--warn-tx)">En revisión</b> · <b style="color:var(--ok-tx)">Preaprobado</b> · <b style="color:var(--con-tx)">Programar visita</b> · <b style="color:var(--con-tx)">Visita programada</b> · <b style="color:var(--b1)">Alquilada (mueve a Archivo)</b>.</p>
      <span class="m" id="candFilterCount" style="font-weight:700"></span>
    </div>

    <div class="cand-filters" aria-label="Filtros de candidaturas">
      <input id="candFilterQ" type="search" maxlength="80" placeholder="Buscar nombre, email, teléfono, DNI o REF…">
      <select id="candFilterPromo" aria-label="Filtrar por promoción">
        <option value="ALL">Todas las promociones</option>
        ${S.PROMOS.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}
        ${S.V.some(isStandaloneUnit) ? `<option value="${esc(STANDALONE_GROUP_NAME)}">${esc(STANDALONE_GROUP_NAME)}</option>` : ''}
      </select>
      <select id="candFilterStatus" aria-label="Filtrar por estado">
        <option value="ALL">Todos los estados</option>
        <option value="En revisión">En revisión</option>
        <option value="Aprobado">Preaprobado (Rentger)</option>
        <option value="Programar visita">Programar visita</option>
        <option value="Visita programada">Visita programada</option>
      </select>
      <select id="candFilterSolv" aria-label="Filtrar por solvencia">
        <option value="ALL">Toda solvencia</option>
        <option value="ok">Solvencia OK (≤ ${SOLVENCY_MAX_RENT_PCT}%)</option>
        <option value="aval">Requiere aval</option>
      </select>
    </div>

    <div id="candCardsList"></div>`;

    const candSolMatchesSolv = s => {
      const sels = Array.isArray(s.selecciones) ? s.selecciones : [];
      if (!sels.length) return false;
      return sels.every(sel => {
        const prop = S.V.find(v => v.ref === sel.ref);
        return prop && meetsSolvency(s.ingresos, prop.r);
      });
    };

    const getFilteredActiveSols = () => {
      const list = getActiveSols();
      const q = ($('candFilterQ')?.value || '').trim().toLowerCase();
      const promoF = $('candFilterPromo')?.value || 'ALL';
      const statusF = $('candFilterStatus')?.value || 'ALL';
      const solvF = $('candFilterSolv')?.value || 'ALL';
      return {
        total: list.length,
        items: list.filter(s => {
          if (promoF !== 'ALL') {
            const pNames = getSolSheetNames(s).map(n => n.toLowerCase());
            if (!pNames.includes(sanitizeSheetName(promoF).toLowerCase())) return false;
          }
          if (statusF !== 'ALL' && getSolOverallStatus(s) !== statusF) return false;
          if (solvF === 'ok' && !candSolMatchesSolv(s)) return false;
          if (solvF === 'aval' && candSolMatchesSolv(s)) return false;
          if (q) {
            const refsStr = (Array.isArray(s.selecciones) ? s.selecciones : []).map(x => x.ref).join(' ');
            const hay = `${s.nombre || ''} ${s.email || ''} ${s.telefono || ''} ${s.dni || ''} ${s.id || ''} ${refsStr}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
      };
    };

    const renderCandCards = () => {
      const host = $('candCardsList');
      if (!host) return;
      const avail = S.V.filter(isUnitBookable);
      const { total, items } = getFilteredActiveSols();
      if ($('candFilterCount')) {
        $('candFilterCount').textContent = total
          ? `Mostrando ${items.length} de ${total} candidatura${total === 1 ? '' : 's'}`
          : '0 candidaturas activas';
      }
      if (!total) {
        host.innerHTML = '<div class="panel"><p class="m">No hay candidaturas activas en este momento.</p></div>';
        return;
      }
      if (!items.length) {
        host.innerHTML = '<div class="panel"><p class="m">Ninguna candidatura coincide con los filtros actuales.</p></div>';
        return;
      }
      host.innerHTML = items.map(s => {
        const safeIngresos = Number(s.ingresos) || 0;
        const safeSels = Array.isArray(s.selecciones) ? s.selecciones : [];
        const maxRent = maxRentForIncome(safeIngresos);
        const matchingOther = avail.filter(v => v.r <= maxRent && !safeSels.some(x => x.ref === v.ref));
        const replyMsg = buildCandidateReplyMessage(s);
        const waNum = formatWaPhone(s.telefono);
        const mailSubj = `Deltacor Properties · Candidatura ${s.id} (${getSolOverallStatus(s)})`;
        return `
        <div class="panel" style="margin-bottom:14px" data-sol-card="${esc(s.id)}">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:10px">
            <div>
              <b>${esc(s.nombre)}</b> (${esc(s.tipoDoc)}: ${esc(s.dni)}) · <a href="mailto:${esc(s.email)}" style="color:var(--b1)">${esc(s.email)}</a> · Tel: ${esc(s.telefono)}
              <div class="m" style="margin-top:2px">Unidad familiar: ${Number(s.adultos) || 1} adultos, ${Number(s.ninos) || 0} niños · Mascotas: ${esc(s.mascotas)} · Aval: <b>${esc(s.aval)}</b> · Ref: ${esc(s.id)} · <span style="font-weight:700">${esc(getSolPromoLabel(s))}</span></div>
            </div>
            <div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap">
              <div style="text-align:right">
                <div style="font-weight:800;color:var(--b1);font-size:1.05rem">Ingresos: ${eur(safeIngresos)}/mes</div>
                <div class="m">Renta máx. (${SOLVENCY_MAX_RENT_PCT}%): <b>${eur(maxRent)}/mes</b> · ${esc(s.fecha)}</div>
              </div>
              <button type="button" class="btn bad sm" data-reject-sol="${esc(s.id)}">Rechazar candidatura</button>
            </div>
          </div>

          <div style="display:grid;gap:8px">
            ${safeSels.map((sel, selIdx) => {
              const prop = S.V.find(v => v.ref === sel.ref);
              const cumple = prop && meetsSolvency(safeIngresos, prop.r);
              const curSt = normSolStatus(sel.estado);
              const cls = statusCls(curSt);
              return `
              <div class="sol-sel-row ${cls}">
                <div>
                  <b>${esc(sel.ref)}</b> ${prop ? `(${esc(unitRoomsShort(prop))} · ${eur(prop.r)}/mes)` : ''} ·
                  ${prop && safeIngresos > 0
                    ? `<span class="solv-badge ${cumple ? 'ok' : 'bad'}" title="Renta sobre ingresos netos (máximo ${SOLVENCY_MAX_RENT_PCT}%)">${cumple ? ICO('check') : ICO('warn')} ${fmtPct(solvencyPct(prop.r, safeIngresos))} de sus ingresos${cumple ? '' : ' · requiere aval o cotitular'}</span>`
                    : (prop ? `<span class="solv-badge warn">${ICO('warn')} Sin ingresos indicados</span>` : '')}
                </div>
                <div style="display:flex;align-items:center;gap:8px">
                  <select class="sol-select ${cls}" data-sol-id="${esc(s.id)}" data-sel="${selIdx}" data-prev="${esc(curSt)}">
                    <option value="En revisión" ${curSt === 'En revisión' ? 'selected' : ''}>En revisión</option>
                    <option value="Aprobado" ${curSt === 'Aprobado' ? 'selected' : ''}>Preaprobado (Rentger)</option>
                    <option value="Programar visita" ${curSt === 'Programar visita' ? 'selected' : ''}>Programar visita</option>
                    <option value="Visita programada" ${curSt === 'Visita programada' ? 'selected' : ''}>Visita programada</option>
                    <option value="Vendido" ${curSt === 'Vendido' ? 'selected' : ''}>Alquilada → Archivo</option>
                  </select>
                </div>
              </div>`;
            }).join('')}
          </div>

          <div class="m" style="margin-top:10px">
            <b>Cruce automático con otras viviendas libres (${matchingOther.length}):</b>
            ${matchingOther.length ? matchingOther.slice(0, 12).map(v => `${esc(v.ref)} (${eur(v.r)})`).join(', ') + (matchingOther.length > 12 ? '…' : '') : `Ninguna disponible con renta ≤ ${SOLVENCY_MAX_RENT_PCT}% de sus ingresos (sin aval ni cotitular).`}
          </div>
          ${s.comentario ? `<div class="m" style="margin-top:6px">${ICO('note')} <i>"${esc(s.comentario)}"</i></div>` : ''}

          <div class="cand-quick-acts">
            <span class="m" style="font-size:.76rem;font-weight:700;margin-right:2px">Contacto rápido:</span>
            ${hasLiveSync && s.email ? `<button type="button" class="btn sm" data-send-status-mail="${esc(s.id)}">${ICO('mail')} Enviar aviso email</button>` : ''}
            ${waNum ? `<a class="btn ok sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/${waNum}?text=${encodeURIComponent(replyMsg)}">WhatsApp rápido</a>` : ''}
            ${s.email ? `<a class="btn g sm" href="mailto:${esc(s.email)}?subject=${encodeURIComponent(mailSubj)}&body=${encodeURIComponent(replyMsg)}">${ICO('mail')} Email manual</a>` : ''}
            <button type="button" class="btn g sm" data-copy-reply="${esc(s.id)}">Copiar mensaje</button>
          </div>
        </div>`;
      }).join('');
    };

    renderCandCards();
    if ($('autoEmailToggle')) {
      $('autoEmailToggle').onchange = e => {
        const on = Boolean(e.target.checked);
        setAutoEmailEnabled(on);
        notify(on
          ? 'Avisos automáticos por email activados al cambiar de estado'
          : 'Avisos automáticos por email pausados (solo se enviarán si los activas manualmente)');
      };
      updateMailQuotaBadge();
    }
    let candSearchTimer = null;
    if ($('candFilterQ')) {
      $('candFilterQ').oninput = () => {
        clearTimeout(candSearchTimer);
        candSearchTimer = setTimeout(renderCandCards, 120);
      };
    }
    if ($('candFilterPromo')) $('candFilterPromo').onchange = renderCandCards;
    if ($('candFilterStatus')) $('candFilterStatus').onchange = renderCandCards;
    if ($('candFilterSolv')) $('candFilterSolv').onchange = renderCandCards;

    const findSolCard = id => Array.from(body.querySelectorAll('[data-sol-card]')).find(el => el.dataset.solCard === id);

    const openSoldModal = (sol, selIdx, selectEl, prevState) => {
      const sel = sol.selecciones[selIdx];
      const prop = S.V.find(v => v.ref === sel.ref);
      const dlg = $('dlg');
      dlg.oncancel = null;
      dlg.classList.remove('wide');
      dlg.innerHTML = `
        <h3>Confirmar paso a «Alquilada»</h3>
        <p class="m" style="margin-top:6px">Al confirmar, esta candidatura saldrá de <b>Candidaturas</b> y pasará a la pestaña <b>Archivo</b> (y a la hoja <b>Archivo</b> en Google Sheets).</p>
        <div class="confirm-box">
          <b>${esc(sol.nombre)}</b> · ${esc(sol.id)}<br>
          <span class="m">Vivienda: <b>${esc(sel.ref)}</b>${prop ? ` (${esc(unitRoomsShort(prop))} · ${eur(prop.r)}/mes)` : ''}</span><br>
          <span class="m">Administrador: <b>${esc(S.CURRENT_USER.email)}</b></span>
        </div>
        ${prop && prop.st !== 'A' ? `
          <label class="confirm-check">
            <input type="checkbox" id="soldMarkUnit" checked>
            <span>Marcar también la vivienda ${esc(sel.ref)} como Alquilada en el inventario</span>
          </label>` : ''}
        ${hasLiveSync && sol.email ? `
          <label class="confirm-check">
            <input type="checkbox" id="soldSendEmailChk" ${getAutoEmailEnabled() ? 'checked' : ''}>
            <span>Enviar correo automático de operación cerrada a <b>${esc(sol.email)}</b></span>
          </label>` : ''}
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn g sm" id="soldCancelBtn">Cancelar</button>
          <button type="button" class="btn ok sm" id="soldConfirmBtn">Confirmar alquiler y archivar</button>
        </div>`;
      safeShowModal(dlg);

      let soldConfirmed = false;
      const revert = () => {
        dlg.oncancel = null;
        selectEl.value = prevState;
        dlg.close();
      };
      dlg.addEventListener('close', () => {
        if (!soldConfirmed) selectEl.value = prevState;
      }, { once: true });
      $('soldCancelBtn').onclick = revert;
      dlg.oncancel = e => { e.preventDefault(); revert(); };

      $('soldConfirmBtn').onclick = () => {
        soldConfirmed = true;
        const markUnit = Boolean($('soldMarkUnit')?.checked && prop);
        const shouldSendMail = Boolean($('soldSendEmailChk')?.checked);
        const soldPromo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
        sol.selecciones[selIdx].estado = 'Vendido';
        closeSolVisitInvites(sol, sol.selecciones[selIdx].ref);
        sol.archived = true;
        sol.archivePromo = soldPromo?.name || getSolPromoLabel(sol);
        sol.archiveReason = 'Vendido';
        sol.archivedAt = new Date().toLocaleString('es-ES');
        sol.archivedBy = S.CURRENT_USER.email;
        SHEET_PENDING_QUEUE.delete(sol.id);
        if (markUnit) prop.st = 'A';

        dlg.oncancel = null;
        dlg.close();
        removeCardSmoothly(findSolCard(sol.id), 'candCardsList', '<div class="panel"><p class="m">No hay candidaturas activas en este momento.</p></div>');
        const { total, items } = getFilteredActiveSols();
        if ($('candFilterCount')) $('candFilterCount').textContent = total ? `Mostrando ${items.length} de ${total} candidatura${total === 1 ? '' : 's'}` : '0 candidaturas activas';
        refreshAdminHeaderCounts();
        notify(`${sol.nombre} (${sel.ref}) marcada como Alquilada y movida a Archivo`);

        if (markUnit) trackBgOp(cloudSaveUnit(prop));
        trackBgOp(cloudSaveSol(sol));
        enqueueSheetOp('archive', sol, {}, sheetRes => {
          if (sheetRes?.outdatedScript) {
            notify('Movida a Archivo en la web, pero actualiza Apps Script a v5.0 («Nueva versión») para usar hojas por promoción y emails automáticos.');
          } else if (sheetRes && !sheetRes.ok) {
            notify(`Movida a Archivo en la web, pero falló Excel: ${sheetRes.error || 'revisa Apps Script'}`);
          }
        });
        if (shouldSendMail) {
          sendStatusChangeEmail(sol, { ref: sel.ref, status: 'Vendido', prop });
        }
      };
    };

    const openRejectModal = sol => {
      const dlg = $('dlg');
      dlg.oncancel = null;
      dlg.classList.remove('wide');
      const refsList = (sol.selecciones || []).map(x => x.ref).join(', ');
      const firstProp = (sol.selecciones || []).map(x => S.V.find(v => v.ref === x.ref)).find(Boolean) || null;
      dlg.innerHTML = `
        <h3>Rechazar candidatura</h3>
        <p class="m" style="margin-top:6px">Esta acción retirará la candidatura de la web y de la hoja principal de Google Sheets.</p>
        <div class="confirm-box">
          <b>${esc(sol.nombre)}</b> · ${esc(sol.id)}<br>
          <span class="m">${esc(sol.email)} · Viviendas: <b>${esc(refsList || 'Sin ref.')}</b></span><br>
          <span class="m">Acción realizada por: <b>${esc(S.CURRENT_USER.email)}</b></span>
        </div>
        <label class="confirm-check">
          <input type="checkbox" id="rejArchiveOpt" checked>
          <span>Guardar copia en <b>Archivo</b> (y en la hoja <b>Archivo</b> de Excel). El cliente la verá siempre en su <b>Historial</b>, también si lo desmarcas.</span>
        </label>
        ${hasLiveSync && sol.email ? `
          <label class="confirm-check">
            <input type="checkbox" id="rejSendEmailChk" ${getAutoEmailEnabled() ? 'checked' : ''}>
            <span>Enviar correo educado de aviso a <b>${esc(sol.email)}</b></span>
          </label>` : ''}
        <label class="confirm-check" style="background:var(--bad-bg);color:var(--bad-tx);padding:9px 10px;border-radius:4px;border:1px solid rgba(239,68,68,.3)">
          <input type="checkbox" id="rejVerifyChk">
          <span>Verificación: confirmo que deseo rechazar esta candidatura y eliminarla de Candidaturas y del Excel principal.</span>
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn g sm" id="rejCancelBtn">Cancelar</button>
          <button type="button" class="btn bad sm" id="rejConfirmBtn" disabled>Confirmar rechazo</button>
        </div>`;
      safeShowModal(dlg);

      const verifyChk = $('rejVerifyChk');
      const confirmBtn = $('rejConfirmBtn');
      const archOpt = $('rejArchiveOpt');
      verifyChk.onchange = () => { confirmBtn.disabled = !verifyChk.checked; };
      $('rejCancelBtn').onclick = () => dlg.close();

      confirmBtn.onclick = () => {
        if (!verifyChk.checked) return;
        const keepInArchive = Boolean(archOpt.checked);
        const shouldSendMail = Boolean($('rejSendEmailChk')?.checked);
        SHEET_PENDING_QUEUE.delete(sol.id);
        closeSolVisitInvites(sol);

        if (keepInArchive) {
          sol.selecciones = (sol.selecciones || []).map(x => ({ ...x, estado: 'Rechazada' }));
          sol.archived = true;
          sol.archivePromo = getSolPromoLabel(sol);
          sol.archiveReason = 'Rechazada';
          sol.archivedAt = new Date().toLocaleString('es-ES');
          sol.archivedBy = S.CURRENT_USER.email;
        } else {
          S.SOLS = S.SOLS.filter(x => x.id !== sol.id);
        }

        dlg.close();
        removeCardSmoothly(findSolCard(sol.id), 'candCardsList', '<div class="panel"><p class="m">No hay candidaturas activas en este momento.</p></div>');
        const { total, items } = getFilteredActiveSols();
        if ($('candFilterCount')) $('candFilterCount').textContent = total ? `Mostrando ${items.length} de ${total} candidatura${total === 1 ? '' : 's'}` : '0 candidaturas activas';
        refreshAdminHeaderCounts();
        notify(keepInArchive
          ? `Candidatura de ${sol.nombre} rechazada y guardada en Archivo`
          : `Candidatura de ${sol.nombre} rechazada y eliminada`);

        if (keepInArchive) {
          trackBgOp(cloudSaveSol(sol));
          enqueueSheetOp('archive', sol, {}, sheetRes => {
            if (sheetRes?.outdatedScript) {
              notify('Guardada en Archivo en la web, pero actualiza Apps Script a v5.0 («Nueva versión») para moverla en Excel.');
            } else if (sheetRes && !sheetRes.ok) {
              notify(`Guardada en Archivo en la web, pero falló Excel: ${sheetRes.error || 'revisa Apps Script'}`);
            }
          });
        } else {
          trackBgOp(cloudKeepClientHistory(sol, 'Rechazada'));
          enqueueSheetOp('delete', sol.id, {}, sheetRes => {
            if (sheetRes?.outdatedScript) {
              notify('Eliminada de la web, pero actualiza Apps Script a v5.0 («Nueva versión») para borrar filas por promoción.');
            } else if (sheetRes && !sheetRes.ok) {
              notify(`Eliminada de la web, pero falló Excel: ${sheetRes.error || 'revisa Apps Script'}`);
            }
          });
        }
        if (shouldSendMail) {
          sendStatusChangeEmail(sol, { ref: refsList, status: 'Rechazada', prop: firstProp });
        }
      };
    };

    body.onchange = async e => {
      if (e.target.dataset.solId !== undefined) {
        const sol = S.SOLS.find(x => x.id === e.target.dataset.solId);
        const selIdx = Number(e.target.dataset.sel);
        if (!sol || !sol.selecciones[selIdx]) return;
        const newSt = e.target.value;
        const prevSt = e.target.dataset.prev || 'En revisión';

        if (newSt === 'Vendido') {
          openSoldModal(sol, selIdx, e.target, prevSt);
          return;
        }
        if (newSt === prevSt) return;
        const selRef = sol.selecciones[selIdx].ref;
        // «Visita programada» a mano: el admin asigna el hueco (p. ej. visita acordada por teléfono)
        if (newSt === SOL_STATES.VISIT_SCHEDULED) {
          e.target.value = prevSt;
          openAdminAssignSlotModal(sol, selRef, () => renderCandCards());
          return;
        }

        sol.selecciones[selIdx].estado = newSt;
        e.target.dataset.prev = newSt;
        renderCandCards();

        // Invitación de visita: se crea al pasar a «Programar visita» y se anula al salir de la fase de visita
        if (newSt === SOL_STATES.VISIT_TO_SCHEDULE) {
          await ensureVisitInvite(sol, selRef);
        } else if (isVisitStatus(prevSt)) {
          const inv = getClientInviteFor(sol.id, selRef);
          if (inv && isInviteOpen(inv)) await closeVisitInvite(inv.id, INVITE_STATES.CANCELLED);
        }

        trackBgOp(cloudSaveSol(sol));
        const viviendasEstados = (sol.selecciones || []).map(x => `${x.ref} (${normSolStatus(x.estado)})`).join(' | ');
        if (getCfg().appsScriptUrl) {
          queueSheetUpsert(sol, { 6: getSolOverallStatus(sol), 14: viviendasEstados });
        }
        notify(newSt === 'Aprobado'
          ? 'Marcada como Preaprobado (verde): el botón de Rentger ya es visible para el usuario'
          : newSt === SOL_STATES.VISIT_TO_SCHEDULE
            ? 'Marcada como Programar visita: el candidato ya puede elegir día y hora en «Mis visitas»'
            : `Marcada como ${solStatusLabel(newSt)}`);

        if (hasLiveSync && getAutoEmailEnabled() && sol.email) {
          const selUnit = sol.selecciones[selIdx];
          const prop = S.V.find(v => v.ref === selUnit.ref) || null;
          sendStatusChangeEmail(sol, { ref: selUnit.ref, status: newSt, prop });
        }
      }
    };

    body.onclick = async e => {
      const sendMailBtn = e.target.closest('[data-send-status-mail]');
      if (sendMailBtn) {
        if (sendMailBtn.disabled) return;
        const sol = S.SOLS.find(x => x.id === sendMailBtn.dataset.sendStatusMail);
        if (!sol) return;
        const sels = Array.isArray(sol.selecciones) ? sol.selecciones : [];
        const focusPriority = ['Vendido', SOL_STATES.VISIT_SCHEDULED, SOL_STATES.VISIT_TO_SCHEDULE, 'Aprobado'];
        const focusSel = focusPriority.reduce((found, st) => found || sels.find(x => normSolStatus(x.estado) === st), null) || sels[0] || null;
        const prop = focusSel ? (S.V.find(v => v.ref === focusSel.ref) || null) : null;
        const prevHtml = sendMailBtn.innerHTML;
        sendMailBtn.disabled = true;
        sendMailBtn.textContent = 'Enviando…';
        await sendStatusChangeEmail(sol, {
          ref: focusSel ? focusSel.ref : '',
          status: focusSel ? normSolStatus(focusSel.estado) : getSolOverallStatus(sol),
          prop
        });
        sendMailBtn.disabled = false;
        sendMailBtn.innerHTML = prevHtml;
        return;
      }
      const copyBtn = e.target.closest('[data-copy-reply]');
      if (copyBtn) {
        const sol = S.SOLS.find(x => x.id === copyBtn.dataset.copyReply);
        if (sol) {
          const msg = buildCandidateReplyMessage(sol);
          copyTextToClipboard(msg, `Mensaje para ${sol.nombre} copiado al portapapeles`, 'No se pudo copiar automáticamente al portapapeles');
        }
        return;
      }
      const rejBtn = e.target.closest('[data-reject-sol]');
      if (rejBtn) {
        const sol = S.SOLS.find(x => x.id === rejBtn.dataset.rejectSol);
        if (sol) openRejectModal(sol);
      }
    };

    if ($('quickLinkSheetBtn')) {
      $('quickLinkSheetBtn').onclick = () => {
        $('quickSheetBox').hidden = false;
        $('quickSheetUrl')?.focus();
      };
    }

    if ($('saveQuickSheetBtn')) {
      $('saveQuickSheetBtn').onclick = async () => {
        const url = $('quickSheetUrl').value.trim();
        if (!isSafeHttpUrl(url, ['docs.google.com'])) {
          notify('Pega un enlace válido de Google Sheets (https://docs.google.com/spreadsheets/...)');
          return;
        }
        const btn = $('saveQuickSheetBtn');
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = 'Guardando…';
        const ok = await cloudSaveConfig({ ...getCfg(), googleSheetUrl: url });
        if (ok) {
          notify('Enlace de Google Sheets guardado');
          renderAdmin('candidatos');
        } else {
          btn.disabled = false;
          btn.textContent = 'Guardar enlace';
        }
      };
    }

    if ($('syncSheetsBtn')) {
      $('syncSheetsBtn').onclick = async () => {
        clearTimeout(S.sheetFlushTimer);
        SHEET_PENDING_QUEUE.clear();
        const pending = getPendingSheetSols(getActiveSols());
        if (!pending.length) {
          notify('Google Sheets ya está al día: no hay candidaturas nuevas ni modificadas');
          return;
        }
        const btn = $('syncSheetsBtn');
        btn.disabled = true;
        btn.textContent = `Sincronizando ${pending.length}…`;
        const res = await syncToGoogleSheets('upsert_batch', pending);
        btn.disabled = false;
        updateSheetSyncBadge();
        notify(res.ok
          ? `${pending.length} ${pending.length === 1 ? 'candidatura actualizada' : 'candidaturas actualizadas'} en Google Sheets sin recargar el resto`
          : 'No se pudo conectar con Google Sheets. Revisa la URL de conexión.');
      };
    }

    if ($('rebuildSheetsBtn')) {
      $('rebuildSheetsBtn').onclick = async () => {
        const btn = $('rebuildSheetsBtn');
        btn.disabled = true;
        btn.textContent = 'Reconstruyendo…';
        const activeNow = getActiveSols();
        const res = await syncToGoogleSheets('sync_all', activeNow);
        btn.disabled = false;
        btn.textContent = 'Reconstruir hojas';
        updateSheetSyncBadge();
        notify(res.outdatedScript
          ? 'Actualiza Google Apps Script a v5.0 («Nueva versión») para reconstruir las hojas por promoción y activar emails automáticos.'
          : res.ok
            ? `Hojas por promoción reconstruidas (${activeNow.length} candidaturas activas en ${res.sheetsCount || 1} hoja${res.sheetsCount === 1 ? '' : 's'})`
            : 'No se pudo reconstruir Google Sheets. Revisa la URL de conexión.');
      };
    }

    if ($('copySheetsBtn')) {
      $('copySheetsBtn').onclick = () => {
        const cleanCell = v => sanitizeSheetCell(String(v ?? '').replace(/[\t\r\n]+/g, ' '));
        const tsv = [SHEET_HEADERS.join('\t'), ...getActiveSols().map(s => solToSheetRow(s).map(cleanCell).join('\t'))].join('\n');
        copyTextToClipboard(
          tsv,
          'Tabla copiada: abre tu Google Sheets y pulsa Ctrl+V en la celda A1',
          'No se pudo copiar automáticamente; revisa permisos del portapapeles'
        );
      };
    }

    $('exportCsvBtn').onclick = () => {
      const headers = ['ID', 'Fecha', 'Nombre', 'Doc', 'Email', 'Estado', 'Telefono', 'Adultos', 'Ninos', 'Mascotas', 'Ingresos_Mes', 'Aval', 'Viviendas_Estados'];
      const rows = getActiveSols().map(s => [
        s.id, s.fecha, s.nombre, `${s.tipoDoc}:${s.dni}`, s.email, getSolOverallStatus(s), s.telefono,
        s.adultos, s.ninos, s.mascotas, s.ingresos, s.aval,
        (s.selecciones || []).map(x => `${x.ref}(${normSolStatus(x.estado)})`).join(' | ')
      ].map(v => `"${String(sanitizeSheetCell(v)).replace(/"/g, '""')}"`).join(';'));
      const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
      const blobUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `Candidatos_Deltacor_Properties_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      notify('Archivo CSV compatible con Excel descargado');
    };

    if (hasLiveSync) renderScriptVersionBanner('candScriptBanner');
  }

  /* TAB 2B: ARCHIVO (Candidaturas Vendidas y Rechazadas guardadas opcionalmente) */
  if (S.adminTab === 'archivo') {
    const c = getCfg();
    const safeArchSheetHref = isSafeHttpUrl(c.googleSheetUrl, ['docs.google.com']) ? c.googleSheetUrl : '';
    const hasSheetLink = Boolean(safeArchSheetHref);
    const hasLiveSync = Boolean(c.appsScriptUrl);
    let archFilter = 'ALL';

    const drawArchive = () => {
      const allArch = getArchivedSols();
      const soldCount = allArch.filter(s => s.archiveReason === 'Vendido').length;
      const rejCount = allArch.filter(s => s.archiveReason === 'Rechazada').length;
      const list = archFilter === 'ALL' ? allArch : allArch.filter(s => s.archiveReason === archFilter);

      body.innerHTML = `
      <div id="archScriptBanner"></div>
      <div class="panel" style="margin-bottom:16px;padding:16px 18px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
          <div>
            <b style="font-size:.95rem">Archivo de candidaturas (Hoja «Archivo» en Google Sheets)</b>
            <div class="m" style="margin-top:2px">Aquí se guardan automáticamente las operaciones marcadas como <b>Alquilada</b> y, de manera opcional, las <b>Rechazadas</b> que decidas conservar.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            ${hasSheetLink ? `<a class="btn ok sm" href="${esc(safeArchSheetHref)}" target="_blank" rel="noopener noreferrer">${ICO('file')} Abrir Google Sheets</a>` : ''}
            ${hasLiveSync ? `<button class="btn sm" type="button" id="syncArchiveBtn">${ICO('check')} Sincronizar hoja Archivo</button>` : ''}
          </div>
        </div>
      </div>

      <div class="chips" style="margin-bottom:14px">
        <button type="button" class="chip ${archFilter === 'ALL' ? 'on' : ''}" id="archChipAll" data-af="ALL">Todas (${allArch.length})</button>
        <button type="button" class="chip ${archFilter === 'Vendido' ? 'on' : ''}" id="archChipSold" data-af="Vendido">Alquiladas (${soldCount})</button>
        <button type="button" class="chip ${archFilter === 'Rechazada' ? 'on' : ''}" id="archChipRej" data-af="Rechazada">Rechazadas (${rejCount})</button>
      </div>

      <div id="archCardsList">
      ${!list.length ? '<div class="panel"><p class="m">No hay candidaturas en el archivo para este filtro.</p></div>' :
        list.map(s => {
          const isSold = s.archiveReason === 'Vendido';
          return `
          <div class="panel" style="margin-bottom:14px" data-arch-card="${esc(s.id)}">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:10px">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <b>${esc(s.nombre)}</b>
                  <span class="arch-badge ${isSold ? 'sold' : 'rej'}">${esc(s.archiveReason || 'Archivada')}</span>
                </div>
                <div class="m" style="margin-top:4px">${esc(s.tipoDoc)}: ${esc(s.dni)} · <a href="mailto:${esc(s.email)}" style="color:var(--b1)">${esc(s.email)}</a> · Tel: ${esc(s.telefono)}</div>
                <div class="m" style="margin-top:2px">Archivado el ${esc(s.archivedAt || s.fecha)}${s.archivedBy ? ` por <b>${esc(s.archivedBy)}</b>` : ''}</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start">
                <button type="button" class="btn g sm" data-restore-sol="${esc(s.id)}">Restaurar</button>
                <button type="button" class="btn bad sm" data-purge-sol="${esc(s.id)}">Eliminar</button>
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:.84rem">
              <b>Ingresos:</b> ${eur(s.ingresos)}/mes ·
              <b>Viviendas:</b> ${(s.selecciones || []).map(x => `${esc(x.ref)} (${esc(normSolStatus(x.estado))})`).join(' | ')}
            </div>
            ${s.comentario ? `<div class="m" style="margin-top:6px">${ICO('note')} <i>"${esc(s.comentario)}"</i></div>` : ''}
          </div>`;
        }).join('')}
      </div>`;

      if ($('syncArchiveBtn')) {
        $('syncArchiveBtn').onclick = async () => {
          const btn = $('syncArchiveBtn');
          btn.disabled = true;
          btn.textContent = 'Sincronizando…';
          const archNow = getArchivedSols();
          const res = await syncToGoogleSheets('sync_archive', archNow);
          btn.disabled = false;
          btn.innerHTML = `${ICO('check')} Sincronizar hoja Archivo`;
          notify(res.outdatedScript
            ? 'Actualiza Google Apps Script a v5.0 e implementa una «Nueva versión».'
            : res.ok
              ? `Hoja «Archivo» sincronizada en Google Sheets (${archNow.length} registros con Estado en color y columna Promoción)`
              : `No se pudo sincronizar la hoja Archivo: ${res.error || 'revisa la URL de Apps Script v5.0'}`);
        };
      }
      if (hasLiveSync) renderScriptVersionBanner('archScriptBanner');
    };

    const refreshArchiveChips = () => {
      const allArchNow = getArchivedSols();
      const soldNow = allArchNow.filter(s => s.archiveReason === 'Vendido').length;
      const rejNow = allArchNow.filter(s => s.archiveReason === 'Rechazada').length;
      if ($('archChipAll')) $('archChipAll').textContent = `Todas (${allArchNow.length})`;
      if ($('archChipSold')) $('archChipSold').textContent = `Alquiladas (${soldNow})`;
      if ($('archChipRej')) $('archChipRej').textContent = `Rechazadas (${rejNow})`;
      refreshAdminHeaderCounts();
    };
    const findArchCard = id => Array.from(body.querySelectorAll('[data-arch-card]')).find(el => el.dataset.archCard === id);

    body.onclick = e => {
      const fBtn = e.target.closest('[data-af]');
      if (fBtn) {
        archFilter = fBtn.dataset.af;
        drawArchive();
        return;
      }

      const restBtn = e.target.closest('[data-restore-sol]');
      if (restBtn) {
        const sol = S.SOLS.find(x => x.id === restBtn.dataset.restoreSol);
        if (!sol) return;
        const dlg = $('dlg');
        dlg.oncancel = null;
        dlg.classList.remove('wide');
        dlg.innerHTML = `
          <h3>Restaurar candidatura</h3>
          <p class="m" style="margin-top:6px">Se devolverá a <b>${esc(sol.nombre)}</b> a la pestaña <b>Candidaturas</b> en estado <i>En revisión</i> y se moverá de nuevo a la hoja principal de Google Sheets.</p>
          ${hasLiveSync && sol.email ? `
            <label class="confirm-check">
              <input type="checkbox" id="restSendEmailChk">
              <span>Avisar por correo a <b>${esc(sol.email)}</b> de que su solicitud vuelve a «En revisión»</span>
            </label>` : ''}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
            <button type="button" class="btn g sm" id="restCancelBtn">Cancelar</button>
            <button type="button" class="btn sm" id="restConfirmBtn">Confirmar restauración</button>
          </div>`;
        safeShowModal(dlg);
        $('restCancelBtn').onclick = () => dlg.close();
        $('restConfirmBtn').onclick = () => {
          const shouldSendMail = Boolean($('restSendEmailChk')?.checked);
          sol.archived = false;
          delete sol.archivePromo;
          delete sol.archiveReason;
          delete sol.archivedAt;
          delete sol.archivedBy;
          sol.selecciones = (sol.selecciones || []).map(x => ({ ...x, estado: 'En revisión' }));

          dlg.close();
          removeCardSmoothly(findArchCard(sol.id), 'archCardsList', '<div class="panel"><p class="m">No hay candidaturas en el archivo para este filtro.</p></div>');
          refreshArchiveChips();
          notify(`Candidatura de ${sol.nombre} restaurada a Candidaturas`);

          trackBgOp(cloudSaveSol(sol));
          enqueueSheetOp('restore', sol, {}, sheetRes => {
            if (sheetRes?.outdatedScript) {
              notify('Restaurada en la web, pero actualiza Apps Script a v5.0 («Nueva versión») para moverla a su hoja de promoción.');
            } else if (sheetRes && !sheetRes.ok) {
              notify(`Restaurada en la web, pero falló Excel: ${sheetRes.error || 'revisa Apps Script'}`);
            }
          });
          if (shouldSendMail) {
            const firstRef = (sol.selecciones && sol.selecciones[0]?.ref) || '';
            const firstProp = firstRef ? (S.V.find(v => v.ref === firstRef) || null) : null;
            sendStatusChangeEmail(sol, { ref: firstRef, status: 'En revisión', prop: firstProp });
          }
        };
        return;
      }

      const purgeBtn = e.target.closest('[data-purge-sol]');
      if (purgeBtn) {
        const sol = S.SOLS.find(x => x.id === purgeBtn.dataset.purgeSol);
        if (!sol) return;
        const dlg = $('dlg');
        dlg.oncancel = null;
        dlg.classList.remove('wide');
        dlg.innerHTML = `
          <h3>Eliminar definitivamente del Archivo</h3>
          <p class="m" style="margin-top:6px">Esta acción eliminará la candidatura de <b>${esc(sol.nombre)}</b> (${esc(sol.id)}) del panel y de la hoja <b>Archivo</b> en Google Sheets. El cliente seguirá viéndola en su <b>Historial</b> (sin DNI, teléfono ni ingresos).</p>
          <label class="confirm-check" style="background:var(--bad-bg);color:var(--bad-tx);padding:9px 10px;border-radius:4px;border:1px solid rgba(239,68,68,.3)">
            <input type="checkbox" id="purgeVerifyChk">
            <span>Verificación: confirmo que deseo eliminar definitivamente este registro (${esc(S.CURRENT_USER.email)}).</span>
          </label>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
            <button type="button" class="btn g sm" id="purgeCancelBtn">Cancelar</button>
            <button type="button" class="btn bad sm" id="purgeConfirmBtn" disabled>Eliminar definitivamente</button>
          </div>`;
        safeShowModal(dlg);
        $('purgeVerifyChk').onchange = () => { $('purgeConfirmBtn').disabled = !$('purgeVerifyChk').checked; };
        $('purgeCancelBtn').onclick = () => dlg.close();
        $('purgeConfirmBtn').onclick = () => {
          if (!$('purgeVerifyChk').checked) return;
          S.SOLS = S.SOLS.filter(x => x.id !== sol.id);

          dlg.close();
          removeCardSmoothly(findArchCard(sol.id), 'archCardsList', '<div class="panel"><p class="m">No hay candidaturas en el archivo para este filtro.</p></div>');
          refreshArchiveChips();
          notify(`Registro de ${sol.nombre} eliminado definitivamente`);

          trackBgOp(cloudKeepClientHistory(sol, sol.archiveReason || 'Archivada'));
          enqueueSheetOp('delete', sol.id, { sheetName: ARCHIVE_SHEET_NAME }, sheetRes => {
            if (sheetRes?.outdatedScript) {
              notify('Eliminada de la web, pero actualiza Apps Script a v5.0 («Nueva versión») para borrarla del Excel.');
            } else if (sheetRes && !sheetRes.ok) {
              notify(`Eliminada de la web, pero falló Excel: ${sheetRes.error || 'revisa Apps Script'}`);
            }
          });
        };
      }
    };

    drawArchive();
  }

  /* TAB 2C: SUSCRIPTORES DE ALERTAS ("ENTÉRATE ANTES QUE NADIE") */
  /* TAB: VISITAS (calendario por promoción, huecos y reservas) */
  if (S.adminTab === 'visitas') {
    if (!S.VISITS_LOADED) {
      // Un solo intento por apertura: si falla, se explica el motivo (sin reintentos en bucle)
      if (S.VISITS_LOAD_ERROR) {
        body.innerHTML = visitsLoadErrorHtml(true);
        body.querySelector('[data-visits-retry]').onclick = () => { S.VISITS_LOAD_ERROR = ''; renderAdmin('visitas'); };
        return;
      }
      body.innerHTML = '<div class="panel"><p class="m">Cargando visitas…</p></div>';
      loadVisitsForAdmin().then(() => { if (S.adminTab === 'visitas') renderAdmin('visitas'); });
      return;
    }
    const pad2 = n => String(n).padStart(2, '0');
    const todayStr = (() => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; })();
    const visitGroups = visitGroupsForAdmin();
    if (!visitGroups.some(g => g.id === visitAdminPromo)) visitAdminPromo = (getPublicPromos()[0] || S.PROMOS[0] || {}).id || 'cadmia';
    if (!/^\d{4}-\d{2}$/.test(visitAdminMonth)) visitAdminMonth = todayStr.slice(0, 7);
    if (!visitAdminDay || visitAdminDay.slice(0, 7) !== visitAdminMonth) {
      visitAdminDay = todayStr.slice(0, 7) === visitAdminMonth ? todayStr : `${visitAdminMonth}-01`;
    }
    const inviteById = id => S.VISIT_INVITES.find(i => i.id === id) || null;
    // Refresco automático si los datos tienen más de 1 minuto (reservas o cambios hechos por candidatos)
    const REFRESH_MS = 60 * 1000;
    if (Date.now() - Math.max(S.VISITS_LOADED_AT, VISITS_REFRESH_TRIED_AT) > REFRESH_MS) {
      VISITS_REFRESH_TRIED_AT = Date.now();
      loadVisitsForAdmin().then(() => { if (S.adminTab === 'visitas' && location.hash.startsWith('#admin/visitas')) drawVisits(); });
    }

    const drawVisits = () => {
      // Siempre a partir de los datos actuales (tras borrar, crear o reservar se redibuja sin recargar)
      const nowMs = Date.now();
      const promoSlots = S.VISIT_SLOTS.filter(sl => sl.promoId === visitAdminPromo);
      const [yy, mm] = visitAdminMonth.split('-').map(Number);
      const first = new Date(yy, mm - 1, 1);
      const daysInMonth = new Date(yy, mm, 0).getDate();
      const lead = (first.getDay() + 6) % 7; // lunes = 0
      const monthName = first.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      const cells = [];
      for (let i = 0; i < lead; i++) cells.push('<div class="vis-cal-cell empty" aria-hidden="true"></div>');
      for (let d = 1; d <= daysInMonth; d++) {
        const date = `${visitAdminMonth}-${pad2(d)}`;
        const daySlots = promoSlots.filter(sl => sl.date === date);
        const booked = daySlots.filter(sl => sl.booked).length;
        const free = daySlots.filter(sl => !sl.booked && slotStartMs(sl) > nowMs).length;
        cells.push(`<button type="button" class="vis-cal-cell ${date === visitAdminDay ? 'sel' : ''} ${date === todayStr ? 'today' : ''} ${date < todayStr ? 'past' : ''}" data-vis-day="${date}" aria-label="${esc(formatVisitDate(date))}: ${free} libres, ${booked} reservadas">
          <span class="vis-cal-num">${d}</span>
          ${free ? `<span class="vis-cal-badge free">${free} libre${free === 1 ? '' : 's'}</span>` : ''}
          ${booked ? `<span class="vis-cal-badge booked">${booked} visita${booked === 1 ? '' : 's'}</span>` : ''}
        </button>`);
      }
      const daySlots = promoSlots.filter(sl => sl.date === visitAdminDay).sort((a, b) => slotStartMs(a) - slotStartMs(b));
      const dayFreeCount = daySlots.filter(sl => !sl.booked && slotStartMs(sl) > nowMs).length;
      const slotRow = sl => {
        const inv = sl.booked ? inviteById(sl.inviteId) : null;
        const started = slotStartMs(sl) <= nowMs;
        let stateHtml = '';
        let actions = '';
        if (!sl.booked) {
          stateHtml = started ? '<span class="st OFF">Sin reservar</span>' : '<span class="st D">Libre</span>';
          actions = started ? '' : `<button type="button" class="btn g sm" data-vis-del="${esc(sl.id)}">Borrar</button>`;
        } else if (inv) {
          const disp = inviteDisplayStatus(inv, nowMs);
          stateHtml = `<span class="st ${disp.cls === 'ok' ? 'D' : disp.cls === 'bad' ? 'A' : disp.cls === 'off' ? 'OFF' : 'R'}">${esc(disp.label)}</span>`;
          actions = isInviteOpen(inv)
            ? (started
              ? `<button type="button" class="btn ok sm" data-vis-done="${esc(inv.id)}">Visita realizada</button><button type="button" class="btn g sm" data-vis-noshow="${esc(inv.id)}">No se presentó</button>`
              : `<button type="button" class="btn g sm" data-vis-unbook="${esc(inv.id)}">Anular reserva</button>`)
            : '';
        } else {
          stateHtml = '<span class="st R">Reservado</span>';
        }
        return `
          <div class="vis-slot-row ${sl.booked ? 'is-booked' : ''}">
            <b class="vis-slot-time">${esc(sl.time)}</b>
            <div class="vis-slot-info">
              ${stateHtml}
              ${inv ? `<div class="vis-slot-who"><b>${esc(inv.nombre || '')}</b> · ${esc(inv.ref || '')}${inv.telefono ? ` · <a href="tel:${esc(String(inv.telefono).replace(/[^+\d]/g, ''))}">${esc(inv.telefono)}</a>` : ''}<br><span class="m">${esc(inv.email || '')}</span></div>` : ''}
            </div>
            <div class="vis-slot-acts">${actions}</div>
          </div>`;
      };
      const upcoming = S.VISIT_INVITES
        .filter(i => i.status === INVITE_STATES.BOOKED && slotStartMs({ startsAt: i.slotStartsAt }) > nowMs - 3 * 3600e3)
        .sort((a, b) => slotStartMs({ startsAt: a.slotStartsAt }) - slotStartMs({ startsAt: b.slotStartsAt }))
        .slice(0, 12);
      const pending = S.VISIT_INVITES.filter(i => i.status === INVITE_STATES.PENDING)
        .sort((a, b) => slotStartMs({ startsAt: a.createdAt }) - slotStartMs({ startsAt: b.createdAt }));
      const freeFuture = promoSlots.filter(sl => !sl.booked && slotStartMs(sl) > nowMs).length;

      body.innerHTML = `
        <div class="vis-layout">
          <div class="panel vis-cal-panel">
            <div class="vis-cal-head">
              <select id="visPromoSel" aria-label="Promoción o vivienda independiente">${visitGroups.map(g => `<option value="${esc(g.id)}" ${g.id === visitAdminPromo ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
              <div class="vis-month-nav">
                <button type="button" class="btn g sm" data-vis-month="-1" aria-label="Mes anterior">‹</button>
                <b>${esc(monthName.charAt(0).toUpperCase() + monthName.slice(1))}</b>
                <button type="button" class="btn g sm" data-vis-month="1" aria-label="Mes siguiente">›</button>
              </div>
            </div>
            <p class="m" style="font-size:.78rem;margin:6px 0 10px;display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><span>${freeFuture} hueco${freeFuture === 1 ? '' : 's'} libre${freeFuture === 1 ? '' : 's'} en esta promoción. Pulsa un día para ver sus visitas o crear huecos.</span><button type="button" class="btn g sm" data-vis-refresh title="Ver las reservas y cambios más recientes de los candidatos">Actualizar</button></p>
            <div class="vis-cal-grid">
              ${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(d => `<div class="vis-cal-dow">${d}</div>`).join('')}
              ${cells.join('')}
            </div>
          </div>

          <div class="panel vis-day-panel">
            <h3 style="margin-bottom:4px">${esc(formatVisitDate(visitAdminDay))}</h3>
            <p class="m" style="font-size:.78rem;margin-bottom:10px">${esc(visitGroupInfo(visitAdminPromo).name)}${visitGroupInfo(visitAdminPromo).location ? ` · ${esc(visitGroupInfo(visitAdminPromo).location)}` : ''}</p>
            ${visitAdminDay >= todayStr ? `
            <form class="vis-gen" id="visGenForm">
              <label>Desde<input type="time" id="visGenStart" value="${esc(visitGenPrefs.start)}" required></label>
              <label>Hasta<input type="time" id="visGenEnd" value="${esc(visitGenPrefs.end)}" required></label>
              <label>Cada (min)<input type="number" id="visGenStep" value="${esc(visitGenPrefs.step)}" min="10" max="240" step="5" required></label>
              <label>Duración (min)<input type="number" id="visGenDur" value="${esc(visitGenPrefs.dur)}" min="10" max="240" step="5" required></label>
              <label title="Crea los mismos horarios el mismo día de las semanas siguientes">Repetir semanas<input type="number" id="visGenRepeat" value="${esc(visitGenPrefs.repeat)}" min="0" max="8" step="1"></label>
              <button type="submit" class="btn sm">${ICO('plus')} Crear huecos</button>
            </form>` : '<p class="m" style="font-size:.8rem">Día pasado: no se pueden crear huecos.</p>'}
            <div class="vis-slot-list">${daySlots.length ? daySlots.map(slotRow).join('') : '<p class="m" style="font-size:.84rem;padding:10px 0">No hay huecos este día.</p>'}</div>
            ${dayFreeCount > 1 ? `<div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="btn g sm" data-vis-del-day="${esc(visitAdminDay)}">Borrar los ${dayFreeCount} huecos libres de este día</button></div>` : ''}
          </div>
        </div>

        <div class="vis-layout" style="margin-top:14px">
          <div class="panel">
            <h3 style="margin-bottom:8px">Próximas visitas (todas las promociones)</h3>
            ${upcoming.length ? upcoming.map(inv => `
              <div class="vis-list-row">
                <b>${esc(inv.slotLabel || '')}</b>
                <span>${esc(inv.nombre || '')} · ${esc(inv.unitLabel || inv.ref || '')}</span>
                ${inv.telefono ? `<a href="tel:${esc(String(inv.telefono).replace(/[^+\d]/g, ''))}" class="m">${esc(inv.telefono)}</a>` : ''}
              </div>`).join('') : '<p class="m" style="font-size:.84rem">No hay visitas reservadas.</p>'}
          </div>
          <div class="panel">
            <h3 style="margin-bottom:8px">Pendientes de elegir día (${pending.length})</h3>
            ${pending.length ? pending.map(inv => `
              <div class="vis-list-row">
                <span><b>${esc(inv.nombre || '')}</b> · ${esc(inv.unitLabel || inv.ref || '')}</span>
                <span class="m">${esc(inv.email || '')}</span>
                <span style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="btn sm" data-vis-assign="${esc(inv.id)}">Asignar hueco</button>
                  <button type="button" class="btn g sm" data-vis-remind="${esc(inv.id)}">Reenviar invitación</button>
                </span>
              </div>`).join('') : '<p class="m" style="font-size:.84rem">Nadie pendiente. Las invitaciones se crean al pasar una vivienda a «Programar visita» en Candidaturas.</p>'}
          </div>
        </div>`;

      $('visPromoSel').onchange = e => { visitAdminPromo = e.target.value; renderAdmin('visitas'); };
      const gen = $('visGenForm');
      if (gen) gen.oninput = () => {
        visitGenPrefs = { start: $('visGenStart').value, end: $('visGenEnd').value, step: $('visGenStep').value, dur: $('visGenDur').value, repeat: $('visGenRepeat').value };
      };
      if (gen) gen.onsubmit = async ev => {
        ev.preventDefault();
        if (gen.dataset.busy) return;
        gen.dataset.busy = '1';
        const submitBtn = gen.querySelector('button[type=submit]');
        const submitHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creando…'; }
        const unlock = () => { delete gen.dataset.busy; if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = submitHtml; } };
        const repeat = Math.max(0, Math.min(8, Math.round(Number($('visGenRepeat').value) || 0)));
        // Huecos que existen AHORA en el servidor para esta promoción (por si otro admin o un candidato
        // los cambió): nunca se sobrescribe un hueco existente, y menos uno reservado.
        try {
          const fresh = await getDocs(query(collection(fbDb, 'visitSlots'), where('promoId', '==', visitAdminPromo)));
          const byId = new Map(S.VISIT_SLOTS.map(sl => [sl.id, sl]));
          fresh.docs.map(visitDocData).forEach(sl => byId.set(sl.id, sl));
          S.VISIT_SLOTS = [...byId.values()];
        } catch (err) {
          unlock();
          reportCloudWriteError('los huecos de visita', err);
          return;
        }
        const existingIds = new Set(S.VISIT_SLOTS.map(sl => sl.id));
        const created = [];
        let lastError = '';
        for (let w = 0; w <= repeat; w++) {
          const d = new Date(`${visitAdminDay}T12:00:00`);
          d.setDate(d.getDate() + 7 * w);
          const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
          const r = buildDaySlots({ promoId: visitAdminPromo, date, start: $('visGenStart').value, end: $('visGenEnd').value, step: $('visGenStep').value, duration: $('visGenDur').value, existingIds });
          if (r.error && !r.slots.length) lastError = r.error;
          r.slots.forEach(sl => { existingIds.add(sl.id); created.push(sl); });
        }
        if (!created.length) { unlock(); notify(lastError || 'Esos huecos ya existen'); drawVisits(); return; }
        const ops = created.map(sl => ({
          type: 'set',
          ref: doc(fbDb, 'visitSlots', sl.id),
          data: { id: sl.id, promoId: sl.promoId, date: sl.date, time: sl.time, duration: sl.duration, startsAt: Timestamp.fromMillis(sl.startsAtMs), booked: false, inviteId: '', bookedAt: null, createdAt: Timestamp.now(), createdBy: S.CURRENT_USER?.email || '' }
        }));
        try {
          await commitFirestoreOpsBatched(ops);
          ops.forEach(op => S.VISIT_SLOTS.push({ ...op.data }));
          notify(`${created.length} hueco(s) creados${repeat ? ` en ${repeat + 1} semanas` : ''}`);
          drawVisits();
        } catch (err) {
          unlock();
          reportCloudWriteError('los huecos de visita', err);
        }
      };
    };
    drawVisits();

    body.onclick = async e => {
      const t = e.target.closest('button,[data-vis-day]');
      if (!t) return;
      if (t.dataset.visDay) { visitAdminDay = t.dataset.visDay; drawVisits(); return; }
      if (t.dataset.visMonth) {
        const [yy, mm] = visitAdminMonth.split('-').map(Number);
        const d = new Date(yy, mm - 1 + Number(t.dataset.visMonth), 1);
        visitAdminMonth = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
        visitAdminDay = '';
        renderAdmin('visitas');
        return;
      }
      if (t.hasAttribute('data-vis-refresh')) {
        t.disabled = true;
        await loadVisitsForAdmin();
        notify(S.VISITS_LOAD_ERROR ? 'No se pudieron actualizar las visitas' : 'Visitas actualizadas');
        drawVisits();
        return;
      }
      if (t.dataset.visDel || t.dataset.visDelDay) {
        const ids = t.dataset.visDel
          ? [t.dataset.visDel]
          : S.VISIT_SLOTS.filter(sl => sl.promoId === visitAdminPromo && sl.date === t.dataset.visDelDay && !sl.booked && slotStartMs(sl) > Date.now()).map(sl => sl.id);
        if (!ids.length) return;
        if (t.dataset.visDelDay && !window.confirm(`¿Borrar los ${ids.length} huecos libres del ${formatVisitDate(t.dataset.visDelDay)}? Las visitas ya reservadas no se tocan.`)) return;
        // Se quitan de la pantalla AL INSTANTE; la comprobación con el servidor va por detrás.
        // Si alguno se acababa de reservar (o falla la conexión), vuelve a aparecer con un aviso.
        const removed = S.VISIT_SLOTS.filter(x => ids.includes(x.id));
        S.VISIT_SLOTS = S.VISIT_SLOTS.filter(x => !ids.includes(x.id));
        drawVisits();
        try {
          // Transacción: solo se borran los huecos que SIGUEN libres en el servidor
          const res = await runTransaction(fbDb, async tx => {
            const snaps = [];
            for (const id of ids) snaps.push(await tx.get(doc(fbDb, 'visitSlots', id)));
            const deleted = [];
            const busy = [];
            snaps.forEach((sn, i) => {
              if (!sn.exists()) { deleted.push(ids[i]); return; }
              if (sn.data().booked) { busy.push(visitDocData(sn)); return; }
              tx.delete(sn.ref);
              deleted.push(ids[i]);
            });
            return { deleted, busy };
          });
          if (res.busy.length) {
            res.busy.forEach(fresh => { if (!getSlotById(fresh.id)) S.VISIT_SLOTS.push(fresh); });
            drawVisits();
            await loadVisitsForAdmin();
            notify(res.busy.length === 1 ? 'Ese hueco acaba de reservarlo un candidato: no se ha borrado.' : `${res.busy.length} huecos acaban de reservarse y no se han borrado.`);
            drawVisits();
          } else if (res.deleted.length > 1) {
            notify(`${res.deleted.length} huecos borrados`);
          }
        } catch (err) {
          const back = removed.filter(x => !getSlotById(x.id));
          S.VISIT_SLOTS = [...S.VISIT_SLOTS, ...back];
          drawVisits();
          reportCloudWriteError('el hueco', err);
        }
        return;
      }
      const invId = t.dataset.visUnbook || t.dataset.visDone || t.dataset.visNoshow || t.dataset.visAssign || t.dataset.visRemind;
      const inv = invId ? inviteById(invId) : null;
      if (!inv) return;
      const sol = S.SOLS.find(x => x.id === inv.solId) || null;
      const prop = S.V.find(v => String(v.ref).toUpperCase() === String(inv.ref).toUpperCase()) || null;
      if (t.dataset.visUnbook) {
        if (!window.confirm(`¿Anular la visita de ${inv.nombre} (${inv.slotLabel})? El hueco quedará libre y podrá elegir otro.`)) return;
        t.disabled = true;
        t.textContent = 'Guardando…';
        try {
          await cancelVisitBooking(inv);
          reconcileVisitStatuses();
          notify('Reserva anulada: el candidato puede elegir otro día');
        } catch (err) {
          if (err?.code === 'visit-conflict') notify(err.message);
          else reportCloudWriteError('la anulación de la visita', err);
          await loadVisitsForAdmin();
        }
        drawVisits();
        return;
      }
      if (t.dataset.visDone || t.dataset.visNoshow) {
        const done = Boolean(t.dataset.visDone);
        t.disabled = true;
        t.textContent = 'Guardando…';
        const ok = await closeVisitInvite(inv.id, done ? INVITE_STATES.DONE : INVITE_STATES.NOSHOW);
        if (!ok) { drawVisits(); return; }
        if (done && sol && hasLiveSyncForVisits() && getAutoEmailEnabled()) {
          sendStatusChangeEmail(sol, { ref: inv.ref, status: 'Visita realizada', prop });
        }
        notify(done ? `Visita de ${inv.nombre} marcada como realizada` : `Visita de ${inv.nombre} marcada como no presentada`);
        drawVisits();
        return;
      }
      if (t.dataset.visAssign) {
        if (sol) openAdminAssignSlotModal(sol, inv.ref, () => drawVisits());
        else notify('No se encuentra la candidatura de esta invitación');
        return;
      }
      if (t.dataset.visRemind) {
        if (!sol) { notify('No se encuentra la candidatura de esta invitación'); return; }
        sendStatusChangeEmail(sol, { ref: inv.ref, status: SOL_STATES.VISIT_TO_SCHEDULE, prop });
      }
    };
    return;
  }

  if (S.adminTab === 'suscriptores') {
    body.innerHTML = `
      <div class="panel" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <h3>Lista prioritaria de suscriptores</h3>
            <p class="m" style="margin-top:4px;font-size:.82rem">Personas apuntadas al apartado <b>«Entérate antes que nadie de las nuevas viviendas»</b>. Se guardan en Firestore y en la pestaña <b>Suscriptores</b> de Google Sheets.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <button type="button" class="btn sm" id="subBroadcastBtn">${ICO('mail')} Avisar por email</button>
            <button type="button" class="btn g sm" id="subCopyEmailsBtn">${ICO('file')} Copiar emails</button>
            <button type="button" class="btn g sm" id="subExportCsvBtn">${ICO('download')} Exportar CSV</button>
          </div>
        </div>
        <div class="cand-filters" style="margin:14px 0 0;grid-template-columns:minmax(180px,1.6fr) repeat(2,minmax(140px,1fr))">
          <input id="subSearch" type="search" placeholder="Buscar por nombre, email o teléfono…">
          <select id="subRoomF">
            <option value="ALL">Todos los dormitorios</option>
            <option value="Cualquiera">Cualquiera</option>
            <option value="1 dormitorio">1 dormitorio</option>
            <option value="2 dormitorios">2 dormitorios</option>
            <option value="3 dormitorios">3 dormitorios</option>
            <option value="4 o más dormitorios">4 o más dormitorios</option>
          </select>
          <select id="subStatusF">
            <option value="Activo">Solo activos</option>
            <option value="ALL">Todos</option>
            <option value="Baja">Dados de baja</option>
          </select>
        </div>
      </div>
      <div id="subListWrap"></div>`;

    const getFilteredSubs = () => {
      const q = ($('subSearch')?.value || '').trim().toLowerCase();
      const rf = $('subRoomF')?.value || 'ALL';
      const sf = $('subStatusF')?.value || 'Activo';
      return S.SUBS.filter(s => {
        if (!s || !s.email) return false;
        const st = s.estado === 'Baja' ? 'Baja' : 'Activo';
        if (sf !== 'ALL' && st !== sf) return false;
        if (rf !== 'ALL' && String(s.habitaciones || 'Cualquiera') !== rf) return false;
        if (q) {
          const hay = `${s.nombre || ''} ${s.email || ''} ${s.telefono || ''} ${s.presupuesto || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    };

    const drawSubs = () => {
      const list = getFilteredSubs();
      const wrap = $('subListWrap');
      if (!wrap) return;
      if (!list.length) {
        wrap.innerHTML = `<div class="panel"><p class="m">No hay suscriptores que coincidan con este filtro${S.SUBS.length ? '' : ' todavía. Cuando alguien se apunte en la portada o en Promociones aparecerá aquí automáticamente'}.</p></div>`;
        return;
      }
      wrap.innerHTML = `<div style="display:grid;gap:10px">${list.map(s => {
        const isActive = s.estado !== 'Baja';
        const phoneDigits = String(s.telefono || '').replace(/\D/g, '');
        const waNum = phoneDigits.length >= 9 ? (phoneDigits.length === 9 ? '34' + phoneDigits : phoneDigits) : '';
        const waMsg = `Hola ${s.nombre || ''}, te escribimos desde Deltacor Properties por tu suscripción a avisos de nuevas viviendas.`;
        return `
          <div class="panel" style="padding:14px 16px">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
              <div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                  <b>${esc(s.nombre || 'Sin nombre')}</b>
                  <span class="st ${isActive ? 'D' : 'OFF'}">${isActive ? 'Activo' : 'Baja'}</span>
                  <span class="m" style="font-size:.76rem">${esc(s.fecha || '')} · ${esc(s.origen || 'Web')}</span>
                </div>
                <div class="m" style="font-size:.83rem;margin-top:4px">
                  ${ICO('mail')} <a href="mailto:${esc(s.email)}" style="color:var(--b1);text-decoration:none;font-weight:600">${esc(s.email)}</a>
                  ${s.telefono ? ` · Tel: <b>${esc(s.telefono)}</b>` : ''}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
                  <span class="ref-badge">${esc(s.habitaciones || 'Cualquiera')}</span>
                  <span class="ref-badge">${esc(s.presupuesto || 'Sin límite')}</span>
                </div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                ${waNum ? `<a class="btn ok sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/${waNum}?text=${encodeURIComponent(waMsg)}">${ICO('whatsapp')} WhatsApp</a>` : ''}
                <button type="button" class="btn g sm" data-sub-toggle="${esc(s.id)}">${isActive ? 'Marcar baja' : 'Reactivar'}</button>
                <button type="button" class="btn bad sm" data-sub-del="${esc(s.id)}">Eliminar</button>
              </div>
            </div>
          </div>`;
      }).join('')}</div>`;
    };

    let subSearchTimer = null;
    $('subSearch').oninput = () => { clearTimeout(subSearchTimer); subSearchTimer = setTimeout(drawSubs, 140); };
    $('subRoomF').onchange = drawSubs;
    $('subStatusF').onchange = drawSubs;

    $('subListWrap').onclick = async e => {
      const togBtn = e.target.closest('[data-sub-toggle]');
      if (togBtn) {
        const sub = S.SUBS.find(x => x.id === togBtn.dataset.subToggle);
        if (!sub) return;
        sub.estado = sub.estado === 'Baja' ? 'Activo' : 'Baja';
        refreshAdminHeaderCounts();
        drawSubs();
        await cloudSaveSubscriber(sub);
        notify(`Suscriptor marcado como ${sub.estado}`);
        return;
      }
      const delBtn = e.target.closest('[data-sub-del]');
      if (delBtn) {
        const sub = S.SUBS.find(x => x.id === delBtn.dataset.subDel);
        if (!sub) return;
        const dlg = $('dlg');
        dlg.classList.remove('wide');
        dlg.innerHTML = `
          <h3>Eliminar suscriptor</h3>
          <p class="m" style="margin-top:8px">¿Eliminar a <b>${esc(sub.nombre)}</b> (${esc(sub.email)}) de la lista de alertas?</p>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
            <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
            <button type="button" class="btn bad sm" id="confirmDelSubBtn">Eliminar</button>
          </div>`;
        safeShowModal(dlg);
        $('confirmDelSubBtn').onclick = async () => {
          dlg.close();
          S.SUBS = S.SUBS.filter(x => x.id !== sub.id);
          refreshAdminHeaderCounts();
          drawSubs();
          await cloudDeleteSubscriber(sub.id);
          notify('Suscriptor eliminado');
        };
      }
    };

    $('subCopyEmailsBtn').onclick = () => {
      const emails = [...new Set(getFilteredSubs().filter(s => s.estado !== 'Baja').map(s => String(s.email).trim().toLowerCase()))];
      if (!emails.length) { notify('No hay emails activos en este filtro'); return; }
      copyTextToClipboard(emails.join(', '), `${emails.length} email(s) copiados al portapapeles`, 'No se pudo copiar');
    };

    $('subExportCsvBtn').onclick = () => {
      const list = getFilteredSubs();
      if (!list.length) { notify('No hay suscriptores para exportar'); return; }
      const cols = ['ID', 'Fecha', 'Nombre', 'Email', 'Teléfono', 'Habitaciones', 'Presupuesto', 'Origen', 'Estado'];
      const escCsv = v => `"${String(sanitizeSheetCell(v ?? '')).replace(/"/g, '""')}"`;
      const rows = list.map(s => [s.id, s.fecha, s.nombre, s.email, s.telefono || '', s.habitaciones || 'Cualquiera', s.presupuesto || 'Sin límite', s.origen || 'Web', s.estado || 'Activo'].map(escCsv).join(';'));
      const blob = new Blob(['\uFEFF' + cols.join(';') + '\n' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Suscriptores_Deltacor_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      notify(`CSV exportado con ${list.length} suscriptor(es)`);
    };

    $('subBroadcastBtn').onclick = () => {
      const recipients = getFilteredSubs().filter(s => s.estado !== 'Baja');
      if (!recipients.length) { notify('No hay suscriptores activos en el filtro actual'); return; }
      const cfg = getCfg();
      const defaultUrl = (cfg.baseUrl || location.href.split('#')[0].split('?')[0]) + '#viviendas';
      const dlg = $('dlg');
      dlg.classList.remove('wide');
      dlg.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3>Avisar a ${recipients.length} suscriptor${recipients.length === 1 ? '' : 'es'}</h3>
          <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
        </div>
        <p class="m" style="font-size:.82rem;margin-bottom:12px">Se enviará un correo HTML corporativo desde tu Apps Script v5.0 (sin consumir Web3Forms) a cada destinatario activo del filtro actual.</p>
        <form id="subBroadcastForm">
          <label>Asunto del correo *
            <input id="sbSubject" required maxlength="150" value="Nuevas viviendas disponibles · Deltacor Properties">
          </label>
          <label>Mensaje *
            <textarea id="sbMessage" rows="4" required maxlength="1800" placeholder="Ej. Acabamos de liberar nuevas viviendas de obra nueva de 2 y 3 dormitorios en Residencial Cadmia. Consulta disponibilidad y envía tu solicitud prioritaria directamente desde nuestra web."></textarea>
          </label>
          <label>Enlace del botón (https://)
            <input id="sbUrl" type="url" value="${esc(defaultUrl)}">
          </label>
          <div id="sbProgress" class="m" style="font-size:.8rem;margin:6px 0" hidden></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
            <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
            <button type="submit" class="btn sm" id="sbSendBtn">${ICO('mail')} Enviar ahora (${recipients.length})</button>
          </div>
        </form>`;
      safeShowModal(dlg);
      $('subBroadcastForm').onsubmit = async ev => {
        ev.preventDefault();
        if (!cfg.appsScriptUrl) { notify('Configura primero la URL de Apps Script v5.0 en Integraciones'); return; }
        const subject = $('sbSubject').value.trim();
        const message = $('sbMessage').value.trim();
        const ctaUrl = $('sbUrl').value.trim();
        if (!subject || !message) return;
        const sendBtn = $('sbSendBtn');
        const prog = $('sbProgress');
        sendBtn.disabled = true;
        prog.hidden = false;
        let sent = 0;
        let stopErr = '';
        const replyTo = String(S.SITE_CONTENT.officeEmail || '').trim();
        for (let i = 0; i < recipients.length; i++) {
          const r = recipients[i];
          prog.textContent = `Enviando ${i + 1} de ${recipients.length} (${r.email})…`;
          const res = await postToAppsScript(cfg.appsScriptUrl, {
            action: 'send_alert_email',
            to: r.email,
            nombre: r.nombre,
            subject,
            message,
            ctaUrl,
            ctaLabel: 'Ver viviendas disponibles',
            replyTo
          });
          if (res.ok && res.data?.sent) sent++;
          else {
            const errCode = String(res.error || res.data?.error || '');
            if (['mail_quota_exceeded', 'mail_permission_required', 'mail_rate_limited', 'script_permission_required'].includes(errCode) || errCode.startsWith('unknown_action')) {
              stopErr = errCode;
              break;
            }
          }
        }
        const pending = recipients.length - sent;
        dlg.close();
        notify(pending
          ? `Enviados ${sent} aviso(s); ${pending} pendiente(s)${stopErr === 'mail_rate_limited' ? ' (límite horario de envíos alcanzado)' : ' (verifica Apps Script v5.0 y cuota diaria)'}.`
          : `¡Enviados ${sent} aviso(s) prioritarios correctamente!`);
      };
    };

    drawSubs();
  }

  /* TAB 3: GENERADOR DE CÓDIGOS QR (ISO/IEC 18004 REALES) */
  if (S.adminTab === 'qrs') {
    const base = getCfg().baseUrl;
    const generalUrl = base + '?qr=1#viviendas';
    body.innerHTML = `
    <div class="panel" style="margin-bottom:18px;display:flex;align-items:center;gap:22px;flex-wrap:wrap">
      <div class="qr-box-frame">${makeQrSvg(generalUrl, 'DELTACOR PROPERTIES', 'CATÁLOGO GENERAL')}</div>
      <div style="flex:1;min-width:240px">
        <h3>Código QR General · Cartelería y Folletos (ISO/IEC 18004)</h3>
        <p class="m" style="margin:6px 0">Escaneable desde cualquier smartphone. Enlaza directamente al catálogo filtrado de viviendas con medición automática de escaneos.</p>
        <code style="display:block;background:var(--bg);border:1px solid var(--line);padding:8px;border-radius:4px;font-size:.78rem;margin-bottom:12px;word-break:break-all">${esc(generalUrl)}</code>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn sm" id="dlGenQr">${ICO('download')} Descargar PNG (1200 px)</button>
          <button type="button" class="btn g sm" id="dlGenQrSvg">${ICO('file')} Descargar SVG Vectorial</button>
        </div>
      </div>
    </div>

    <h3 style="margin-bottom:12px">Códigos QR Individuales por Vivienda (${S.V.length} unidades)</h3>
    <div class="qr-grid">
      ${S.V.map(v => {
        const refUri = encodeURIComponent(v.ref);
        const u = `${base}?qr=1&ref=${refUri}#ficha/${refUri}`;
        const pr = getPromoById(v.promoId);
        return `
        <div class="qr-card">
          <b>${esc(v.ref)} · ${isNaveUnit(v) ? 'Nave' : `${Number(v.h)} hab`}</b>
          ${makeQrSvg(u, v.ref, unitPlaceLabel(v, floorShortLabel))}
          <span class="m" style="font-size:.72rem">${esc(pr.name)}</span>
          <span class="m" style="font-size:.74rem">${esc(v.nombre || '')}</span>
          <div style="display:flex;gap:6px;width:100%">
            <button type="button" class="btn g sm" style="flex:1" data-dl-qr="${esc(v.ref)}">PNG</button>
            <button type="button" class="btn g sm" style="flex:1" data-dl-svg="${esc(v.ref)}">SVG</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;

    $('dlGenQr').onclick = () => downloadQrPng(generalUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', 'ALQUILER DIRECTO · SIN INTERMEDIARIOS');
    $('dlGenQrSvg').onclick = () => downloadQrSvg(generalUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', 'ALQUILER DIRECTO · SIN INTERMEDIARIOS');
    body.onclick = e => {
      const pngBtn = e.target.closest('[data-dl-qr]');
      if (pngBtn) {
        const refPng = pngBtn.dataset.dlQr;
        const v = S.V.find(x => x.ref === refPng);
        const prName = v ? unitOrigin(v).toUpperCase() : 'DELTACOR';
        const refUri = encodeURIComponent(refPng);
        downloadQrPng(`${base}?qr=1&ref=${refUri}#ficha/${refUri}`, `QR_${refPng}_Deltacor`, `DELTACOR · ${refPng}`, v ? `${prName} · ${isNaveUnit(v) ? 'NAVE' : `${v.h} HAB`} · ${eur(v.r)}/MES` : '');
        return;
      }
      const svgBtn = e.target.closest('[data-dl-svg]');
      if (svgBtn) {
        const refSvg = svgBtn.dataset.dlSvg;
        const v = S.V.find(x => x.ref === refSvg);
        const prName = v ? unitOrigin(v).toUpperCase() : 'DELTACOR';
        const refUri = encodeURIComponent(refSvg);
        downloadQrSvg(`${base}?qr=1&ref=${refUri}#ficha/${refUri}`, `QR_${refSvg}_Deltacor`, `DELTACOR · ${refSvg}`, v ? `${prName} · ${isNaveUnit(v) ? 'NAVE' : `${v.h} HAB`} · ${eur(v.r)}/MES` : '');
      }
    };
  }

  /* TAB 4: BLOG / CONSEJOS CMS (Crear, editar cualquier publicación y eliminar) */
  if (S.adminTab === 'blog') {
    let editingBlogId = S.PENDING_EDIT_BLOG_ID;
    S.PENDING_EDIT_BLOG_ID = null;

    const drawBlogAdmin = () => {
      const editingPost = editingBlogId !== null ? S.BLOG.find(x => Number(x.id) === Number(editingBlogId)) : null;
      if (!editingPost) editingBlogId = null;
      const defaultDate = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

      body.innerHTML = `
      <div class="split">
        <div class="panel">
          <h3>${editingPost ? 'Editar publicación' : 'Publicar nuevo consejo / artículo'}</h3>
          ${editingPost ? `
            <div class="blog-edit-banner" style="margin-top:10px">
              <span>Editando: ${esc(editingPost.title)}</span>
              <button type="button" class="btn g sm" id="cancelBlogEditBtn">Cancelar edición</button>
            </div>` : ''}
          <form id="newBlogForm" style="margin-top:12px">
            <label>Título del artículo *
              <input id="bTitle" required value="${esc(editingPost?.title || '')}" placeholder="Ej. Cómo dar de alta los suministros en tu piso nuevo">
            </label>
            <div class="edit-grid-2">
              <label>Categoría *
                <input id="bCat" required value="${esc(editingPost?.cat || 'Guía Inquilinos')}">
              </label>
              <label>Fecha de publicación *
                <input id="bDate" required value="${esc(editingPost?.date || defaultDate)}" placeholder="Ej. 23 Nov 2026">
              </label>
            </div>
            <label>Imagen de portada (opcional: pega URL o sube archivo)
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
                <input id="bImg" type="text" value="${esc(editingPost?.image || '')}" placeholder="https://... o sube una imagen" style="flex:1;min-width:160px;margin:0">
                <label class="btn g sm" style="margin:0;cursor:pointer">
                  Subir
                  <input type="file" id="bImgFile" accept="image/*" hidden>
                </label>
                <button type="button" class="btn g sm" id="bImgClear" ${editingPost?.image ? '' : 'hidden'}>Quitar</button>
              </div>
            </label>
            <div id="bImgPreviewWrap" ${editingPost?.image && isSafeImageSrc(editingPost.image) ? '' : 'hidden'}>
              <img id="bImgPreview" class="blog-cover" ${editingPost?.image && isSafeImageSrc(editingPost.image) ? `src="${esc(editingPost.image)}"` : ''} alt="Portada" decoding="async" style="max-height:150px;margin:0 0 12px">
            </div>
            <label>Contenido *
              <textarea id="bBody" rows="6" required data-rich placeholder="Escribe aquí el consejo práctico...">${esc(editingPost?.body || '')}</textarea>
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn sm" type="submit" id="blogSubmitBtn">${editingPost ? 'Guardar cambios' : 'Publicar en la web'}</button>
              ${editingPost ? '<button type="button" class="btn g sm" id="cancelBlogEditBtn2">Cancelar</button>' : ''}
            </div>
          </form>
        </div>
        <div>
          <div class="m" style="margin-bottom:10px"><b>Publicaciones activas (${S.BLOG.length})</b> · Pulsa <i>Editar</i> en cualquiera para modificar título, fecha, imagen o contenido.</div>
          ${!S.BLOG.length ? '<div class="panel"><p class="m">No hay publicaciones todavía.</p></div>' : S.BLOG.map(b => `
            <div class="panel" style="margin-bottom:10px;${Number(b.id) === Number(editingBlogId) ? 'border-color:var(--b1);box-shadow:0 0 0 2px var(--b1-soft)' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
                <div style="flex:1;min-width:200px">
                  <b>${esc(b.title)}</b>
                  <div class="m" style="font-size:.8rem;margin-top:2px">${esc(b.cat)} · ${esc(b.date)}</div>
                  <div class="m" style="font-size:.8rem;margin-top:6px;line-height:1.45">${esc(String(b.body || '').slice(0, 140))}${String(b.body || '').length > 140 ? '…' : ''}</div>
                </div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                  <button type="button" class="btn sm" data-edit-blog="${esc(b.id)}">${ICO('edit')} Editar</button>
                  <button type="button" class="btn bad sm" data-del-blog="${esc(b.id)}">Eliminar</button>
                </div>
              </div>
            </div>`).join('')}
        </div>
      </div>`;

      const syncImgPreview = () => {
        const inp = $('bImg');
        const wrap = $('bImgPreviewWrap');
        const imgEl = $('bImgPreview');
        const clr = $('bImgClear');
        if (!inp || !wrap || !imgEl || !clr) return;
        const val = inp.value.trim();
        const ok = isSafeImageSrc(val);
        wrap.hidden = !ok;
        clr.hidden = !val;
        if (ok) imgEl.src = val;
        else imgEl.removeAttribute('src');
      };

      enhanceRichTextareas($('bBody')?.closest('form') || document);
      let bImgTimer = 0;
      $('bImg').oninput = () => {
        clearTimeout(bImgTimer);
        bImgTimer = setTimeout(syncImgPreview, 220);
      };
      $('bImgClear').onclick = () => {
        $('bImg').value = '';
        syncImgPreview();
      };
      $('bImgFile').onchange = async e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
          const dataUrl = await prepareImageForUpload(f, 1000, 0.76, 'blog');
          if (dataUrl.length > 650000) {
            notify('La imagen supera el límite recomendado (~650 KB). Usa otra imagen o pega una URL.');
            return;
          }
          if (!$('bImg')) return;
          $('bImg').value = dataUrl;
          syncImgPreview();
          notify('Imagen de portada cargada');
        } catch (err) {
          notify(err.message || 'No se pudo cargar la imagen');
        }
      };

      const cancelEdit = () => {
        editingBlogId = null;
        drawBlogAdmin();
      };
      if ($('cancelBlogEditBtn')) $('cancelBlogEditBtn').onclick = cancelEdit;
      if ($('cancelBlogEditBtn2')) $('cancelBlogEditBtn2').onclick = cancelEdit;

      $('newBlogForm').onsubmit = async e => {
        e.preventDefault();
        const title = $('bTitle').value.trim();
        const cat = $('bCat').value.trim() || 'Guía Inquilinos';
        const date = $('bDate').value.trim() || defaultDate;
        const bodyTxt = normalizeRichText($('bBody').value);
        const imgRaw = $('bImg').value.trim();
        if (title.length < 3) {
          notify('Escribe un título válido para el artículo');
          $('bTitle').focus();
          return;
        }
        if (bodyTxt.length < 10) {
          notify('Escribe el contenido del artículo (mínimo 10 caracteres)');
          $('bBody').focus();
          return;
        }
        if (imgRaw && !isSafeImageSrc(imgRaw)) {
          notify('La URL de imagen no es válida (debe empezar por https:// o ser una foto subida)');
          $('bImg').focus();
          return;
        }

        const subBtn = $('blogSubmitBtn');
        if (subBtn?.disabled) return;
        const prevTxt = subBtn ? subBtn.textContent : '';
        if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Guardando…'; }

        let targetPost;
        if (editingPost) {
          editingPost.title = title;
          editingPost.cat = cat;
          editingPost.date = date;
          editingPost.body = bodyTxt;
          editingPost.image = imgRaw;
          targetPost = editingPost;
        } else {
          targetPost = {
            id: Date.now(),
            title,
            cat,
            date,
            image: imgRaw,
            body: bodyTxt
          };
          S.BLOG.unshift(targetPost);
        }

        const ok = await cloudSaveBlog(targetPost);
        if (subBtn) { subBtn.disabled = false; subBtn.textContent = prevTxt; }
        editingBlogId = null;
        renderBlogList();
        drawBlogAdmin();
        if (ok) {
          notify(editingPost ? 'Publicación actualizada y guardada en Firestore' : 'Artículo publicado y guardado en Firestore');
        }
      };
    };

    body.onclick = e => {
      const editBtn = e.target.closest('[data-edit-blog]');
      if (editBtn) {
        editingBlogId = Number(editBtn.dataset.editBlog);
        drawBlogAdmin();
        $('bTitle')?.focus();
        return;
      }
      const delBtn = e.target.closest('[data-del-blog]');
      if (delBtn) {
        const id = Number(delBtn.dataset.delBlog);
        const post = S.BLOG.find(x => Number(x.id) === id);
        if (id && post) {
          const dlg = $('dlg');
          dlg.oncancel = null;
          dlg.classList.remove('wide');
          dlg.innerHTML = `
            <h3>Eliminar artículo</h3>
            <p class="m" style="margin-top:6px">Se eliminará definitivamente <b>${esc(post.title || 'este artículo')}</b> de la web y de Firestore.</p>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
              <button type="button" class="btn g sm" id="delBlogCancelBtn">Cancelar</button>
              <button type="button" class="btn bad sm" id="delBlogConfirmBtn">Eliminar artículo</button>
            </div>`;
          safeShowModal(dlg);
          $('delBlogCancelBtn').onclick = () => dlg.close();
          $('delBlogConfirmBtn').onclick = () => {
            dlg.close();
            S.BLOG = S.BLOG.filter(x => Number(x.id) !== id);
            if (Number(editingBlogId) === id) editingBlogId = null;
            trackBgOp(cloudDeleteBlog(id));
            renderBlogList();
            drawBlogAdmin();
            notify('Artículo eliminado');
          };
        }
      }
    };

    drawBlogAdmin();
  }

  /* TAB 5: ADMINISTRADORES Y ROLES EN FIRESTORE */
  if (S.adminTab === 'usuarios') {
    body.innerHTML = `
    <div class="split">
      <div class="panel">
        <h3>Autorizar nuevo Administrador (Firestore)</h3>
        <p class="m" style="margin:6px 0 12px">Añade cualquier correo (Google o Email/Contraseña de Firebase Auth) a la colección <code>admins</code> de Firestore para otorgarle permisos de gestión.</p>
        <form id="newAdminForm">
          <label>Nombre completo<input id="aName" required placeholder="Ej. Elena Gestora"></label>
          <label>Correo electrónico (exacto de su cuenta Firebase/Google)<input id="aEmail" type="email" required placeholder="elena@gmail.com"></label>
          <button class="btn sm" type="submit">Otorgar rol Administrador</button>
        </form>
      </div>
      <div class="panel">
        <h3>Administradores activos en Firestore (${S.CLOUD_ADMINS.length})</h3>
        <div style="margin-top:12px;display:grid;gap:8px">
          ${S.CLOUD_ADMINS.length ? S.CLOUD_ADMINS.map(a => `
            <div style="padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--card2);display:flex;justify-content:space-between;align-items:center;gap:8px">
              <div>
                <b>${esc(a.name || a.email)}</b> <span class="st D">Admin Cloud</span>
                <div class="m" style="font-size:.8rem">${esc(a.email)}</div>
              </div>
              ${String(a.email || '').toLowerCase() !== String(S.CURRENT_USER?.email || '').toLowerCase() ? `<button type="button" class="btn bad sm" data-del-admin="${esc(a.email)}">Revocar</button>` : '<span class="m">Tu sesión</span>'}
            </div>`).join('') : '<p class="m">Aún no hay documentos en la colección <code>admins</code> de Firestore o no se han cargado.</p>'}
        </div>
      </div>
    </div>`;

    $('newAdminForm').onsubmit = async e => {
      e.preventDefault();
      const btn = $('newAdminForm').querySelector('button[type="submit"]');
      if (btn?.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
      const ok = await cloudAddAdmin($('aEmail').value, $('aName').value);
      if (ok) {
        renderAdmin('usuarios');
        notify('Administrador añadido a Firestore');
      } else if (btn) {
        btn.disabled = false;
        btn.textContent = prevTxt;
      }
    };

    body.onclick = e => {
      const delBtn = e.target.closest('[data-del-admin]');
      const em = delBtn?.dataset.delAdmin;
      if (!em) return;
      const dlg = $('dlg');
      dlg.oncancel = null;
      dlg.classList.remove('wide');
      dlg.innerHTML = `
        <h3>Revocar permiso de administrador</h3>
        <p class="m" style="margin-top:6px">Se retirará el acceso de administración a <b>${esc(em)}</b> en Firestore.</p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn g sm" id="revAdmCancelBtn">Cancelar</button>
          <button type="button" class="btn bad sm" id="revAdmConfirmBtn">Confirmar revocación</button>
        </div>`;
      safeShowModal(dlg);
      $('revAdmCancelBtn').onclick = () => dlg.close();
      $('revAdmConfirmBtn').onclick = async () => {
        const cBtn = $('revAdmConfirmBtn');
        cBtn.disabled = true;
        cBtn.textContent = 'Revocando…';
        const ok = await cloudRemoveAdmin(em);
        dlg.close();
        if (ok) {
          renderAdmin('usuarios');
          notify('Permiso de administrador revocado');
        }
      };
    };
  }

  /* TAB 5B: CONTENIDO WEB Y TEXTOS (CMS completo sin tocar código) */
  if (S.adminTab === 'web') {
    const sc = mergeSiteContent(S.SITE_CONTENT);
    const promoDraft = sc.promoPhotos.map(p => ({ ...p }));
    const effectivePhotos = getPromoPhotos();

    body.innerHTML = `
    <form id="siteContentForm" novalidate style="display:grid;gap:16px">
      <div class="panel" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <div>
          <h3>Editor completo de la Web</h3>
          <p class="m" style="margin-top:4px">Modifica textos de portada, fotos de la promoción, calidades, condiciones, quiénes somos, oficina, mapa y textos legales sin tocar código.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn g sm" id="scResetDefaultsBtn">Restaurar textos originales</button>
          <button type="submit" class="btn sm">${ICO('check')} Guardar cambios en la web</button>
        </div>
      </div>

      <div class="panel">
        <h3>1. Portada y Promoción</h3>
        <div class="edit-grid" style="margin-top:12px">
          <label>Etiqueta superior (Hero)
            <input id="scHeroTag" required value="${esc(sc.heroTag)}">
          </label>
          <label>Nombre de la promoción
            <input id="scPromoName" required value="${esc(sc.promoName)}">
          </label>
          <label>Insignia de tarjeta portada
            <input id="scHeroBadge" value="${esc(sc.heroBadge)}" placeholder="Ej. PAU-4 · MÓSTOLES">
          </label>
          <label>Pie tarjeta portada
            <input id="scHeroCardCaption" value="${esc(sc.heroCardCaption)}" placeholder="Ej. 3 Portales · 6 Plantas · Obra nueva con CEE A">
          </label>
        </div>
        <label>Titular principal de portada
          <input id="scHeroTitle" required value="${esc(sc.heroTitle)}">
        </label>
        <label>Descripción de portada
          <textarea id="scHeroSubtitle" rows="2" required>${esc(sc.heroSubtitle)}</textarea>
        </label>
        <label>Subtítulo de galería y calidades
          <input id="scPromoSubtitle" value="${esc(sc.promoSubtitle)}">
        </label>

        <div class="photo-mgr" style="margin-top:12px">
          <b style="font-size:.86rem">Imágenes de portada y galería de la promoción (3 fotos)</b>
          <div class="m" style="font-size:.76rem;margin-top:2px">La foto #1 es la fachada principal de la portada. Sube desde tu dispositivo o pega una URL https://.</div>
          <div id="scPromoPhotosList" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:12px">
            ${promoDraft.map((ph, idx) => `
              <div style="border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--card)">
                <img id="scPPImg_${idx}" src="${esc(effectivePhotos[idx].src)}" alt="${esc(ph.caption)}" loading="lazy" decoding="async" style="width:100%;height:120px;object-fit:cover;border-radius:4px;border:1px solid var(--line);margin-bottom:8px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
                  <b style="font-size:.78rem">${idx === 0 ? 'Foto #1 (Fachada portada)' : `Foto #${idx + 1} (Galería)`}</b>
                  <div style="display:flex;gap:4px">
                    <label class="btn g sm" style="margin:0;padding:4px 8px;font-size:.72rem;cursor:pointer">
                      Subir
                      <input type="file" data-sc-pp-file="${idx}" accept="image/*" hidden>
                    </label>
                    <button type="button" class="btn g sm" style="padding:4px 8px;font-size:.72rem" data-sc-pp-reset="${idx}">Demo</button>
                  </div>
                </div>
                <input type="url" id="scPPUrl_${idx}" value="${esc(ph.src && !ph.src.startsWith('data:') ? ph.src : '')}" placeholder="https://... (URL opcional)" style="margin:0 0 6px;padding:6px 8px;font-size:.76rem">
                <input type="text" id="scPPCap_${idx}" value="${esc(ph.caption)}" placeholder="Pie de foto" style="margin:0;padding:6px 8px;font-size:.76rem">
              </div>`).join('')}
          </div>
          <div id="scPromoPhotoErr" style="color:var(--bad-tx);font-size:.78rem;font-weight:600;margin-top:8px" hidden></div>
        </div>
      </div>

      <div class="panel">
        <h3>2. Bloques de calidades de la promoción (4 cajas)</h3>
        <div class="edit-grid" style="margin-top:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
          ${sc.calidades.map((item, idx) => `
            <div style="border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--card2)">
              <label style="margin-bottom:6px">Título calidad ${idx + 1}
                <input id="scCalT_${idx}" required value="${esc(item.title)}">
              </label>
              <label style="margin:0">Descripción
                <textarea id="scCalD_${idx}" rows="2" required>${esc(item.text)}</textarea>
              </label>
            </div>`).join('')}
        </div>
      </div>

      <div class="panel">
        <h3>3. Condiciones de arrendamiento (4 apartados desplegables)</h3>
        <div style="display:grid;gap:10px;margin-top:12px">
          ${sc.condiciones.map((c, idx) => `
            <div style="border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--card2)">
              <label style="margin-bottom:6px">Título condición ${idx + 1}
                <input id="scCondT_${idx}" required value="${esc(c.title)}">
              </label>
              <label style="margin:0">Texto explicativo
                <textarea id="scCondD_${idx}" rows="2" required>${esc(c.text)}</textarea>
              </label>
            </div>`).join('')}
        </div>
      </div>

      <div class="panel">
        <h3>4. Quiénes somos</h3>
        <div style="margin-top:12px">
          <label>Nombre de la empresa / titular
            <input id="scAboutTitle" required value="${esc(sc.aboutTitle)}">
          </label>
          <label>Párrafo 1
            <textarea id="scAboutP1" rows="3" required data-rich>${esc(sc.aboutP1)}</textarea>
          </label>
          <label>Párrafo 2 (opcional)
            <textarea id="scAboutP2" rows="3" data-rich>${esc(sc.aboutP2)}</textarea>
          </label>
          <div class="edit-grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:8px">
            ${sc.aboutBullets.map((b, idx) => `
              <div style="border:1px solid var(--line);border-radius:6px;padding:10px;background:var(--card2)">
                <label style="margin-bottom:6px">Compromiso ${idx + 1} (negrita)
                  <input id="scBulL_${idx}" value="${esc(b.lead)}" placeholder="Déjalo vacío para ocultar este punto">
                </label>
                <label style="margin:0">Detalle
                  <input id="scBulT_${idx}" value="${esc(b.text)}">
                </label>
              </div>`).join('')}
          </div>
        </div>
      </div>

      <div class="panel">
        <h3>5. Oficina, contacto y mapa</h3>
        <div class="edit-grid" style="margin-top:12px">
          <label>Título de oficina
            <input id="scOffTitle" required value="${esc(sc.officeTitle)}">
          </label>
          <label>Dirección visible (opcional)
            <input id="scOffAddr" value="${esc(sc.officeAddress)}">
          </label>
          <label>Horario de atención (opcional)
            <input id="scOffHours" value="${esc(sc.officeHours)}">
          </label>
          <label>Email de contacto
            <input id="scOffEmail" type="email" required value="${esc(sc.officeEmail)}">
          </label>
        </div>
        <div class="edit-grid">
          <label>Teléfono de oficina (opcional)
            <input id="scOffPhone" value="${esc(sc.officePhone || '')}" placeholder="Ej. 910 000 000">
          </label>
          <label>WhatsApp de atención directa (opcional — activa botón en la web)
            <input id="scOffWhatsApp" type="tel" value="${esc(sc.whatsappPhone || '')}" placeholder="Ej. +34 600 000 000">
          </label>
        </div>
        <label>Instagram oficial (URL https:// — activa botón de IG en cabecera, pie y contacto)
          <input id="scInstagramUrl" type="url" value="${esc(cleanInstagramUrl(sc.instagramUrl !== undefined ? sc.instagramUrl : DEFAULT_SITE_CONTENT.instagramUrl))}" placeholder="https://www.instagram.com/deltacor.properties">
        </label>
        <label>URL de mapa embebido (OpenStreetMap o Google Maps iframe https://)
          <input id="scMapUrl" type="url" value="${esc(sc.mapUrl)}" placeholder="https://www.openstreetmap.org/export/embed.html?...">
        </label>
      </div>

      <div class="panel">
        <h3>6. Aviso Legal, Privacidad y Cookies</h3>
        <p class="m" style="margin-top:4px">Títulos principales (I, II, III…) con sus subtítulos (1, 2, 3…). <b>La numeración se pone sola</b>: escribe solo el texto. Puedes añadir, subir, bajar o eliminar apartados.</p>
        <div id="legalEd" class="legal-ed"></div>
        <div class="legal-ed-actions">
          <button type="button" class="btn g sm" id="legalAddSec">+ Añadir título principal</button>
          <button type="button" class="btn g sm" id="legalPreviewBtn" aria-expanded="false">Vista previa del aviso legal</button>
        </div>
        <div id="legalPreview" class="rt-preview legal" hidden></div>
        <details class="legal-ed-import">
          <summary>¿Lo tienes en Word? Pégalo entero y se separa solo</summary>
          <p class="m">Cada título principal en su línea con número romano («I. Aviso legal») y cada subtítulo en su línea con número («1. Titular y contacto»). Debajo de cada subtítulo, su texto. <b>Sustituye los apartados de arriba</b> (no se publica hasta que pulses «Guardar cambios en la web»).</p>
          <textarea id="legalImportTxt" rows="8" placeholder="I. Aviso legal&#10;1. Titular y contacto&#10;Deltacor Properties S.L. …&#10;2. Objeto y uso&#10;…&#10;II. Política de privacidad&#10;1. Normativa y responsable&#10;…"></textarea>
          <button type="button" class="btn g sm" id="legalImportBtn" style="margin-top:8px">Convertir en apartados</button>
        </details>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
        <button type="submit" class="btn">${ICO('check')} Guardar cambios en la web</button>
      </div>
    </form>`;

    const ppErr = $('scPromoPhotoErr');
    const showPpErr = msg => {
      ppErr.textContent = msg;
      ppErr.hidden = !msg;
    };

    const estimatePromoInline = () => promoDraft.reduce((s, p) => s + (String(p.src || '').startsWith('data:') ? p.src.length : 0), 0);

    $('scPromoPhotosList').onchange = async e => {
      const idxAttr = e.target.dataset.scPpFile;
      if (idxAttr === undefined) return;
      const idx = Number(idxAttr);
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      showPpErr('');
      try {
        const dataUrl = await prepareImageForUpload(f, 1280, 0.76, 'galeria');
        const currentWithoutIdx = estimatePromoInline() - (String(promoDraft[idx].src || '').startsWith('data:') ? promoDraft[idx].src.length : 0);
        if (currentWithoutIdx + dataUrl.length > 760000) {
          showPpErr('Las 3 fotos de portada juntas superan ~750 KB. Puedes usar enlaces URL https:// para imágenes de gran tamaño.');
          return;
        }
        promoDraft[idx].src = dataUrl;
        promoDraft[idx].file = f.name || promoDraft[idx].file;
        if ($(`scPPUrl_${idx}`)) $(`scPPUrl_${idx}`).value = '';
        if ($(`scPPImg_${idx}`)) $(`scPPImg_${idx}`).src = dataUrl;
        notify(`Foto #${idx + 1} cargada (pulsa Guardar cambios para publicar)`);
      } catch (err) {
        showPpErr(err.message || 'No se pudo procesar la imagen');
      }
    };

    $('scPromoPhotosList').oninput = e => {
      const m = String(e.target.id || '').match(/^scPPUrl_(\d+)$/);
      if (!m) return;
      const idx = Number(m[1]);
      const val = e.target.value.trim();
      if (!val) {
        if (!String(promoDraft[idx].src || '').startsWith('data:')) {
          promoDraft[idx].src = '';
          if ($(`scPPImg_${idx}`)) $(`scPPImg_${idx}`).src = (DEMO_PHOTOS[idx] || DEMO_PHOTOS[0]).src;
        }
      } else if (isSafeImageSrc(val)) {
        promoDraft[idx].src = val;
        if ($(`scPPImg_${idx}`)) $(`scPPImg_${idx}`).src = val;
      }
    };

    $('scPromoPhotosList').onclick = e => {
      const btn = e.target.closest('[data-sc-pp-reset]');
      if (!btn) return;
      const idx = Number(btn.dataset.scPpReset);
      promoDraft[idx].src = '';
      if ($(`scPPUrl_${idx}`)) $(`scPPUrl_${idx}`).value = '';
      if ($(`scPPImg_${idx}`)) $(`scPPImg_${idx}`).src = (DEMO_PHOTOS[idx] || DEMO_PHOTOS[0]).src;
      notify(`Foto #${idx + 1} restaurada a imagen demo`);
    };

    $('scResetDefaultsBtn').onclick = () => {
      const dlg = $('dlg');
      dlg.oncancel = null;
      dlg.classList.remove('wide');
      dlg.innerHTML = `
        <h3>Restaurar textos e imágenes originales</h3>
        <p class="m" style="margin-top:8px">Se restablecerán los textos de portada, condiciones, quiénes somos, oficina, mapa, avisos legales y fotos de portada por defecto. No afectará a las viviendas ni a las candidaturas.</p>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn g sm" id="scResCancel">Cancelar</button>
          <button type="button" class="btn bad sm" id="scResConfirm">Restaurar todo</button>
        </div>`;
      safeShowModal(dlg);
      $('scResCancel').onclick = () => dlg.close();
      $('scResConfirm').onclick = async () => {
        dlg.close();
        S.SITE_CONTENT = mergeSiteContent(DEFAULT_SITE_CONTENT);
        saveSiteContent();
        refreshAllPropertyViews();
        const ok = await cloudSaveSiteContent(S.SITE_CONTENT);
        renderAdmin('web');
        if (ok) notify('Contenido web restaurado y guardado en Firestore');
      };
    };

    // --- Aviso legal por apartados: títulos principales (I, II…) con subtítulos (1, 2…) ---
    let legalDraft = getLegalDoc(sc).map(sec => ({ title: sec.title, items: sec.items.map(it => ({ ...it })) }));
    if (!legalDraft.length) legalDraft = [{ title: '', items: [{ title: '', body: '' }] }];
    const legalEd = $('legalEd');
    const legalPreview = $('legalPreview');
    const legalHasText = sec => !!(sec.title.trim() || sec.items.some(it => it.title.trim() || it.body.trim()));
    const refreshLegalPreview = () => {
      if (!legalPreview.hidden) legalPreview.innerHTML = '<span class="rt-preview-tag">Así se verá en la web</span>' + (legalDocToHtml(legalDraft) || '<p><em>(vacío)</em></p>');
    };
    const renumberLegal = () => {
      legalEd.querySelectorAll('.legal-ed-sec').forEach(secEl => {
        let n = 0;
        secEl.querySelectorAll('.legal-ed-item').forEach(itEl => {
          const has = !!itEl.querySelector('input[data-k="item"]').value.trim();
          itEl.querySelector('[data-subnum]').textContent = has ? `${++n}.` : '·';
        });
      });
    };
    const legalBtn = (act, label, title, disabled = false, extra = '') => `<button type="button" class="btn g sm${extra}" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}"${disabled ? ' disabled' : ''}>${label}</button>`;
    const renderLegalEd = (focusSel = '') => {
      const last = legalDraft.length - 1;
      legalEd.innerHTML = legalDraft.map((sec, si) => {
        const r = toRoman(si + 1);
        const items = sec.items.map((it, ii) => `
          <div class="legal-ed-item" data-ii="${ii}">
            <div class="legal-ed-row">
              <span class="legal-ed-num" data-subnum>·</span>
              <input data-k="item" maxlength="200" value="${esc(it.title)}" placeholder="Subtítulo (p. ej. Titular y contacto)" aria-label="Subtítulo ${ii + 1} de ${r}">
              <span class="legal-ed-btns">
                ${legalBtn('item-up', '↑', `Subir el subtítulo ${ii + 1} de ${r}`, ii === 0)}
                ${legalBtn('item-down', '↓', `Bajar el subtítulo ${ii + 1} de ${r}`, ii === sec.items.length - 1)}
                ${legalBtn('item-del', 'Quitar', `Quitar el subtítulo ${ii + 1} de ${r}`, false, ' legal-ed-del')}
              </span>
            </div>
            <label class="legal-ed-body">Texto
              <textarea data-k="body" data-rich rows="3">${esc(it.body)}</textarea>
            </label>
          </div>`).join('');
        return `
        <fieldset class="legal-ed-sec" data-si="${si}">
          <div class="legal-ed-row legal-ed-main">
            <span class="legal-ed-num">${r}.</span>
            <input data-k="sec" maxlength="200" value="${esc(sec.title)}" placeholder="Título principal (p. ej. Aviso legal)" aria-label="Título principal ${r}">
            <span class="legal-ed-btns">
              ${legalBtn('sec-up', '↑', `Subir el título ${r}`, si === 0)}
              ${legalBtn('sec-down', '↓', `Bajar el título ${r}`, si === last)}
              ${legalBtn('sec-del', 'Eliminar', `Eliminar el título ${r} y sus subtítulos`, false, ' legal-ed-del')}
            </span>
          </div>
          ${items}
          <button type="button" class="btn g sm legal-ed-add" data-act="item-add">+ Añadir subtítulo en ${r}</button>
        </fieldset>`;
      }).join('') || '<p class="m">No hay apartados. Pulsa «+ Añadir título principal».</p>';
      renumberLegal();
      enhanceRichTextareas(legalEd);
      refreshLegalPreview();
      if (focusSel) legalEd.querySelector(focusSel)?.focus();
    };
    legalEd.addEventListener('input', e => {
      const el = e.target;
      const secEl = el.closest('[data-si]');
      if (!secEl || !el.dataset.k) return;
      const sec = legalDraft[Number(secEl.dataset.si)];
      if (el.dataset.k === 'sec') sec.title = el.value;
      else {
        const it = sec.items[Number(el.closest('[data-ii]').dataset.ii)];
        if (el.dataset.k === 'item') { it.title = el.value; renumberLegal(); } else it.body = el.value;
      }
      refreshLegalPreview();
    });
    legalEd.addEventListener('click', e => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      e.preventDefault();
      const si = Number(btn.closest('[data-si]').dataset.si);
      const sec = legalDraft[si];
      const ii = Number(btn.closest('[data-ii]')?.dataset.ii);
      const swap = (arr, i, j) => { [arr[i], arr[j]] = [arr[j], arr[i]]; };
      const act = btn.dataset.act;
      if (act === 'sec-up' || act === 'sec-down') {
        const to = act === 'sec-up' ? si - 1 : si + 1;
        swap(legalDraft, si, to);
        renderLegalEd(`[data-si="${to}"] [data-act="${act}"]:not([disabled]), [data-si="${to}"] input[data-k="sec"]`);
      } else if (act === 'sec-del') {
        const name = stripLegalNumber(sec.title) || `${toRoman(si + 1)}`;
        if (legalHasText(sec) && !window.confirm(`¿Eliminar el título «${name}» y sus ${sec.items.length} subtítulo(s)?\n\nNo se borra de la web hasta que pulses «Guardar cambios en la web».`)) return;
        legalDraft.splice(si, 1);
        renderLegalEd(`[data-si="${Math.max(0, si - 1)}"] input[data-k="sec"]`);
      } else if (act === 'item-add') {
        sec.items.push({ title: '', body: '' });
        renderLegalEd(`[data-si="${si}"] [data-ii="${sec.items.length - 1}"] input[data-k="item"]`);
      } else if (act === 'item-up' || act === 'item-down') {
        const to = act === 'item-up' ? ii - 1 : ii + 1;
        swap(sec.items, ii, to);
        renderLegalEd(`[data-si="${si}"] [data-ii="${to}"] input[data-k="item"]`);
      } else if (act === 'item-del') {
        const it = sec.items[ii];
        if ((it.title.trim() || it.body.trim()) && !window.confirm(`¿Quitar el subtítulo «${stripLegalNumber(it.title) || 'sin título'}» y su texto?`)) return;
        sec.items.splice(ii, 1);
        renderLegalEd(`[data-si="${si}"] [data-act="item-add"]`);
      }
    });
    $('legalAddSec').onclick = () => {
      legalDraft.push({ title: '', items: [{ title: '', body: '' }] });
      renderLegalEd(`[data-si="${legalDraft.length - 1}"] input[data-k="sec"]`);
    };
    $('legalPreviewBtn').onclick = () => {
      legalPreview.hidden = !legalPreview.hidden;
      $('legalPreviewBtn').setAttribute('aria-expanded', String(!legalPreview.hidden));
      $('legalPreviewBtn').textContent = legalPreview.hidden ? 'Vista previa del aviso legal' : 'Ocultar vista previa';
      refreshLegalPreview();
    };
    $('legalImportBtn').onclick = () => {
      const parsed = parseLegalOutline($('legalImportTxt').value);
      if (!parsed.length) { notify('Pega primero el texto del aviso legal'); $('legalImportTxt').focus(); return; }
      const nSub = parsed.reduce((n, sec) => n + sec.items.filter(it => it.title).length, 0);
      if (legalDraft.some(legalHasText) && !window.confirm(`Se han encontrado ${parsed.length} título(s) principal(es) y ${nSub} subtítulo(s).\n\n¿Sustituir los apartados actuales del editor?`)) return;
      legalDraft = parsed.map(sec => ({ title: sec.title, items: sec.items.map(it => ({ ...it })) }));
      $('legalImportTxt').value = '';
      $('legalImportTxt').closest('details').open = false;
      renderLegalEd('[data-si="0"] input[data-k="sec"]');
      notify(`Aviso legal separado en ${parsed.length} títulos y ${nSub} subtítulos. Revísalo y pulsa «Guardar cambios en la web».`);
    };
    renderLegalEd();

    enhanceRichTextareas($('siteContentForm'));
    $('siteContentForm').onsubmit = async e => {
      e.preventDefault();
      const mapUrl = $('scMapUrl').value.trim();
      if (mapUrl && !isSafeMapUrl(mapUrl)) {
        notify('La URL del mapa debe ser un enlace HTTPS de OpenStreetMap o Google Maps');
        $('scMapUrl').focus();
        return;
      }
      for (let i = 0; i < 3; i++) {
        const typedUrl = $(`scPPUrl_${i}`).value.trim();
        if (typedUrl && !isSafeImageSrc(typedUrl)) {
          notify(`La URL de la foto #${i + 1} debe empezar por https:// o http://`);
          $(`scPPUrl_${i}`).focus();
          return;
        }
        promoDraft[i].src = typedUrl ? typedUrl : (isSafeImageSrc(promoDraft[i].src) ? promoDraft[i].src : '');
        promoDraft[i].caption = $(`scPPCap_${i}`).value.trim() || DEFAULT_SITE_CONTENT.promoPhotos[i].caption;
      }

      // Campos obligatorios: se avisa en lugar de rellenarlos en silencio con el texto de fábrica
      const requiredIds = ['scHeroTag', 'scHeroTitle', 'scHeroSubtitle', 'scPromoName', 'scAboutTitle', 'scAboutP1', 'scOffTitle', 'scOffEmail',
        ...[0, 1, 2, 3].flatMap(i => [`scCalT_${i}`, `scCalD_${i}`, `scCondT_${i}`, `scCondD_${i}`])];
      const emptyField = requiredIds.map(id => $(id)).find(el => el && !el.value.trim());
      if (emptyField) {
        const lbl = (emptyField.closest('label')?.childNodes[0]?.textContent || 'Este campo').trim().replace(/\s*\*$/, '');
        notify(`«${lbl}» no puede quedar vacío`);
        emptyField.focus();
        return;
      }
      const igTyped = $('scInstagramUrl').value.trim();
      if (igTyped && !isSafeHttpUrl(igTyped)) {
        notify('El enlace de Instagram debe ser una dirección https:// válida');
        $('scInstagramUrl').focus();
        return;
      }
      // Aviso legal: cada título principal con nombre y cada subtítulo con su texto
      for (let si = 0; si < legalDraft.length; si++) {
        const sec = legalDraft[si];
        if (!legalHasText(sec)) continue;
        if (!stripLegalNumber(sec.title)) {
          notify(`Falta el texto del título principal ${toRoman(si + 1)} del aviso legal`);
          legalEd.querySelector(`[data-si="${si}"] input[data-k="sec"]`)?.focus();
          return;
        }
        const emptyIdx = sec.items.findIndex(it => stripLegalNumber(it.title) && !it.body.trim());
        if (emptyIdx !== -1) {
          notify(`El subtítulo «${stripLegalNumber(sec.items[emptyIdx].title)}» del aviso legal no tiene texto`);
          legalEd.querySelector(`[data-si="${si}"] [data-ii="${emptyIdx}"] textarea`)?.focus();
          return;
        }
      }
      const legalDoc = normalizeLegalDoc(legalDraft);
      if (!legalDoc.length) {
        notify('El aviso legal no puede quedar vacío');
        legalEd.querySelector('input[data-k="sec"]')?.focus();
        return;
      }
      const submitBtns = Array.from($('siteContentForm').querySelectorAll('button[type="submit"]'));
      if (submitBtns.some(b => b.disabled)) return;
      const prevLabels = submitBtns.map(b => b.innerHTML);
      submitBtns.forEach(b => { b.disabled = true; b.textContent = 'Guardando…'; });

      const nextContent = mergeSiteContent({
        heroTag: $('scHeroTag').value.trim(),
        heroTitle: $('scHeroTitle').value.trim(),
        heroSubtitle: $('scHeroSubtitle').value.trim(),
        promoName: $('scPromoName').value.trim(),
        promoSubtitle: $('scPromoSubtitle').value.trim(),
        heroBadge: $('scHeroBadge').value.trim(),
        heroCardCaption: $('scHeroCardCaption').value.trim(),
        promoPhotos: promoDraft,
        calidades: [0, 1, 2, 3].map(i => ({
          icon: DEFAULT_SITE_CONTENT.calidades[i].icon,
          title: $(`scCalT_${i}`).value.trim(),
          text: $(`scCalD_${i}`).value.trim()
        })),
        condiciones: [0, 1, 2, 3].map(i => ({
          title: $(`scCondT_${i}`).value.trim(),
          text: $(`scCondD_${i}`).value.trim()
        })),
        aboutTitle: $('scAboutTitle').value.trim(),
        aboutP1: normalizeRichText($('scAboutP1').value),
        aboutP2: normalizeRichText($('scAboutP2').value),
        aboutBullets: [0, 1, 2, 3].map(i => ({
          lead: $(`scBulL_${i}`).value.trim(),
          text: $(`scBulT_${i}`).value.trim()
        })),
        officeTitle: $('scOffTitle').value.trim(),
        officeAddress: $('scOffAddr').value.trim(),
        officeHours: $('scOffHours').value.trim(),
        officeEmail: $('scOffEmail').value.trim(),
        officePhone: $('scOffPhone').value.trim(),
        whatsappPhone: $('scOffWhatsApp').value.trim(),
        instagramUrl: cleanInstagramUrl($('scInstagramUrl').value.trim()),
        mapUrl: mapUrl || DEFAULT_SITE_CONTENT.mapUrl,
        legalDoc,
        // Textos legales antiguos: se conservan tal cual (la web usa legalDoc si tiene apartados)
        legalTitular: sc.legalTitular,
        legalRgpd: sc.legalRgpd,
        legalCookies: sc.legalCookies
      });

      S.SITE_CONTENT = nextContent;
      saveSiteContent();
      refreshAllPropertyViews();
      const ok = await cloudSaveSiteContent(S.SITE_CONTENT);
      submitBtns.forEach((b, idx) => { b.disabled = false; b.innerHTML = prevLabels[idx]; });
      if (ok) notify('Contenido de la web guardado y publicado en Firestore');
    };
  }

  /* TAB 6: INTEGRACIONES (Google Sheets y Dominio para QR) */
  if (S.adminTab === 'config') {
    const c = getCfg();
    const safeCfgSheetHref = isSafeHttpUrl(c.googleSheetUrl, ['docs.google.com']) ? c.googleSheetUrl : '';
    body.innerHTML = `
    <div id="cfgScriptBanner" style="max-width:680px"></div>
    <div class="panel" style="max-width:680px">
      <h3>Integraciones</h3>
      <form id="cfgForm" style="margin-top:14px">
        <label>Hoja de Google Sheets
          <input id="cfgSheetUrl" type="url" value="${esc(c.googleSheetUrl)}" placeholder="https://docs.google.com/spreadsheets/d/...">
        </label>
        <label>Dominio web para Códigos QR
          <input id="cfgUrl" type="url" value="${esc(c.baseUrl)}" required>
        </label>
        <details open style="margin:12px 0 16px;padding:10px 14px;box-shadow:none;background:var(--card2)">
          <summary style="font-size:.82rem;color:var(--mut)">Sincronización segura con Google Apps Script v5.0 (Firebase Token + emails automáticos + pestaña Suscriptores + Archivo)</summary>
          <div style="margin-top:12px">
            <label>URL de Apps Script (debe acabar en /exec)
              <input id="cfgSheets" type="url" value="${esc(c.appsScriptUrl)}" placeholder="https://script.google.com/macros/s/XXXXX/exec">
            </label>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn g sm" id="copyAppsScriptBtn">${ICO('file')} Copiar Apps Script v5.0 (Endurecido + Emails + Consultas + Visitas)</button>
              <button type="button" class="btn g sm" id="testAppsScriptBtn">Comprobar versión</button>
            </div>
          </div>
        </details>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button class="btn sm" type="submit">Guardar cambios</button>
          ${safeCfgSheetHref ? `<a class="btn ok sm" href="${esc(safeCfgSheetHref)}" target="_blank" rel="noopener noreferrer">${ICO('file')} Abrir Google Sheets</a>` : ''}
        </div>
      </form>
    </div>
    <div class="panel" style="max-width:680px" id="backupPanel">
      <h3>Copia de seguridad</h3>
      <p class="m" style="margin-top:6px">Descarga en un archivo <b>.json</b> todos los datos de la web: promociones, viviendas, consejos, textos, configuración, candidaturas, suscriptores, visitas y administradores.</p>
      <p class="m" style="margin-top:6px"><b>Contiene datos personales</b> (DNI, teléfonos, ingresos): guárdalo solo en la carpeta de copias del Google Drive de la empresa. No lo envíes por correo ni lo subas a ningún chat.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px">
        <button type="button" class="btn sm" id="backupFullBtn">${ICO('download')} Descargar copia completa</button>
        <span class="m" id="backupStatus" role="status" aria-live="polite"></span>
      </div>
      <p class="m" id="backupLast" style="margin-top:8px"></p>
      <p class="m" style="margin-top:6px">Las fotos, planos, certificados y modelos 3D no van en este archivo: se guardan con la copia mensual que hace el chat de copias (ver COPIAS-DE-SEGURIDAD.md).</p>
    </div>`;

    renderScriptVersionBanner('cfgScriptBanner');

    // --- Copia de seguridad completa (todas las colecciones; solo administradores pueden leerlas) ---
    const BACKUP_LAST_KEY = 'dc-last-full-backup';
    const showLastBackup = () => {
      let last = '';
      try { last = localStorage.getItem(BACKUP_LAST_KEY) || ''; } catch (e) { last = ''; }
      const d = last ? new Date(last) : null;
      const days = d && !Number.isNaN(d.getTime()) ? Math.floor((Date.now() - d.getTime()) / 86400000) : -1;
      $('backupLast').textContent = days < 0
        ? 'Todavía no se ha descargado ninguna copia completa desde este equipo.'
        : `Última copia completa descargada en este equipo: ${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}${days > 35 ? ' · Toca hacer otra.' : '.'}`;
    };
    showLastBackup();
    $('backupFullBtn').onclick = async () => {
      const btn = $('backupFullBtn');
      if (btn.disabled) return;
      const prevLabel = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = 'Preparando copia…';
      const status = $('backupStatus');
      try {
        if (!fbDb) throw new Error('la base de datos no está disponible (revisa la conexión)');
        const colecciones = {};
        for (const c of ALL_COLLECTIONS) {
          status.textContent = `Leyendo ${c}…`;
          try {
            const snap = await getDocs(collection(fbDb, c));
            colecciones[c] = snap.docs.map(d => ({ id: d.id, data: toBackupValue(d.data()) }));
          } catch (err) {
            throw new Error(`no se pudo leer «${c}» (${err?.code || err?.message || err})`);
          }
        }
        const config = [];
        for (const id of ALL_CONFIG_DOCS) {
          const snap = await getDoc(doc(fbDb, 'config', id));
          if (snap.exists()) config.push({ id, data: toBackupValue(snap.data()) });
        }
        const fecha = new Date();
        const backup = buildBackup({ alcance: 'completa', proyecto: FIREBASE_CONFIG.projectId, fecha, colecciones, config });
        const problems = validateBackup(backup);
        if (problems.length) throw new Error(problems.join('; '));
        const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = backupFileName('completa', fecha);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
        try { localStorage.setItem(BACKUP_LAST_KEY, fecha.toISOString()); } catch (e) { /* sin almacenamiento */ }
        status.textContent = `Descargada: ${backupSummary(backup)}`;
        showLastBackup();
        notify('Copia completa descargada. Súbela a la carpeta de copias del Google Drive de la empresa.');
      } catch (err) {
        status.textContent = '';
        notify(`No se pudo hacer la copia: ${err?.message || err}`);
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevLabel;
      }
    };

    $('copyAppsScriptBtn').onclick = async () => {
      const tpl = await loadAppsScriptTemplate();
      if (!tpl) { notify('No se pudo cargar la plantilla de Apps Script'); return; }
      copyTextToClipboard(
        tpl,
        'Apps Script v5.0 copiado: pégalo en Apps Script, ejecuta «autorizarPermisos» (▶) y publica «Nueva versión»',
        'No se pudo copiar automáticamente'
      );
    };

    $('testAppsScriptBtn').onclick = async () => {
      const btn = $('testAppsScriptBtn');
      btn.disabled = true;
      btn.textContent = 'Comprobando…';
      const info = await checkAppsScriptVersion(true);
      btn.disabled = false;
      btn.textContent = 'Comprobar versión';
      renderScriptVersionBanner('cfgScriptBanner');
      if (info.version >= 4.9) {
        const qMsg = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
          ? ` · ${info.remainingEmailQuota} correos disp. hoy`
          : '';
        const viaMsg = info.mailProvider === 'brevo'
          ? ' · correos automáticos vía Brevo (tu dominio)'
          : ' · correos automáticos vía Gmail (Brevo sin configurar)';
        notify(info.version >= 5
          ? `Conectado a Apps Script v${info.version} endurecido + emails + Suscriptores + Consultas + Visitas${viaMsg}${info.mailProvider === 'brevo' ? '' : qMsg}`
          : `Conectado a Apps Script v${info.version}${viaMsg}. Disponible v5.0: correos de visitas (invitación, confirmación y agradecimiento).`);
      } else if (info.version >= 4.8) {
        const qMsg = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
          ? ` · ${info.remainingEmailQuota} correos disp. hoy`
          : '';
        notify(`Conectado a Apps Script v${info.version}${qMsg}. Disponible v5.0: consultas sin Web3Forms (pestaña «Consultas») y correos de visitas.`);
      } else if (info.version >= 4.7) {
        const qMsg = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
          ? ` · ${info.remainingEmailQuota} correos disp. hoy`
          : '';
        notify(`Conectado a Apps Script v${info.version} seguro + emails + Suscriptores${qMsg}. Disponible v5.0 con protección extra, consultas sin Web3Forms y correos de visitas.`);
      } else if (info.version >= 4.6) {
        const qMsg = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
          ? ` · ${info.remainingEmailQuota} correos disp. hoy`
          : '';
        notify(`Conectado a Apps Script v${info.version} seguro + emails${qMsg}. Actualiza a v5.0 para activar Suscriptores y protección endurecida.`);
      } else if (info.version >= 4.5) {
        notify(`Conectado a Apps Script v${info.version} seguro. Actualiza a v5.0 para activar emails automáticos y pestaña Suscriptores.`);
      } else if (info.version >= 4.4) {
        notify(`Conectado a Apps Script v${info.version}. Actualiza a v5.0 para activar Firebase Token, emails y Suscriptores.`);
      } else if (info.version) {
        notify(`Tu enlace sigue en v${info.version}. En Apps Script pulsa Implementar → Administrar implementaciones → Editar → Nueva versión.`);
      } else {
        notify('No se pudo verificar la URL de Apps Script (revisa acceso «Cualquier usuario»)');
      }
    };

    $('cfgForm').onsubmit = async e => {
      e.preventDefault();
      const baseUrl = $('cfgUrl').value.trim();
      const googleSheetUrl = $('cfgSheetUrl').value.trim();
      const appsScriptUrl = $('cfgSheets').value.trim();
      if (!isSafeHttpUrl(baseUrl)) {
        notify('El dominio web para Códigos QR debe ser una URL válida (https://...)');
        $('cfgUrl').focus();
        return;
      }
      if (googleSheetUrl && !isSafeHttpUrl(googleSheetUrl, ['docs.google.com'])) {
        notify('La hoja de Google Sheets debe pertenecer a https://docs.google.com/...');
        $('cfgSheetUrl').focus();
        return;
      }
      if (appsScriptUrl && !isSafeHttpUrl(appsScriptUrl, ['script.google.com'])) {
        notify('La URL de Apps Script debe pertenecer a https://script.google.com/...');
        $('cfgSheets').focus();
        return;
      }
      const btn = $('cfgForm').querySelector('button[type="submit"]');
      if (btn?.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
      S.LAST_APPS_SCRIPT_CHECK = { url: '', version: null, checkedAt: 0, mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };
      const ok = await cloudSaveConfig({
        ...getCfg(),
        baseUrl,
        googleSheetUrl,
        appsScriptUrl
      });
      if (btn) { btn.disabled = false; btn.textContent = prevTxt; }
      if (ok) {
        notify('Configuración guardada correctamente');
        renderAdmin('config');
      }
    };
  }
}


export {
  renderAdmin,
  openPromoEditorModal,
  openBulkUnitsModal,
  openUnitEditorModal,
  admTabLabelHtml
};
