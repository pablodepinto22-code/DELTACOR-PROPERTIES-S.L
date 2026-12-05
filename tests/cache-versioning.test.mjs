import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_MODULES, buildStatic, versionSrcImports, versionSrcPreloads } from '../scripts/build-static.mjs';
import { readAppSource } from './app-source.mjs';

test('build: app.js, admin.js, styles.css y TODOS los módulos de src/ llevan versión por contenido', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
  buildStatic({ outDir: out });
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const app = readAppSource(out);
  const admin = fs.readFileSync(path.join(out, 'assets/js/admin.js'), 'utf8');
  assert.match(index, /src="assets\/js\/app\.js\?v=[0-9a-f]{8}"/);
  assert.match(index, /href="assets\/css\/styles\.css\?v=[0-9a-f]{8}"/);
  assert.match(app, /import\('\.\.\/admin\.js\?v=[0-9a-f]{8}'\)/);
  // Ningún import de src/ sin versión (si no, un app.js nuevo podría enlazar con un src/ antiguo en caché)
  for (const [name, text] of [['app.js', app], ['admin.js', admin]]) {
    const unversioned = text.match(/["'](?:\.\.\/){2,3}src\/[a-z0-9-]+\.js["']/gi) || [];
    assert.deepEqual(unversioned, [], `${name} importa src/ sin versión: ${unversioned.join(', ')}`);
  }
  // app.js y admin.js usan exactamente la misma URL de cada módulo → una sola instancia compartida
  const urls = t => new Set((t.match(/src\/[a-z0-9-]+\.js\?v=[0-9a-f]{8}/gi) || []));
  for (const u of urls(admin)) assert.ok(urls(app).has(u) || !/src\/(config|security|solicitations|visits|units)\.js/.test(u), `admin.js usa ${u} distinto de app.js`);
  // La versión cambia si cambia el contenido del módulo
  const src = fs.readFileSync(path.join(out, 'src/units.js'), 'utf8');
  fs.writeFileSync(path.join(out, 'src/units.js'), `${src}\n// cambio`);
  const again = versionSrcImports({ appJs: 'import { a } from "../../src/units.js";', adminJs: '', distDir: out });
  assert.doesNotMatch(again.appJs, new RegExp(urls(app).size ? [...urls(app)].find(u => u.includes('units.js')).split('?v=')[1] : 'x'));
});


test('build: las precargas modulepreload de index.html piden la misma URL versionada que importa app.js', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
  buildStatic({ outDir: out });
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const app = readAppSource(out);
  const preloads = [...index.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="\.\/src\/([^"]+)"/g)].map(m => m[1]);
  assert.ok(preloads.length >= 1, 'index.html precarga módulos de src/');
  for (const file of preloads) {
    assert.match(file, /^[a-z0-9-]+\.js\?v=[0-9a-f]{8}$/, `precarga sin versión: ${file}`);
    assert.ok(app.includes(`/src/${file}'`) || app.includes(`/src/${file}"`), `la web no importa ${file}: se descargaría dos veces`);
  }
  // Un módulo desconocido (sin versión calculada) se deja tal cual
  assert.equal(versionSrcPreloads('<link rel="modulepreload" href="./src/otro.js">', {}), '<link rel="modulepreload" href="./src/otro.js">');
});

test('build: los módulos de assets/js/app/ se piden siempre con la misma URL versionada (una sola instancia)', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
  buildStatic({ outDir: out });
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const texts = [fs.readFileSync(path.join(out, 'assets/js/app.js'), 'utf8'),
    ...APP_MODULES.map(f => fs.readFileSync(path.join(out, 'assets/js/app', f), 'utf8'))];
  assert.ok(APP_MODULES.length >= 10, 'app.js está dividido en módulos');
  const versions = new Set();
  for (const t of texts) {
    for (const m of t.matchAll(/["']\.\/(?:app\/)?([a-z0-9-]+\.js)(\?v=[0-9a-f]{8})?["']/g)) {
      if (!APP_MODULES.includes(m[1])) continue;
      assert.ok(m[2], `import sin versión de ${m[1]}`);
      versions.add(m[2]);
    }
  }
  assert.equal(versions.size, 1, 'Todos los módulos llevan la misma versión');
  const [v] = versions;
  for (const f of APP_MODULES) {
    assert.ok(index.includes(`<link rel="modulepreload" href="assets/js/app/${f}${v}">`), `index.html precarga ${f} con la misma URL`);
  }
});
