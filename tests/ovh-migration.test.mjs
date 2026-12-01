import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEGACY_PUBLIC_ORIGIN,
  normalizeSiteUrl,
  buildSitemapXml,
  buildRobotsTxt,
  extractInlineScriptHashes
} from '../src/server-security.js';
import { buildStatic, buildHtaccess } from '../scripts/build-static.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tmpDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `deltacor-${name}-`));
}

function scriptSrcOf(csp) {
  return String(csp).split(';').map(d => d.trim()).find(d => d.startsWith('script-src ')) || '';
}

function metaCsp(html) {
  return (html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i) || [])[1] || '';
}

function htaccessCsp(htaccess) {
  return (htaccess.match(/Header always set Content-Security-Policy "([^"]*)"/) || [])[1] || '';
}

test('normalizeSiteUrl acepta HTTPS, normaliza la barra final y rechaza URLs peligrosas', () => {
  assert.equal(normalizeSiteUrl(''), '');
  assert.equal(normalizeSiteUrl('  '), '');
  assert.equal(normalizeSiteUrl('https://www.deltacor.es'), 'https://www.deltacor.es/');
  assert.equal(normalizeSiteUrl('https://WWW.Deltacor.es/'), 'https://www.deltacor.es/');
  assert.equal(normalizeSiteUrl('https://deltacor.es/web'), 'https://deltacor.es/web/');
  assert.equal(normalizeSiteUrl('http://localhost:3000'), 'http://localhost:3000/');
  assert.throws(() => normalizeSiteUrl('http://www.deltacor.es'), /https/);
  assert.throws(() => normalizeSiteUrl('ftp://deltacor.es'), /https/);
  assert.throws(() => normalizeSiteUrl('javascript:alert(1)'), /https/);
  assert.throws(() => normalizeSiteUrl('https://deltacor.es/?x=1'), /"\?"/);
  assert.throws(() => normalizeSiteUrl('https://user:pass@deltacor.es'), /usuario/);
  assert.throws(() => normalizeSiteUrl('no es una url'), /inválida/);
});

test('sitemap.xml y robots.txt apuntan al dominio activo (o a GitHub Pages por defecto)', () => {
  assert.match(buildSitemapXml('https://www.deltacor.es'), /<loc>https:\/\/www\.deltacor\.es\/<\/loc>/);
  assert.match(buildSitemapXml(''), new RegExp(`<loc>${LEGACY_PUBLIC_ORIGIN.replace(/[.]/g, '\\.')}</loc>`));
  assert.match(buildRobotsTxt('https://www.deltacor.es'), /Sitemap: https:\/\/www\.deltacor\.es\/sitemap\.xml/);
  assert.match(buildRobotsTxt(''), /Allow: \//);
});

test('index.html y server.js usan la misma URL heredada que sustituye el build', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'assets/js/app.js'), 'utf8');
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.equal(html.includes(`<link rel="canonical" href="${LEGACY_PUBLIC_ORIGIN}">`), true);
  assert.match(server, /DEFAULT_PUBLIC_ORIGIN = LEGACY_PUBLIC_ORIGIN/);
  // Un dominio de GitHub Pages guardado en #admin/config no debe secuestrar QR/correos tras migrar
  assert.match(appJs, /function isStaleHostingBase\(/);
  assert.match(appJs, /isStaleHostingBase\(savedBase\)\) \? liveBase : savedBase/);
});

test('build por defecto: mantiene GitHub Pages y genera .htaccess, sitemap y robots coherentes', () => {
  const out = tmpDir('default');
  try {
    const res = buildStatic({ outDir: out });
    assert.equal(res.siteUrl, LEGACY_PUBLIC_ORIGIN);
    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.equal(html.includes(`<link rel="canonical" href="${LEGACY_PUBLIC_ORIGIN}">`), true);

    const htaccess = fs.readFileSync(path.join(out, '.htaccess'), 'utf8');
    assert.doesNotMatch(htaccess, /Dominio canónico/, 'Sin SITE_URL no se fuerza ningún dominio');
    const hashes = extractInlineScriptHashes(html);
    for (const h of hashes) assert.equal(scriptSrcOf(htaccessCsp(htaccess)).includes(h), true);
    assert.match(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/pablodepinto22-code\.github\.io\//);
    assert.equal(fs.existsSync(path.join(out, 'sitemap.xml')), true);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('build con SITE_URL: sustituye todo el dominio y recalcula los hashes CSP en meta, _headers y .htaccess', () => {
  const out = tmpDir('ovh');
  try {
    const res = buildStatic({ siteUrl: 'https://www.deltacor.es', outDir: out });
    assert.equal(res.siteUrl, 'https://www.deltacor.es/');

    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.equal(html.includes('github.io'), false, 'No debe quedar ninguna URL de GitHub Pages');
    assert.equal(fs.readFileSync(path.join(out, '404.html'), 'utf8').includes('github.io'), false, '404.html también apunta al dominio definitivo');
    assert.equal(fs.readFileSync(path.join(out, 'assets/js/app.js'), 'utf8').includes('github.io'), false, 'assets/js/app.js también apunta al dominio definitivo');
    assert.match(html, /<link rel="canonical" href="https:\/\/www\.deltacor\.es\/">/);
    assert.match(html, /<meta property="og:url" content="https:\/\/www\.deltacor\.es\/">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.deltacor\.es\/og-deltacor\.jpg/);
    assert.match(html, /"url":"https:\/\/www\.deltacor\.es\/"/);

    // Los hashes se calculan sobre el HTML final y coinciden en las tres ubicaciones
    const hashes = extractInlineScriptHashes(html);
    assert.equal(hashes.length >= 1, true);
    const metaSrc = scriptSrcOf(metaCsp(html));
    const headersSrc = scriptSrcOf((fs.readFileSync(path.join(out, '_headers'), 'utf8').match(/Content-Security-Policy:\s*(.*)$/m) || [])[1]);
    const htaccess = fs.readFileSync(path.join(out, '.htaccess'), 'utf8');
    const htSrc = scriptSrcOf(htaccessCsp(htaccess));
    for (const src of [metaSrc, headersSrc, htSrc]) {
      assert.equal(src.includes("'unsafe-inline'"), false);
      for (const h of hashes) assert.equal(src.includes(h), true, `Falta ${h}`);
    }

    // .htaccess: HTTPS, dominio canónico, bloqueo de ocultos y sin listado de directorios
    assert.match(htaccess, /RewriteCond %\{HTTPS\} !=on/);
    assert.match(htaccess, /RewriteCond %\{HTTP_HOST\} !\^www\\\.deltacor\\\.es\$ \[NC\]/);
    assert.match(htaccess, /RewriteRule \^ https:\/\/www\.deltacor\.es%\{REQUEST_URI\} \[L,R=301\]/);
    assert.match(htaccess, /RewriteRule \(\^\|\/\)\\\. - \[F\]/);
    assert.match(htaccess, /Options -Indexes/);
    assert.match(htaccess, /ErrorDocument 404 \/404\.html/);
    assert.match(htaccess, /server\\\.js\|server-security/, 'Debe bloquear archivos del servidor subidos por error');
    assert.match(htaccess, /\^\(tests\|scripts\|node_modules\|dist\)/);
    assert.match(htaccess, /AddType application\/javascript \.js/);

    assert.match(fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/www\.deltacor\.es\/<\/loc>/);
    assert.match(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/www\.deltacor\.es\/sitemap\.xml/);

    // Nunca se copian archivos privados
    for (const forbidden of ['server.js', 'src/server-security.js', 'firestore.rules', 'package.json', 'tests', 'scripts']) {
      assert.equal(fs.existsSync(path.join(out, forbidden)), false, `Filtrado: ${forbidden}`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('build con SITE_URL inválida falla sin generar una web a medias', () => {
  const out = tmpDir('bad');
  fs.rmSync(out, { recursive: true, force: true });
  assert.throws(() => buildStatic({ siteUrl: 'http://www.deltacor.es', outDir: out }), /https/);
  assert.equal(fs.existsSync(out), false);
});

test('buildHtaccess no añade redirección de dominio para localhost', () => {
  const ht = buildHtaccess({ csp: "default-src 'self'", siteUrl: 'http://localhost:8080/' });
  assert.doesNotMatch(ht, /Dominio canónico/);
});
