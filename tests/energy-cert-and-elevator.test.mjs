import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  resolveEnergyCert, normalizeEnergyCert, normalizeCertPdf, isSafeCertUrl, resolveElevator, parseElevatorChoice, generateBulkDraftUnits
} from '../src/units.js';
import {
  handleUpload, handleDelete, handleCertGet, handleUploadStatus, isPdfBytes, isValidCertKey, buildCertKey, sanitizePdfName,
  CERT_MAX_BYTES, _resetAdminCacheForTests
} from '../src/cloudflare/photo-upload.js';
import * as uploadFn from '../functions/api/upload.js';
import * as certFn from '../functions/certificados/[[path]].js';

const KEY1 = 'certificados/2026/12/11111111-2222-4333-8444-555555555555.pdf';
const KEY2 = 'certificados/2026/12/66666666-7777-4888-9999-aaaaaaaaaaaa.pdf';
const pdfRef = (key, name = 'cee.pdf') => ({ url: `/${key}`, key, name, size: 1234, source: 'r2' });

// ------------------------------------------------------------------ Ascensor
test('ascensor: el valor manual manda; sin valor se conserva el comportamiento anterior', () => {
  assert.deepEqual(resolveElevator({ asc: true }), { value: true, label: 'Sí', manual: true });
  assert.deepEqual(resolveElevator({ asc: false }), { value: false, label: 'No', manual: true });
  assert.deepEqual(resolveElevator({}), { value: true, label: 'Sí', manual: false }, 'Registro antiguo de piso: como antes');
  assert.equal(resolveElevator({ tipoInmueble: 'nave' }).value, null, 'Nave sin dato: no se afirma nada');
  assert.equal(resolveElevator({ tipoInmueble: 'nave', asc: false }).label, 'No');
  assert.equal(parseElevatorChoice('si'), true);
  assert.equal(parseElevatorChoice('no'), false);
  assert.equal(parseElevatorChoice(''), undefined, '«Sin indicar» no guarda nada');
});

// ------------------------------------------------------------------ Certificados: datos
test('certificado: normalización, sin objetos vacíos y PDF solo como referencia segura', () => {
  assert.equal(normalizeEnergyCert({}, 'promo'), null);
  assert.equal(normalizeEnergyCert({ consumo: 'Z', pdf: null }), null);
  const c = normalizeEnergyCert({ consumo: 'b', emisiones: 'c', consumoValor: '45,5', emisionesValor: 9, provisional: 1, registro: ' 2026/1 ', fecha: '2026-11-30', pdf: pdfRef(KEY1), extra: 'x' }, 'promo');
  assert.deepEqual(c, { scope: 'promo', provisional: true, consumo: 'B', emisiones: 'C', consumoValor: 45.5, emisionesValor: 9, registro: '2026/1', fecha: '2026-11-30', pdf: { ...pdfRef(KEY1), uploadedAt: '', uploadedBy: '' } });
  // Nunca contenido binario ni enlaces peligrosos
  for (const url of ['data:application/pdf;base64,JVBERi0=', 'javascript:alert(1)', 'http://inseguro.es/a.pdf', '/fotos/2026/12/x.pdf']) {
    assert.equal(normalizeCertPdf({ url, key: KEY1 }), null, url);
  }
  assert.equal(isSafeCertUrl('https://fotos.deltacor.es/certificados/2026/12/a.pdf'), true);
  assert.equal(normalizeCertPdf({ url: 'https://drive.example/x.pdf', key: KEY1, source: 'link' }).key, '', 'Un enlace externo nunca lleva clave del almacenamiento');
});

test('prioridad: individual > global de la promoción > antiguo > pendiente; el global no se toca', () => {
  const promo = { id: 'p', energyCert: { consumo: 'A', emisiones: 'B', provisional: true, pdf: pdfRef(KEY1, 'global.pdf') } };
  const inheriting = { ref: 'P-1', promoId: 'p', ceeMode: 'promo' };
  const legacy = { ref: 'P-2', promoId: 'p', cee: 'C' };              // registro antiguo, sin modo
  const own = { ref: 'P-3', promoId: 'p', ceeMode: 'own', energyCert: { consumo: 'D', pdf: pdfRef(KEY2, 'propio.pdf') } };

  const r1 = resolveEnergyCert(inheriting, promo);
  assert.equal(r1.source, 'promo');
  assert.equal(r1.cert.pdf.name, 'global.pdf');
  assert.equal(r1.label, 'Global de la promoción · Provisional');
  assert.equal(resolveEnergyCert(legacy, promo).source, 'promo', 'Los antiguos heredan el global si existe');
  const r3 = resolveEnergyCert(own, promo);
  assert.equal(r3.source, 'unit');
  assert.equal(r3.letter, 'D');
  assert.equal(r3.cert.pdf.name, 'propio.pdf');
  assert.equal(promo.energyCert.consumo, 'A', 'El individual no modifica el global');

  // Sin global
  assert.equal(resolveEnergyCert(legacy, { id: 'p' }).source, 'legacy');
  assert.equal(resolveEnergyCert(legacy, { id: 'p' }).letter, 'C');
  assert.deepEqual(
    (({ source, pending, letter }) => ({ source, pending, letter }))(resolveEnergyCert(inheriting, { id: 'p' })),
    { source: 'none', pending: true, letter: '' }
  );
  assert.equal(resolveEnergyCert({ ceeMode: 'own', energyCert: {} }, promo).source, 'promo', 'Individual vacío: se usa el global');
});

test('al actualizar el global, todas las viviendas que heredan lo reflejan sin editarlas', () => {
  const promo = { id: 'p', energyCert: { consumo: 'B', pdf: pdfRef(KEY1, 'v1.pdf') } };
  const units = [{ ref: 'A', ceeMode: 'promo' }, { ref: 'B' }, { ref: 'C', ceeMode: 'own', energyCert: { consumo: 'E' } }];
  promo.energyCert = { consumo: 'A', pdf: pdfRef(KEY2, 'v2.pdf') };
  assert.deepEqual(units.map(u => resolveEnergyCert(u, promo).cert.pdf?.name || resolveEnergyCert(u, promo).letter), ['v2.pdf', 'v2.pdf', 'E']);
});

test('borradores en lote: heredan el certificado de la promoción (ya no se inventa «CEE A»)', () => {
  const drafts = generateBulkDraftUnits({ promoId: 'p', count: 2, existingRefs: [], prefix: 'X-' });
  assert.ok(drafts.length === 2);
  drafts.forEach(d => { assert.equal(d.ceeMode, 'promo'); assert.equal('cee' in d, false); });
});

// ------------------------------------------------------------------ PDF en R2
const SITE = 'https://www.deltacor.es';
const TOKEN = 'tok_' + 'y'.repeat(60);
const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const adminUser = { localId: 'uid-admin', email: 'admin@deltacor.es', emailVerified: true, customAttributes: JSON.stringify({ admin: true }) };
const normalUser = { localId: 'uid-ana', email: 'ana@correo.es', emailVerified: true };
function mockR2() {
  const store = new Map();
  return {
    store,
    async put(key, bytes, opts) { store.set(key, { bytes, httpMetadata: opts.httpMetadata, customMetadata: opts.customMetadata }); },
    async get(key) { const o = store.get(key); return o ? { body: o.bytes, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, httpEtag: '"e"' } : null; },
    async delete(key) { store.delete(key); }
  };
}
const google = user => async url => (String(url).includes('accounts:lookup')
  ? new Response(JSON.stringify({ users: [user] }), { status: 200 })
  : new Response('{}', { status: 404 }));
const upReq = ({ bytes = PDF, name = 'certificado.pdf', type = 'application/pdf', kind = 'certificado', origin = SITE } = {}) => {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  fd.append('idToken', TOKEN);
  fd.append('kind', kind);
  return new Request(`${SITE}/api/upload`, { method: 'POST', body: fd, headers: origin ? { Origin: origin } : {} });
};
const delReq = (key, origin = SITE) => new Request(`${SITE}/api/upload`, { method: 'DELETE', body: JSON.stringify({ key, idToken: TOKEN }), headers: { Origin: origin, 'Content-Type': 'application/json' } });

test('subida de PDF: admin, clave aleatoria, tipo application/pdf y metadatos; estado anuncia soporte PDF', async () => {
  _resetAdminCacheForTests();
  const env = { PHOTOS: mockR2() };
  const status = await handleUploadStatus(env).json();
  assert.equal(status.pdf, true);
  assert.equal(status.pdfMaxBytes, CERT_MAX_BYTES);
  const res = await handleUpload(upReq({ name: '../../Certificado "CEE".pdf' }), env, { fetchImpl: google(adminUser) });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.ok(isValidCertKey(body.key), body.key);
  assert.equal(body.url, `${SITE}/${body.key}`);
  assert.equal(body.type, 'application/pdf');
  assert.equal(body.name, 'Certificado CEE.pdf', 'Nombre sin rutas ni comillas');
  const stored = env.PHOTOS.store.get(body.key);
  assert.equal(stored.httpMetadata.contentType, 'application/pdf');
  assert.equal(stored.customMetadata.uploadedBy, 'admin@deltacor.es');
  assert.equal(typeof uploadFn.onRequestDelete, 'function');
});

test('subida de PDF rechazada: no admin, no es PDF, extensión o tipo falsos, demasiado grande, otra web', async () => {
  const env = { PHOTOS: mockR2() };
  _resetAdminCacheForTests();
  assert.equal((await handleUpload(upReq(), env, { fetchImpl: google(normalUser) })).status, 401, 'Usuario sin permisos');
  _resetAdminCacheForTests();
  const g = google(adminUser);
  assert.equal((await handleUpload(upReq({ bytes: new TextEncoder().encode('<html><script>') }), env, { fetchImpl: g })).status, 415, 'Contenido que no es PDF');
  assert.equal((await handleUpload(upReq({ name: 'virus.exe' }), env, { fetchImpl: g })).status, 415, 'Extensión no PDF');
  assert.equal((await handleUpload(upReq({ type: 'text/html' }), env, { fetchImpl: g })).status, 415, 'Tipo MIME no PDF');
  const big = new Uint8Array(CERT_MAX_BYTES + 1); big.set(PDF);
  assert.equal((await handleUpload(upReq({ bytes: big }), env, { fetchImpl: g })).status, 413, 'Más de 15 MB');
  assert.equal((await handleUpload(upReq({ origin: 'https://malo.example' }), env, { fetchImpl: g })).status, 403);
  assert.equal(env.PHOTOS.store.size, 0, 'Nada guardado');
  assert.equal(isPdfBytes(new TextEncoder().encode('xx%PDF-1.4 resto del archivo')), true, 'Cabecera dentro de los primeros 1024 bytes');
  assert.equal(sanitizePdfName('foto.png'), 'certificado-energetico.pdf');
});

test('borrado de PDF: solo admin, solo claves de certificados y mismo origen', async () => {
  const env = { PHOTOS: mockR2() };
  env.PHOTOS.store.set(KEY1, { bytes: PDF, httpMetadata: { contentType: 'application/pdf' } });
  env.PHOTOS.store.set('fotos/2026/12/11111111-2222-4333-8444-555555555555.jpg', { bytes: PDF, httpMetadata: { contentType: 'image/jpeg' } });
  _resetAdminCacheForTests();
  assert.equal((await handleDelete(delReq(KEY1), env, { fetchImpl: google(normalUser) })).status, 401);
  assert.ok(env.PHOTOS.store.has(KEY1), 'Un usuario normal no borra nada');
  _resetAdminCacheForTests();
  const g = google(adminUser);
  assert.equal((await handleDelete(delReq('fotos/2026/12/11111111-2222-4333-8444-555555555555.jpg'), env, { fetchImpl: g })).status, 400, 'No borra fotos ni otras claves');
  assert.equal((await handleDelete(delReq(KEY1, 'https://malo.example'), env, { fetchImpl: g })).status, 403);
  const ok = await handleDelete(delReq(KEY1), env, { fetchImpl: g });
  assert.equal(ok.status, 200);
  assert.equal(env.PHOTOS.store.has(KEY1), false);
  assert.equal(env.PHOTOS.store.size, 1, 'La foto sigue intacta');
});

test('descarga del PDF: tipo fijo, nombre del archivo, nosniff; claves no válidas → 404', async () => {
  const env = { PHOTOS: mockR2() };
  const key = buildCertKey(new Date('2026-12-01T00:00:00Z'));
  env.PHOTOS.store.set(key, { bytes: PDF, httpMetadata: { contentType: 'application/pdf' }, customMetadata: { originalName: 'CEE Cadmia.pdf' } });
  const res = await handleCertGet(new Request(`${SITE}/${key}`), env, key);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'application/pdf');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(res.headers.get('Content-Disposition'), /inline; filename="CEE Cadmia\.pdf"/);
  assert.equal((await handleCertGet(new Request(`${SITE}/x`), env, 'certificados/../fotos/x.pdf')).status, 404);
  // Function de Cloudflare Pages: /certificados/AAAA/MM/<uuid>.pdf
  const parts = key.replace('certificados/', '').split('/');
  const viaFn = await certFn.onRequestGet({ request: new Request(`${SITE}/${key}`), env, params: { path: parts } });
  assert.equal(viaFn.status, 200);
});

test('vivienda independiente: sin portal pero con ubicación, grupo de visitas propio y sin certificado global', async () => {
  const u = await import('../src/units.js');
  const x = { ref: 'SUE-01', promoId: u.SIN_PROMO_ID, ubicacion: 'Calle Mayor 3, Alcorcón', nombre: 'Piso centro', r: 900, m2: 70, h: 2, b: 1, pl: 2, desc: 'Piso luminoso reformado.' };
  assert.equal(u.isStandaloneUnit(x), true);
  assert.deepEqual(u.getUnitMissingDetails(x), [], 'No exige portal');
  assert.deepEqual(u.getUnitMissingDetails({ ...x, ubicacion: '' }), ['Ubicación / dirección']);
  assert.equal(u.visitGroupIdFor(x), 'suelta-sue-01');
  assert.equal(u.visitGroupIdFor({ ref: 'A-1', promoId: 'cadmia' }), 'cadmia', 'Las de promoción siguen como siempre');
  assert.equal(u.unitOriginLabel(x), 'Vivienda independiente · Calle Mayor 3, Alcorcón');
  assert.equal(u.resolveEnergyCert(x, u.STANDALONE_PROMO).pending, true, 'Sin global que heredar: pendiente');
  assert.equal(u.resolveEnergyCert({ ...x, ceeMode: 'own', energyCert: { consumo: 'C' } }, u.STANDALONE_PROMO).letter, 'C');
});
