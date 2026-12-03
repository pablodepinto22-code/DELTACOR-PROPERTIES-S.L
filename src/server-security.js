/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Seguridad HTTP del servidor (src/server-security.js)
   Módulo puro reutilizado por server.js y por la suite de tests automatizados.
   No se copia a dist/ (uso exclusivo en servidor Node.js / Express).
   ========================================================================== */
import crypto from 'crypto';
import path from 'path';

// Allowlist explícita de archivos públicos servibles desde la raíz
export const PUBLIC_ROOT_FILES = new Set([
  'manifest.webmanifest',
  'robots.txt',
  'logo-deltacor.png',
  'logo-deltacor-icon.png',
  'favicon.ico',
  'favicon.svg',
  'favicon-192.png',
  'og-deltacor.jpg',
  'og-deltacor-square.jpg',
]);

export const PUBLIC_DEMO_ASSETS = new Set([
  'fachada_residencial_cadmia.webp',
  'salon_mirador_sur.webp',
  'cocina_roble_norte.webp',
  'suite_principal_obra_nueva.webp',
  'terraza_panoramica_mostoles.webp',
  'bano_porcelanico_gres.webp',
]);

export const PUBLIC_CSS_ASSETS = new Set([
  'styles.css',
]);

export const PUBLIC_JS_ASSETS = new Set([
  'app.js',
  'admin.js',
  'viewer3d.js',
]);

// Librerías de terceros incluidas en la web (sin CDN): el nombre lleva la versión, así que nunca cambia
export const PUBLIC_VENDOR_ASSETS = new Set([
  'three-0.170.0.module.min.js',
  'three-LICENSE.txt',
]);

// Modelos 3D de ejemplo (JSON) incluidos en la web; los reales se sirven desde R2 en /modelos3d/
export const PUBLIC_MODEL_ASSETS = new Set([
  'demo-piso-2-dormitorios.json',
]);

// Allowlist estricta de módulos ES de cliente bajo /src/
// NUNCA incluir server-security.js ni utilidades de backend aquí.
export const PUBLIC_SRC_MODULES = new Set([
  'config.js',
  'security.js',
  'solicitations.js',
  'units.js',
  'visits.js',
  'apps-script-template.js',
  'model3d.js',
]);

// URL pública actual (GitHub Pages). Es la que aparece escrita en index.html (canonical, Open Graph,
// JSON-LD...). server.js y scripts/build-static.mjs la sustituyen por el dominio definitivo
// (APP_URL / SITE_URL) sin tener que editar index.html a mano el día de la migración a OVH.
export const LEGACY_PUBLIC_ORIGIN = 'https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/';

/**
 * Normaliza la URL pública definitiva (p. ej. "https://www.deltacor.es") a "https://host/ruta/".
 * Solo acepta HTTPS (o http://localhost para pruebas), sin credenciales, query ni fragmento.
 * Devuelve '' si el valor está vacío y lanza un error si es inválido.
 */
export function normalizeSiteUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  let u;
  try {
    u = new URL(val);
  } catch {
    throw new Error(`SITE_URL inválida: "${val}" (ejemplo válido: https://www.deltacor.es)`);
  }
  const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(u.hostname);
  if (u.protocol !== 'https:' && !(isLocal && u.protocol === 'http:')) {
    throw new Error(`SITE_URL debe empezar por https:// (recibido: "${val}")`);
  }
  if (u.username || u.password || u.search || u.hash) {
    throw new Error(`SITE_URL no puede llevar usuario, contraseña, "?" ni "#" (recibido: "${val}")`);
  }
  const pathname = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  return `${u.protocol}//${u.host.toLowerCase()}${pathname}`;
}

function escXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// La SPA usa rutas con "#", por lo que solo hay una URL indexable: la portada
export function buildSitemapXml(siteUrl) {
  const url = normalizeSiteUrl(siteUrl) || LEGACY_PUBLIC_ORIGIN;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escXml(url)}</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

export function buildRobotsTxt(siteUrl) {
  const url = normalizeSiteUrl(siteUrl) || LEGACY_PUBLIC_ORIGIN;
  return `User-agent: *
Allow: /

Sitemap: ${url}sitemap.xml
`;
}

export const VALID_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/i;
export const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i;

/**
 * Extrae hashes SHA-256 de todos los bloques <script> inline ejecutables
 * (ignorando scripts con atributo src= y scripts no ejecutables como application/ld+json).
 * Permite eliminar 'unsafe-inline' de script-src en la CSP del servidor y de _headers.
 */
export function extractInlineScriptHashes(html) {
  const source = String(html || '');
  const hashes = [];
  const seen = new Set();
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(source)) !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const scriptType = (typeMatch ? (typeMatch[1] || typeMatch[2] || typeMatch[3] || '') : '').trim().toLowerCase();
    if (scriptType === 'application/ld+json' || scriptType === 'application/json') continue;
    const digest = crypto.createHash('sha256').update(body, 'utf8').digest('base64');
    const token = `'sha256-${digest}'`;
    if (!seen.has(token)) {
      seen.add(token);
      hashes.push(token);
    }
  }
  return hashes;
}

export function buildCspHeader({ isHttps = false, scriptHashes = [] } = {}) {
  const scriptSources = ["'self'"];
  if (Array.isArray(scriptHashes) && scriptHashes.length > 0) {
    scriptSources.push(...scriptHashes);
  } else {
    scriptSources.push("'unsafe-inline'");
  }
  scriptSources.push(
    'https://www.gstatic.com',
    'https://apis.google.com',
    'https://www.googletagmanager.com',
    // Cloudflare Web Analytics (sin cookies), inyectado por Cloudflare Pages en el dominio
    'https://static.cloudflareinsights.com'
  );

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://invencor-a1477.firebaseapp.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.google-analytics.com https://region1.google-analytics.com https://cloudflareinsights.com https://api.web3forms.com https://script.google.com https://script.googleusercontent.com",
    "frame-src 'self' https://invencor-a1477.firebaseapp.com https://accounts.google.com https://www.openstreetmap.org https://www.google.com https://maps.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];
  if (isHttps) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

export function sanitizeRequestPath(rawPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(String(rawPath || '/'));
  } catch {
    return { ok: false, status: 400, reason: 'bad_encoding' };
  }
  if (
    decodedPath.includes('\0') ||
    decodedPath.includes('\\') ||
    decodedPath.includes('..') ||
    /(^|\/)\./.test(decodedPath)
  ) {
    return { ok: false, status: 404, reason: 'forbidden_path' };
  }
  return { ok: true, normalized: path.posix.normalize(decodedPath) };
}

export function getValidOrigin(req, { allowedHosts = new Set(), appUrl = '' } = {}) {
  const rawProto = String(req.get?.('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';

  const rawHost = String(req.get?.('host') || '').trim().toLowerCase();
  const hostValid = Boolean(rawHost && VALID_HOST_RE.test(rawHost));
  const hostAllowed = !allowedHosts.size || allowedHosts.has(rawHost);

  let appOrigin = '';
  let appHost = '';
  const rawEnvUrl = String(appUrl || '').trim().replace(/\/+$/, '');
  if (rawEnvUrl) {
    try {
      const parsed = new URL(rawEnvUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        appOrigin = parsed.origin + parsed.pathname.replace(/\/+$/, '');
        appHost = parsed.host.toLowerCase();
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  if (hostValid && hostAllowed && !LOCAL_HOST_RE.test(rawHost)) {
    // Si el host es el de APP_URL, se respeta su protocolo (https) aunque el proxy no envíe X-Forwarded-Proto
    if (appOrigin && rawHost === appHost) return appOrigin;
    return `${proto}://${rawHost}`;
  }

  return appOrigin;
}

export function resolveCorsOrigin(originHeader, allowedOrigins) {
  const raw = String(originHeader || '').trim();
  if (!raw) return '';
  if (!allowedOrigins || !allowedOrigins.size) return '';
  if (allowedOrigins.has('*')) return '*';
  try {
    const parsed = new URL(raw);
    const normalized = parsed.origin.toLowerCase();
    return allowedOrigins.has(normalized) ? parsed.origin : '';
  } catch {
    return '';
  }
}

export function createRateLimiter({ windowMs = 60_000, maxRequests = 240, maxTrackedKeys = 10_000 } = {}) {
  const buckets = new Map();

  function sweep(now) {
    for (const [key, bucket] of buckets) {
      if (now > bucket.resetAt) buckets.delete(key);
    }
    while (buckets.size >= maxTrackedKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return {
    check(key, now = Date.now()) {
      const k = String(key || 'unknown').slice(0, 128);
      let bucket = buckets.get(k);
      if (!bucket || now > bucket.resetAt) {
        if (buckets.size >= maxTrackedKeys) sweep(now);
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(k, bucket);
      }
      bucket.count += 1;
      const allowed = bucket.count <= maxRequests;
      return {
        allowed,
        remaining: Math.max(0, maxRequests - bucket.count),
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
        size: buckets.size
      };
    },
    sweep,
    get size() {
      return buckets.size;
    }
  };
}
