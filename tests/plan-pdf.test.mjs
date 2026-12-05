import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isSafePlanPdfUrl,
  isPdfLinkUrl,
  normalizePlanPdf,
  PLAN_ZOOM_MIN,
  PLAN_ZOOM_MAX,
  clampPlanPan,
  zoomPlanAroundPoint
} from '../src/units.js';
import {
  PHOTO_UPLOAD_VERSION,
  CERT_MAX_BYTES,
  buildPlanPdfKey,
  isValidPlanPdfKey,
  sanitizePdfName,
  handleUploadStatus,
  handleUpload,
  handleDelete,
  handlePlanPdfGet,
  _resetAdminCacheForTests
} from '../src/cloudflare/photo-upload.js';
import * as planFn from '../functions/planos/[[path]].js';
import { readAppSource } from './app-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.deltacor.es';
const TOKEN = 'tok_' + 'p'.repeat(60);
const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const PLAN_KEY = 'planos/2026/12/11111111-2222-4333-8444-555555555555.pdf';

const adminUser = { localId: 'uid-admin', email: 'admin@deltacor.es', emailVerified: true, customAttributes: JSON.stringify({ admin: true }) };
const normalUser = { localId: 'uid-user', email: 'usuario@correo.es', emailVerified: true };

function mockR2() {
  const store = new Map();
  return {
    store,
    async put(key, bytes, opts) { store.set(key, { bytes, httpMetadata: opts.httpMetadata, customMetadata: opts.customMetadata }); },
    async get(key) { const o = store.get(key); return o ? { body: o.bytes, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, httpEtag: '"p1"' } : null; },
    async delete(key) { store.delete(key); }
  };
}
const google = user => async url => (String(url).includes('accounts:lookup')
  ? new Response(JSON.stringify({ users: [user] }), { status: 200 })
  : new Response('{}', { status: 404 }));

const upReq = ({ bytes = PDF, name = 'plano-ref-01.pdf', type = 'application/pdf', kind = 'plano_pdf', origin = SITE } = {}) => {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  fd.append('idToken', TOKEN);
  fd.append('kind', kind);
  return new Request(`${SITE}/api/upload`, { method: 'POST', body: fd, headers: origin ? { Origin: origin } : {} });
};
const delReq = (key, origin = SITE) => new Request(`${SITE}/api/upload`, {
  method: 'DELETE',
  body: JSON.stringify({ key, idToken: TOKEN }),
  headers: { Origin: origin, 'Content-Type': 'application/json' }
});

test('planos PDF: normalización segura de metadatos y detección de enlaces PDF', () => {
  assert.equal(isSafePlanPdfUrl(`/${PLAN_KEY}`), true);
  assert.equal(isSafePlanPdfUrl('https://cdn.ejemplo.es/planos/vivienda-01.pdf'), true);
  for (const bad of ['data:application/pdf;base64,JVBERi0=', 'javascript:alert(1)', 'http://inseguro.es/a.pdf', '/fotos/2026/12/x.pdf', '/certificados/2026/12/11111111-2222-4333-8444-555555555555.pdf']) {
    assert.equal(isSafePlanPdfUrl(bad), false, bad);
    assert.equal(normalizePlanPdf({ url: bad, key: PLAN_KEY }), null, bad);
  }
  assert.equal(isPdfLinkUrl('https://cdn.ejemplo.es/plano-01.pdf?download=1'), true);
  assert.equal(isPdfLinkUrl(`/${PLAN_KEY}`), true);
  assert.equal(isPdfLinkUrl('https://cdn.ejemplo.es/plano-01.jpg'), false);

  const normR2 = normalizePlanPdf({ url: `/${PLAN_KEY}`, key: PLAN_KEY, name: 'REF-01.pdf', size: 245000, source: 'r2' });
  assert.deepEqual(normR2, { url: `/${PLAN_KEY}`, key: PLAN_KEY, name: 'REF-01.pdf', size: 245000, uploadedAt: '', uploadedBy: '', source: 'r2' });
  const normLink = normalizePlanPdf({ url: 'https://ejemplo.es/plano.pdf', key: PLAN_KEY, source: 'link' });
  assert.equal(normLink.key, '', 'Un enlace externo nunca guarda clave de R2');
  assert.equal(normLink.name, 'plano-tecnico.pdf');
});

test('planos PDF en R2: subida, foto del plano intacta, borrado seguro y servicio /planos/...', async () => {
  _resetAdminCacheForTests();
  const env = { PHOTOS: mockR2() };
  const status = await handleUploadStatus(env).json();
  assert.ok(PHOTO_UPLOAD_VERSION >= 3);
  assert.equal(status.planPdf, true);
  assert.equal(status.pdf, true);

  // 1) Subir plano en PDF (kind = 'plano_pdf')
  const upPdf = await handleUpload(upReq({ name: '../../Plano "REF-01".pdf' }), env, { fetchImpl: google(adminUser) });
  const pdfBody = await upPdf.json();
  assert.equal(upPdf.status, 200, JSON.stringify(pdfBody));
  assert.ok(isValidPlanPdfKey(pdfBody.key), pdfBody.key);
  assert.equal(pdfBody.url, `${SITE}/${pdfBody.key}`);
  assert.equal(pdfBody.type, 'application/pdf');
  assert.equal(pdfBody.name, 'Plano REF-01.pdf');
  assert.equal(sanitizePdfName('sin-extension', 'plano-tecnico.pdf'), 'plano-tecnico.pdf');

  // 2) Subir plano como foto (kind = 'plano') sigue funcionando en /fotos/...
  const upImg = await handleUpload(upReq({ bytes: JPEG, name: 'plano-01.jpg', type: 'image/jpeg', kind: 'plano' }), env, { fetchImpl: google(adminUser) });
  const imgBody = await upImg.json();
  assert.equal(upImg.status, 200);
  assert.match(imgBody.key, /^fotos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/);

  // 3) Rechaza no-admin, falso PDF, demasiado grande y otro origen
  _resetAdminCacheForTests();
  assert.equal((await handleUpload(upReq(), env, { fetchImpl: google(normalUser) })).status, 401);
  _resetAdminCacheForTests();
  const g = google(adminUser);
  assert.equal((await handleUpload(upReq({ bytes: new TextEncoder().encode('<html>bad</html>') }), env, { fetchImpl: g })).status, 415);
  assert.equal((await handleUpload(upReq({ name: 'plano.jpg' }), env, { fetchImpl: g })).status, 415);
  const big = new Uint8Array(CERT_MAX_BYTES + 1); big.set(PDF);
  assert.equal((await handleUpload(upReq({ bytes: big }), env, { fetchImpl: g })).status, 413);
  assert.equal((await handleUpload(upReq({ origin: 'https://malo.example' }), env, { fetchImpl: g })).status, 403);

  // 4) Servir /planos/AAAA/MM/<uuid>.pdf (directo y via Pages Function + 304 ETag)
  const getRes = await handlePlanPdfGet(new Request(`${SITE}/${pdfBody.key}`), env, pdfBody.key);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('Content-Type'), 'application/pdf');
  assert.equal(getRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(getRes.headers.get('Content-Disposition'), /inline; filename="Plano REF-01\.pdf"/);

  const notMod = await handlePlanPdfGet(new Request(`${SITE}/${pdfBody.key}`, { headers: { 'If-None-Match': '"p1"' } }), env, pdfBody.key);
  assert.equal(notMod.status, 304);

  const parts = pdfBody.key.replace('planos/', '').split('/');
  const viaFn = await planFn.onRequestGet({ request: new Request(`${SITE}/${pdfBody.key}`), env, params: { path: parts } });
  assert.equal(viaFn.status, 200);

  // Claves inválidas o traversal → 404
  assert.equal((await handlePlanPdfGet(new Request(`${SITE}/x`), env, 'planos/../fotos/x.pdf')).status, 404);
  assert.equal((await handlePlanPdfGet(new Request(`${SITE}/x`), env, 'certificados/2026/12/11111111-2222-4333-8444-555555555555.pdf')).status, 404);

  // 5) Borrado seguro: solo admin, permite planos/ pero no fotos/
  const delPhoto = await handleDelete(delReq(imgBody.key), env, { fetchImpl: g });
  assert.equal(delPhoto.status, 400);
  const delPlan = await handleDelete(delReq(pdfBody.key), env, { fetchImpl: g });
  assert.equal(delPlan.status, 200);
  assert.equal(env.PHOTOS.store.has(pdfBody.key), false);
  assert.equal(env.PHOTOS.store.has(imgBody.key), true);
  assert.ok(isValidPlanPdfKey(buildPlanPdfKey(new Date('2026-12-02T00:00:00Z'))));
});

test('planos en foto y PDF: conectados de extremo a extremo en editor, ficha, alzado y lint', () => {
  const adminJs = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  const appJs = readAppSource(ROOT);
  const css = fs.readFileSync(path.join(ROOT, 'assets/css/styles.css'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  assert.match(adminJs, /id="uePlanFile" accept="image\/jpeg,image\/png,image\/webp,application\/pdf,\.pdf"/);
  assert.match(adminJs, /function uploadPlanPdf\(file\)/);
  assert.match(adminJs, /UNIT_OPTIONAL_KEYS = \['asc', 'energyCert', 'cee', 'ubicacion', 'planPdf'(, '[a-zA-Z0-9]+')*\]/);
  assert.match(adminJs, /if \(!unitPlanPdfCommitted\) rollbackPlanPdf\(\);/);
  assert.match(adminJs, /commitPlanPdf\(finalPlanPdf\);/);
  assert.match(adminJs, /u\.planPdf\?\.source === 'r2' \? u\.planPdf\.key : ''/);
  assert.match(adminJs, /unit\.planPdf\?\.source === 'r2' && unit\.planPdf\.key/);

  assert.match(appJs, /const pdf = normalizePlanPdf\(v\.planPdf\);/);
  assert.match(appJs, /class="plan-pdf-frame"/);
  assert.match(appJs, /if \(e\.target\.closest\('a, button, iframe'\)\) return;/);
  assert.match(appJs, /Plano \(PDF\)/);
  assert.match(css, /\.plan-pdf-frame\{/);
  assert.match(pkg.scripts.lint, /functions\/planos\/\[\[path\]\]\.js/);

  // Zoom interactivo en planos (imagen, SVG y PDF) + protección contra modal anidado en editor admin
  assert.match(appJs, /function openPlanViewerModal\(v,/);
  assert.match(appJs, /id="pzIn"/);
  assert.match(appJs, /id="pzOut"/);
  assert.match(appJs, /id="pzReset"/);
  assert.match(appJs, /#toolbar=1&navpanes=0&view=FitH/);
  assert.match(appJs, /data-open-plan-zoom=/);
  assert.match(adminJs, /buildPlanSvg\(previewUnit, \{ allowZoomBtn: false \}\)/);
  assert.match(css, /dialog\.plan-modal\{/);
  assert.match(css, /\.plan-zoom-stage\{/);
});

test('zoom en planos: cálculo de foco, límites de escala y acotado de arrastre', () => {
  assert.deepEqual(clampPlanPan(120, -80, 1, 800, 600), { tx: 0, ty: 0 }, 'Al 100 % no se desplaza');
  assert.deepEqual(clampPlanPan(999, -999, 2, 800, 600), { tx: 400, ty: -300 }, 'Al 200 % el paneo queda dentro de ±mitad del visor');

  // Zoom centrado en un punto fuera del centro (focalX=100, focalY=-50) al pasar de 1x a 2x → tx=-100, ty=50
  const z2 = zoomPlanAroundPoint({ scale: 1, tx: 0, ty: 0, nextScale: 2, focalX: 100, focalY: -50, stageW: 800, stageH: 600 });
  assert.deepEqual(z2, { scale: 2, tx: -100, ty: 50 });

  // Respeta límite superior e inferior y restablece desplazamiento al volver a 1x
  const zMax = zoomPlanAroundPoint({ scale: 2, tx: 0, ty: 0, nextScale: 10, stageW: 800, stageH: 600 });
  assert.equal(zMax.scale, PLAN_ZOOM_MAX);
  const zMin = zoomPlanAroundPoint({ scale: 2, tx: -120, ty: 80, nextScale: 0.4, stageW: 800, stageH: 600 });
  assert.deepEqual(zMin, { scale: PLAN_ZOOM_MIN, tx: 0, ty: 0 });
});

