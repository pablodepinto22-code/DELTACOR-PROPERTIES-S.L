/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Primitivas de seguridad y validación (src/security.js)
   Módulo puro (sin dependencia del DOM) apto para navegador y pruebas unitarias.
   ========================================================================== */

export function sha256Hex(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  const K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

const HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => HTML_ESCAPE_MAP[c]);

export function isSafeHttpUrl(raw, allowedHosts = null) {
  const s = String(raw || '').trim();
  if (!s || /[\s"'<>]/.test(s)) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (Array.isArray(allowedHosts) && allowedHosts.length) {
      const host = u.hostname.toLowerCase();
      return allowedHosts.some(h => host === h || host.endsWith('.' + h));
    }
    return true;
  } catch {
    return false;
  }
}

// Elimina parámetros de rastreo/compartición de Instagram (?knvt=, ?igsh=, ?igshid=, etc.)
// para evitar que al abrir el enlace aparezca «Compartido por @cuenta_personal».
export function cleanInstagramUrl(raw) {
  const s = String(raw || '').trim();
  if (!isSafeHttpUrl(s)) return '';
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase();
    if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
      u.search = '';
      u.hash = '';
      return u.toString();
    }
    return s;
  } catch {
    return '';
  }
}

export function isSafeMapUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'www.openstreetmap.org' || host === 'openstreetmap.org' || host === 'www.google.com' || host === 'maps.google.com';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(src) {
  const s = String(src || '').trim();
  if (!s || /[\s"'<>]/.test(s)) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
  if (/^\.\/[a-zA-Z0-9._/-]+\.(png|jpe?g|webp)$/i.test(s) && !s.includes('..')) return true;
  return isSafeHttpUrl(s);
}

// Mitigación OWASP ampliada contra CSV / Formula Injection (=, +, -, @, |, TAB, CR, LF y espacios Unicode iniciales)
export function sanitizeSheetCell(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val ?? '').replace(/\u0000/g, '');
  return /^[\s\u00A0\u200B-\u200D\uFEFF]*[=+\-@|\t\r\n]/.test(s) ? "'" + s : s;
}

export function sanitizeSheetName(name) {
  return String(name || 'Residencial Cadmia')
    .replace(/[:\\/?*\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 95) || 'Residencial Cadmia';
}

export function normalizeDocNumber(value, docType = '') {
  let clean = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s.\-\/]+/g, '');
  if (/^ES([0-9XYZ][0-9]{6,7}[A-Z])$/.test(clean)) clean = clean.slice(2);
  if (docType !== 'Pasaporte') {
    if (/^[0-9]{7}[A-Z]$/.test(clean)) clean = '0' + clean;
    else if (/^[XYZ][0-9]{6}[A-Z]$/.test(clean)) clean = clean[0] + '0' + clean.slice(1);
  }
  return clean;
}

export function isValidDniNie(value) {
  const str = normalizeDocNumber(value);
  if (!/^[0-9XYZ][0-9]{7}[A-Z]$/.test(str)) return false;
  const niePrefix = { X: '0', Y: '1', Z: '2' };
  const numStr = (niePrefix[str[0]] || str[0]) + str.slice(1, 8);
  const letters = 'TRWAGMYFPDXBNJZSQVHLCKE';
  return letters[parseInt(numStr, 10) % 23] === str[8];
}

export function isFlexibleDocValid(value, docType = '') {
  const clean = normalizeDocNumber(value, docType);
  if (!/^[A-Z0-9]{5,20}$/.test(clean)) return false;
  const digits = (clean.match(/[0-9]/g) || []).length;
  return digits >= 4;
}

export function isValidPhone(raw) {
  const digits = String(raw || '').replace(/[\s().-]/g, '');
  return /^\+?\d{9,15}$/.test(digits);
}

export function isValidEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return s.length >= 5 && s.length <= 180 && !/[\r\n\u0000]/.test(s) && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

export function parseEsDateMs(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso) {
    return Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +(iso[4] || 0), +(iso[5] || 0), +(iso[6] || 0));
  }
  // Acepta año de 4 o 2 cifras: toLocaleString('es-ES', { dateStyle: 'short' }) genera "29/11/26, 16:01"
  const es = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (es) {
    const year = es[3].length === 2 ? 2000 + Number(es[3]) : Number(es[3]);
    return Date.UTC(year, +es[2] - 1, +es[1], +(es[4] || 0), +(es[5] || 0), +(es[6] || 0));
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

export function isClientAreaHash(h) {
  const s = String(h || '').replace(/^#/, '');
  return s === 'area-clientes' || s.startsWith('area-clientes/') || s === 'mi-solicitud' || s.startsWith('mi-solicitud/');
}

const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
export function isAllowedImageExtension(filename) {
  const name = String(filename || '').trim();
  if (!name) return true; // Blobs sintéticos sin nombre se validan por magic bytes
  return ALLOWED_IMAGE_EXT_RE.test(name) && !name.includes('\0');
}

// Verifica cabecera binaria real (magic bytes) para rechazar archivos ejecutables, SVG o HTML renombrados como JPG/PNG/WebP
export function verifyImageMagicBytes(input) {
  if (!input) return null;
  const bytes = input instanceof Uint8Array
    ? input
    : (input instanceof ArrayBuffer ? new Uint8Array(input) : null);
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateImageDimensions(width, height, maxDim = 12000, maxPixels = 40_000_000) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return false;
  if (w > maxDim || h > maxDim) return false;
  if (w * h > maxPixels) return false;
  return true;
}
