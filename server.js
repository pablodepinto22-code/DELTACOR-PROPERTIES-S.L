import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import {
  PUBLIC_ROOT_FILES,
  PUBLIC_DEMO_ASSETS,
  PUBLIC_CSS_ASSETS,
  PUBLIC_JS_ASSETS,
  PUBLIC_VENDOR_ASSETS,
  PUBLIC_MODEL_ASSETS,
  PUBLIC_SRC_MODULES,
  extractInlineScriptHashes,
  buildCspHeader,
  sanitizeRequestPath,
  getValidOrigin,
  resolveCorsOrigin,
  createRateLimiter,
  LEGACY_PUBLIC_ORIGIN,
  normalizeSiteUrl,
  buildSitemapXml,
  buildRobotsTxt
} from './src/server-security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const FORCE_HTTPS = String(process.env.FORCE_HTTPS || '').toLowerCase() === 'true';

const DEFAULT_PUBLIC_ORIGIN = LEGACY_PUBLIC_ORIGIN;
const INDEX_PATH = path.join(__dirname, 'index.html');
const PUBLIC_DIR = path.join(__dirname, 'public');

const ALLOWED_HOSTS = new Set(
  String(process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map(h => h.trim().toLowerCase())
    .filter(Boolean)
);

const CORS_ALLOWED_ORIGINS = new Set(
  String(process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map(o => o.trim().toLowerCase())
    .filter(Boolean)
);

const RATE_WINDOW_MS = Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000);
const RATE_MAX_REQ = Math.max(10, Number(process.env.RATE_LIMIT_MAX) || 240);
const rateLimiter = createRateLimiter({
  windowMs: RATE_WINDOW_MS,
  maxRequests: RATE_MAX_REQ,
  maxTrackedKeys: 10_000
});
const rateCleanupTimer = setInterval(() => rateLimiter.sweep(Date.now()), RATE_WINDOW_MS);
rateCleanupTimer.unref?.();

function isHttpsRequest(req) {
  const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.secure || rawProto === 'https');
}

// 1. Method restriction, optional HTTPS redirect behind reverse proxy & bounded rate limiting
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).type('text/plain').send('Method Not Allowed');
  }

  if (FORCE_HTTPS && !isHttpsRequest(req)) {
    const validOrigin = getValidOrigin(req, { allowedHosts: ALLOWED_HOSTS, appUrl: process.env.APP_URL });
    if (validOrigin && validOrigin.startsWith('https://')) {
      return res.redirect(301, `${validOrigin}${req.originalUrl || '/'}`);
    }
    const host = String(req.get('host') || '').trim().toLowerCase();
    if (host && (!ALLOWED_HOSTS.size || ALLOWED_HOSTS.has(host))) {
      return res.redirect(301, `https://${host}${req.originalUrl || '/'}`);
    }
  }

  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const rl = rateLimiter.check(ip);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return res.status(429).type('text/plain').send('Too Many Requests');
  }
  next();
});

// 2. Security headers on all responses
app.use((req, res, next) => {
  const isHttps = isHttpsRequest(req);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// 3. Strict URL decoding & directory traversal guard
app.use((req, res, next) => {
  const check = sanitizeRequestPath(req.path);
  if (!check.ok) {
    return res.status(check.status).type('text/plain').send(check.status === 400 ? 'Bad Request' : 'Not Found');
  }
  req.decodedPath = check.normalized;
  next();
});

// 4. Static assets under /public
app.use(
  express.static(PUBLIC_DIR, {
    dotfiles: 'ignore',
    index: false,
    fallthrough: true,
    setHeaders: (res, filePath) => {
      if (/\.(png|jpe?g|webp|ico|svg)$/i.test(filePath)) {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  })
);

// 5. Explicit allowlisted client ES modules (/src/*.js — never exposes server-security.js)
app.get('/src/:moduleFile', (req, res, next) => {
  const name = req.params.moduleFile;
  if (!PUBLIC_SRC_MODULES.has(name)) {
    return res.status(404).type('text/plain').send('Not Found');
  }
  const filePath = path.join(__dirname, 'src', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');

  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.sendFile(filePath);
});

// 6. Explicit allowlisted demo images (/assets/demo/*.webp) and stylesheets (/assets/css/*.css)
app.get('/assets/demo/:demoAsset', (req, res, next) => {
  const name = req.params.demoAsset;
  if (!PUBLIC_DEMO_ASSETS.has(name)) return next();

  const filePath = path.join(__dirname, 'assets', 'demo', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');

  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  return res.sendFile(filePath);
});

function staticAssetCacheControl(req) {
  const v = typeof req.query?.v === 'string' ? req.query.v.trim() : '';
  return /^[a-z0-9._-]{1,32}$/i.test(v)
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=3600, must-revalidate';
}

app.get('/assets/css/:cssAsset', (req, res, next) => {
  const name = req.params.cssAsset;
  if (!PUBLIC_CSS_ASSETS.has(name)) return next();

  const filePath = path.join(__dirname, 'assets', 'css', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');

  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', staticAssetCacheControl(req));
  return res.sendFile(filePath);
});

app.get('/assets/js/:jsAsset', (req, res, next) => {
  const name = req.params.jsAsset;
  if (!PUBLIC_JS_ASSETS.has(name)) return next();

  const filePath = path.join(__dirname, 'assets', 'js', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');

  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', staticAssetCacheControl(req));
  return res.sendFile(filePath);
});

// 6a. Módulos de la web (assets/js/app/*.js), que importa assets/js/app.js
const PUBLIC_APP_MODULES = new Set(fs.readdirSync(path.join(__dirname, 'assets', 'js', 'app')).filter(f => /^[a-z0-9-]+\.js$/.test(f)));
app.get('/assets/js/app/:jsAsset', (req, res, next) => {
  const name = req.params.jsAsset;
  if (!PUBLIC_APP_MODULES.has(name)) return next();

  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', staticAssetCacheControl(req));
  return res.sendFile(path.join(__dirname, 'assets', 'js', 'app', name));
});

// 6b. Librerías incluidas (three.js para el recorrido 3D) y modelos 3D de ejemplo
app.get('/assets/vendor/:vendorAsset', (req, res, next) => {
  const name = req.params.vendorAsset;
  if (!PUBLIC_VENDOR_ASSETS.has(name)) return next();
  const filePath = path.join(__dirname, 'assets', 'vendor', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');
  res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/plain; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(filePath);
});

app.get('/assets/modelos/:modelAsset', (req, res, next) => {
  const name = req.params.modelAsset;
  if (!PUBLIC_MODEL_ASSETS.has(name)) return next();
  const filePath = path.join(__dirname, 'assets', 'modelos', name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.sendFile(filePath);
});

// 7a. robots.txt + sitemap.xml generados con el dominio público activo (APP_URL o Host permitido)
function resolvePublicSiteUrl(req) {
  for (const candidate of [process.env.APP_URL, getValidOrigin(req, { allowedHosts: ALLOWED_HOSTS, appUrl: process.env.APP_URL })]) {
    try {
      const url = normalizeSiteUrl(candidate);
      if (url) return url;
    } catch {
      // URL no válida para SEO (p. ej. http en desarrollo): se prueba la siguiente
    }
  }
  return LEGACY_PUBLIC_ORIGIN;
}
app.get('/robots.txt', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(buildRobotsTxt(resolvePublicSiteUrl(req)));
});
app.get('/sitemap.xml', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('application/xml; charset=utf-8').send(buildSitemapXml(resolvePublicSiteUrl(req)));
});

// 7b. Explicit allowlisted root public assets (OG images, logos, manifest)
app.get('/:rootAsset', (req, res, next) => {
  const name = req.params.rootAsset;
  if (!PUBLIC_ROOT_FILES.has(name)) return next();

  const filePath = path.join(__dirname, name);
  if (!fs.existsSync(filePath)) return res.status(404).type('text/plain').send('Not Found');

  if (name.endsWith('.webmanifest')) {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  }
  const corsOrigin = resolveCorsOrigin(req.get('origin'), CORS_ALLOWED_ORIGINS);
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(filePath);
});

// Cached index.html loader + per-origin Brotli/Gzip/ETag + SHA-256 CSP hashes cache
let cachedHtml = '';
let cachedMtimeMs = 0;
let lastStatCheck = 0;
const originPayloadCache = new Map();

function getIndexHtml() {
  const now = Date.now();
  if (!cachedHtml || now - lastStatCheck > 2000) {
    lastStatCheck = now;
    const stat = fs.statSync(INDEX_PATH);
    if (!cachedHtml || stat.mtimeMs !== cachedMtimeMs) {
      cachedHtml = fs.readFileSync(INDEX_PATH, 'utf8');
      cachedMtimeMs = stat.mtimeMs;
      originPayloadCache.clear();
    }
  }
  return cachedHtml;
}

function getCompressedIndexPayload(activeOrigin) {
  const baseHtml = getIndexHtml();
  const key = activeOrigin || '__default__';
  const hit = originPayloadCache.get(key);
  if (hit) return hit;

  let html = baseHtml;
  if (activeOrigin) {
    const headEnd = html.indexOf('</head>');
    if (headEnd !== -1) {
      const head = html.slice(0, headEnd).split(DEFAULT_PUBLIC_ORIGIN).join(`${activeOrigin}/`);
      html = head + html.slice(headEnd);
    }
  }
  const scriptHashes = extractInlineScriptHashes(html);
  const raw = Buffer.from(html, 'utf8');
  const etag = `"${crypto.createHash('sha1').update(raw).digest('base64url')}"`;
  const br = zlib.brotliCompressSync(raw, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
  });
  const gzip = zlib.gzipSync(raw, { level: 6 });
  const entry = { raw, br, gzip, etag, scriptHashes };
  if (originPayloadCache.size >= 8) {
    originPayloadCache.delete(originPayloadCache.keys().next().value);
  }
  originPayloadCache.set(key, entry);
  return entry;
}

const sendIndexWithDynamicOg = (req, res) => {
  const decoded = req.decodedPath || '/';
  // Return 404 for unknown asset-like paths instead of serving index.html
  if (decoded !== '/' && decoded !== '/index.html' && /\.[a-z0-9]{1,8}$/i.test(decoded)) {
    return res.status(404).type('text/plain').send('Not Found');
  }

  try {
    const activeOrigin = getValidOrigin(req, { allowedHosts: ALLOWED_HOSTS, appUrl: process.env.APP_URL });
    const payload = getCompressedIndexPayload(activeOrigin);
    const isHttps = isHttpsRequest(req);

    // Strict CSP using computed SHA-256 hashes of inline <script> blocks (no 'unsafe-inline' in script-src)
    res.setHeader('Content-Security-Policy', buildCspHeader({ isHttps, scriptHashes: payload.scriptHashes }));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', payload.etag);

    if (req.get('if-none-match') === payload.etag) {
      return res.status(304).end();
    }

    const ae = String(req.get('accept-encoding') || '');
    if (ae.includes('br')) {
      res.setHeader('Content-Encoding', 'br');
      return res.send(payload.br);
    }
    if (ae.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.send(payload.gzip);
    }
    return res.send(payload.raw);
  } catch {
    return res.status(500).type('text/plain').send('Internal Server Error');
  }
};

app.get('/', sendIndexWithDynamicOg);
app.get('/index.html', sendIndexWithDynamicOg);
app.use(sendIndexWithDynamicOg);

// Error handler without stack trace or secret leakage
app.use((_err, _req, res, _next) => {
  res.status(500).type('text/plain').send('Internal Server Error');
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT} (env=${process.env.NODE_ENV || 'development'})`);
});
