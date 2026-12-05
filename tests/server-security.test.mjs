import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAppSource } from './app-source.mjs';
import {
  PUBLIC_SRC_MODULES,
  extractInlineScriptHashes,
  buildCspHeader,
  sanitizeRequestPath,
  getValidOrigin,
  resolveCorsOrigin,
  createRateLimiter
} from '../src/server-security.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('extractInlineScriptHashes + buildCspHeader eliminate unsafe-inline from script-src on index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const hashes = extractInlineScriptHashes(html);
  assert.equal(hashes.length, 1, 'Expected exactly 1 executable inline script (anti-FOUC theme boot; app.js is external)');
  assert.match(html, /<script type="module" src="assets\/js\/app\.js"><\/script>/);
  for (const h of hashes) {
    assert.match(h, /^'sha256-[A-Za-z0-9+/=]{43,44}'$/);
  }

  const csp = buildCspHeader({ isHttps: true, scriptHashes: hashes });
  const scriptSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('script-src '));
  assert.ok(scriptSrc, 'Missing script-src directive');
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false, 'script-src MUST NOT contain unsafe-inline');
  assert.equal(scriptSrc.includes("'self'"), true);
  assert.equal(scriptSrc.includes(hashes[0]), true);
  assert.equal(csp.includes('upgrade-insecure-requests'), true);

  // Also ensure zero inline HTML event handlers exist in index.html
  assert.equal(/\bon(click|load|error|change|submit|input|keydown|keyup|mouseover|focus|blur)\s*=\s*"/i.test(html), false);
});

test('dist/ static build enforces allowlist and compiles matching SHA-256 CSP into dist/_headers', () => {
  const distDir = path.join(ROOT, 'dist');
  assert.equal(fs.existsSync(path.join(distDir, 'index.html')), true, 'Run npm run build before testing');
  assert.equal(fs.existsSync(path.join(distDir, 'assets/css/styles.css')), true, 'dist/ must include extracted styles.css');
  assert.equal(fs.existsSync(path.join(distDir, 'assets/js/app.js')), true, 'dist/ must include extracted app.js');
  assert.equal(fs.existsSync(path.join(distDir, 'assets/js/admin.js')), true, 'dist/ must include lazy admin.js');

  // Private/backend files must NEVER be copied to dist/
  for (const forbidden of [
    'server.js',
    'src/server-security.js',
    'firestore.rules',
    'package.json',
    '.env',
    '.env.example',
    'tests'
  ]) {
    assert.equal(fs.existsSync(path.join(distDir, forbidden)), false, `Forbidden file leaked into dist/: ${forbidden}`);
  }

  // PUBLIC_SRC_MODULES allowlist must never expose server-security.js
  assert.equal(PUBLIC_SRC_MODULES.has('server-security.js'), false);
  assert.equal(PUBLIC_SRC_MODULES.has('config.js'), true);
  assert.equal(PUBLIC_SRC_MODULES.has('apps-script-template.js'), true);

  // dist/_headers matches dist/index.html inline script hashes with ZERO script-src unsafe-inline
  const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const distHashes = extractInlineScriptHashes(distHtml);
  const distHeaders = fs.readFileSync(path.join(distDir, '_headers'), 'utf8');
  const cspLine = distHeaders.split('\n').find(l => l.includes('Content-Security-Policy:')) || '';
  const scriptSrc = cspLine.split(';').map(d => d.trim()).find(d => d.startsWith('script-src ')) || '';
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false, 'dist/_headers script-src MUST NOT contain unsafe-inline');
  for (const h of distHashes) {
    assert.equal(scriptSrc.includes(h), true, `Missing hash ${h} in dist/_headers`);
  }

  // El <meta> CSP de dist/index.html también debe ir sin 'unsafe-inline' en script-src
  const metaContent = (distHtml.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i) || [])[1] || '';
  const metaScriptSrc = metaContent.split(';').map(d => d.trim()).find(d => d.startsWith('script-src ')) || '';
  assert.notEqual(metaScriptSrc, '', 'dist/index.html must keep its CSP meta tag');
  assert.equal(metaScriptSrc.includes("'unsafe-inline'"), false, 'dist/index.html meta script-src MUST NOT contain unsafe-inline');
  for (const h of distHashes) {
    assert.equal(metaScriptSrc.includes(h), true, `Missing hash ${h} in dist/index.html meta CSP`);
  }

  // Estrategia de caché: index.html no-cache + versionado por hash (?v=xxxxxxxx) en styles.css, app.js y admin.js
  assert.match(distHtml, /href="assets\/css\/styles\.css\?v=[a-f0-9]{8}"/, 'dist/index.html debe versionar styles.css');
  assert.match(distHtml, /src="assets\/js\/app\.js\?v=[a-f0-9]{8}"/, 'dist/index.html debe versionar app.js');
  const distAppJs = readAppSource(distDir);
  assert.match(distAppJs, /import\('\.\.\/admin\.js\?v=[a-f0-9]{8}'\)/, 'dist/assets/js/app/panel.js debe versionar el import dinámico de admin.js');
  assert.match(distHeaders, /\/index\.html\s+Cache-Control: no-cache/);
  assert.match(distHeaders, /\/assets\/css\/\*\s+Content-Type: text\/css; charset=utf-8\s+Cache-Control: public, max-age=31536000, immutable/);
  assert.match(distHeaders, /\/assets\/js\/\*\s+Content-Type: application\/javascript; charset=utf-8\s+Cache-Control: public, max-age=31536000, immutable/);
  assert.match(distHeaders, /\/assets\/demo\/\*\s+Cache-Control: public, max-age=604800/);
  const distHtaccess = fs.readFileSync(path.join(distDir, '.htaccess'), 'utf8');
  assert.match(distHtaccess, /<FilesMatch "\^index\\\.html\$">\s+Header set Cache-Control "no-cache"/);
  assert.match(distHtaccess, /<FilesMatch "\^\(styles\\\.css\|app\\\.js\|admin\\\.js\)\$">\s+Header set Cache-Control "public, max-age=31536000, immutable"/);
  assert.match(distHtaccess, /AddOutputFilterByType DEFLATE[^\n]*text\/css/);
});

test('sanitizeRequestPath blocks directory traversal, dotfiles, null bytes, and malformed encoding', () => {
  assert.deepEqual(sanitizeRequestPath('/viviendas'), { ok: true, normalized: '/viviendas' });
  assert.equal(sanitizeRequestPath('/../server.js').ok, false);
  assert.equal(sanitizeRequestPath('/%2e%2e/firestore.rules').ok, false);
  assert.equal(sanitizeRequestPath('/.env').ok, false);
  assert.equal(sanitizeRequestPath('/.git/config').ok, false);
  assert.equal(sanitizeRequestPath('/foo\\bar').ok, false);
  assert.equal(sanitizeRequestPath('/index.html%00.png').ok, false);
  assert.equal(sanitizeRequestPath('/%E0%A4%A').status, 400);
});

test('getValidOrigin prevents Host Header Injection and falls back to APP_URL', () => {
  const mkReq = (host, proto = 'https') => ({
    protocol: proto,
    get: name => (name.toLowerCase() === 'host' ? host : name.toLowerCase() === 'x-forwarded-proto' ? proto : '')
  });

  const allowed = new Set(['preview.ejemplo.es']);
  assert.equal(getValidOrigin(mkReq('preview.ejemplo.es'), { allowedHosts: allowed }), 'https://preview.ejemplo.es');
  assert.equal(getValidOrigin(mkReq('evil.attacker.com'), { allowedHosts: allowed, appUrl: 'https://preview.ejemplo.es' }), 'https://preview.ejemplo.es');
  assert.equal(getValidOrigin(mkReq('evil.com\r\nX-Inject: 1'), { allowedHosts: new Set() }), '');
  assert.equal(getValidOrigin(mkReq('localhost:3000'), { allowedHosts: new Set(), appUrl: '' }), '');
  // Detrás de un proxy que no envía X-Forwarded-Proto, el host de APP_URL conserva https
  const ovh = new Set(['www.deltacor.es', 'deltacor.es']);
  assert.equal(getValidOrigin(mkReq('www.deltacor.es', 'http'), { allowedHosts: ovh, appUrl: 'https://www.deltacor.es' }), 'https://www.deltacor.es');
  assert.equal(getValidOrigin(mkReq('deltacor.es', 'https'), { allowedHosts: ovh, appUrl: 'https://www.deltacor.es' }), 'https://deltacor.es');
});

test('resolveCorsOrigin enforces strict allowlist without reflecting arbitrary origins', () => {
  const allowed = new Set(['https://app.ejemplo.es']);
  assert.equal(resolveCorsOrigin('https://app.ejemplo.es', allowed), 'https://app.ejemplo.es');
  assert.equal(resolveCorsOrigin('https://evil.com', allowed), '');
  assert.equal(resolveCorsOrigin('https://app.ejemplo.es', new Set()), '');
});

test('createRateLimiter enforces quota and bounds tracked IP memory', () => {
  const rl = createRateLimiter({ windowMs: 1000, maxRequests: 2, maxTrackedKeys: 5 });
  assert.equal(rl.check('1.1.1.1', 100).allowed, true);
  assert.equal(rl.check('1.1.1.1', 100).allowed, true);
  const blocked = rl.check('1.1.1.1', 100);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Rotating IP flood cannot grow memory beyond maxTrackedKeys
  for (let i = 0; i < 20; i++) rl.check(`10.0.0.${i}`, 200);
  assert.ok(rl.size <= 5, `Rate limiter map exceeded cap: ${rl.size}`);
});
