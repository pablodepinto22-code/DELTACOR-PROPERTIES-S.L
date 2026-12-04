import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BACKUP_FORMAT, ALL_COLLECTIONS, PUBLIC_COLLECTIONS, toBackupValue, fromFirestoreRest, restDocToEntry,
  fileRefFromString, collectFileRefs, buildBackup, validateBackup, backupFileName, backupSummary
} from '../src/backup.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('copias: la API REST de Firestore se convierte a JSON plano con fechas marcadas', () => {
  const doc = {
    name: 'projects/p/databases/(default)/documents/viviendas/INV-01',
    fields: {
      ref: { stringValue: 'INV-01' }, r: { integerValue: '1500' }, m2: { doubleValue: 61.4 }, active: { booleanValue: true },
      nada: { nullValue: null }, creada: { timestampValue: '2026-12-03T08:10:26.726Z' },
      fotos: { arrayValue: { values: [{ stringValue: '/fotos/2026/12/a.webp' }] } }, vacia: { arrayValue: {} },
      model3d: { mapValue: { fields: { key: { stringValue: 'modelos3d/2026/12/m.json' } } } }, mapaVacio: { mapValue: {} },
      promo: { referenceValue: 'projects/p/databases/(default)/documents/promociones/cadmia' },
      sitio: { geoPointValue: { latitude: 40.3, longitude: -3.8 } }
    }
  };
  assert.deepEqual(restDocToEntry(doc), {
    id: 'INV-01',
    data: {
      ref: 'INV-01', r: 1500, m2: 61.4, active: true, nada: null, creada: { __tipo: 'fecha', iso: '2026-12-03T08:10:26.726Z' },
      fotos: ['/fotos/2026/12/a.webp'], vacia: [], model3d: { key: 'modelos3d/2026/12/m.json' }, mapaVacio: {},
      promo: { __tipo: 'ref', path: 'promociones/cadmia' }, sitio: { __tipo: 'geo', lat: 40.3, lng: -3.8 }
    }
  });
  assert.equal(fromFirestoreRest({ integerValue: '9007199254740993' }), '9007199254740993', 'Enteros enormes no pierden precisión');
});

test('copias: los valores del SDK (Timestamp, Date, anidados) se guardan igual que desde la API REST', () => {
  const ts = { seconds: 1764750626, nanoseconds: 0, toDate: () => new Date('2025-12-03T08:30:26.000Z') };
  assert.deepEqual(toBackupValue({ a: ts, b: [new Date('2026-01-01T00:00:00Z'), { c: 1, d: undefined }], e: 'x' }), {
    a: { __tipo: 'fecha', iso: '2025-12-03T08:30:26.000Z' },
    b: [{ __tipo: 'fecha', iso: '2026-01-01T00:00:00.000Z' }, { c: 1, d: null }],
    e: 'x'
  });
});

test('copias: referencias a archivos de R2 en cualquier forma, sin rutas peligrosas', () => {
  assert.equal(fileRefFromString('/fotos/2026/12/a.webp'), 'fotos/2026/12/a.webp');
  assert.equal(fileRefFromString('planos/2026/12/b.pdf'), 'planos/2026/12/b.pdf');
  assert.equal(fileRefFromString('https://deltacor.es/certificados/2026/12/c.pdf?v=2'), 'certificados/2026/12/c.pdf');
  assert.equal(fileRefFromString('./modelos3d/2026/12/m.json'), '');
  assert.equal(fileRefFromString('/fotos/../secreto'), '');
  assert.equal(fileRefFromString('https://otra.web/fotos/x.webp'), '');
  assert.equal(fileRefFromString('Las fotos/planos están en la ficha'), '');
  assert.equal(fileRefFromString('data:image/webp;base64,AAAA'), '');
  assert.deepEqual(collectFileRefs({ a: ['/fotos/1.webp', { b: 'planos/2.pdf' }], c: '/fotos/1.webp' }), ['fotos/1.webp', 'planos/2.pdf']);
});

test('copias: el objeto de copia tiene recuentos, archivos y se valida', () => {
  const fecha = new Date('2026-12-04T09:05:00');
  const pub = buildBackup({
    alcance: 'publica', proyecto: 'p', fecha,
    colecciones: { promociones: [{ id: 'cadmia', data: { coverUrl: '/fotos/c.webp' } }], viviendas: [{ id: 'INV-01', data: { customPlanUrl: '/planos/p.pdf' } }], consejos: [] },
    config: [{ id: 'siteContent', data: { heroTitle: 'Hola' } }]
  });
  assert.equal(pub.formato, BACKUP_FORMAT);
  assert.deepEqual(pub.recuento, { promociones: 1, viviendas: 1, consejos: 0, config: 1 });
  assert.deepEqual(pub.archivos, ['fotos/c.webp', 'planos/p.pdf']);
  assert.deepEqual(validateBackup(pub), []);
  assert.match(backupSummary(pub), /^promociones 1 · viviendas 1 · consejos 0 · config 1$/);
  assert.ok(validateBackup({ ...pub, alcance: 'completa' }).some(e => /solicitudes/.test(e)), 'La completa exige todas las colecciones');
  assert.ok(validateBackup({ ...pub, recuento: { ...pub.recuento, viviendas: 5 } }).some(e => /no cuadra/.test(e)));
  assert.ok(validateBackup({ ...pub, config: {} }).some(e => /siteContent/.test(e)));
  assert.deepEqual(validateBackup(null), ['No es un objeto JSON']);
  assert.equal(backupFileName('completa', fecha), 'deltacor-copia-completa-2026-12-04_0905.json');
  assert.deepEqual([...PUBLIC_COLLECTIONS], ['promociones', 'viviendas', 'consejos']);
  for (const c of ['solicitudes', 'suscriptores', 'visitSlots', 'visitInvites', 'admins']) assert.ok(ALL_COLLECTIONS.includes(c), c);
});

test('copias: todas las colecciones de las reglas de Firestore están en la copia completa', () => {
  const rules = read('firestore.rules');
  const cols = [...rules.matchAll(/match \/([a-zA-Z]+)\/\{/g)].map(m => m[1]).filter(c => c !== 'databases' && c !== 'config');
  assert.ok(cols.length >= 8, cols.join(','));
  for (const c of cols) assert.ok(ALL_COLLECTIONS.includes(c), `Falta «${c}» en ALL_COLLECTIONS (src/backup.js)`);
});

test('copias: botón del panel, scripts y manuales enlazados', () => {
  const admin = read('assets/js/admin.js');
  assert.match(admin, /id="backupFullBtn"/);
  assert.match(admin, /for \(const c of ALL_COLLECTIONS\)/);
  assert.match(admin, /buildBackup\(\{ alcance: 'completa'/);
  assert.match(admin, /Contiene datos personales/);
  assert.match(read('scripts/build-static.mjs'), /'src\/backup\.js',/, 'src/backup.js se publica (lo importa admin.js)');
  const pkg = read('package.json');
  for (const f of ['src/backup.js', 'scripts/copia-seguridad.mjs', 'scripts/revision-web.mjs', 'scripts/cloudflare-api.mjs']) assert.ok(pkg.includes(`node --check ${f}`), `lint de ${f}`);
  const cfApi = read('scripts/cloudflare-api.mjs');
  assert.doesNotMatch(cfApi, /method:\s*'(POST|PUT|PATCH|DELETE)'/, 'La API de Cloudflare solo se lee');
  for (const doc of ['MANTENIMIENTO.md', 'COPIAS-DE-SEGURIDAD.md']) {
    const md = read(doc);
    assert.match(md, /```text\n/, `${doc} incluye el prompt para copiar`);
    assert.match(md, /## \d\. Instrucciones para Claude/);
    assert.match(read('README.md'), new RegExp(`\\(\\./${doc.replace('.', '\\.')}\\)`));
    assert.match(read('CLAUDE.md'), new RegExp(doc.replace('.', '\\.')));
  }
  assert.match(read('COPIAS-DE-SEGURIDAD.md'), /No subas copias al repositorio/);
  assert.match(read('.gitignore'), /deltacor-copia-/, 'Las copias no se suben por error');
});
