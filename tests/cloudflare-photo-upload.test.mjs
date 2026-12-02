import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  PHOTO_UPLOAD_SERVICE,
  PHOTO_MAX_BYTES,
  verifyFirebaseAdmin,
  isSameOriginRequest,
  buildPhotoKey,
  isValidPhotoKey,
  buildPublicPhotoUrl,
  handleUploadStatus,
  handleUpload,
  handlePhotoGet,
  _resetAdminCacheForTests
} from '../src/cloudflare/photo-upload.js';
import * as uploadFn from '../functions/api/upload.js';
import * as photoFn from '../functions/fotos/[[path]].js';

const SITE = 'https://www.deltacor.es';
const TOKEN = 'tok_' + 'x'.repeat(60);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// JPEG/PNG/WebP mínimos válidos por cabecera (magic bytes)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const HTML = new TextEncoder().encode('<script>alert(1)</script><html>');

function mockR2() {
  const store = new Map();
  return {
    store,
    async put(key, bytes, opts) { store.set(key, { bytes, httpMetadata: opts.httpMetadata, customMetadata: opts.customMetadata }); },
    async get(key) {
      const o = store.get(key);
      if (!o) return null;
      return { body: o.bytes, httpMetadata: o.httpMetadata, httpEtag: `"etag-${key.length}"` };
    }
  };
}

/** Simula identitytoolkit (accounts:lookup) y Firestore /admins/{email} */
function mockGoogle({ user = null, lookupStatus = 200, adminDocRole = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('accounts:lookup')) {
      return new Response(JSON.stringify(user ? { users: [user] } : {}), { status: lookupStatus });
    }
    if (String(url).includes('/documents/admins/')) {
      if (!adminDocRole) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ fields: { role: { stringValue: adminDocRole } } }), { status: 200 });
    }
    return new Response('{}', { status: 500 });
  };
  return { fetchImpl, calls };
}

function uploadRequest({ bytes = JPEG, origin = SITE, token = TOKEN, kind = 'vivienda', name = 'foto.jpg' } = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([bytes]), name);
  if (token !== null) fd.append('idToken', token);
  fd.append('kind', kind);
  const headers = origin ? { Origin: origin } : {};
  return new Request(`${SITE}/api/upload`, { method: 'POST', body: fd, headers });
}

const adminUser = { localId: 'uid-admin', email: 'Admin@Deltacor.es', emailVerified: true, customAttributes: JSON.stringify({ admin: true }) };

test('GET /api/upload indica si R2 está configurado (el panel decide subir o usar el sistema actual)', async () => {
  const off = await handleUploadStatus({}).json();
  assert.equal(off.ok, false);
  assert.equal(off.service, PHOTO_UPLOAD_SERVICE);
  const on = handleUploadStatus({ PHOTOS: mockR2() });
  assert.equal(on.status, 200);
  assert.equal((await on.json()).ok, true);
  // La Pages Function delega en el módulo
  assert.equal((await uploadFn.onRequestGet({ env: { PHOTOS: mockR2() } })).status, 200);
});

test('verifyFirebaseAdmin: claim admin, correo inicial (hash), /admins con role admin; rechaza el resto', async () => {
  _resetAdminCacheForTests();
  let g = mockGoogle({ user: adminUser });
  assert.deepEqual(await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl }), { ok: true, email: 'admin@deltacor.es', uid: 'uid-admin' });

  _resetAdminCacheForTests();
  g = mockGoogle({ user: { localId: 'u2', email: 'jefa@deltacor.es', emailVerified: true } });
  assert.equal((await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, bootstrapHashes: [sha('jefa@deltacor.es')] })).ok, true);

  _resetAdminCacheForTests();
  g = mockGoogle({ user: { localId: 'u3', email: 'equipo@deltacor.es', emailVerified: true }, adminDocRole: 'admin' });
  assert.equal((await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, bootstrapHashes: [] })).ok, true);
  assert.match(g.calls[1].init.headers.Authorization, /^Bearer /);

  _resetAdminCacheForTests();
  g = mockGoogle({ user: { localId: 'u4', email: 'cliente@gmail.com', emailVerified: true }, adminDocRole: 'viewer' });
  assert.deepEqual(await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, bootstrapHashes: [] }), { ok: false, reason: 'not_admin' });

  _resetAdminCacheForTests();
  g = mockGoogle({ user: { ...adminUser, emailVerified: false } });
  assert.equal((await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl })).reason, 'email_not_verified');

  _resetAdminCacheForTests();
  g = mockGoogle({ user: { ...adminUser, disabled: true } });
  assert.equal((await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl })).reason, 'invalid_user');

  _resetAdminCacheForTests();
  g = mockGoogle({ lookupStatus: 400 });
  assert.equal((await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl })).reason, 'lookup_400');

  assert.equal((await verifyFirebaseAdmin('corto', { fetchImpl: g.fetchImpl })).reason, 'missing_token');
  assert.equal((await verifyFirebaseAdmin('', { fetchImpl: g.fetchImpl })).reason, 'missing_token');
});

test('verifyFirebaseAdmin envía Referer (API Key restringida por dominio) y cachea 2 minutos', async () => {
  _resetAdminCacheForTests();
  const g = mockGoogle({ user: adminUser });
  await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, referer: `${SITE}/`, now: 1000 });
  assert.equal(g.calls[0].init.headers.Referer, `${SITE}/`);
  await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, now: 2000 });
  assert.equal(g.calls.length, 1, 'La segunda verificación sale de la caché');
  await verifyFirebaseAdmin(TOKEN, { fetchImpl: g.fetchImpl, now: 1000 + 121_000 });
  assert.equal(g.calls.length, 2, 'Pasados 2 minutos se vuelve a comprobar con Google');
});

test('subida correcta: guarda en R2 con clave aleatoria, tipo real y quién la subió', async () => {
  _resetAdminCacheForTests();
  const r2 = mockR2();
  const g = mockGoogle({ user: adminUser });
  const res = await handleUpload(uploadRequest({ bytes: WEBP, name: '../../evil.php' }), { PHOTOS: r2 }, { fetchImpl: g.fetchImpl });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.type, 'image/webp');
  assert.equal(isValidPhotoKey(body.key), true, 'Clave generada, nunca el nombre del archivo');
  assert.equal(body.key.includes('evil'), false);
  assert.equal(body.url, `${SITE}/${body.key}`);
  const stored = r2.store.get(body.key);
  assert.equal(stored.httpMetadata.contentType, 'image/webp');
  assert.equal(stored.customMetadata.uploadedBy, 'admin@deltacor.es');
  assert.equal(stored.customMetadata.kind, 'vivienda');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('subida rechazada: sin R2, otra web, sin sesión de admin, archivo que no es imagen o demasiado grande', async () => {
  _resetAdminCacheForTests();
  const g = mockGoogle({ user: adminUser });
  const env = { PHOTOS: mockR2() };
  assert.equal((await handleUpload(uploadRequest(), {}, { fetchImpl: g.fetchImpl })).status, 503);
  assert.equal((await handleUpload(uploadRequest({ origin: 'https://evil.example' }), env, { fetchImpl: g.fetchImpl })).status, 403);
  assert.equal((await handleUpload(uploadRequest({ origin: null }), env, { fetchImpl: g.fetchImpl })).status, 403);
  assert.equal((await handleUpload(uploadRequest({ token: null }), env, { fetchImpl: g.fetchImpl })).status, 401);

  _resetAdminCacheForTests();
  const notAdmin = mockGoogle({ user: { localId: 'c', email: 'cliente@gmail.com', emailVerified: true } });
  const r401 = await handleUpload(uploadRequest(), env, { fetchImpl: notAdmin.fetchImpl });
  assert.equal(r401.status, 401);
  assert.equal((await r401.json()).reason, 'not_admin');

  _resetAdminCacheForTests();
  assert.equal((await handleUpload(uploadRequest({ bytes: HTML, name: 'foto.jpg' }), env, { fetchImpl: g.fetchImpl })).status, 415);

  const big = new Uint8Array(PHOTO_MAX_BYTES + 10);
  big.set(JPEG);
  assert.equal((await handleUpload(uploadRequest({ bytes: big }), env, { fetchImpl: g.fetchImpl })).status, 413);
  assert.equal(env.PHOTOS.store.size, 0, 'Nada rechazado llega a R2');
});

test('las fotos se sirven solo con claves válidas, tipo fijo, nosniff, CSP sandbox y caché larga', async () => {
  const r2 = mockR2();
  const key = buildPhotoKey('image/jpeg', new Date(Date.UTC(2026, 10, 30)));
  assert.match(key, /^fotos\/2026\/11\/[0-9a-f-]{36}\.jpg$/);
  await r2.put(key, JPEG, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: {} });

  const ok = await handlePhotoGet(new Request(`${SITE}/${key}`), { PHOTOS: r2 }, key);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(ok.headers.get('Content-Security-Policy'), /sandbox/);
  assert.match(ok.headers.get('Cache-Control'), /immutable/);
  assert.equal(ok.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');

  const etag = ok.headers.get('ETag');
  const notModified = await handlePhotoGet(new Request(`${SITE}/${key}`, { headers: { 'If-None-Match': etag } }), { PHOTOS: r2 }, key);
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');

  for (const bad of ['fotos/../secreto.txt', 'otra/2026/11/x.jpg', 'fotos/2026/11/hola.php', `${key}.html`, '']) {
    assert.equal((await handlePhotoGet(new Request(SITE), { PHOTOS: r2 }, bad)).status, 404, bad);
  }
  // Un objeto con tipo no permitido nunca se sirve aunque la clave sea válida
  const htmlKey = buildPhotoKey('image/png');
  await r2.put(htmlKey, HTML, { httpMetadata: { contentType: 'text/html' }, customMetadata: {} });
  assert.equal((await handlePhotoGet(new Request(SITE), { PHOTOS: r2 }, htmlKey)).status, 404);

  // La Pages Function compone la clave desde la ruta /fotos/AAAA/MM/archivo
  const parts = key.split('/').slice(1);
  const viaFn = await photoFn.onRequestGet({ request: new Request(`${SITE}/${key}`), env: { PHOTOS: r2 }, params: { path: parts } });
  assert.equal(viaFn.status, 200);
  assert.equal(viaFn.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
});

test('URL pública: dominio propio del bucket (PHOTOS_PUBLIC_BASE) o la propia web', () => {
  const req = new Request(`${SITE}/api/upload`);
  assert.equal(buildPublicPhotoUrl('fotos/a.jpg', req, {}), `${SITE}/fotos/a.jpg`);
  assert.equal(buildPublicPhotoUrl('fotos/a.jpg', req, { PHOTOS_PUBLIC_BASE: 'https://fotos.deltacor.es/' }), 'https://fotos.deltacor.es/fotos/a.jpg');
  assert.equal(buildPublicPhotoUrl('fotos/a.jpg', req, { PHOTOS_PUBLIC_BASE: 'javascript:alert(1)' }), `${SITE}/fotos/a.jpg`);
  assert.equal(isSameOriginRequest(new Request(`${SITE}/x`, { headers: { Origin: SITE } })), true);
  assert.equal(isSameOriginRequest(new Request(`${SITE}/x`, { headers: { Origin: 'https://deltacor.es.evil.com' } })), false);
});

