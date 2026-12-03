/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Archivos en Cloudflare R2 (src/cloudflare/photo-upload.js)
   Fotos, certificados y planos en PDF y modelos 3D (JSON). Lógica pura usada por las Pages Functions
   (functions/api/upload.js, functions/fotos|certificados|planos|modelos3d/[[path]].js) y por los tests.
   NO se publica en dist/ (no está en PUBLIC_FILES).

   Seguridad:
   - Subir y borrar: solo administradores verificados, con el mismo criterio que firestore.rules y el Apps Script
     (correo verificado + Custom Claim admin, correo inicial por hash SHA-256 o /admins/{email}
     con role 'admin'), comprobado contra Google con el ID Token de Firebase de la sesión.
   - Solo JPEG/PNG/WebP auténticos (magic bytes), PDF auténticos y modelos 3D que pasan validateModel3d;
     tamaño máximo, nombre aleatorio (nunca el del usuario) y servidos con Content-Type fijo + nosniff
     + CSP que impide ejecutar nada.
   - Petición del mismo origen (cabecera Origin) para impedir subidas desde otras webs.
   ========================================================================== */
import { FIREBASE_CONFIG, BOOTSTRAP_ADMIN_HASHES } from '../config.js';
import { verifyImageMagicBytes } from '../security.js';
import { MODEL3D_MAX_BYTES, MODEL3D_KEY_RE, parseModel3dText, summarizeModel3d } from '../model3d.js';

export const PHOTO_UPLOAD_SERVICE = 'deltacor-photo-upload';
export const PHOTO_UPLOAD_VERSION = 4; // v4: modelos 3D (JSON) además de fotos, certificados y planos en PDF
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // el panel envía la foto ya optimizada (≤ 2560 px)
export const PHOTO_KEY_PREFIX = 'fotos/';
export const CERT_MAX_BYTES = 15 * 1024 * 1024; // documentos PDF (certificados energéticos y planos técnicos)
export const CERT_KEY_PREFIX = 'certificados/';
export const PLAN_PDF_KEY_PREFIX = 'planos/';
export const MODEL3D_KEY_PREFIX = 'modelos3d/';
const EXT_BY_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const ALLOWED_KINDS = new Set(['vivienda', 'plano', 'promocion', 'galeria', 'blog', 'otro']);
const CERT_KIND = 'certificado';
const PLAN_PDF_KIND = 'plano_pdf';
const MODEL3D_KIND = 'modelo3d';
const ADMIN_CACHE_TTL_MS = 120_000;
const adminCache = new Map();

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str || '')));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function hasAdminCustomClaim(user) {
  if (!user || !user.customAttributes) return false;
  try {
    const claims = typeof user.customAttributes === 'string' ? JSON.parse(user.customAttributes) : user.customAttributes;
    return Boolean(claims && (claims.admin === true || String(claims.role || '').trim().toLowerCase() === 'admin'));
  } catch {
    return false;
  }
}

/** Mismo origen: la cabecera Origin (que el navegador no permite falsificar) debe ser la de la web. */
export function isSameOriginRequest(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/**
 * Comprueba con Google que el ID Token pertenece a un administrador verificado.
 * @returns {Promise<{ok: boolean, email?: string, uid?: string, reason?: string}>}
 */
export async function verifyFirebaseAdmin(idToken, {
  apiKey = FIREBASE_CONFIG.apiKey,
  projectId = FIREBASE_CONFIG.projectId,
  bootstrapHashes = BOOTSTRAP_ADMIN_HASHES,
  referer = '',
  fetchImpl = fetch,
  now = Date.now()
} = {}) {
  const token = String(idToken || '').trim();
  if (token.length < 40 || token.length > 8192) return { ok: false, reason: 'missing_token' };

  const cacheKey = await sha256Hex(token);
  const hit = adminCache.get(cacheKey);
  if (hit && hit.expires > now) return { ok: true, email: hit.email, uid: hit.uid };
  if (hit) adminCache.delete(cacheKey);

  // Referer: necesario si la API Key de Firebase está restringida por dominio en Google Cloud
  const refererHeaders = referer ? { Referer: referer } : {};
  let user;
  try {
    const res = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...refererHeaders },
      body: JSON.stringify({ idToken: token })
    });
    if (res.status !== 200) return { ok: false, reason: `lookup_${res.status}` };
    const body = await res.json();
    user = body && Array.isArray(body.users) ? body.users[0] : null;
  } catch {
    return { ok: false, reason: 'lookup_failed' };
  }
  if (!user || user.disabled || !user.email) return { ok: false, reason: 'invalid_user' };
  if (user.emailVerified !== true) return { ok: false, reason: 'email_not_verified' };

  const email = String(user.email).trim().toLowerCase();
  const uid = String(user.localId || '').trim();
  let authorized = hasAdminCustomClaim(user) || bootstrapHashes.includes(await sha256Hex(email));

  if (!authorized) {
    try {
      const fsRes = await fetchImpl(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/admins/${encodeURIComponent(email)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${token}`, ...refererHeaders } }
      );
      if (fsRes.status === 200) {
        const docBody = await fsRes.json();
        const role = docBody?.fields?.role?.stringValue;
        authorized = Boolean(role) && String(role).trim().toLowerCase() === 'admin';
      }
    } catch {
      authorized = false;
    }
  }
  if (!authorized) return { ok: false, reason: 'not_admin' };

  if (adminCache.size > 200) adminCache.clear();
  adminCache.set(cacheKey, { email, uid, expires: now + ADMIN_CACHE_TTL_MS });
  return { ok: true, email, uid };
}

/** Clave aleatoria e impredecible: fotos/AAAA/MM/<uuid>.<ext> (nunca usa el nombre del archivo subido). */
export function buildPhotoKey(mime, date = new Date()) {
  const ext = EXT_BY_MIME[mime];
  if (!ext) throw new Error('unsupported_type');
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${PHOTO_KEY_PREFIX}${yyyy}/${mm}/${crypto.randomUUID()}.${ext}`;
}

/** Clave aleatoria para un certificado: certificados/AAAA/MM/<uuid>.pdf */
export function buildCertKey(date = new Date()) {
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${CERT_KEY_PREFIX}${yyyy}/${mm}/${crypto.randomUUID()}.pdf`;
}

export function isValidCertKey(key) {
  return /^certificados\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(String(key || ''));
}

/** Clave aleatoria para un plano técnico en PDF: planos/AAAA/MM/<uuid>.pdf */
export function buildPlanPdfKey(date = new Date()) {
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${PLAN_PDF_KEY_PREFIX}${yyyy}/${mm}/${crypto.randomUUID()}.pdf`;
}

/** Clave aleatoria para un modelo 3D: modelos3d/AAAA/MM/<uuid>.json */
export function buildModel3dKey(date = new Date()) {
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${MODEL3D_KEY_PREFIX}${yyyy}/${mm}/${crypto.randomUUID()}.json`;
}

export function isValidModel3dKey(key) {
  return MODEL3D_KEY_RE.test(String(key || ''));
}

export function isValidPlanPdfKey(key) {
  return /^planos\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(String(key || ''));
}

/** PDF auténtico: la cabecera «%PDF-» debe estar en los primeros 1024 bytes (norma ISO 32000). */
export function isPdfBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8) return false;
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
  }
  return false;
}

/** Nombre visible del documento (nunca se usa como clave): sin rutas ni caracteres de control. */
export function sanitizePdfName(name, fallback = 'certificado-energetico.pdf') {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"<>]/g, '').trim().slice(0, 120);
  return /\.pdf$/i.test(base) ? base : fallback;
}

/** Solo claves generadas por buildPhotoKey: impide recorrer o leer otros objetos del bucket. */
export function isValidPhotoKey(key) {
  return /^fotos\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(String(key || ''));
}

export function buildPublicPhotoUrl(key, request, env = {}) {
  const base = String(env.PHOTOS_PUBLIC_BASE || '').trim().replace(/\/+$/, '');
  if (base && /^https:\/\/[a-z0-9.-]+$/i.test(base)) {
    return `${base}/${key}`; // dominio propio del bucket R2, p. ej. https://fotos.deltacor.es
  }
  return `${new URL(request.url).origin}/${key}`; // servido por functions/fotos/[[path]].js
}

/** GET /api/upload → el panel lo usa para saber si la subida a R2 está disponible. */
export function handleUploadStatus(env = {}) {
  const configured = Boolean(env.PHOTOS && typeof env.PHOTOS.put === 'function');
  return jsonResponse(
    { ok: configured, service: PHOTO_UPLOAD_SERVICE, version: PHOTO_UPLOAD_VERSION, configured, maxBytes: PHOTO_MAX_BYTES, pdf: configured, planPdf: configured, pdfMaxBytes: CERT_MAX_BYTES, model3d: configured, model3dMaxBytes: MODEL3D_MAX_BYTES },
    configured ? 200 : 503
  );
}

/** POST /api/upload (multipart: file, idToken, kind) → { ok, url, key, bytes, type } */
export async function handleUpload(request, env = {}, { fetchImpl = fetch } = {}) {
  if (!env.PHOTOS || typeof env.PHOTOS.put !== 'function') {
    return jsonResponse({ ok: false, error: 'storage_not_configured' }, 503);
  }
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ ok: false, error: 'forbidden_origin' }, 403);
  }
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > Math.max(PHOTO_MAX_BYTES, CERT_MAX_BYTES) + 64 * 1024) {
    return jsonResponse({ ok: false, error: 'file_too_large' }, 413);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_form' }, 400);
  }

  const auth = await verifyFirebaseAdmin(form.get('idToken'), {
    referer: `${new URL(request.url).origin}/`,
    fetchImpl
  });
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: 'admin_auth_required', reason: auth.reason }, 401);
  }

  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') {
    return jsonResponse({ ok: false, error: 'missing_file' }, 400);
  }
  const kindLower = String(form.get('kind') || '').toLowerCase();
  if (kindLower === CERT_KIND) {
    return storePdfObject(file, request, env, auth, { kind: CERT_KIND, buildKey: buildCertKey, fallbackName: 'certificado-energetico.pdf' });
  }
  if (kindLower === PLAN_PDF_KIND) {
    return storePdfObject(file, request, env, auth, { kind: PLAN_PDF_KIND, buildKey: buildPlanPdfKey, fallbackName: 'plano-tecnico.pdf' });
  }
  if (kindLower === MODEL3D_KIND) {
    return storeModel3dObject(file, request, env, auth);
  }
  if (file.size <= 0 || file.size > PHOTO_MAX_BYTES) {
    return jsonResponse({ ok: false, error: 'file_too_large' }, 413);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = verifyImageMagicBytes(bytes);
  if (!mime || !EXT_BY_MIME[mime]) {
    return jsonResponse({ ok: false, error: 'invalid_image' }, 415);
  }

  const kind = ALLOWED_KINDS.has(kindLower) ? kindLower : 'otro';
  const key = buildPhotoKey(mime);
  await env.PHOTOS.put(key, bytes, {
    httpMetadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploadedBy: auth.email, kind, uploadedAt: new Date().toISOString() }
  });

  return jsonResponse({ ok: true, url: buildPublicPhotoUrl(key, request, env), key, bytes: bytes.length, type: mime });
}

/** Documento PDF (certificado energético o plano técnico): PDF auténtico (extensión, tipo y cabecera), ≤ 15 MB y clave aleatoria. */
async function storePdfObject(file, request, env, auth, { kind, buildKey, fallbackName }) {
  if (file.size <= 0 || file.size > CERT_MAX_BYTES) {
    return jsonResponse({ ok: false, error: 'file_too_large', maxBytes: CERT_MAX_BYTES }, 413);
  }
  const name = String(file.name || '');
  const declaredType = String(file.type || '').toLowerCase();
  if (!/\.pdf$/i.test(name) || (declaredType && declaredType !== 'application/pdf')) {
    return jsonResponse({ ok: false, error: 'invalid_pdf' }, 415);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdfBytes(bytes)) {
    return jsonResponse({ ok: false, error: 'invalid_pdf' }, 415);
  }
  const key = buildKey();
  const cleanName = sanitizePdfName(name, fallbackName);
  await env.PHOTOS.put(key, bytes, {
    httpMetadata: { contentType: 'application/pdf', cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploadedBy: auth.email, kind, originalName: cleanName, uploadedAt: new Date().toISOString() }
  });
  return jsonResponse({ ok: true, url: buildPublicPhotoUrl(key, request, env), key, bytes: bytes.length, type: 'application/pdf', name: cleanName, uploadedBy: auth.email });
}

/**
 * Modelo 3D de una tipología: JSON ≤ 1 MB que cumple el formato de src/model3d.js.
 * Se guarda la versión normalizada (nunca el texto original), así el visor solo recibe datos limpios.
 */
async function storeModel3dObject(file, request, env, auth) {
  if (file.size <= 0 || file.size > MODEL3D_MAX_BYTES) {
    return jsonResponse({ ok: false, error: 'file_too_large', maxBytes: MODEL3D_MAX_BYTES }, 413);
  }
  const name = String(file.name || '');
  if (!/\.json$/i.test(name)) {
    return jsonResponse({ ok: false, error: 'invalid_model' }, 415);
  }
  const parsed = parseModel3dText(await file.text());
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: 'invalid_model', details: parsed.errors.slice(0, 8) }, 422);
  }
  const body = JSON.stringify(parsed.model);
  const key = buildModel3dKey();
  await env.PHOTOS.put(key, body, {
    httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploadedBy: auth.email, kind: MODEL3D_KIND, originalName: name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120), uploadedAt: new Date().toISOString() }
  });
  return jsonResponse({
    ok: true, url: buildPublicPhotoUrl(key, request, env), key, bytes: body.length, type: 'application/json',
    name: parsed.model.nombre, summary: summarizeModel3d(parsed.model), uploadedBy: auth.email
  });
}

/**
 * DELETE /api/upload (JSON: { key, idToken }) → borra un PDF sustituido o eliminado (certificado o plano)
 * o un modelo 3D que el administrador elimina en «Recorridos 3D» (antes lo quita de sus viviendas).
 * Solo administradores y solo esas claves (nunca fotos ni otros objetos del bucket).
 */
export async function handleDelete(request, env = {}, { fetchImpl = fetch } = {}) {
  if (!env.PHOTOS || typeof env.PHOTOS.delete !== 'function') {
    return jsonResponse({ ok: false, error: 'storage_not_configured' }, 503);
  }
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ ok: false, error: 'forbidden_origin' }, 403);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400);
  }
  const auth = await verifyFirebaseAdmin(body?.idToken, { referer: `${new URL(request.url).origin}/`, fetchImpl });
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: 'admin_auth_required', reason: auth.reason }, 401);
  }
  const key = String(body?.key || '');
  if (!isValidCertKey(key) && !isValidPlanPdfKey(key) && !isValidModel3dKey(key)) {
    return jsonResponse({ ok: false, error: 'invalid_key' }, 400);
  }
  await env.PHOTOS.delete(key);
  // Las Functions guardan estos archivos en la caché de Cloudflare: se retira la copia (de este centro de datos)
  try {
    const cache = globalThis.caches?.default;
    if (cache) await cache.delete(new URL(`/${key}`, request.url).toString());
  } catch { /* sin caché */ }
  return jsonResponse({ ok: true, deleted: key });
}

async function servePdfObject(request, env, key, { isValidKey, fallbackName }) {
  if (!isValidKey(key)) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  if (!env.PHOTOS || typeof env.PHOTOS.get !== 'function') return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  const object = await env.PHOTOS.get(key);
  if (!object) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  if (String(object.httpMetadata?.contentType || '') !== 'application/pdf') return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  const etag = object.httpEtag || (object.etag ? `"${object.etag}"` : '');
  if (etag && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: { ...BASE_HEADERS, ETag: etag } });
  }
  const fileName = sanitizePdfName(object.customMetadata?.originalName, fallbackName).replace(/[^\x20-\x7e]/g, '_');
  return new Response(object.body, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'application/pdf',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Disposition': `inline; filename="${fileName}"`,
      ...(etag ? { ETag: etag } : {})
    }
  });
}

/** GET /certificados/... → sirve el PDF del certificado (documento público, como exige su publicidad). */
export async function handleCertGet(request, env = {}, key) {
  return servePdfObject(request, env, key, { isValidKey: isValidCertKey, fallbackName: 'certificado-energetico.pdf' });
}

/** GET /planos/... → sirve el PDF del plano técnico de un inmueble guardado en R2. */
export async function handlePlanPdfGet(request, env = {}, key) {
  return servePdfObject(request, env, key, { isValidKey: isValidPlanPdfKey, fallbackName: 'plano-tecnico.pdf' });
}

/** GET /modelos3d/... → sirve el modelo 3D (JSON) de una tipología guardado en R2. */
export async function handleModel3dGet(request, env = {}, key) {
  if (!isValidModel3dKey(key)) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  if (!env.PHOTOS || typeof env.PHOTOS.get !== 'function') return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  const object = await env.PHOTOS.get(key);
  if (!object) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  if (String(object.httpMetadata?.contentType || '') !== 'application/json') return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  const etag = object.httpEtag || (object.etag ? `"${object.etag}"` : '');
  if (etag && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: { ...BASE_HEADERS, ETag: etag } });
  }
  return new Response(object.body, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...(etag ? { ETag: etag } : {})
    }
  });
}

/** GET /fotos/... → sirve la foto desde R2 (cuando no se usa un dominio propio para el bucket). */
export async function handlePhotoGet(request, env = {}, key) {
  if (!isValidPhotoKey(key)) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
  if (!env.PHOTOS || typeof env.PHOTOS.get !== 'function') return new Response('Not Found', { status: 404, headers: BASE_HEADERS });

  const object = await env.PHOTOS.get(key);
  if (!object) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });

  const contentType = String(object.httpMetadata?.contentType || '');
  if (!EXT_BY_MIME[contentType]) return new Response('Not Found', { status: 404, headers: BASE_HEADERS });

  const etag = object.httpEtag || (object.etag ? `"${object.etag}"` : '');
  if (etag && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: { ...BASE_HEADERS, 'Cross-Origin-Resource-Policy': 'cross-origin', ETag: etag } });
  }
  return new Response(object.body, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'Content-Disposition': 'inline',
      ...(etag ? { ETag: etag } : {})
    }
  });
}

/** Solo para tests: vacía la caché de administradores verificados. */
export function _resetAdminCacheForTests() {
  adminCache.clear();
}
