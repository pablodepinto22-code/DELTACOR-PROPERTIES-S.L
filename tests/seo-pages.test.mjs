import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  writeSeoPages, buildFullSitemapXml, decodeFirestoreFields, slugify, cityOf, isUnitListed, fetchPublicCatalog
} from '../scripts/seo-pages.mjs';

const SITE = 'https://www.ejemplo.es/';
// 1×1 WebP válido
const WEBP = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

const catalog = {
  promos: [
    { id: 'cadmia', name: 'Residencial Cadmia', location: 'Móstoles - El Soto', status: 'construccion', visible: true, order: 1, coverUrl: WEBP, delivery: 'Entrega 2027', summary: '22 viviendas' },
    { id: 'oculta', name: 'Promo Oculta', location: 'Madrid', visible: false },
    { id: 'borrada', name: 'Promo Borrada', location: 'Madrid', status: 'oculta' }
  ],
  units: [
    { ref: 'CAD-01', promoId: 'cadmia', active: true, st: 'D', tipoInmueble: 'piso', nombre: 'Tipología Brisa · 2D', h: 2, b: 1, m2: 70, r: 1000, pl: 2, portal: 'Portal A', ori: 'Sur', cee: 'A', t: true, g: true, customPhotos: [{ src: WEBP }] },
    { ref: 'CAD-02', promoId: 'cadmia', active: true, st: 'R', h: 3, b: 2, m2: 90, r: 1200 },
    { ref: 'CAD-03', promoId: 'cadmia', active: true, st: 'A', h: 3, r: 1100 },        // alquilada → no se publica
    { ref: 'CAD-04', promoId: 'cadmia', active: false, st: 'D', h: 2, r: 900 },         // inactiva
    { ref: 'CAD-05', promoId: 'cadmia', active: true, needsDetails: true, h: 2 },       // sin completar
    { ref: 'OCU-01', promoId: 'oculta', active: true, st: 'D', h: 2, r: 800 }           // promoción oculta
  ]
};

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
const ldBlocks = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));

test('genera listado, una página por promoción pública y por vivienda publicada (no alquiladas, ocultas ni inactivas)', () => {
  const out = tmp();
  const res = writeSeoPages({ outDir: out, siteUrl: SITE, catalog });
  assert.equal(res.promoCount, 1);
  assert.equal(res.unitCount, 2, 'Solo CAD-01 (disponible) y CAD-02 (reservada)');
  assert.deepEqual(res.urls.map(u => u.loc), [
    `${SITE}promociones/`, `${SITE}promociones/cadmia/`, `${SITE}viviendas/cad-01/`, `${SITE}viviendas/cad-02/`
  ]);
  for (const rel of ['promociones/index.html', 'promociones/cadmia/index.html', 'viviendas/cad-01/index.html', 'viviendas/cad-02/index.html']) {
    assert.ok(fs.existsSync(path.join(out, rel)), rel);
  }
  assert.ok(!fs.existsSync(path.join(out, 'viviendas/cad-03')), 'Alquilada no se publica');
  assert.ok(!fs.existsSync(path.join(out, 'promociones/oculta')), 'Promoción oculta no se publica');
  // Las fotos guardadas como data:URI se convierten en archivos reales
  assert.ok(fs.existsSync(path.join(out, 'promociones/cadmia/portada.webp')));
  assert.ok(fs.existsSync(path.join(out, 'viviendas/cad-01/foto-1.webp')));
});

test('cada vivienda tiene título, descripción, canonical y datos estructurados válidos', () => {
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog });
  const html = fs.readFileSync(path.join(out, 'viviendas/cad-01/index.html'), 'utf8');
  assert.match(html, /<title>Piso de 2 habitaciones en alquiler en Móstoles · 1\.000 €\/mes · CAD-01<\/title>/, 'Sin marca si no cabe');
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.ejemplo\.es\/viviendas\/cad-01\/">/);
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(desc.length <= 160 && /terraza/.test(desc) && /plaza de garaje/.test(desc), desc);
  assert.match(html, /href="https:\/\/www\.ejemplo\.es\/#ficha\/CAD-01"/, 'Botón a la ficha de la web');
  assert.doesNotMatch(html, /<script(?![^>]*application\/ld\+json)/, 'Sin JavaScript ejecutable (CSP estricta)');
  const [listing, crumbs] = ldBlocks(html);
  assert.equal(listing['@type'], 'RealEstateListing');
  assert.equal(listing.offers.price, 1000);
  assert.equal(listing.offers.priceSpecification.unitCode, 'MON');
  assert.equal(listing.about.numberOfRooms, 2);
  assert.equal(listing.about.floorSize.value, 70);
  assert.equal(listing.offers.availability, 'https://schema.org/InStock');
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.equal(crumbs.itemListElement.length, 4);
  const reserved = fs.readFileSync(path.join(out, 'viviendas/cad-02/index.html'), 'utf8');
  assert.equal(ldBlocks(reserved)[0].offers.availability, 'https://schema.org/LimitedAvailability');
});

test('la página de promoción enlaza sus viviendas y el listado incluye la organización', () => {
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog });
  const promo = fs.readFileSync(path.join(out, 'promociones/cadmia/index.html'), 'utf8');
  assert.match(promo, /<h1>Residencial Cadmia · Obra nueva en alquiler en Móstoles<\/h1>/, 'La obra nueva sigue presentándose como tal en su promoción');
  assert.match(promo, /href="https:\/\/www\.ejemplo\.es\/viviendas\/cad-01\/"/);
  assert.match(promo, /desde 1\.000 €\/mes/);
  assert.equal(ldBlocks(promo)[0]['@type'], 'ApartmentComplex');
  const hub = fs.readFileSync(path.join(out, 'promociones/index.html'), 'utf8');
  const types = ldBlocks(hub).map(b => b['@type']);
  assert.deepEqual(types, ['RealEstateAgent', 'ItemList', 'BreadcrumbList']);
});

test('sin datos (sin red) se genera igualmente el listado y nada se rompe', () => {
  const out = tmp();
  const res = writeSeoPages({ outDir: out, siteUrl: SITE, catalog: null });
  assert.equal(res.urls.length, 1);
  assert.ok(fs.existsSync(path.join(out, 'promociones/index.html')));
});

test('textos peligrosos se escapan (sin inyección de HTML ni de JSON-LD)', () => {
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog: { promos: [{ id: 'x', name: 'Promo <img src=x onerror=alert(1)></script>', location: 'Móstoles', visible: true }], units: [] } });
  const html = fs.readFileSync(path.join(out, 'promociones/x/index.html'), 'utf8');
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html.replace(/<\/script>\n/g, ''), /<\/script>(?!\s*<)/);
  ldBlocks(html); // el JSON sigue siendo válido
});

test('utilidades: sitemap, slugs, ciudad, Firestore REST', async () => {
  const xml = buildFullSitemapXml(SITE, [{ loc: `${SITE}promociones/`, priority: '0.9' }], '2026-12-01');
  assert.match(xml, /<loc>https:\/\/www\.ejemplo\.es\/<\/loc>[\s\S]*<lastmod>2026-12-01<\/lastmod>/);
  assert.equal((xml.match(/<url>/g) || []).length, 2);
  assert.equal(slugify('Residencial María Moliner · Fase 2'), 'residencial-maria-moliner-fase-2');
  assert.equal(cityOf('Móstoles - El soto'), 'Móstoles');
  assert.deepEqual(decodeFirestoreFields({ a: { booleanValue: false }, n: { integerValue: '5' }, l: { arrayValue: { values: [{ stringValue: 'x' }] } }, m: { mapValue: { fields: { k: { doubleValue: 1.5 } } } } }), { a: false, n: 5, l: ['x'], m: { k: 1.5 } });
  const promosById = new Map([['p', { id: 'p', visible: true }]]);
  assert.equal(isUnitListed({ ref: 'A', promoId: 'p', active: true, st: 'D' }, promosById), true);
  assert.equal(isUnitListed({ ref: 'A', promoId: 'p', active: true, st: 'A' }, promosById), false);
  // Paginación de la API REST de Firestore
  const pages = {
    promociones: [{ documents: [{ fields: { id: { stringValue: 'p1' } } }], nextPageToken: 't' }, { documents: [{ fields: { id: { stringValue: 'p2' } } }] }],
    viviendas: [{}]
  };
  const fetchImpl = async url => {
    const col = url.includes('/promociones?') ? 'promociones' : 'viviendas';
    return { ok: true, json: async () => pages[col].shift() };
  };
  const cat = await fetchPublicCatalog({ projectId: 'p', apiKey: 'k', fetchImpl });
  assert.deepEqual(cat.promos.map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(cat.units, []);
});

test('títulos: nunca se recortan a mitad de la marca', async () => {
  const { seoTitle } = await import('../scripts/seo-pages.mjs');
  assert.equal(seoTitle('Residencial Cadmia · Obra nueva en alquiler en Móstoles'), 'Residencial Cadmia · Obra nueva en alquiler en Móstoles | Deltacor Properties'.length <= 70 ? 'Residencial Cadmia · Obra nueva en alquiler en Móstoles | Deltacor Properties' : 'Residencial Cadmia · Obra nueva en alquiler en Móstoles');
  assert.doesNotMatch(seoTitle('Residencial Cadmia II - SERENCOR · Obra nueva en alquiler en Móstoles'), /Deltacor…|\| Delta/);
  assert.equal(seoTitle('Corto'), 'Corto | Deltacor Properties');
});

test('viviendas independientes (sin promoción): tienen su página y aparecen en el listado', async () => {
  const { SIN_PROMO_ID } = await import('../src/units.js');
  const out = tmp();
  const res = writeSeoPages({ outDir: out, siteUrl: SITE, catalog: { promos: [], units: [
    { ref: 'SUE-01', promoId: SIN_PROMO_ID, ubicacion: 'Calle Mayor 3, Alcorcón', active: true, st: 'D', tipoInmueble: 'piso', nombre: 'Piso centro', h: 2, b: 1, m2: 70, r: 900 }
  ] } });
  assert.equal(res.unitCount, 1);
  const html = fs.readFileSync(path.join(out, 'viviendas/sue-01/index.html'), 'utf8');
  assert.match(html, /Piso de 2 habitaciones en alquiler en Calle Mayor 3/);
  assert.doesNotMatch(html, /obra nueva en alquiler en Calle/, 'No se presenta como obra nueva');
  assert.match(html, /<span class="tag">Vivienda independiente<\/span>/);
  assert.equal(ldBlocks(html)[0].about.address.streetAddress, 'Calle Mayor 3, Alcorcón');
  const hub = fs.readFileSync(path.join(out, 'promociones/index.html'), 'utf8');
  assert.match(hub, /href="https:\/\/www\.ejemplo\.es\/viviendas\/sue-01\/"/);
});

test('orientación general: listado de pisos, casas y naves; «obra nueva» solo en promociones que lo son', () => {
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog: { promos: [
    { id: 'cadmia', name: 'Residencial Cadmia', location: 'Móstoles', status: 'construccion', visible: true },
    { id: 'usadas-getafe', name: 'Pisos Getafe', location: 'Getafe', status: 'usada', visible: true }
  ], units: [
    { ref: 'GET-01', promoId: 'usadas-getafe', active: true, st: 'D', tipoInmueble: 'piso', h: 3, b: 1, m2: 80, r: 900 }
  ] } });
  const hub = fs.readFileSync(path.join(out, 'promociones/index.html'), 'utf8');
  assert.match(hub, /<title>Promociones y viviendas en alquiler en Madrid \| Deltacor Properties<\/title>/);
  assert.match(hub, /<h1>Promociones y viviendas en alquiler<\/h1>/);
  assert.doesNotMatch(hub, /Promociones de obra nueva en alquiler en Móstoles/);
  const usada = fs.readFileSync(path.join(out, 'promociones/usadas-getafe/index.html'), 'utf8');
  assert.match(usada, /<h1>Pisos Getafe · Inmuebles en alquiler en Getafe<\/h1>/);
  assert.doesNotMatch(usada, /obra nueva/i, 'Una promoción de usados no se anuncia como obra nueva');
  const piso = fs.readFileSync(path.join(out, 'viviendas/get-01/index.html'), 'utf8');
  assert.match(piso, /Piso en alquiler en Getafe/);
  assert.doesNotMatch(piso, /de obra nueva/);
  const ld = ldBlocks(hub)[0];
  assert.deepEqual(ld.areaServed, { '@type': 'AdministrativeArea', name: 'Comunidad de Madrid' });
  assert.equal(cityOf(''), 'Madrid', 'Sin ubicación: Madrid, no Móstoles');
});

test('el estado de cada promoción es el mismo que muestra la web (no la etiqueta libre guardada)', async () => {
  const { promoStatusText } = await import('../scripts/seo-pages.mjs');
  assert.equal(promoStatusText({ status: 'construccion' }), 'En preparación');
  assert.equal(promoStatusText({ status: 'activa', isNew: true, badge: 'EN CONSTRUCCIÓN' }), 'NUEVA · Obra nueva', 'Ignora una etiqueta antigua guardada');
  assert.equal(promoStatusText({ status: 'usada' }), 'Usadas');
  assert.equal(promoStatusText({ status: 'activa' }), 'En comercialización');
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog: { promos: [
    { id: 'cadmia', name: 'Residencial Cadmia', location: 'Móstoles', status: 'activa', isNew: true, badge: 'EN CONSTRUCCIÓN', visible: true },
    { id: 'mm', name: 'María Moliner', location: 'Móstoles', status: 'construccion', delivery: 'Próximamente · En construcción', visible: true }
  ], units: [] } });
  const cad = fs.readFileSync(path.join(out, 'promociones/cadmia/index.html'), 'utf8');
  assert.match(cad, /<span class="tag">NUEVA · Obra nueva<\/span>/);
  const mm = fs.readFileSync(path.join(out, 'promociones/mm/index.html'), 'utf8');
  assert.match(mm, /<span class="tag">En preparación<\/span>/);
  assert.match(mm, /Próximamente · En preparación/);
  assert.doesNotMatch(cad + mm, /construcción/i);
});

test('páginas SEO: planta baja muestra «Bajo» (no «0ª») y viviendas no libres indican su estado real', () => {
  const out = tmp();
  writeSeoPages({ outDir: out, siteUrl: SITE, catalog: { promos: [
    { id: 'cadmia', name: 'Residencial Cadmia', location: 'Móstoles', status: 'activa', visible: true }
  ], units: [
    { ref: 'CAD-00', promoId: 'cadmia', active: true, st: 'R', tipoInmueble: 'piso', pl: 0, h: 2, b: 1, m2: 68, r: 920 },
    { ref: 'CAD-01', promoId: 'cadmia', active: true, st: 'P', tipoInmueble: 'piso', pl: 2, h: 3, b: 2, m2: 90, r: 1150 }
  ] } });
  const promoHtml = fs.readFileSync(path.join(out, 'promociones/cadmia/index.html'), 'utf8');
  assert.match(promoHtml, /<h2>Viviendas de la promoción<\/h2>/);
  assert.doesNotMatch(promoHtml, /<h2>Viviendas disponibles<\/h2>/);
  assert.match(promoHtml, /Reservada/);
  assert.match(promoHtml, /Próximamente/);
  assert.match(promoHtml, /2 viviendas publicadas/);

  const bajoHtml = fs.readFileSync(path.join(out, 'viviendas/cad-00/index.html'), 'utf8');
  assert.match(bajoHtml, /<li><b>Bajo<\/b><span>Planta<\/span><\/li>/);
  assert.doesNotMatch(bajoHtml, /<b>0ª<\/b>/);
});

