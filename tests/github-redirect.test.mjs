import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildRedirect, mapLegacyUrl, redirectPageHtml, normalizeTarget } from '../scripts/build-redirect.mjs';

const OLD = 'https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/';

// Ejecuta el <script> real de la página con un location simulado y devuelve a dónde redirige
function runPageScript(html, legacyUrl) {
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const u = new URL(legacyUrl);
  let dest = null;
  const location = { pathname: u.pathname, search: u.search, hash: u.hash, replace: to => { dest = to; } };
  vm.runInNewContext(code, { location });
  return dest;
}

const CASES = [
  [OLD, 'https://deltacor.es/'],
  [`${OLD}index.html`, 'https://deltacor.es/'],
  [`${OLD}#ficha/INV-09`, 'https://deltacor.es/#ficha/INV-09'],
  [`${OLD}?utm_source=qr#viviendas`, 'https://deltacor.es/?utm_source=qr#viviendas'],
  [`${OLD}promociones/cadmia/`, 'https://deltacor.es/promociones/cadmia/'],
  [`${OLD}viviendas/inv-09/`, 'https://deltacor.es/viviendas/inv-09/'],
  ['https://pablodepinto22-code.github.io/deltacor-properties-s.l/#contacto', 'https://deltacor.es/#contacto']
];

test('github.io → deltacor.es conserva ruta, parámetros y # (función y script del navegador)', () => {
  const html = redirectPageHtml('https://deltacor.es');
  for (const [from, to] of CASES) {
    assert.equal(mapLegacyUrl(from, 'https://deltacor.es'), to, from);
    assert.equal(runPageScript(html, from), to, `script: ${from}`);
  }
});

test('la página tiene meta refresh y canonical al dominio (sin JavaScript también redirige)', () => {
  const html = redirectPageHtml('https://deltacor.es/');
  assert.match(html, /<meta http-equiv="refresh" content="0; url=https:\/\/deltacor\.es\/">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/deltacor\.es\/">/);
  assert.doesNotMatch(html, /github\.io/);
});

test('build: index.html y 404.html redirigen, robots apunta al sitemap del dominio', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'redir-'));
  buildRedirect({ target: 'https://deltacor.es', outDir: out });
  const idx = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.equal(fs.readFileSync(path.join(out, '404.html'), 'utf8'), idx);
  assert.ok(fs.existsSync(path.join(out, '.nojekyll')));
  assert.match(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/deltacor\.es\/sitemap\.xml/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['.nojekyll', '404.html', 'index.html', 'robots.txt'], 'Ninguna copia de la web en github.io');
});

test('el destino debe ser https', () => {
  assert.throws(() => normalizeTarget('http://deltacor.es'));
  assert.equal(normalizeTarget('https://deltacor.es/algo'), 'https://deltacor.es/');
});

test('pages.dev: la producción redirige a deltacor.es; vistas previas y el dominio no; nada de pages.dev en Google', () => {
  const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const inline = html.match(/<script>(try\{if\(\/\^#\(\?!inicio\$\)[\s\S]*?)<\/script>/)[1];
  const run = (href, canonical) => {
    const u = new URL(href);
    let dest = null;
    const location = { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, replace: to => { dest = to; } };
    const document = {
      documentElement: { classList: { add() {} }, setAttribute() {} },
      getElementById: () => null,
      querySelector: sel => (sel === 'link[rel="canonical"]' && canonical ? { href: canonical } : null)
    };
    vm.runInNewContext(inline, { location, document, localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }), URL });
    return dest;
  };
  assert.equal(run('https://deltacor-properties-sl.pages.dev/promociones/cadmia/?a=1#ficha/INV-09', 'https://deltacor.es/'), 'https://deltacor.es/promociones/cadmia/?a=1#ficha/INV-09');
  assert.equal(run('https://deltacor-properties-sl.pages.dev/', 'https://deltacor.es/'), 'https://deltacor.es/');
  assert.equal(run('https://ccr-04bceff7-9cnbv9.deltacor-properties-sl.pages.dev/', 'https://deltacor.es/'), null, 'Las vistas previas de los PR siguen funcionando');
  assert.equal(run('https://deltacor.es/#viviendas', 'https://deltacor.es/'), null);
  assert.equal(run('https://www.deltacor.es/', 'https://deltacor.es/'), null);
  assert.equal(run('https://deltacor-properties-sl.pages.dev/', 'https://deltacor-properties-sl.pages.dev/'), null, 'Sin bucles si el canónico fuera pages.dev');
  assert.equal(run('https://deltacor-properties-sl.pages.dev/', ''), null);
  // Ninguna dirección *.pages.dev se indexa (cabecera de Cloudflare Pages por dominio)
  const headers = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  assert.match(headers, /^https:\/\/:project\.pages\.dev\/\*\n  X-Robots-Tag: noindex$/m);
  assert.match(headers, /^https:\/\/:version\.:project\.pages\.dev\/\*\n  X-Robots-Tag: noindex$/m);
});
