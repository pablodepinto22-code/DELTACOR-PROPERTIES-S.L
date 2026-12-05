import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  extractInlineScriptHashes,
  buildCspHeader,
  LEGACY_PUBLIC_ORIGIN,
  normalizeSiteUrl,
  buildSitemapXml,
  buildRobotsTxt
} from '../src/server-security.js';
import { writeSeoPages, buildFullSitemapXml, fetchPublicCatalog, fetchSiteContent } from './seo-pages.mjs';
import { renderHomeSnapshot, injectHomeSnapshot } from './prerender-home.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DIST = path.join(ROOT, 'dist');

// Explicit allowlist of public static files deployed to static hosting (Cloudflare Pages / GitHub Pages / OVH).
// Never copies server.js, src/server-security.js, firestore.rules, package.json, scripts/, tests/, docs, or dotfiles.
// (dist/.htaccess, dist/sitemap.xml and dist/robots.txt are GENERATED below, not copied.)
export const PUBLIC_FILES = [
  'index.html',
  '404.html',
  'manifest.webmanifest',
  'robots.txt',
  '_headers',
  'logo-deltacor.png',
  'logo-deltacor-icon.png',
  'favicon.ico',
  'favicon.svg',
  'favicon-192.png',
  'og-deltacor.jpg',
  'og-deltacor-square.jpg',
  'src/config.js',
  'src/security.js',
  'src/solicitations.js',
  'src/units.js',
  'src/visits.js',
  'src/apps-script-template.js',
  'src/model3d.js',
  'src/backup.js',
  'assets/css/styles.css',
  'assets/js/app.js',
  'assets/js/admin.js',
  'assets/js/viewer3d.js',
  'assets/vendor/three-0.170.0.module.min.js',
  'assets/vendor/three-LICENSE.txt',
  'assets/modelos/demo-piso-2-dormitorios.json',
  'assets/demo/fachada_residencial_cadmia.webp',
  'assets/demo/salon_mirador_sur.webp',
  'assets/demo/cocina_roble_norte.webp',
  'assets/demo/suite_principal_obra_nueva.webp',
  'assets/demo/terraza_panoramica_mostoles.webp',
  'assets/demo/bano_porcelanico_gres.webp',
];

// Módulos de la web pública (assets/js/app/*.js), que importa assets/js/app.js. Se publican todos.
export const APP_MODULES = fs.readdirSync(path.join(ROOT, 'assets/js/app'))
  .filter(f => /^[a-z0-9-]+\.js$/.test(f))
  .sort();
PUBLIC_FILES.push(...APP_MODULES.map(f => `assets/js/app/${f}`));

/**
 * Genera el .htaccess para hosting Apache (OVH Web Hosting): HTTPS forzado, dominio canónico
 * opcional, bloqueo de archivos ocultos, cabeceras de seguridad con la CSP SHA-256 exacta,
 * compresión y caché. Se regenera en cada build, así que nunca hay que copiar hashes a mano.
 */
export function buildHtaccess({ csp, siteUrl = '' }) {
  const canonicalHost = siteUrl ? new URL(siteUrl).host : '';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(canonicalHost);
  const hostRule = canonicalHost && !isLocal
    ? `
# Dominio canónico: redirige cualquier otro host (p. ej. sin/con www) a ${canonicalHost}
RewriteCond %{HTTP_HOST} !^${canonicalHost.replace(/[.]/g, '\\.')}$ [NC]
RewriteCond %{HTTP_HOST} !^(localhost|127\\.0\\.0\\.1)(:[0-9]+)?$ [NC]
RewriteRule ^ https://${canonicalHost}%{REQUEST_URI} [L,R=301]
`
    : '';
  return `# ============================================================================
# DELTACOR PROPERTIES S.L. · .htaccess para OVH Web Hosting (Apache)
# GENERADO AUTOMÁTICAMENTE por "npm run build" — no lo edites a mano:
# se sobrescribe en cada build con los hashes CSP correctos de index.html.
# ============================================================================

Options -Indexes
DirectoryIndex index.html
ErrorDocument 404 /404.html

<IfModule mod_rewrite.c>
RewriteEngine On

# Let's Encrypt / validaciones de dominio
RewriteRule ^\\.well-known/ - [L]

# Bloquear archivos ocultos (.htaccess, .env, .git...)
RewriteRule (^|/)\\. - [F]

# Defensa extra si por error se sube por FTP el proyecto entero en vez de dist/
RewriteRule ^(tests|scripts|node_modules|dist)(/|$) - [F,NC]
RewriteRule (^|/)(server\\.js|server-security\\.js|package(-lock)?\\.json|firestore\\.rules|metadata\\.json)$ - [F,NC]
RewriteRule \\.(md|mjs|bak|old|orig|swp|log|sql|sh|pem|key|zip|tar|gz|rar|7z)$ - [F,NC]

# Forzar HTTPS (compatible con el proxy/CDN de OVH)
RewriteCond %{HTTPS} !=on
RewriteCond %{HTTP:X-Forwarded-Proto} !=https
RewriteCond %{HTTP_HOST} !^(localhost|127\\.0\\.0\\.1)(:[0-9]+)?$ [NC]
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
${hostRule}</IfModule>

<IfModule mod_headers.c>
  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set X-XSS-Protection "0"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
  Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"
  Header always set Cross-Origin-Resource-Policy "same-origin"
  Header always set Content-Security-Policy "${csp}"
  Header unset X-Powered-By

  <FilesMatch "^index\\.html$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  <FilesMatch "\\.(css|js|webmanifest)$">
    Header set Cache-Control "public, max-age=3600"
  </FilesMatch>
  <FilesMatch "^(styles\\.css|app\\.js|admin\\.js)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
  <FilesMatch "\\.(png|jpe?g)$">
    Header set Cache-Control "public, max-age=86400"
  </FilesMatch>
  <FilesMatch "\\.webp$">
    Header set Cache-Control "public, max-age=604800"
  </FilesMatch>
</IfModule>

# Tipos MIME (los módulos ES necesitan JavaScript con charset UTF-8)
AddType text/css .css
AddType application/javascript .js .mjs
AddType application/manifest+json .webmanifest
AddType image/webp .webp
AddDefaultCharset utf-8
AddCharset utf-8 .css .js .webmanifest .xml .txt

<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css text/plain text/xml application/xml application/javascript application/manifest+json image/svg+xml
</IfModule>
`;
}

function shortContentHash(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 8);
}

/**
 * Añade ?v=<hash del contenido> a cada import de src/*.js (estático o dinámico) en app.js, admin.js,
 * el visor 3D y los módulos de assets/js/app/ (que lo importan como ../../../src/). Solo módulos que
 * existen en dist/src/ (lista blanca de PUBLIC_FILES).
 */
export function versionSrcImports({ appJs, adminJs, viewerJs = '', appModules = {}, distDir }) {
  const hashes = new Map();
  const versionOf = file => {
    if (!hashes.has(file)) {
      const abs = path.join(distDir, 'src', file);
      hashes.set(file, fs.existsSync(abs) ? shortContentHash(fs.readFileSync(abs, 'utf8')) : '');
    }
    return hashes.get(file);
  };
  const rewrite = text => text.replace(/(["'])((?:\.\.\/){2,3})src\/([a-z0-9-]+\.js)\1/gi, (m, q, up, file) => {
    const v = versionOf(file);
    return v ? `${q}${up}src/${file}?v=${v}${q}` : m;
  });
  return {
    appJs: rewrite(appJs),
    adminJs: rewrite(adminJs),
    viewerJs: rewrite(viewerJs),
    appModules: Object.fromEntries(Object.entries(appModules).map(([f, t]) => [f, rewrite(t)])),
    versions: Object.fromEntries(hashes)
  };
}

/**
 * Los módulos de assets/js/app/ se importan entre sí (y app.js los importa todos). Todos llevan la
 * misma versión, calculada con el contenido de todos: cualquier cambio invalida la caché de todos a
 * la vez y cada módulo se pide siempre con la misma URL (una sola instancia, nunca dos).
 */
export function versionAppModuleImports({ appJs, appModules }) {
  const names = new Set(Object.keys(appModules));
  const all = Object.keys(appModules).sort().map(f => `${f}\n${appModules[f]}`).join('\n') + appJs;
  const v = shortContentHash(all);
  const rewrite = (text, prefix) => text.replace(/(["'])\.\/(app\/)?([a-z0-9-]+\.js)\1/g, (m, q, dir, file) =>
    (dir || '') === prefix && names.has(file) ? `${q}./${prefix}${file}?v=${v}${q}` : m);
  return {
    version: v,
    appJs: rewrite(appJs, 'app/'),
    appModules: Object.fromEntries(Object.entries(appModules).map(([f, t]) => [f, rewrite(t, '')]))
  };
}

/**
 * Las precargas <link rel="modulepreload" href="./src/x.js"> de index.html deben pedir EXACTAMENTE
 * la misma URL que importa app.js (con ?v=): si no, el navegador descarga cada módulo dos veces
 * (una sin versión, que nadie usa) y la precarga no adelanta nada.
 */
export function versionSrcPreloads(indexHtml, versions) {
  return indexHtml.replace(/(<link\b[^>]*\brel="modulepreload"[^>]*\bhref=")\.\/src\/([a-z0-9-]+\.js)(")/gi, (m, pre, file, post) => {
    const v = versions[file];
    return v ? `${pre}./src/${file}?v=${v}${post}` : m;
  });
}

/**
 * Construye dist/ (o outDir) para hosting estático.
 * @param {object} [opts]
 * @param {string} [opts.siteUrl] Dominio definitivo (p. ej. https://www.deltacor.es). Vacío = URL actual de GitHub Pages.
 * @param {string} [opts.outDir]  Carpeta de salida (por defecto dist/).
 * @param {object|null} [opts.catalog] Promociones y viviendas públicas ({ promos, units }) para las
 *   páginas SEO. Sin catálogo se genera solo el listado general /promociones/.
 */
export function buildStatic({ siteUrl = '', outDir = DEFAULT_DIST, catalog = null } = {}) {
  const site = normalizeSiteUrl(siteUrl);
  const DIST = path.resolve(outDir);

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  let copied = 0;
  for (const rel of PUBLIC_FILES) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required public file: ${rel}`);
    }
    const dst = path.join(DIST, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied += 1;
  }

  // 1) Dominio definitivo: sustituye la URL de GitHub Pages en todo index.html ANTES de calcular
  //    los hashes (si cambia texto dentro de un <script>, el hash se calcula ya sobre el texto final).
  const indexPath = path.join(DIST, 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');
  const appJsPath = path.join(DIST, 'assets/js/app.js');
  let appJsText = fs.readFileSync(appJsPath, 'utf8');
  const modulePath = f => path.join(DIST, 'assets/js/app', f);
  let appModules = Object.fromEntries(APP_MODULES.map(f => [f, fs.readFileSync(modulePath(f), 'utf8')]));
  if (site && site !== LEGACY_PUBLIC_ORIGIN) {
    indexHtml = indexHtml.split(LEGACY_PUBLIC_ORIGIN).join(site);
    // 404.html usa URLs absolutas (se sirve en cualquier ruta): también apunta al dominio definitivo
    const notFoundPath = path.join(DIST, '404.html');
    fs.writeFileSync(notFoundPath, fs.readFileSync(notFoundPath, 'utf8').split(LEGACY_PUBLIC_ORIGIN).join(site), 'utf8');
    // El código de la web contiene la URL de respaldo para códigos QR: también apunta al dominio definitivo
    appJsText = appJsText.split(LEGACY_PUBLIC_ORIGIN).join(site);
    appModules = Object.fromEntries(Object.entries(appModules).map(([f, t]) => [f, t.split(LEGACY_PUBLIC_ORIGIN).join(site)]));
  }

  // 1b) Versionado automático por hash de contenido (?v=xxxxxxxx) en dist/ para invalidación
  //     inmediata de caché (compatible con GitHub Pages, Cloudflare Pages y OVH Apache).
  //     Primero los módulos de src/ que importa el código de la web y admin.js: si no, tras publicar,
  //     un módulo nuevo podría enlazarse con un src/*.js antiguo en caché (1 h) y, si le falta una
  //     exportación nueva, la web entera dejaría de cargar. Todos usan la MISMA URL versionada,
  //     así que comparten una única instancia de cada módulo.
  const adminJsPath = path.join(DIST, 'assets/js/admin.js');
  let adminJsText = fs.readFileSync(adminJsPath, 'utf8');
  const viewerJsPath = path.join(DIST, 'assets/js/viewer3d.js');
  const srcVersioned = versionSrcImports({ appJs: appJsText, adminJs: adminJsText, viewerJs: fs.readFileSync(viewerJsPath, 'utf8'), appModules, distDir: DIST });
  appJsText = srcVersioned.appJs;
  appModules = srcVersioned.appModules;
  // Visor 3D (se carga solo al pulsar «Ver en 3D» o «Previsualizar»): misma invalidación por hash
  fs.writeFileSync(viewerJsPath, srcVersioned.viewerJs, 'utf8');
  const viewerHash = shortContentHash(srcVersioned.viewerJs);
  adminJsText = srcVersioned.adminJs.split("import('./viewer3d.js')").join(`import('./viewer3d.js?v=${viewerHash}')`);
  fs.writeFileSync(adminJsPath, adminJsText, 'utf8');
  const stylesHash = shortContentHash(fs.readFileSync(path.join(DIST, 'assets/css/styles.css'), 'utf8'));
  const adminHash = shortContentHash(adminJsText);
  // Si cambia la forma de cargar estos archivos, el build falla en vez de publicar sin versión
  const requireOnce = (text, needle, where) => {
    if (!text.includes(needle)) throw new Error(`Versionado de caché: no se encontró ${needle} en ${where}`);
  };
  const allModulesText = Object.values(appModules).join('\n');
  requireOnce(allModulesText, "import('../admin.js')", 'assets/js/app/');
  requireOnce(allModulesText, "import('../viewer3d.js')", 'assets/js/app/');
  appModules = Object.fromEntries(Object.entries(appModules).map(([f, t]) => [f, t
    .split("import('../admin.js')").join(`import('../admin.js?v=${adminHash}')`)
    .split("import('../viewer3d.js')").join(`import('../viewer3d.js?v=${viewerHash}')`)]));
  const appVersioned = versionAppModuleImports({ appJs: appJsText, appModules });
  appJsText = appVersioned.appJs;
  for (const [f, t] of Object.entries(appVersioned.appModules)) fs.writeFileSync(modulePath(f), t, 'utf8');
  fs.writeFileSync(appJsPath, appJsText, 'utf8');
  const appHash = shortContentHash(appJsText);

  requireOnce(indexHtml, 'href="assets/css/styles.css"', 'index.html');
  requireOnce(indexHtml, 'src="assets/js/app.js"', 'index.html');
  // Precarga de los módulos de assets/js/app/ (misma URL que los importa app.js): se piden a la vez
  // que app.js en lugar de después
  const modulePreloads = APP_MODULES
    .map(f => `<link rel="modulepreload" href="assets/js/app/${f}?v=${appVersioned.version}">`).join('\n');
  requireOnce(indexHtml, '<link rel="stylesheet" href="assets/css/styles.css">', 'index.html');
  indexHtml = versionSrcPreloads(indexHtml
    .replace('<link rel="stylesheet" href="assets/css/styles.css">', `${modulePreloads}\n<link rel="stylesheet" href="assets/css/styles.css">`)
    .replace('href="assets/css/styles.css"', `href="assets/css/styles.css?v=${stylesHash}"`)
    .replace('src="assets/js/app.js"', `src="assets/js/app.js?v=${appHash}"`), srcVersioned.versions);

  // 1c) Páginas SEO reales (una por promoción y vivienda) y portada pre-generada dentro de index.html:
  //     quien lee el HTML sin ejecutar JavaScript (IA, buscadores, vistas previas) ve el contenido real
  //     en vez de «Cargando…». Sin datos de Firestore se deja la pantalla de carga de siempre.
  const publicBase = normalizeSiteUrl(site || LEGACY_PUBLIC_ORIGIN);
  const seo = writeSeoPages({ outDir: DIST, siteUrl: publicBase, catalog });
  const homeSnapshot = renderHomeSnapshot({ catalog, covers: seo.covers, siteUrl: publicBase });
  indexHtml = injectHomeSnapshot(indexHtml, homeSnapshot);

  // 2) Hashes SHA-256 exactos de los <script> inline (elimina 'unsafe-inline' de script-src)
  const scriptHashes = extractInlineScriptHashes(indexHtml);
  const strictCsp = scriptHashes.length > 0 ? buildCspHeader({ isHttps: true, scriptHashes }) : '';

  if (scriptHashes.length > 0) {
    // 2a) dist/_headers (Cloudflare Pages / Netlify)
    const headersPath = path.join(DIST, '_headers');
    const rawHeaders = fs.readFileSync(headersPath, 'utf8');
    fs.writeFileSync(headersPath, rawHeaders.replace(
      /^(\s*Content-Security-Policy:\s*).*$/m,
      `$1${strictCsp}`
    ), 'utf8');

    // 2b) <meta http-equiv="Content-Security-Policy"> de dist/index.html (hostings que ignoran
    //     _headers, como GitHub Pages). Solo se sustituye 'unsafe-inline' dentro de script-src:
    //     el resto de directivas se conserva y los <script> no cambian, así que los hashes valen.
    const metaRe = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i;
    indexHtml = indexHtml.replace(metaRe, (_m, pre, content, post) => {
      const hardened = content
        .split(';')
        .map(d => (d.trim().startsWith('script-src ') ? d.replace(/\s'unsafe-inline'/, ` ${scriptHashes.join(' ')}`) : d))
        .join(';');
      return `${pre}${hardened}${post}`;
    });
  }
  fs.writeFileSync(indexPath, indexHtml, 'utf8');

  // 3) Archivos generados para el dominio activo: .htaccess (OVH/Apache), sitemap.xml y robots.txt
  if (strictCsp) {
    fs.writeFileSync(path.join(DIST, '.htaccess'), buildHtaccess({ csp: strictCsp, siteUrl: site }), 'utf8');
  }
  // 4) Sitemap con la portada y todas las páginas SEO
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), seo.urls.length ? buildFullSitemapXml(publicBase, seo.urls) : buildSitemapXml(site), 'utf8');
  fs.writeFileSync(path.join(DIST, 'robots.txt'), buildRobotsTxt(site), 'utf8');

  return {
    outDir: DIST,
    copied,
    scriptHashes,
    assetVersions: { styles: stylesHash, app: appHash, admin: adminHash },
    siteUrl: site || LEGACY_PUBLIC_ORIGIN,
    csp: strictCsp,
    seo,
    homePrerendered: Boolean(homeSnapshot)
  };
}

function readSiteUrlFromCli(argv) {
  const arg = argv.find(a => a.startsWith('--site-url='));
  return arg ? arg.slice('--site-url='.length) : (process.env.SITE_URL || '');
}

// Ejecución directa: `node scripts/build-static.mjs [--site-url=https://www.tu-dominio.es]`
// (o variable de entorno SITE_URL). Sin dominio, se mantiene la URL actual de GitHub Pages.
// Páginas SEO con datos reales: `SEO_PAGES=1` (lo activa el workflow de publicación) o `--seo`.
// Si Firestore no responde, se publica igualmente sin ellas (nunca bloquea una publicación).
async function loadCatalogIfRequested(argv) {
  if (process.env.SEO_PAGES !== '1' && !argv.includes('--seo')) return null;
  try {
    const { FIREBASE_CONFIG } = await import('../src/config.js');
    const catalog = await fetchPublicCatalog({ projectId: FIREBASE_CONFIG.projectId, apiKey: FIREBASE_CONFIG.apiKey });
    try {
      catalog.siteContent = await fetchSiteContent({ projectId: FIREBASE_CONFIG.projectId, apiKey: FIREBASE_CONFIG.apiKey });
    } catch (err) {
      console.warn(`SEO: textos de la web no disponibles (${err.message}); la portada usa los textos por defecto`);
    }
    console.log(`SEO: ${catalog.promos.length} promociones y ${catalog.units.length} viviendas leídas de Firestore`);
    return catalog;
  } catch (err) {
    console.warn(`SEO: no se pudo leer Firestore (${err.message}); se publica sin páginas por promoción/vivienda`);
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const argv = process.argv.slice(2);
    const catalog = await loadCatalogIfRequested(argv);
    const res = buildStatic({ siteUrl: readSiteUrlFromCli(argv), catalog });
    console.log(`Built clean static dist/ with ${res.copied} public files (${res.scriptHashes.length} SHA-256 CSP script hashes) for ${res.siteUrl}`);
    console.log(`SEO: ${res.seo.urls.length} páginas indexables (${res.seo.promoCount} promociones, ${res.seo.unitCount} viviendas) en sitemap.xml`);
    console.log(`Portada pre-generada en index.html: ${res.homePrerendered ? 'sí' : 'no (sin datos de Firestore)'}`);
  } catch (err) {
    console.error(`Build failed: ${err.message}`);
    process.exit(1);
  }
}
