import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRichText, richTextToHtml, toggleRichBullets, toRoman, stripLegalNumber, normalizeLegalDoc, getLegalDoc, legalDocToHtml, parseLegalOutline } from '../src/security.js';
import { readAppSource } from './app-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Texto real del panel (RGPD) con viñetas mezcladas, espacios al final y líneas «en blanco» con espacios.
const RGPD = '- Responsable: Deltacor Properties, S.L.U. (CIF B87499216), Paseo de Hontanar , nº 1. \n \n- Finalidad: gestionar las solicitudes. \n\nLegitimación: medidas precontractuales (art. 6.1.b RGPD). \n\n* Destinatarios: la sociedad propietaria. \n\nDecisiones automatizadas: no se adoptan. \n\n• Derechos: acceso, por escrito a info@deltacor.es.\n\n* Puedes reclamar ante la AEPD (www.aepd.es).';

test('normalizeRichText: limpia espacios, unifica viñetas y líneas en blanco sin perder texto', () => {
  const n = normalizeRichText(RGPD);
  assert.doesNotMatch(n, / \n/, 'Sin espacios al final de línea');
  assert.doesNotMatch(n, /\n{3,}/, 'Como mucho una línea en blanco');
  assert.doesNotMatch(n, /^[*•] /m, 'Viñetas unificadas a «- »');
  assert.match(n, /^- Destinatarios:/m);
  assert.match(n, /Hontanar, nº 1\./, 'Quita el espacio antes de la coma');
  for (const frag of ['B87499216', 'art. 6.1.b RGPD', 'info@deltacor.es', 'www.aepd.es']) assert.ok(n.includes(frag), frag);
  assert.equal(normalizeRichText(n), n, 'Idempotente');
  assert.equal(normalizeRichText('  Hola  mundo\r\n\r\n\r\n\r\nAdiós​ '), 'Hola mundo\n\nAdiós');
});

test('richTextToHtml: viñetas y «Etiqueta:» seguidas forman una sola lista con la etiqueta en negrita', () => {
  const html = richTextToHtml(RGPD);
  assert.equal((html.match(/<ul class="rt-list">/g) || []).length, 1, html);
  assert.equal((html.match(/<li>/g) || []).length, 7);
  assert.match(html, /<li><strong>Legitimación:<\/strong> medidas/);
  assert.match(html, /<li><strong>Decisiones automatizadas:<\/strong> no se adoptan\.<\/li>/);
  assert.match(html, /<li>Puedes reclamar ante la AEPD/);
  assert.doesNotMatch(html, /<p>/);
});

test('richTextToHtml: párrafos, saltos de línea, listas numeradas y nada de HTML del usuario', () => {
  assert.equal(richTextToHtml('Uno\ndos\n\nTres'), '<p>Uno<br>dos</p><p>Tres</p>');
  assert.equal(richTextToHtml('Pasos:\n1. Elegir\n2) Solicitar'), '<p><strong>Pasos:</strong></p><ol class="rt-list"><li>Elegir</li><li>Solicitar</li></ol>');
  assert.equal(richTextToHtml('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(richTextToHtml('- <b>x</b>'), '<ul class="rt-list"><li>&lt;b&gt;x&lt;/b&gt;</li></ul>');
  assert.equal(richTextToHtml(''), '');
  // Una etiqueta suelta es un párrafo (no una lista); URLs y horas no son etiquetas
  assert.equal(richTextToHtml('Texto.\n\nContacto: info@deltacor.es\n\nOtro texto.'), '<p>Texto.</p><p><strong>Contacto:</strong> info@deltacor.es</p><p>Otro texto.</p>');
  assert.equal(richTextToHtml('https://deltacor.es'), '<p>https://deltacor.es</p>');
  assert.equal(richTextToHtml('Visitas de 10:30 a 12:00'), '<p>Visitas de 10:30 a 12:00</p>');
  assert.equal(richTextToHtml('En cumplimiento de la Ley 34/2002 (LSSI-CE), se informa: x'), '<p>En cumplimiento de la Ley 34/2002 (LSSI-CE), se informa: x</p>');
});

test('toggleRichBullets: pone y quita viñetas respetando las líneas en blanco', () => {
  assert.equal(toggleRichBullets('Uno\n\nDos'), '- Uno\n\n- Dos');
  assert.equal(toggleRichBullets('- Uno\n\n* Dos'), 'Uno\n\nDos');
  assert.equal(toggleRichBullets('- Uno\nDos'), '- Uno\n- Dos', 'Si alguna no tiene viñeta, se ponen a todas');
});

test('la web y el panel usan el mismo formato para aviso legal, quiénes somos y consejos', () => {
  const app = readAppSource(ROOT);
  const admin = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  const pre = fs.readFileSync(path.join(ROOT, 'scripts/prerender-home.mjs'), 'utf8');
  assert.match(app, /\$\('legalBox'\)\.innerHTML = legalDocToHtml\(getLegalDoc\(sc\)\)/);
  assert.match(app, /legalDoc: normalizeLegalDoc\(src\.legalDoc\)/, 'Lo que llega de Firestore se limpia');
  assert.match(app, /richTextToHtml\(b\.body\)/);
  assert.match(app, /\$\('quienesP1'\)\.innerHTML = richTextToHtml\(sc\.aboutP1\)/);
  assert.match(pre, /richTextToHtml\(t\)/);
  for (const id of ['scAboutP1', 'scAboutP2', 'bBody']) {
    assert.match(admin, new RegExp(`<textarea id="${id}"[^>]*data-rich`), id);
  }
  for (const k of ['aboutP1', 'aboutP2']) assert.match(admin, new RegExp(`${k}: normalizeRichText\\(`), k);
  assert.match(admin, /<textarea data-k="body" data-rich/, 'El texto de cada subtítulo usa el editor con formato');
  assert.match(admin, /const legalDoc = normalizeLegalDoc\(legalDraft\);/);
  assert.match(admin, /legalTitular: sc\.legalTitular,/, 'Los textos antiguos no se pierden al guardar');
  for (const id of ['legalEd', 'legalAddSec', 'legalPreviewBtn', 'legalImportTxt', 'legalImportBtn']) assert.match(admin, new RegExp(`id="${id}"`), id);
  assert.match(admin, /const bodyTxt = normalizeRichText\(\$\('bBody'\)\.value\)/);
  assert.match(admin, /enhanceRichTextareas\(\$\('siteContentForm'\)\)/);
});

test('aviso legal: títulos principales (I, II…) con subtítulos (1, 2…) numerados solos', () => {
  assert.deepEqual([1, 4, 5, 9, 14, 20].map(toRoman), ['I', 'IV', 'V', 'IX', 'XIV', 'XX']);
  assert.equal(stripLegalNumber('IV. Política de cookies'), 'Política de cookies');
  assert.equal(stripLegalNumber(' 2) Objeto y uso '), 'Objeto y uso');
  assert.equal(stripLegalNumber('1.3 - Datos'), 'Datos');
  assert.equal(stripLegalNumber('Mi título'), 'Mi título');
  assert.equal(stripLegalNumber('Ley 34/2002'), 'Ley 34/2002');
  const doc = [
    { title: 'I. Aviso legal', items: [{ title: '1. Titular y contacto', body: '- Responsable: Deltacor ' }, { title: 'Objeto y uso', body: 'Texto.' }] },
    { title: 'Política de privacidad', items: [{ title: '', body: 'Intro.' }, { title: 'Normativa y responsable', body: 'RGPD.' }, { title: '', body: '' }] },
    { title: '', items: [] },
    { title: '<script>x</script>', items: [{ title: '<b>', body: '<img onerror=1>' }] }
  ];
  const norm = normalizeLegalDoc(doc);
  assert.equal(norm.length, 3, 'Se quitan los apartados vacíos');
  assert.equal(norm[0].title, 'Aviso legal');
  assert.equal(norm[0].items[0].body, '- Responsable: Deltacor');
  assert.equal(norm[1].items.length, 2);
  const html = legalDocToHtml(doc);
  assert.match(html, /<h3>I\. Aviso legal<\/h3><h4>1\. Titular y contacto<\/h4>/);
  assert.match(html, /<h4>2\. Objeto y uso<\/h4>/);
  assert.match(html, /<h3>II\. Política de privacidad<\/h3><div class="rt"><p>Intro\.<\/p><\/div><h4>1\. Normativa y responsable<\/h4>/, 'Texto sin subtítulo no consume número');
  assert.match(html, /<h3>III\. &lt;script&gt;x&lt;\/script&gt;<\/h3><h4>1\. &lt;b&gt;<\/h4>/);
  assert.doesNotMatch(html, /<script|<img|<b>/);
  assert.equal(normalizeLegalDoc('nada').length, 0);
  assert.equal(normalizeLegalDoc(Array.from({ length: 50 }, () => ({ title: 'x' }))).length, 20, 'Límite de apartados');
});

test('aviso legal: sin apartados guardados se ven los tres textos antiguos', () => {
  const sc = { legalTitular: 'Titular.', legalRgpd: '- Responsable: X', legalCookies: 'Cookies.', legalDoc: [] };
  const doc = getLegalDoc(sc);
  assert.deepEqual(doc.map(s => s.title), ['Titularidad (LSSI-CE)', 'Protección de Datos Personales (RGPD y LOPDGDD)', 'Política de Cookies']);
  assert.match(legalDocToHtml(doc), /<h3>III\. Política de Cookies<\/h3><div class="rt"><p>Cookies\.<\/p><\/div>/);
  assert.equal(getLegalDoc({ ...sc, legalDoc: [{ title: 'Nuevo', items: [] }] })[0].title, 'Nuevo');
});

test('aviso legal: pegar el texto entero lo separa en títulos y subtítulos', () => {
  const txt = 'I. Aviso legal\n1. Titular y contacto\nDeltacor Properties S.L.\nD. Juan, administrador\n2. Objeto y uso\nPárrafo uno.\n\nPárrafo dos.\nII. Política de privacidad\n1. Normativa y responsable\nPasos:\n1. Escribir a info@deltacor.es.\n2. Esperar respuesta.\n1.2 Plazos\n12 meses de conservación\nIII) Cookies\nSolo técnicas.';
  const doc = parseLegalOutline(txt);
  assert.deepEqual(doc.map(s => s.title), ['Aviso legal', 'Política de privacidad', 'Cookies']);
  assert.deepEqual(doc[0].items.map(i => i.title), ['Titular y contacto', 'Objeto y uso']);
  assert.equal(doc[0].items[0].body, 'Deltacor Properties S.L.\nD. Juan, administrador', '«D.» no es un título');
  assert.equal(doc[0].items[1].body, 'Párrafo uno.\n\nPárrafo dos.');
  assert.deepEqual(doc[1].items.map(i => i.title), ['Normativa y responsable', 'Plazos'], 'Las listas numeradas con punto final siguen siendo texto');
  assert.match(doc[1].items[0].body, /^Pasos:\n1\. Escribir/);
  assert.equal(doc[1].items[1].body, '12 meses de conservación');
  assert.deepEqual(doc[2].items, [{ title: '', body: 'Solo técnicas.' }]);
  assert.deepEqual(parseLegalOutline('Solo un texto'), [{ title: '', items: [{ title: '', body: 'Solo un texto' }] }]);
});
