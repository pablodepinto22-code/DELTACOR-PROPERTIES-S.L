#!/usr/bin/env node
// Genera la "web" que se publica en GitHub Pages ahora que la web real vive en el dominio propio:
// una redirección inmediata de cualquier dirección antigua de github.io a la misma página en el dominio.
//   https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/#ficha/INV-09
//     → https://deltacor.es/#ficha/INV-09
//   https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/promociones/cadmia/
//     → https://deltacor.es/promociones/cadmia/
// Así siguen funcionando los enlaces y códigos QR ya compartidos, y Google traslada la web al dominio.
// GitHub Pages no permite redirecciones 301 de servidor: se usa <meta refresh> (Google lo trata como
// redirección permanente) + location.replace (conserva ruta, parámetros y #) + canonical al dominio.
//
// Uso: node scripts/build-redirect.mjs [--site-url=https://deltacor.es] [--out=dist-redirect]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_TARGET = 'https://deltacor.es/';
export const LEGACY_BASE_PATH = '/DELTACOR-PROPERTIES-S.L/';

/** Normaliza el dominio de destino: https obligatorio y barra final. */
export function normalizeTarget(url) {
  const u = new URL(String(url || DEFAULT_TARGET));
  if (u.protocol !== 'https:') throw new Error(`El destino debe ser https: ${url}`);
  return `${u.origin}/`;
}

/**
 * Traduce una dirección antigua de GitHub Pages a la del dominio (misma lógica que ejecuta el navegador).
 * @param {string} legacyUrl URL completa de github.io
 * @param {string} target Dominio de destino
 */
export function mapLegacyUrl(legacyUrl, target = DEFAULT_TARGET) {
  const base = normalizeTarget(target);
  const u = new URL(legacyUrl);
  let p = u.pathname;
  if (p.toLowerCase().startsWith(LEGACY_BASE_PATH.toLowerCase())) p = p.slice(LEGACY_BASE_PATH.length);
  else p = p.replace(/^\/+/, '');
  if (/^index\.html?$/i.test(p)) p = '';
  return base + p + u.search + u.hash;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Página de redirección (sirve igual como index.html y como 404.html para cualquier ruta antigua). */
export function redirectPageHtml(target = DEFAULT_TARGET) {
  const base = normalizeTarget(target);
  const host = new URL(base).host;
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Deltacor Properties se ha mudado a ${esc(host)}</title>
<link rel="canonical" href="${esc(base)}">
<meta http-equiv="refresh" content="0; url=${esc(base)}">
<script>
(function () {
  var base = ${JSON.stringify(base)}, legacy = ${JSON.stringify(LEGACY_BASE_PATH)};
  var p = location.pathname;
  if (p.toLowerCase().indexOf(legacy.toLowerCase()) === 0) p = p.slice(legacy.length); else p = p.replace(/^\\/+/, '');
  if (/^index\\.html?$/i.test(p)) p = '';
  location.replace(base + p + location.search + location.hash);
})();
</script>
<style>body{font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;background:#f7f9f5;color:#2b3844;text-align:center}a{color:#5a8a1f;font-weight:700}</style>
</head>
<body>
<p>Deltacor Properties está ahora en <a href="${esc(base)}">${esc(host)}</a>.<br>Te llevamos automáticamente…</p>
</body>
</html>
`;
}

export function buildRedirect({ target = DEFAULT_TARGET, outDir = path.join(ROOT, 'dist-redirect') } = {}) {
  const out = path.resolve(outDir);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const html = redirectPageHtml(target);
  fs.writeFileSync(path.join(out, 'index.html'), html);
  fs.writeFileSync(path.join(out, '404.html'), html);
  // Sin procesado Jekyll; robots permite rastrear para que Google vea la redirección
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${normalizeTarget(target)}sitemap.xml\n`);
  return { outDir: out, target: normalizeTarget(target) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => (process.argv.find(a => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');
  const res = buildRedirect({ target: arg('site-url') || process.env.SITE_URL || DEFAULT_TARGET, outDir: arg('out') || undefined });
  console.log(`Redirección de GitHub Pages → ${res.target} generada en ${path.relative(ROOT, res.outDir) || '.'}/`);
}
