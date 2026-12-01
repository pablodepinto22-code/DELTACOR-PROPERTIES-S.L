import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { structureDescription, splitSentences } from '../src/units.js';
import { writeSeoPages } from '../scripts/seo-pages.mjs';

const REAL = 'Espectacular bajo con 2 jardines privativos (59 m² en total) y 2 terrazas en Residencial Cadmia (Obra Nueva). Exclusiva vivienda pasante en planta baja con 4 dormitorios, 2 baños completos y 1 aseo, diseñada para disfrutar tanto del interior como de sus amplios espacios exteriores. Cuenta con 90 m² útiles (126,05 m² construidos con zonas comunes; 142,75 m² construidos totales incluyendo terrazas), 2 jardines privativos que suman 59,33 m² y 2 terrazas con un total de 16,53 m². Distribución y estancias: Zona de día (Orientación Oeste - sol de tarde): Amplio y luminoso salón-comedor de más de 21 m² y cocina independiente con acceso directo a tendedero cubierto. Desde el salón se accede a la primera terraza y al jardín privado principal (35,21 m²), ideal como zona chill-out o comedor exterior. Zona de noche (Orientación Este - sol de mañana): Distribuidor independiente que da paso a 4 dormitorios con armarios empotrados. Baños: 2 baños completos más 1 aseo de cortesía junto al recibidor. Calidades y extras incluidos: Vivienda de obra nueva con Certificación Energética Clase A, garantizando máximo aislamiento térmico, acústico y ahorro energético. Incluye 2 plazas de garaje (n.º 51 y 52) y 1 trastero (n.º 14) en el precio. Ubicada en una zona residencial tranquila y bien comunicada en Avda. Abogados de Atocha, próxima a colegios, zonas verdes, comercios y transporte público.';

test('descripción real de SER-01: resumen corto y apartados ordenados', () => {
  const d = structureDescription(REAL);
  assert.ok(d.lead.startsWith('Espectacular bajo') && d.lead.endsWith('espacios exteriores.'), d.lead);
  assert.ok(d.lead.length <= 320);
  assert.equal(d.isLong, true);
  assert.deepEqual(d.sections.map(s => `${s.group ? '#' : ''}${s.title}`), [
    'Más detalles', '#Distribución y estancias', 'Zona de día', 'Zona de noche', 'Baños', 'Calidades y extras incluidos', 'Ubicación'
  ]);
  const dia = d.sections.find(s => s.title === 'Zona de día');
  assert.equal(dia.subtitle, 'Orientación Oeste - sol de tarde');
  assert.equal(dia.items.length, 2);
  const cal = d.sections.find(s => s.title === 'Calidades y extras incluidos');
  assert.equal(cal.items.length, 2, 'Separa «Clase A.» de «Incluye…»');
  assert.match(cal.items[1], /n\.º 51 y 52\) y 1 trastero \(n\.º 14\)/, 'No corta en «n.º»');
  assert.match(d.sections.at(-1).items[0], /Avda\. Abogados de Atocha/, 'No corta en «Avda.»');
  // No se pierde texto
  const all = [d.lead, ...d.sections.flatMap(s => s.items)].join(' ');
  for (const frag of ['126,05 m²', '35,21 m²', 'armarios empotrados', 'aseo de cortesía', 'transporte público']) assert.ok(all.includes(frag), frag);
});

test('textos cortos o sin apartados no se tocan', () => {
  assert.deepEqual(structureDescription('Piso luminoso de 2 dormitorios con terraza.'), { lead: 'Piso luminoso de 2 dormitorios con terraza.', sections: [], isLong: false });
  assert.deepEqual(structureDescription(''), { lead: '', sections: [], isLong: false });
  assert.equal(structureDescription('Visita de 10:30 a 12:00 cada día.').sections.length, 0, 'Las horas no son rótulos');
});

test('respeta saltos de línea y rótulos escritos por el admin', () => {
  const d = structureDescription('Ático con vistas.\nCocina: Equipada con electrodomésticos\nGaraje: Incluido en el precio');
  assert.equal(d.lead, 'Ático con vistas.');
  assert.deepEqual(d.sections.map(s => s.title), ['Cocina', 'Garaje']);
  assert.deepEqual(d.sections[1].items, ['Incluido en el precio.']);
});

test('splitSentences: abreviaturas, ordinales y clases energéticas', () => {
  assert.deepEqual(splitSentences('Clase A. Incluye garaje (n.º 51). En Avda. Abogados, c. Mayor 3. Aprox. 90 m². Fin.'),
    ['Clase A.', 'Incluye garaje (n.º 51).', 'En Avda. Abogados, c. Mayor 3.', 'Aprox. 90 m².', 'Fin.']);
});

test('la página SEO de la vivienda muestra la descripción por apartados', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-desc-'));
  writeSeoPages({ outDir: out, siteUrl: 'https://www.ejemplo.es/', catalog: { promos: [{ id: 'p', name: 'Residencial P', location: 'Móstoles', visible: true }], units: [{ ref: 'SER-01', promoId: 'p', active: true, st: 'D', h: 4, b: 3, m2: 126, r: 1500, desc: REAL }] } });
  const html = fs.readFileSync(path.join(out, 'viviendas/ser-01/index.html'), 'utf8');
  assert.match(html, /<h2>Descripción<\/h2>/);
  assert.match(html, /<h3>Zona de día <small>Orientación Oeste - sol de tarde<\/small><\/h3>/);
  assert.match(html, /<h3>Ubicación<\/h3>/);
});
