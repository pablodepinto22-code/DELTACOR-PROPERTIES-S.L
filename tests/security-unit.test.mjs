import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  BOOTSTRAP_ADMIN_HASHES,
  ALLOWED_ROUTES,
  DEFAULT_INTEGRATIONS,
  resolveWeb3FormsKey
} from '../src/config.js';
import {
  sha256Hex,
  esc,
  isSafeHttpUrl,
  cleanInstagramUrl,
  isSafeMapUrl,
  isSafeImageSrc,
  sanitizeSheetCell,
  sanitizeSheetName,
  normalizeDocNumber,
  isValidDniNie,
  isFlexibleDocValid,
  isValidPhone,
  isValidEmail,
  parseEsDateMs,
  isClientAreaHash,
  isAllowedImageExtension,
  verifyImageMagicBytes,
  validateImageDimensions
} from '../src/security.js';
import {
  normSolStatus,
  getSolOverallStatus,
  getSolLifecycle,
  partitionSolicitudes
} from '../src/solicitations.js';

test('sha256Hex matches Node crypto SHA-256 and bootstrap hashes exclude legacy admin@invercor.es', () => {
  const sample = 'deltacor.properties@gmail.com';
  const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
  const secondAdmin = crypto.createHash('sha256').update('estrella.deltacorproperties@gmail.com', 'utf8').digest('hex');
  const removedLegacy = crypto.createHash('sha256').update('admin@invercor.es', 'utf8').digest('hex');
  assert.equal(sha256Hex(sample), expected);
  assert.equal(BOOTSTRAP_ADMIN_HASHES.length, 2);
  assert.equal(BOOTSTRAP_ADMIN_HASHES.includes(expected), true);
  assert.equal(BOOTSTRAP_ADMIN_HASHES.includes(secondAdmin), true);
  assert.equal(BOOTSTRAP_ADMIN_HASHES.includes(removedLegacy), false, 'Legacy admin@invercor.es hash must be removed');
  assert.equal(sha256Hex(''), crypto.createHash('sha256').update('').digest('hex'));
});

test('esc neutralizes HTML/attribute XSS vectors', () => {
  assert.equal(esc('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(esc(`' onmouseover='alert(1)`), '&#39; onmouseover=&#39;alert(1)');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
});

test('isSafeHttpUrl blocks dangerous protocols and enforces host allowlists', () => {
  assert.equal(isSafeHttpUrl('https://script.google.com/macros/s/abc/exec', ['script.google.com']), true);
  assert.equal(isSafeHttpUrl('https://sub.docs.google.com/spreadsheets/d/1', ['docs.google.com']), true);
  assert.equal(isSafeHttpUrl('https://evil-script.google.com/exec', ['script.google.com']), false);
  assert.equal(isSafeHttpUrl('https://script.google.com.evil.com/exec', ['script.google.com']), false);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHttpUrl('https://example.com/" onclick="alert(1)'), false);
});

test('cleanInstagramUrl strips personal share/tracking params from Instagram links', () => {
  assert.equal(
    cleanInstagramUrl('https://www.instagram.com/deltacor.properties?knvt=a2lycWp6Y2NqbWt0'),
    'https://www.instagram.com/deltacor.properties'
  );
  assert.equal(
    cleanInstagramUrl('https://www.instagram.com/deltacor.properties/?igsh=MTIzNDU2&utm_source=ig_web_copy_link'),
    'https://www.instagram.com/deltacor.properties/'
  );
  assert.equal(
    cleanInstagramUrl('https://instagram.com/deltacor.properties?igshid=abc#top'),
    'https://instagram.com/deltacor.properties'
  );
  assert.equal(cleanInstagramUrl('javascript:alert(1)'), '');
  assert.equal(cleanInstagramUrl(''), '');
});

test('isSafeMapUrl allows only HTTPS OpenStreetMap and Google Maps', () => {
  assert.equal(isSafeMapUrl('https://www.openstreetmap.org/export/embed.html?bbox=1'), true);
  assert.equal(isSafeMapUrl('https://maps.google.com/?q=Mostoles'), true);
  assert.equal(isSafeMapUrl('http://www.openstreetmap.org/'), false);
  assert.equal(isSafeMapUrl('https://evil.example.com/map'), false);
  assert.equal(isSafeMapUrl('javascript:alert(1)'), false);
});

test('isSafeImageSrc blocks SVG data URLs, JS schemes, and path traversal', () => {
  assert.equal(isSafeImageSrc('./assets/demo/fachada_residencial_cadmia.webp'), true);
  assert.equal(isSafeImageSrc('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);
  assert.equal(isSafeImageSrc('https://cdn.example.com/photo.jpg'), true);
  assert.equal(isSafeImageSrc('data:image/svg+xml;base64,PHN2Zy8+'), false);
  assert.equal(isSafeImageSrc('./../firestore.rules.png'), false);
  assert.equal(isSafeImageSrc('javascript:alert(1)'), false);
});

test('sanitizeSheetCell neutralizes OWASP CSV / Formula Injection variants', () => {
  assert.equal(sanitizeSheetCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeSheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSheetCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(sanitizeSheetCell('|calc'), "'|calc");
  assert.equal(sanitizeSheetCell('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeSheetCell('\u200B=HYPERLINK("https://evil.com")'), "'\u200B=HYPERLINK(\"https://evil.com\")");
  assert.equal(sanitizeSheetCell('\u00A0+IMPORTXML("https://evil.com","//a")'), "'\u00A0+IMPORTXML(\"https://evil.com\",\"//a\")");
  assert.equal(sanitizeSheetCell('Ana\u0000Pérez'), 'AnaPérez');
  assert.equal(sanitizeSheetCell('María López'), 'María López');
  assert.equal(sanitizeSheetCell(1250), 1250);
  assert.equal(sanitizeSheetCell(Number.NaN), 0);
});

test('sanitizeSheetName strips illegal Google Sheets characters', () => {
  assert.equal(sanitizeSheetName('Promo: [A/B]? *Test*'), 'Promo A B Test');
  assert.equal(sanitizeSheetName(''), 'Residencial Cadmia');
});

test('DNI/NIE, flexible document, phone and email validators work accurately', () => {
  assert.equal(normalizeDocNumber('12.345.678-z', 'DNI'), '12345678Z');
  assert.equal(isValidDniNie('12345678Z'), true);
  assert.equal(isValidDniNie('12345678A'), false);
  assert.equal(isValidDniNie('X1234567L'), true);
  assert.equal(isFlexibleDocValid('AA123456', 'Pasaporte'), true);
  assert.equal(isFlexibleDocValid('AB', 'Pasaporte'), false);
  assert.equal(isValidPhone('+34 612 345 678'), true);
  assert.equal(isValidPhone('12345'), false);
  assert.equal(isValidEmail('cliente@ejemplo.es'), true);
  assert.equal(isValidEmail('bad\r\n@ejemplo.es'), false);
  assert.equal(isValidEmail('sin-arroba.es'), false);
});

test('image upload magic-byte, extension, and pixel-bomb guards reject malicious files', () => {
  // Extension allowlist
  assert.equal(isAllowedImageExtension('salon.webp'), true);
  assert.equal(isAllowedImageExtension('fachada.JPG'), true);
  assert.equal(isAllowedImageExtension('vector.svg'), false);
  assert.equal(isAllowedImageExtension('shell.php'), false);
  assert.equal(isAllowedImageExtension('image.jpg.html'), false);
  assert.equal(isAllowedImageExtension('fake.jpg\0.png'), false);

  // Magic bytes
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const fakeSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const fakeExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0, 0, 0, 0x04, 0, 0, 0]);

  assert.equal(verifyImageMagicBytes(jpeg), 'image/jpeg');
  assert.equal(verifyImageMagicBytes(png), 'image/png');
  assert.equal(verifyImageMagicBytes(webp), 'image/webp');
  assert.equal(verifyImageMagicBytes(fakeSvg), null);
  assert.equal(verifyImageMagicBytes(fakeExe), null);
  assert.equal(verifyImageMagicBytes(new Uint8Array([0xff, 0xd8])), null);

  // Pixel bomb guard
  assert.equal(validateImageDimensions(1920, 1080), true);
  assert.equal(validateImageDimensions(0, 100), false);
  assert.equal(validateImageDimensions(13000, 100), false);
  assert.equal(validateImageDimensions(8000, 6000), false); // 48MP > 40MP
});

test('solicitation lifecycle, partition, date parsing, and client-area routes', () => {
  assert.equal(normSolStatus('Pre-aprobada'), 'Aprobado');
  assert.equal(normSolStatus('No aprobada'), 'Rechazada');
  assert.equal(normSolStatus('En estudio'), 'En revisión');

  const unitMap = new Map([
    ['REF-01', { ref: 'REF-01', st: 'D' }],
    ['REF-45', { ref: 'REF-45', st: 'A' }],
  ]);
  const findUnit = ref => unitMap.get(ref);

  const activeSol = { id: 'SOL-ACT1', selecciones: [{ ref: 'REF-01', estado: 'En revisión' }] };
  const soldSol = { id: 'SOL-SLD1', selecciones: [{ ref: 'REF-01', estado: 'Vendido' }] };
  const goneUnitSol = { id: 'SOL-GNE1', selecciones: [{ ref: 'REF-45', estado: 'En revisión' }] };
  const archivedSol = { id: 'SOL-ARC1', archived: true, archiveReason: 'Rechazada', selecciones: [{ ref: 'REF-01', estado: 'En revisión' }] };

  assert.equal(getSolOverallStatus(activeSol), 'En revisión');
  assert.equal(getSolOverallStatus(archivedSol), 'Rechazada');
  assert.equal(getSolLifecycle(activeSol, findUnit).isPast, false);
  assert.equal(getSolLifecycle(soldSol, findUnit).isPast, true);
  assert.equal(getSolLifecycle(goneUnitSol, findUnit).isPast, true);
  assert.equal(getSolLifecycle(goneUnitSol, findUnit).kind, 'closed');

  const { active, past } = partitionSolicitudes([activeSol, soldSol, goneUnitSol, archivedSol], findUnit);
  assert.deepEqual(active.map(s => s.id), ['SOL-ACT1']);
  assert.deepEqual(past.map(s => s.id), ['SOL-SLD1', 'SOL-GNE1', 'SOL-ARC1']);

  assert.ok(parseEsDateMs('27/11/2026 14:30') > parseEsDateMs('26/11/2026 10:00'));
  assert.equal(isClientAreaHash('#area-clientes/historial'), true);
  assert.equal(isClientAreaHash('#mi-solicitud'), true);
  assert.equal(isClientAreaHash('#admin'), false);
  assert.equal(ALLOWED_ROUTES.has('area-clientes'), true);
  assert.equal(resolveWeb3FormsKey('c05241c5-d58b-4fc9-8cb0-6dc3525388b9'), DEFAULT_INTEGRATIONS.web3formsKey);
});
