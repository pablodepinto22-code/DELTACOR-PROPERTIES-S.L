import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODEL3D_MAX_BYTES,
  validateModel3d,
  parseModel3dText,
  summarizeModel3d,
  modelBounds,
  buildWallPieces,
  normalizeModel3dRef,
  model3dHref,
  polygonArea,
  pointInPolygon
} from '../src/model3d.js';
import {
  PHOTO_UPLOAD_VERSION,
  handleUploadStatus,
  handleUpload,
  handleDelete,
  handleModel3dGet,
  isValidModel3dKey,
  _resetAdminCacheForTests
} from '../src/cloudflare/photo-upload.js';
import * as modelFn from '../functions/modelos3d/[[path]].js';
import { PUBLIC_FILES, buildStatic } from '../scripts/build-static.mjs';
import { PUBLIC_JS_ASSETS, PUBLIC_SRC_MODULES, PUBLIC_VENDOR_ASSETS, PUBLIC_MODEL_ASSETS } from '../src/server-security.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_PATH = path.join(ROOT, 'assets/modelos/demo-piso-2-dormitorios.json');
const DEMO_TEXT = fs.readFileSync(DEMO_PATH, 'utf8');
const SITE = 'https://www.deltacor.es';
const TOKEN = 'tok_' + 'm'.repeat(60);
const adminUser = { localId: 'uid-admin', email: 'admin@deltacor.es', emailVerified: true, customAttributes: JSON.stringify({ admin: true }) };
const normalUser = { localId: 'uid-user', email: 'usuario@correo.es', emailVerified: true };
const google = user => async url => (String(url).includes('accounts:lookup')
  ? new Response(JSON.stringify({ users: [user] }), { status: 200 })
  : new Response('{}', { status: 404 }));

function mockR2() {
  const store = new Map();
  return {
    store,
    async put(key, body, opts) { store.set(key, { body, httpMetadata: opts.httpMetadata, customMetadata: opts.customMetadata }); },
    async get(key) { const o = store.get(key); return o ? { body: o.body, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, httpEtag: '"m1"' } : null; },
    async delete(key) { store.delete(key); }
  };
}
const upReq = ({ text = DEMO_TEXT, name = 'tipologia-a.json', kind = 'modelo3d', origin = SITE } = {}) => {
  const fd = new FormData();
  fd.append('file', new Blob([text], { type: 'application/json' }), name);
  fd.append('idToken', TOKEN);
  fd.append('kind', kind);
  return new Request(`${SITE}/api/upload`, { method: 'POST', body: fd, headers: origin ? { Origin: origin } : {} });
};

const SQUARE = {
  version: 1,
  nombre: 'Estudio de prueba',
  muros: [
    { a: [0, 0], b: [4, 0], tipo: 'exterior' },
    { a: [4, 0], b: [4, 3], tipo: 'exterior' },
    { a: [4, 3], b: [0, 3], tipo: 'exterior' },
    { a: [0, 3], b: [0, 0], tipo: 'exterior' }
  ],
  huecos: [{ tipo: 'puerta', a: [1, 3], b: [1.9, 3] }, { tipo: 'ventana', a: [1.5, 0], b: [2.7, 0] }],
  estancias: [{ nombre: 'Estudio', tipo: 'salon', poligono: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
  muebles: [{ tipo: 'cama', x: 1, y: 1.2 }]
};

test('modelo 3D: el ejemplo incluido es válido y todas sus puertas y ventanas caen sobre un muro', () => {
  const r = parseModel3dText(DEMO_TEXT);
  assert.equal(r.ok, true, r.errors.join('\n'));
  const m = r.model;
  assert.ok(m.estancias.length >= 8);
  assert.ok(m.muebles.length >= 20);
  const { pieces, openings, unplaced } = buildWallPieces(m);
  assert.equal(unplaced, 0, 'Huecos que no caen sobre ningún muro');
  assert.equal(openings.length, m.huecos.length);
  assert.ok(pieces.length > m.muros.length, 'Los muros se trocean alrededor de los huecos');
  // Cada mueble está dentro de alguna estancia (si no, flotaría fuera de la vivienda)
  for (const f of m.muebles) {
    assert.ok(m.estancias.some(room => pointInPolygon([f.x, f.y], room.poligono)), `${f.tipo} en (${f.x}, ${f.y}) fuera de las estancias`);
  }
  const b = modelBounds(m);
  assert.ok(b.size > 5 && b.size < 30);
  assert.match(summarizeModel3d(m), /estancias · .* m² útiles · \d+ huecos · \d+ muebles/);
});

test('modelo 3D: validación con valores por defecto, límites y mensajes en español', () => {
  const ok = validateModel3d(SQUARE);
  assert.equal(ok.ok, true, ok.errors.join('\n'));
  assert.equal(ok.model.alturaTecho, 2.6);
  assert.equal(ok.model.muros[0].grosor, 0.3);
  assert.equal(ok.model.estancias[0].m2, 12);
  assert.deepEqual(ok.model.estancias[0].centro, [2, 1.5]);
  assert.equal(polygonArea([[0, 0], [4, 0], [4, 3], [0, 3]]), 12);

  const ventana = buildWallPieces(ok.model).pieces.filter(p => p.muro === 0);
  assert.ok(ventana.some(p => p.y0 > 0.5), 'Sobre y bajo la ventana quedan trozos de muro (dintel y antepecho)');

  const bad = validateModel3d({ ...SQUARE, nombre: '', muros: [{ a: [0, 0], b: [0, 0] }], huecos: [{ tipo: 'ojo', a: [0, 0], b: [1, 0] }] });
  assert.equal(bad.ok, false);
  assert.equal(bad.model, null);
  assert.ok(bad.errors.some(e => e.includes('nombre')));
  assert.ok(bad.errors.some(e => e.includes('menos de 2 cm')));
  assert.ok(bad.errors.some(e => e.includes('huecos[0]')));

  assert.equal(validateModel3d([]).ok, false);
  assert.equal(validateModel3d({ ...SQUARE, version: 2 }).ok, false);
  assert.equal(parseModel3dText('{ no es json').ok, false);
  assert.equal(parseModel3dText('x'.repeat(MODEL3D_MAX_BYTES + 1)).ok, false);
  const tooMany = validateModel3d({ ...SQUARE, muebles: Array.from({ length: 401 }, () => ({ tipo: 'silla', x: 1, y: 1 })) });
  assert.equal(tooMany.ok, false);
  // Campos desconocidos no pasan al modelo normalizado (nunca se guarda el texto original)
  const extra = validateModel3d({ ...SQUARE, script: '<img onerror=alert(1)>', muebles: [{ tipo: 'misil', x: 1, y: 1, onclick: 'x' }] });
  assert.equal(extra.ok, true);
  assert.equal('script' in extra.model, false);
  assert.deepEqual(Object.keys(extra.model.muebles[0]).sort(), ['alto', 'ancho', 'fondo', 'rot', 'tipo', 'x', 'y']);
  assert.equal(extra.model.muebles[0].tipo, 'caja');
});

test('modelo 3D: la referencia guardada en la vivienda solo acepta rutas propias', () => {
  const key = 'modelos3d/2026/12/11111111-2222-4333-8444-555555555555.json';
  assert.deepEqual(normalizeModel3dRef({ key, name: 'VT01', summary: '5 estancias', size: 3000 }), { key, name: 'VT01', summary: '5 estancias', size: 3000, uploadedAt: '', source: 'r2' });
  assert.equal(model3dHref({ key }), `./${key}`);
  assert.equal(normalizeModel3dRef({ key: 'assets/modelos/demo-piso-2-dormitorios.json' }).source, 'demo');
  for (const k of ['https://evil.es/m.json', '../modelos3d/2026/12/x.json', 'modelos3d/2026/12/abc.json', 'assets/modelos/../../x.json', 'javascript:alert(1)', '']) {
    assert.equal(normalizeModel3dRef({ key: k }), null, k);
    assert.equal(model3dHref({ key: k }), '', k);
  }
  assert.equal(normalizeModel3dRef(null), null);
});

test('modelos 3D en R2: subida validada, solo administradores, servicio /modelos3d/ y borrado por un administrador', async () => {
  _resetAdminCacheForTests();
  const env = { PHOTOS: mockR2() };
  assert.equal(PHOTO_UPLOAD_VERSION, 4);
  const status = await handleUploadStatus(env).json();
  assert.equal(status.model3d, true);
  assert.equal(status.model3dMaxBytes, MODEL3D_MAX_BYTES);

  const up = await handleUpload(upReq(), env, { fetchImpl: google(adminUser) });
  const body = await up.json();
  assert.equal(up.status, 200, JSON.stringify(body));
  assert.ok(isValidModel3dKey(body.key), body.key);
  assert.equal(body.type, 'application/json');
  assert.equal(body.name, JSON.parse(DEMO_TEXT).nombre);
  assert.match(body.summary, /estancias/);
  const stored = env.PHOTOS.store.get(body.key);
  assert.equal(stored.httpMetadata.contentType, 'application/json');
  assert.equal(stored.customMetadata.kind, 'modelo3d');
  assert.equal(parseModel3dText(stored.body).ok, true, 'Se guarda la versión normalizada');

  // JSON inválido, extensión equivocada, demasiado grande, sin admin, otro origen
  const invalid = await handleUpload(upReq({ text: JSON.stringify({ nombre: 'x' }) }), env, { fetchImpl: google(adminUser) });
  assert.equal(invalid.status, 422);
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.error, 'invalid_model');
  assert.ok(invalidBody.details.length > 0);
  assert.equal((await handleUpload(upReq({ name: 'modelo.txt' }), env, { fetchImpl: google(adminUser) })).status, 415);
  assert.equal((await handleUpload(upReq({ text: ' '.repeat(MODEL3D_MAX_BYTES + 10) }), env, { fetchImpl: google(adminUser) })).status, 413);
  _resetAdminCacheForTests();
  assert.equal((await handleUpload(upReq(), env, { fetchImpl: google(normalUser) })).status, 401);
  assert.equal((await handleUpload(upReq({ origin: 'https://evil.example' }), env, { fetchImpl: google(adminUser) })).status, 403);
  assert.equal(env.PHOTOS.store.size, 1);

  // Servir el modelo
  const get = await handleModel3dGet(new Request(`${SITE}/${body.key}`), env, body.key);
  assert.equal(get.status, 200);
  assert.equal(get.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.match(get.headers.get('Cache-Control'), /immutable/);
  assert.equal(get.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal((await handleModel3dGet(new Request(`${SITE}/x`), env, 'modelos3d/../fotos/x.jpg')).status, 404);
  const notModified = await handleModel3dGet(new Request(`${SITE}/${body.key}`, { headers: { 'If-None-Match': '"m1"' } }), env, body.key);
  assert.equal(notModified.status, 304);
  // Un objeto que no es JSON nunca se sirve por /modelos3d/
  const fakeKey = 'modelos3d/2026/12/11111111-2222-4333-8444-555555555555.json';
  env.PHOTOS.store.set(fakeKey, { body: '<html>', httpMetadata: { contentType: 'text/html' } });
  assert.equal((await handleModel3dGet(new Request(`${SITE}/${fakeKey}`), env, fakeKey)).status, 404);

  const [, , yyyy, mm, file] = ['', 'modelos3d', ...body.key.split('/').slice(1)];
  const fnRes = await modelFn.onRequestGet({ request: new Request(`${SITE}/${body.key}`), env, params: { path: [yyyy, mm, file] } });
  assert.equal(fnRes.status, 200);

  // Borrado (Recorridos 3D → Eliminar): solo un administrador y solo claves de modelos válidas
  const delReq = (key, origin = SITE) => new Request(`${SITE}/api/upload`, {
    method: 'DELETE', body: JSON.stringify({ key, idToken: TOKEN }), headers: { Origin: origin, 'Content-Type': 'application/json' }
  });
  _resetAdminCacheForTests();
  assert.equal((await handleDelete(delReq(body.key), env, { fetchImpl: google(normalUser) })).status, 401);
  assert.equal((await handleDelete(delReq(body.key, 'https://evil.example'), env, { fetchImpl: google(adminUser) })).status, 403);
  assert.equal((await handleDelete(delReq('assets/modelos/demo-piso-2-dormitorios.json'), env, { fetchImpl: google(adminUser) })).status, 400, 'El ejemplo no se borra');
  assert.equal((await handleDelete(delReq('modelos3d/../fotos/x.json'), env, { fetchImpl: google(adminUser) })).status, 400);
  assert.ok(env.PHOTOS.store.has(body.key));
  const del = await handleDelete(delReq(body.key), env, { fetchImpl: google(adminUser) });
  assert.equal(del.status, 200);
  assert.equal(env.PHOTOS.store.has(body.key), false);
  assert.equal((await handleModel3dGet(new Request(`${SITE}/${body.key}`), env, body.key)).status, 404);
});

test('Recorridos 3D: eliminar un modelo avisa si está en uso y lo quita antes de sus viviendas', () => {
  const admin = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  const mgr = admin.slice(admin.indexOf('function openModel3dManager('), admin.indexOf('async function deleteCertPdfObject'));
  assert.match(mgr, /\$\{m\.source === 'r2' \? `<button type="button" class="btn g sm m3d-del" data-m3d-del=/, 'El ejemplo no tiene botón Eliminar');
  assert.match(mgr, /const marked = ref\.key === st\.selected \? \[\.\.\.st\.checked\] : inUse\.map\(u => u\.ref\)/, 'Las casillas marcadas cuentan como «en uso»');
  assert.match(mgr, /está en uso en/);
  assert.match(mgr, /¿Eliminarlo de todas formas\?/);
  assert.match(mgr, /if \(!window\.confirm\(msg\)\) return;/);
  const removeIdx = mgr.indexOf('await writeModel3dToUnits(inUse, null)');
  const fileIdx = mgr.indexOf('await deleteCertPdfObject(ref.key)');
  assert.ok(removeIdx > 0 && fileIdx > removeIdx, 'Primero se quita de las viviendas y después se borra el archivo');
  // Viviendas eliminadas (deleted) nunca se reescriben: se resucitarían
  assert.match(admin, /const unitsWith = key => S\.V\.filter\(u => !u\.deleted && isValidDocKey\(u\.ref\)/);
});

test('visor 3D: publicado en dist con three.js local, versionado y conectado en ficha y panel', () => {
  for (const f of ['assets/js/viewer3d.js', 'src/model3d.js', 'assets/vendor/three-0.170.0.module.min.js', 'assets/vendor/three-LICENSE.txt', 'assets/modelos/demo-piso-2-dormitorios.json']) {
    assert.ok(PUBLIC_FILES.includes(f), f);
  }
  assert.ok(PUBLIC_JS_ASSETS.has('viewer3d.js'));
  assert.ok(PUBLIC_SRC_MODULES.has('model3d.js'));
  assert.ok(PUBLIC_VENDOR_ASSETS.has('three-0.170.0.module.min.js'));
  assert.ok(PUBLIC_MODEL_ASSETS.has('demo-piso-2-dormitorios.json'));

  const viewer = fs.readFileSync(path.join(ROOT, 'assets/js/viewer3d.js'), 'utf8');
  assert.match(viewer, /from '\.\.\/vendor\/three-0\.170\.0\.module\.min\.js'/, 'three.js se sirve desde la propia web (sin CDN)');
  assert.doesNotMatch(viewer, /https?:\/\/(cdn|unpkg|esm)/);
  assert.ok((viewer.match(/esc\(r\.nombre\)/g) || []).length >= 2, 'Los nombres de estancias pasan por esc()');
  assert.match(viewer, /<b>\$\{esc\(title\)\}<\/b>/);
  assert.match(viewer, /<small>\$\{esc\(subtitle\)\}<\/small>/);
  const app = fs.readFileSync(path.join(ROOT, 'assets/js/app.js'), 'utf8');
  assert.match(app, /normalizeModel3dRef\(v\.model3d\)/);
  assert.match(app, /import\('\.\/viewer3d\.js'\)/);
  const admin = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  assert.match(admin, /id="inv3dBtn"/);
  assert.match(admin, /fd\.append\('kind', 'modelo3d'\)/);
  assert.match(viewer, /\(container \|\| document\.body\)\.appendChild\(wrap\)/, 'El visor se puede abrir dentro de un <dialog> modal');
});

test('recorrido 3D: botón destacado en la ficha, distintivo en tarjetas y apartado en el editor de vivienda', () => {
  const app = fs.readFileSync(path.join(ROOT, 'assets/js/app.js'), 'utf8');
  assert.match(app, /class="v3d-cta" data-v3d-open/, 'Botón «Ver en 3D» sobre la foto principal');
  assert.match(app, /const has3d = Boolean\(normalizeModel3dRef\(v\.model3d\)\)/);
  assert.match(app, /\$\{has3d \? `<a class="card-3d"/, 'Distintivo 3D solo si la vivienda tiene modelo');
  // El botón va fuera de #galMain: setSlide reemplaza su contenido al cambiar de foto
  const stage = app.slice(app.indexOf('<div class="gallery-media">'), app.indexOf('id="galMain"'));
  assert.match(stage, /v3d-cta/);
  const admin = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  const editor = admin.slice(admin.indexOf('function openUnitEditorModal('), admin.indexOf('let standaloneSheetEnsured'));
  assert.ok(editor.indexOf('id="ue3dBox"') > editor.indexOf('id="uePlanBox"'), 'El apartado Modelo 3D va después del plano');
  assert.match(editor, /Modelo 3D<\/b>/);
  assert.match(editor, /Subir \.json<input type="file" id="ue3dFile" accept="\.json,application\/json" hidden>/);
  assert.match(editor, /uploadModel3dFile\(file\)/);
  assert.match(editor, /if \(finalModel3d\) updatedUnit\.model3d = finalModel3d; else delete updatedUnit\.model3d;/);
  assert.match(editor, /UNIT_OPTIONAL_KEYS = \[[^\]]*'model3d'\]/, 'Quitar el modelo también lo borra en memoria');
  assert.match(editor, /previewModel3d\(model3d, \{ container: dlg \}\)/, 'La previsualización no cierra el editor');
  assert.match(editor, /if \(model3dBusy\) \{ showErr/);
  // Solo se aplica a la tipología después de guardar la vivienda (en los dos caminos de guardado)
  assert.equal((editor.match(/applyModel3dToSiblings\(\);/g) || []).length, 2);
  // Nombres de modelos y referencias escapados
  assert.match(editor, /<b>\$\{esc\(model3d\.name\)\}<\/b>/);
  assert.match(editor, /\$\{esc\(labels\.get\(m\.key\)\)\}\$\{m\.source === 'demo'/);

  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deltacor-3d-'));
  try {
    buildStatic({ siteUrl: SITE, outDir: out });
    const appJs = fs.readFileSync(path.join(out, 'assets/js/app.js'), 'utf8');
    const adminJs = fs.readFileSync(path.join(out, 'assets/js/admin.js'), 'utf8');
    const viewerJs = fs.readFileSync(path.join(out, 'assets/js/viewer3d.js'), 'utf8');
    const v = appJs.match(/import\('\.\/viewer3d\.js\?v=([0-9a-f]{8})'\)/);
    assert.ok(v, 'app.js importa el visor con ?v=hash');
    assert.ok(adminJs.includes(`import('./viewer3d.js?v=${v[1]}')`), 'admin.js usa la misma URL versionada');
    const modelV = appJs.match(/\.\.\/\.\.\/src\/model3d\.js\?v=([0-9a-f]{8})/);
    assert.ok(modelV);
    assert.ok(viewerJs.includes(`../../src/model3d.js?v=${modelV[1]}`), 'El visor comparte la misma instancia de model3d.js');
    assert.ok(fs.existsSync(path.join(out, 'assets/vendor/three-0.170.0.module.min.js')));
    const headers = fs.readFileSync(path.join(out, '_headers'), 'utf8');
    assert.match(headers, /\/assets\/vendor\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
