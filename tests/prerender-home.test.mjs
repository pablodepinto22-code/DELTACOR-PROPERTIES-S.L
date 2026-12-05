import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  renderHomeSnapshot, injectHomeSnapshot, heroTagFor, heroTitleHtml, heroUnitsBtnLabel, coverSig, DEFAULT_HERO, DEMO_COVER
} from '../scripts/prerender-home.mjs';
import { buildStatic } from '../scripts/build-static.mjs';
import { readAppSource } from './app-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appJs = readAppSource(ROOT);
const css = fs.readFileSync(path.join(ROOT, 'assets/css/styles.css'), 'utf8');
const indexSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const WEBP = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

const catalog = {
  promos: [
    { id: 'cadmia', name: 'Residencial Cadmia - INVERCOR', location: 'Móstoles', status: 'activa', isNew: true, isFeatured: true, visible: true, order: 3, coverUrl: WEBP, delivery: 'Obra nueva · Alquiler directo', summary: 'Promoción en Móstoles.' },
    { id: 'serencor', name: 'Residencial <Serencor>', location: 'Móstoles - El soto', status: 'construccion', visible: true, order: 1, summary: '22 viviendas' },
    { id: 'oculta', name: 'Promo Oculta', location: 'Madrid', visible: false }
  ],
  units: [
    { ref: 'INV-01', promoId: 'cadmia', active: true, st: 'D', h: 2, r: 1000, portal: 'Portal 1' },
    { ref: 'INV-02', promoId: 'cadmia', active: true, st: 'R', h: 3, r: 1200, portal: 'Portal 2' },
    { ref: 'INV-03', promoId: 'cadmia', active: false, st: 'D', h: 4, r: 1500 }
  ],
  siteContent: {
    heroTitle: 'Tu nuevo hogar con Deltacor Properties',
    heroSubtitle: 'Alquiler directo <sin intermediarios>.',
    aboutTitle: 'Quiénes somos',
    aboutP1: 'Somos Deltacor Properties S.L.U.',
    aboutBullets: [{ lead: 'Trato directo:', text: 'sin honorarios.' }],
    officeEmail: 'info@ejemplo.es',
    whatsappPhone: '+34 600 00 00 00',
    instagramUrl: 'https://www.instagram.com/deltacor.properties?knvt=PERSONAL'
  }
};

test('portada pre-generada: titular, foto destacada, promociones públicas, quiénes somos y contacto', () => {
  const covers = new Map([['cadmia', 'https://deltacor.es/promociones/cadmia/portada.webp']]);
  const html = renderHomeSnapshot({ catalog, covers, siteUrl: 'https://deltacor.es/' });
  assert.match(html, /<section class="view on" id="v-inicio" data-prerender>/);
  assert.match(html, /<span class="tag new-launch" id="heroTag">ALQUILER DIRECTO · SIN INTERMEDIARIOS<\/span>/, 'Etiqueta general, no de la promoción');
  assert.match(html, /<h1 id="heroTitle">Tu nuevo hogar con <em>Deltacor Properties<\/em><\/h1>/);
  assert.match(html, /<p id="heroDesc">Alquiler directo &lt;sin intermediarios&gt;\.<\/p>/, 'Textos escapados');
  assert.match(html, /id="heroBtnUnits" href="#viviendas">Explorar viviendas</, 'El botón no muestra el número de viviendas');
  // Foto: ruta relativa (vale en el dominio y en github.io) y firma para que app.js no la repinte
  assert.match(html, new RegExp(`<img src="\\./promociones/cadmia/portada\\.webp" alt="Residencial Cadmia - INVERCOR" decoding="async" fetchpriority="high" data-cover-of="cadmia" data-cover-sig="${coverSig(WEBP)}">`));
  assert.match(html, /<span class="ref-badge">1 libres · Móstoles<\/span>/);
  assert.match(html, /<small>Obra nueva · Alquiler directo · 2 viviendas activas · 2·3 dorm\.<\/small>/);
  // Promociones públicas en el orden de la web, con enlace a su página; sin la oculta
  const names = [...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]);
  assert.deepEqual(names, ['Residencial &lt;Serencor&gt;', 'Residencial Cadmia - INVERCOR']);
  assert.match(html, /href="promociones\/serencor\/">Ver promoción</);
  assert.doesNotMatch(html, /Promo Oculta/);
  assert.match(html, new RegExp(`<img src="${DEMO_COVER.replace(/\./g, '\\.')}" alt="Residencial &lt;Serencor&gt;"`), 'Sin portada: la foto de demostración, como la web');
  // Quiénes somos y contacto, con Instagram limpio
  assert.match(html, /<h2>Quiénes somos<\/h2><p>Somos Deltacor Properties S\.L\.U\.<\/p><ul><li><b>Trato directo:<\/b> sin honorarios\.<\/li><\/ul>/);
  assert.match(html, /href="mailto:info@ejemplo\.es"/);
  assert.match(html, /href="https:\/\/wa\.me\/34600000000"/);
  assert.match(html, /href="https:\/\/www\.instagram\.com\/deltacor\.properties"/);
  assert.doesNotMatch(html, /knvt/);
  assert.doesNotMatch(html, /<script|on[a-z]+=/i, 'Sin JavaScript ni manejadores inline (CSP)');
});

test('sin datos no se genera nada y se mantiene «Cargando…»', () => {
  assert.equal(renderHomeSnapshot({ catalog: null }), '');
  assert.equal(injectHomeSnapshot(indexSrc, ''), indexSrc);
});

test('inserción en index.html: «Cargando…» queda oculto salvo en enlaces profundos', () => {
  const out = injectHomeSnapshot(indexSrc, '<section data-prerender>X</section>');
  assert.match(out, /<main id="app"><div class="app-boot app-boot-pre" aria-busy="true"[^>]* hidden><div class="app-boot-inner">[\s\S]*?Cargando Deltacor Properties…<\/span><\/div><\/div><section data-prerender>X<\/section><\/main>/);
  assert.throws(() => injectHomeSnapshot('<main id="app"></main>', '<section>X</section>'), /app-boot/);
  // Script del <head>: marca #viviendas, #ficha/… (no la portada) y el CSS oculta la portada pre-generada
  const inline = indexSrc.match(/<script>(try\{if\(\/\^#\(\?!inicio\$\)\.\/[\s\S]*?)<\/script>/)[1];
  const deep = hash => { const cls = new Set(); new Function('location', 'document', inline)({ hash }, { documentElement: { classList: { add: c => cls.add(c) }, setAttribute() {} }, getElementById: () => null }); return cls.has('deep-link'); };
  assert.equal(deep(''), false);
  assert.equal(deep('#'), false);
  assert.equal(deep('#inicio'), false);
  assert.equal(deep('#viviendas'), true);
  assert.equal(deep('#ficha/INV-09'), true);
  assert.match(css, /\.deep-link \[data-prerender\]\{display:none\}/);
  assert.match(css, /\.deep-link \.app-boot-pre\[hidden\]\{display:grid!important\}/, 'Gana a [hidden]{display:none!important}');
});

test('las reglas copiadas siguen alineadas con app.js', () => {
  // Textos de portada por defecto compartidos (src/config.js) y misma migración de textos antiguos
  assert.match(appJs, /  heroTag: DEFAULT_HERO_TEXTS\.heroTag,\n  heroTitle: DEFAULT_HERO_TEXTS\.heroTitle,\n  heroSubtitle: DEFAULT_HERO_TEXTS\.heroSubtitle,/);
  assert.match(appJs, /const src = raw && typeof raw === 'object' \? modernizeHeroTexts\(raw\) : \{\};/);
  for (const n of [0, 1, 5]) assert.ok(appJs.includes(heroUnitsBtnLabel(n).replace(/\d+/, '${n}')), `Botón: ${heroUnitsBtnLabel(n)}`);
  assert.match(appJs, /return pub\.find\(p => p\.isFeatured\) \|\| pub\.find\(p => p\.isNew\) \|\| pub\[0\];/);
  assert.match(appJs, /if \(\$\('heroTag'\) && !HOME_AWAITING_CLOUD\) \$\('heroTag'\)\.textContent = sc\.heroTag;/, 'Etiqueta = la del panel');
  assert.match(appJs, /if \(\$\('heroTag'\)\) \$\('heroTag'\)\.textContent = sc\.heroTag;/);
  assert.doesNotMatch(appJs, /'NUEVA PROMOCIÓN · OBRA NUEVA'/, 'La etiqueta ya no depende de la promoción destacada');
  assert.equal(heroTagFor({ heroTag: 'MI ETIQUETA' }), 'MI ETIQUETA', 'Etiqueta personalizada (como app.js)');
  assert.equal(heroTagFor({}), DEFAULT_HERO.tag);
  assert.equal(heroTitleHtml('Sin marca <b>'), 'Sin marca &lt;b&gt;');
  // Misma firma de imagen en el build y en el navegador
  const fnBuild = String(coverSig).replace(/^function coverSig/, '');
  const fnApp = appJs.match(/function coverSig(\(src\) \{[\s\S]*?\n\})/)[1];
  assert.equal(fnApp.replace(/\s+/g, ''), fnBuild.replace(/\s+/g, ''));
});

test('app.js reutiliza la portada pre-generada y no la repinta con datos provisionales', () => {
  assert.match(appJs, /function readPrerenderedHome\(\) \{\n  const root = document\.querySelector\('#app \[data-prerender\]'\);/);
  assert.match(appJs, /<span class="tag new-launch" id="heroTag">\$\{esc\(pre\?\.tag \|\| DEFAULT_HERO_TEXTS\.heroTag\)\}<\/span>/, 'Textos reutilizados (escapados)');
  assert.match(appJs, /<h1 id="heroTitle">\$\{heroTitleHtml\(pre\?\.title \|\| DEFAULT_HERO_TEXTS\.heroTitle\)\}<\/h1>/);
  assert.match(appJs, /<p id="heroDesc">\$\{esc\(pre\?\.desc \|\| DEFAULT_HERO_TEXTS\.heroSubtitle\)\}<\/p>/);
  assert.match(appJs, /<div class="hero-visual" id="homeHeroVisual">\$\{pre\?\.visualHtml \|\| ''\}<\/div>/);
  assert.match(appJs, /<div class="promos-grid" id="homePromosGrid">\$\{pre\?\.promosHtml \|\| ''\}<\/div>/);
  assert.match(appJs, /setHomeAwaitingCloud\(Boolean\(pre\) && !PUBLIC_SYNC_DONE\);/);
  assert.match(appJs, /setTimeout\(\(\) => \{ if \(releasePrerenderedHome\(\)\) refreshAllPropertyViews\(\); \}, 8000\);/, 'Como mucho 8 s');
  assert.match(appJs, /window\.refreshInicio = \(opts = \{\}\) => \{\n    if \(HOME_AWAITING_CLOUD\) return;/);
  assert.match(appJs, /if \(releasePrerenderedHome\(\) \|\| publicChanged\) \{\n      refreshAllPropertyViews\(\);/, 'Al llegar los datos se repinta siempre');
  assert.match(appJs, /await ensureCadmiaUnitsAndPromos\(\{ persistToCloud: false \}\);\n    if \(releasePrerenderedHome\(\)\) refreshAllPropertyViews\(\);/, 'También si Firestore falla');
  // Solo se aceptan como portada pre-generada archivos propios de /promociones/<id>/
  assert.match(appJs, /\/\^\(\?:\\\.\\\/\)\?promociones\\\/\[a-z0-9-\]\+\\\/portada\\\.\(\?:webp\|jpg\|png\)\$\/i/);
});

test('build: con datos, index.html lleva la portada real y la CSP sigue cuadrando; sin datos, «Cargando…»', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-'));
  const res = buildStatic({ outDir: out, siteUrl: 'https://deltacor.es', catalog });
  assert.equal(res.homePrerendered, true);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /data-prerender/);
  assert.match(html, /<img src="\.\/promociones\/cadmia\/portada\.webp"/);
  assert.ok(fs.existsSync(path.join(out, 'promociones/cadmia/portada.webp')), 'La foto existe como archivo');
  // Los hashes CSP corresponden a los <script> inline finales
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  assert.ok(inline.length >= 1);
  for (const h of inline) assert.ok(res.csp.includes(h), `CSP incluye ${h}`);
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-'));
  assert.equal(buildStatic({ outDir: plain }).homePrerendered, false);
  assert.doesNotMatch(fs.readFileSync(path.join(plain, 'index.html'), 'utf8'), /data-prerender/);
});

test('textos de portada antiguos sin personalizar (solo obra nueva en Móstoles) pasan a los actuales', async () => {
  const { LEGACY_HERO_TEXTS, DEFAULT_HERO_TEXTS, modernizeHeroTexts } = await import('../src/config.js');
  const legacy = { heroTag: LEGACY_HERO_TEXTS.heroTag[0], heroTitle: LEGACY_HERO_TEXTS.heroTitle[0], heroSubtitle: LEGACY_HERO_TEXTS.heroSubtitle[0], aboutP1: 'Propio' };
  const html = renderHomeSnapshot({ catalog: { ...catalog, siteContent: legacy } });
  assert.match(html, /id="heroTag">ALQUILER DIRECTO · SIN INTERMEDIARIOS</);
  assert.match(html, /<h1 id="heroTitle">Tu nuevo hogar en alquiler con <em>Deltacor Properties<\/em><\/h1>/);
  assert.match(html, /<p id="heroDesc">Pisos, casas y naves en alquiler directo con la propiedad, principalmente en la Comunidad de Madrid\./);
  // Un texto propio se respeta; el resto de campos no se toca
  const mixed = modernizeHeroTexts({ ...legacy, heroTitle: 'Mi titular' });
  assert.equal(mixed.heroTitle, 'Mi titular');
  assert.equal(mixed.heroTag, DEFAULT_HERO_TEXTS.heroTag);
  assert.equal(mixed.aboutP1, 'Propio');
  // Ningún texto general por defecto vuelve a orientar la web solo a obra nueva
  assert.doesNotMatch(DEFAULT_HERO_TEXTS.heroTag + DEFAULT_HERO_TEXTS.heroTitle, /obra nueva|Móstoles/i);
  assert.match(DEFAULT_HERO_TEXTS.heroSubtitle, /pisos, casas y naves/i);
});

test('portada pre-generada: botón no promete vivienda disponible si la única publicada está alquilada, y excluye borradores', async () => {
  const { SIN_PROMO_ID } = await import('../src/units.js');
  assert.equal(heroUnitsBtnLabel(1, 1), 'Ver la vivienda disponible');
  assert.equal(heroUnitsBtnLabel(1, 0), 'Ver vivienda publicada');
  assert.equal(heroUnitsBtnLabel(0, 0), 'Avísame de nuevas viviendas');

  const snap = renderHomeSnapshot({
    catalog: {
      promos: [
        { id: 'cadmia', name: 'Residencial Cadmia', location: 'Móstoles', status: 'activa', visible: true, order: 1 }
      ],
      units: [
        { ref: 'DELTA-02', promoId: SIN_PROMO_ID, active: true, st: 'A', h: 3, m2: 95, r: 934 },
        { ref: 'DRAFT-01', promoId: 'cadmia', active: true, needsDetails: true, st: 'D', h: 2, m2: 70, r: 900 }
      ]
    }
  });
  assert.match(snap, /id="heroBtnUnits" href="#viviendas">Ver vivienda publicada<\/a>/);
  assert.match(snap, /Viviendas en preparación/, 'Un borrador con needsDetails no debe contarse en las tarjetas');
  assert.doesNotMatch(snap, /<div><b>1<\/b><span>Disponibles<\/span><\/div>/);
});

