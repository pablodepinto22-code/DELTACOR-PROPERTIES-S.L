// ============================================================================
// DELTACOR PROPERTIES S.L. · Páginas SEO estáticas (scripts/seo-pages.mjs)
//
// La web es una SPA con rutas «#…», que Google trata como UNA sola página. En cada build se
// generan páginas HTML reales (indexables) para el listado de promociones, cada promoción y cada
// vivienda publicada, con su título, descripción, fotos y datos estructurados (schema.org), y un
// sitemap.xml con todas ellas. Los datos salen de la parte PÚBLICA de Firestore (promociones y
// viviendas, legibles sin sesión según firestore.rules). Si no hay red, se genera igualmente el
// listado general y la web sigue funcionando: nunca rompe el build.
// ============================================================================
import fs from 'fs';
import path from 'path';
import { structureDescription, resolveEnergyCert, resolveElevator, SIN_PROMO_ID, STANDALONE_GROUP_NAME } from '../src/units.js';
import { modernizePromoTexts } from '../src/config.js';

export const BRAND = 'Deltacor Properties';
const REGION = 'Comunidad de Madrid';
const INSTAGRAM = 'https://www.instagram.com/deltacor.properties';

// ---------------------------------------------------------------------------
// Firestore REST (solo lectura pública)
// ---------------------------------------------------------------------------
export function decodeFirestoreValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return decodeFirestoreFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeFirestoreValue);
  return null;
}
export function decodeFirestoreFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = decodeFirestoreValue(v);
  return out;
}

async function listCollection({ projectId, apiKey, collection, fetchImpl }) {
  const docs = [];
  let pageToken = '';
  for (let i = 0; i < 20; i++) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collection}`
      + `?pageSize=300&key=${encodeURIComponent(apiKey)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Firestore ${collection}: HTTP ${res.status}`);
    const json = await res.json();
    (json.documents || []).forEach(d => docs.push(decodeFirestoreFields(d.fields || {})));
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return docs;
}

/** Descarga promociones y viviendas públicas. Lanza error si no hay red (el build lo captura). */
export async function fetchPublicCatalog({ projectId, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const [promos, units] = await Promise.all([
    listCollection({ projectId, apiKey, collection: 'promociones', fetchImpl }),
    listCollection({ projectId, apiKey, collection: 'viviendas', fetchImpl })
  ]);
  return { promos, units };
}

/** Textos públicos de la web (config/siteContent): titular, quiénes somos, contacto. null si no hay. */
export async function fetchSiteContent({ projectId, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/config/siteContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Firestore config/siteContent: HTTP ${res.status}`);
  const json = await res.json();
  return json && json.fields ? decodeFirestoreFields(json.fields) : null;
}

// ---------------------------------------------------------------------------
// Reglas de publicación (las mismas que la web: isPromoPublic / isUnitPublic)
// ---------------------------------------------------------------------------
export const isPromoPublic = p => Boolean(p && p.id && !p.deleted && p.visible !== false && p.status !== 'oculta');

export function isUnitPublic(u, promosById) {
  if (!u || !u.ref || u.deleted || u.active === false || u.needsDetails === true) return false;
  if (String(u.promoId || '') === SIN_PROMO_ID) return true; // vivienda independiente (sin promoción)
  const p = promosById.get(String(u.promoId || 'cadmia'));
  return isPromoPublic(p);
}

// Las alquiladas no se publican como anuncio (no aportan y Google penaliza anuncios caducados)
export const isUnitListed = (u, promosById) => isUnitPublic(u, promosById) && String(u.st || 'D') !== 'A';

// ---------------------------------------------------------------------------
// Utilidades de texto
// ---------------------------------------------------------------------------
export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/g, '') || 'pagina';
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/[\s,.;:·-]+\S*$/, '')}…` : t; };
// Título para Google (~65 caracteres visibles): si no cabe con la marca, se quita la marca antes que recortar
export const seoTitle = core => {
  const full = `${core} | ${BRAND}`;
  return full.length <= 70 ? full : clip(core, 70);
};
const eur = n => `${Math.round(Number(n) || 0).toLocaleString('de-DE')} €`;
// JSON dentro de <script type="application/ld+json">: evita que «</script>» cierre la etiqueta
const jsonLd = obj => JSON.stringify(obj).replace(/</g, '\\u003c');

/** «Móstoles - El soto» → «Móstoles» */
export const cityOf = loc => String(loc || '').split(/\s[-–·]\s|,/)[0].trim() || 'Madrid';

/** Promoción de obra nueva (todas salvo las de inmuebles usados / segunda mano). */
export const isNewBuildPromo = p => Boolean(p) && String(p.status || '') !== 'usada';

/** Mismo estado que muestra la web (getPromoStatusMeta de assets/js/app/catalogo.js); no usa la etiqueta libre guardada. */
export const promoStatusText = p => {
  const st = p?.status || 'activa';
  if (st === 'construccion') return 'En preparación';
  if (st === 'usada') return 'Usadas';
  if (st === 'nueva' || p?.isNew) return 'NUEVA · Obra nueva';
  return 'En comercialización';
};
const UNIT_TYPE = { piso: 'Piso', atico: 'Ático', duplex: 'Dúplex', bajo: 'Bajo', estudio: 'Estudio', casa: 'Casa', chalet: 'Chalet', nave: 'Nave', local: 'Local' };
const unitKind = u => UNIT_TYPE[String(u.tipoInmueble || 'piso').toLowerCase()] || 'Vivienda';
const isHousing = u => !['nave', 'local'].includes(String(u.tipoInmueble || 'piso').toLowerCase());

export const promoPath = p => `promociones/${slugify(p.id || p.name)}/`;
export const unitPath = u => `viviendas/${slugify(u.ref)}/`;

// ---------------------------------------------------------------------------
// Imágenes: data:URI → archivo real (Google Imágenes no indexa data:URI)
// ---------------------------------------------------------------------------
const IMG_EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png' };
function materializeImage(src, { outDir, relDir, baseName, siteUrl }) {
  const s = String(src || '').trim();
  if (!s) return '';
  const m = /^data:(image\/(?:webp|jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$/i.exec(s);
  if (m) {
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (!buf.length || buf.length > 6 * 1024 * 1024) return '';
    const file = `${baseName}.${IMG_EXT[m[1].toLowerCase()]}`;
    fs.mkdirSync(path.join(outDir, relDir), { recursive: true });
    fs.writeFileSync(path.join(outDir, relDir, file), buf);
    return `${siteUrl}${relDir}${file}`;
  }
  if (/^https:\/\//i.test(s)) return s;
  if (/^\.?\/[A-Za-z0-9/_.-]+$/.test(s)) return `${siteUrl}${s.replace(/^\.?\//, '')}`;
  return '';
}
const unitPhotoSources = u => {
  const list = Array.isArray(u.customPhotos) ? u.customPhotos.map(p => p && p.src).filter(Boolean) : [];
  if (!list.length && u.customPhotoUrl) list.push(u.customPhotoUrl);
  return list.slice(0, 6);
};

// ---------------------------------------------------------------------------
// Plantilla HTML (sin JavaScript: carga instantánea y CSP estricta)
// ---------------------------------------------------------------------------
function pageShell({ siteUrl, url, title, description, image, jsonLdBlocks = [], body, breadcrumbs = [] }) {
  const ogImage = image || `${siteUrl}og-deltacor.jpg?v=7`;
  const crumbs = [{ name: 'Inicio', url: siteUrl }, ...breadcrumbs];
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url }))
  };
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="only light">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_ES">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${siteUrl}favicon.ico" sizes="48x48">
<link rel="icon" href="${siteUrl}favicon.svg" type="image/svg+xml">
<link rel="icon" href="${siteUrl}favicon-192.png" sizes="192x192" type="image/png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" rel="stylesheet">
${[...jsonLdBlocks, breadcrumbLd].map(b => `<script type="application/ld+json">${jsonLd(b)}</script>`).join('\n')}
<style>
:root{--bg:#f7f9f5;--card:#fff;--card2:#eff4ec;--tx:#2b3844;--mut:#586875;--line:#dce4d8;--b1:#4f7d17;--b3:#3c4d5b;--on-b1:#fff}
:root{color-scheme:only light}
@media (prefers-color-scheme:dark){:root{color-scheme:only dark;--on-b1:#0e151b;--bg:#0e151b;--card:#151f28;--card2:#1b2732;--tx:#edf3ee;--mut:#93a4b0;--line:#283743;--b1:#88c23b;--b3:#56891a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:16px/1.6 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
.page{background:var(--bg);min-height:100vh;overflow-x:clip}
a{color:var(--b1)}header,main,footer{max-width:1040px;margin:0 auto;padding:0 16px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px;border-bottom:1px solid var(--line)}
header img{height:46px;width:auto;background:#fff;border-radius:6px;padding:2px 6px}header nav{display:flex;gap:14px;flex-wrap:wrap;font-weight:600;font-size:.92rem}
header nav a{color:var(--tx);text-decoration:none}.crumbs{font-size:.82rem;color:var(--mut);margin:16px 0 4px}.crumbs a{color:var(--mut)}
h1{font-family:"Playfair Display",Georgia,serif;font-size:clamp(1.6rem,4vw,2.4rem);line-height:1.2;margin:6px 0 10px}
h2{font-family:"Playfair Display",Georgia,serif;font-size:1.35rem;margin:28px 0 10px}
.lead{color:var(--mut);font-size:1.05rem;max-width:760px}.tag{display:inline-block;background:var(--card2);border:1px solid var(--line);color:var(--b1);font-weight:700;font-size:.74rem;letter-spacing:.06em;padding:4px 10px;border-radius:4px;text-transform:uppercase}
.hero{width:100%;max-height:440px;object-fit:cover;border-radius:10px;border:1px solid var(--line);margin:14px 0;background:var(--card2)}
.facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:16px 0;padding:0;list-style:none}
.facts li{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}.facts b{display:block;font-size:1.1rem}.facts span{color:var(--mut);font-size:.8rem}
.cta{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.btn{display:inline-block;background:var(--b1);color:var(--on-b1);text-decoration:none;font-weight:700;padding:11px 18px;border-radius:6px}
.btn.g{background:transparent;color:var(--tx);border:1px solid var(--line)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;margin:12px 0;padding:0;list-style:none;align-items:start}
.cards li{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}.cards a{display:block;color:var(--tx);text-decoration:none;padding:14px}
.cards img{width:100%;height:160px;object-fit:cover;display:block;background:var(--card2)}.cards b{display:block;font-size:1.02rem;margin-bottom:4px}.cards span{color:var(--mut);font-size:.86rem}
.desc{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px}.desc .grp{grid-column:1/-1;margin:6px 0 0;font:800 .74rem/1.4 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--b1)}
.desc section{background:var(--card);border:1px solid var(--line);border-left:3px solid var(--b1);border-radius:8px;padding:12px 14px}.desc h3{margin:0 0 6px;font:800 .95rem/1.4 "Plus Jakarta Sans",system-ui,sans-serif}.desc h3 small{color:var(--mut);font-weight:600;font-size:.78rem}
.desc p,.desc li{margin:0;color:var(--mut);font-size:.9rem}.desc ul{margin:0;padding-left:18px;display:grid;gap:5px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}.gallery img{width:100%;height:150px;object-fit:cover;border-radius:8px}
footer{border-top:1px solid var(--line);margin-top:40px;padding-top:18px;padding-bottom:40px;color:var(--mut);font-size:.85rem}
</style>
</head>
<body>
<div class="page">
<header>
  <a href="${siteUrl}" aria-label="${BRAND} · Inicio"><img src="${siteUrl}logo-deltacor.png?v=3" alt="${BRAND}" width="120" height="46"></a>
  <nav aria-label="Principal">
    <a href="${siteUrl}promociones/">Promociones</a>
    <a href="${siteUrl}#viviendas">Viviendas</a>
    <a href="${siteUrl}#condiciones">Condiciones</a>
    <a href="${siteUrl}#contacto">Solicitar</a>
  </nav>
</header>
<main>
  <nav class="crumbs" aria-label="Ruta">${crumbs.map((c, i) => i === crumbs.length - 1 ? esc(c.name) : `<a href="${esc(c.url)}">${esc(c.name)}</a>`).join(' › ')}</nav>
${body}
</main>
<footer>
  © ${new Date().getFullYear()} <b>Deltacor Properties S.L.</b> · Alquiler directo de pisos, casas y naves · Comunidad de Madrid ·
  <a href="${siteUrl}#privacidad">Aviso legal y privacidad</a> · <a href="${INSTAGRAM}" rel="noopener">Instagram</a>
</footer>
</div>
</body>
</html>
`;
}

export function organizationJsonLd(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'RealEstateAgent',
    '@id': `${siteUrl}#organizacion`,
    name: 'Deltacor Properties S.L.',
    url: siteUrl,
    logo: `${siteUrl}logo-deltacor.png`,
    image: `${siteUrl}og-deltacor.jpg`,
    description: 'Alquiler directo, sin intermediarios, de pisos, casas y naves industriales, principalmente en la Comunidad de Madrid, y promociones de obra nueva en Móstoles.',
    areaServed: { '@type': 'AdministrativeArea', name: REGION },
    address: { '@type': 'PostalAddress', addressLocality: 'Móstoles', addressRegion: REGION, addressCountry: 'ES' },
    sameAs: [INSTAGRAM]
  };
}

const unitStatusTag = st => ({ R: 'Reservada', C: 'En preparación', P: 'Próximamente' })[String(st || 'D')] || '';

const promoDescription = (p, nUnits, nAvail = nUnits) => {
  const city = cityOf(p.location);
  const availPart = nAvail
    ? `${nAvail} vivienda${nAvail === 1 ? '' : 's'} disponible${nAvail === 1 ? '' : 's'}.`
    : nUnits
      ? `${nUnits} vivienda${nUnits === 1 ? '' : 's'} publicada${nUnits === 1 ? '' : 's'}.`
      : 'Apúntate para recibir aviso de nuevas viviendas.';
  const parts = [
    `${p.name}: ${isNewBuildPromo(p) ? 'promoción de obra nueva' : 'inmuebles'} en alquiler en ${p.location || city}.`,
    p.summary && !/^promoci[oó]n residencial/i.test(p.summary) ? `${p.summary}.` : '',
    p.delivery ? `${p.delivery}.` : '',
    availPart
  ];
  return clip(parts.filter(Boolean).join(' ').replace(/\.\./g, '.'), 158);
};

function promoFacts(p, units) {
  const rents = units.map(u => Number(u.r)).filter(n => n > 0);
  const rooms = units.map(u => Number(u.h)).filter(n => n > 0);
  return [
    [p.location || cityOf(p.location), 'Ubicación'],
    [promoStatusText(p), 'Estado'],
    p.delivery ? [p.delivery, 'Entrega'] : null,
    p.portalsLabel ? [p.portalsLabel, 'Edificio'] : null,
    units.length ? [`${units.length}`, 'Viviendas publicadas'] : null,
    rents.length ? [`desde ${eur(Math.min(...rents))}/mes`, 'Alquiler'] : null,
    rooms.length ? [`${Math.min(...rooms)}–${Math.max(...rooms)} hab.`, 'Dormitorios'] : null
  ].filter(Boolean);
}

const unitCardHtml = (u, p, siteUrl, img) => {
  const stTag = unitStatusTag(u.st);
  return `
    <li><a href="${siteUrl}${unitPath(u)}">${img ? `<img src="${esc(img)}" alt="${esc(`${unitKind(u)} ${u.ref} en ${p?.name || ''}`)}" loading="lazy">` : ''}<div style="padding:${img ? '12px 0 0' : '0'}">
      <b>${esc(u.nombre || `${unitKind(u)} ${u.ref}`)}</b>
      <span>${esc([u.ref, u.h ? `${u.h} hab.` : '', u.b ? `${u.b} baño${Number(u.b) === 1 ? '' : 's'}` : '', u.m2 ? `${u.m2} m²` : '', stTag].filter(Boolean).join(' · '))}</span><br>
      ${Number(u.r) > 0 ? `<b style="margin-top:6px">${eur(u.r)}/mes</b>` : ''}
    </div></a></li>`;
};

// ---------------------------------------------------------------------------
// Generación
// ---------------------------------------------------------------------------
/**
 * Escribe en outDir las páginas SEO y devuelve las URLs para el sitemap.
 * @returns {{ urls: Array<{loc:string, priority:string}>, promoCount:number, unitCount:number }}
 */
export function writeSeoPages({ outDir, siteUrl, catalog = null }) {
  const promosAll = (catalog?.promos || []).filter(p => p && p.id).map(modernizePromoTexts);
  const promosById = new Map(promosAll.map(p => [String(p.id), p]));
  const promos = promosAll.filter(isPromoPublic).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.name).localeCompare(String(b.name)));
  const units = (catalog?.units || []).filter(u => isUnitListed(u, promosById));
  const unitsByPromo = new Map();
  units.forEach(u => {
    const k = String(u.promoId || 'cadmia');
    if (!unitsByPromo.has(k)) unitsByPromo.set(k, []);
    unitsByPromo.get(k).push(u);
  });
  const urls = [];
  const write = (rel, html) => {
    fs.mkdirSync(path.join(outDir, rel), { recursive: true });
    fs.writeFileSync(path.join(outDir, rel, 'index.html'), html, 'utf8');
  };
  const promoCovers = new Map();
  promos.forEach(p => {
    promoCovers.set(p.id, materializeImage(p.coverUrl, { outDir, relDir: promoPath(p), baseName: 'portada', siteUrl }));
  });
  const hubUrl = `${siteUrl}promociones/`;

  // 1) Listado de promociones
  {
    const title = `Promociones y viviendas en alquiler en Madrid | ${BRAND}`;
    const description = clip(`Alquiler directo de pisos, casas y naves, principalmente en la Comunidad de Madrid: ${promos.map(p => p.name).join(', ') || 'nuevas promociones'}. Consulta precios, planos y solicita tu vivienda online.`, 158);
    const body = `
  <span class="tag">Alquiler directo · Sin intermediarios</span>
  <h1>Promociones y viviendas en alquiler</h1>
  <p class="lead">Alquila directamente al propietario pisos, casas y naves, principalmente en la Comunidad de Madrid, y viviendas de obra nueva a estrenar en Móstoles. Elige la promoción o el inmueble, consulta lo disponible y envía tu solicitud online.</p>
  ${promos.length ? `<ul class="cards">${promos.map(p => {
      const img = promoCovers.get(p.id);
      const n = (unitsByPromo.get(p.id) || []).length;
      return `
    <li><a href="${siteUrl}${promoPath(p)}">${img ? `<img src="${esc(img)}" alt="${esc(`${p.name}, ${p.location || ''}`)}" loading="lazy">` : ''}<div style="padding:${img ? '12px 0 0' : '0'}">
      <b>${esc(p.name)}</b><span>${esc([p.location, promoStatusText(p), n ? `${n} vivienda${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))}</span>
    </div></a></li>`;
    }).join('')}</ul>` : '<p>Consulta nuestras promociones en la web.</p>'}
  ${(unitsByPromo.get(SIN_PROMO_ID) || []).length ? `<h2>${esc(STANDALONE_GROUP_NAME)}</h2>
  <ul class="cards">${(unitsByPromo.get(SIN_PROMO_ID) || []).map(u => unitCardHtml(u, { name: u.ubicacion || STANDALONE_GROUP_NAME }, siteUrl, '')).join('')}</ul>` : ''}
  <div class="cta"><a class="btn" href="${siteUrl}#viviendas">Ver viviendas disponibles</a><a class="btn g" href="${siteUrl}#contacto">Solicitar vivienda</a></div>`;
    const ld = [organizationJsonLd(siteUrl), {
      '@context': 'https://schema.org', '@type': 'ItemList', name: 'Promociones y viviendas en alquiler',
      itemListElement: promos.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${siteUrl}${promoPath(p)}`, name: p.name }))
    }];
    write('promociones/', pageShell({ siteUrl, url: hubUrl, title, description, jsonLdBlocks: ld, body, breadcrumbs: [{ name: 'Promociones', url: hubUrl }] }));
    urls.push({ loc: hubUrl, priority: '0.9' });
  }

  // 2) Una página por promoción
  promos.forEach(p => {
    const url = `${siteUrl}${promoPath(p)}`;
    const pUnits = (unitsByPromo.get(p.id) || []).sort((a, b) => String(a.ref).localeCompare(String(b.ref), 'es', { numeric: true }));
    const pAvail = pUnits.filter(u => String(u.st || 'D') === 'D' && p.status !== 'construccion');
    const city = cityOf(p.location);
    const img = promoCovers.get(p.id);
    const newBuild = isNewBuildPromo(p);
    const kindTxt = newBuild ? 'Obra nueva en alquiler' : 'Inmuebles en alquiler';
    const longCore = `${p.name} · ${kindTxt} en ${city}`;
    const title = seoTitle(longCore.length <= 70 ? longCore : `${p.name} · Alquiler en ${city}`);
    const description = promoDescription(p, pUnits.length, pAvail.length);
    const unitsHeading = pUnits.length && !pAvail.length ? 'Viviendas de la promoción' : 'Viviendas disponibles';
    const body = `
  <span class="tag">${esc(promoStatusText(p))}</span>
  <h1>${esc(p.name)} · ${esc(kindTxt)} en ${esc(city)}</h1>
  <p class="lead">${esc(p.description || p.summary || `${newBuild ? 'Promoción residencial de obra nueva' : 'Inmuebles'} en ${p.location || city}, en alquiler directo y sin intermediarios.`)}</p>
  ${img ? `<img class="hero" src="${esc(img)}" alt="${esc(`${p.name}, ${newBuild ? 'promoción de obra nueva' : 'inmuebles en alquiler'} en ${p.location || city}`)}">` : ''}
  <ul class="facts">${promoFacts(p, pUnits).map(([v, k]) => `<li><b>${esc(v)}</b><span>${esc(k)}</span></li>`).join('')}</ul>
  <div class="cta"><a class="btn" href="${siteUrl}#viviendas">Ver viviendas y planos</a><a class="btn g" href="${siteUrl}#contacto">Solicitar vivienda</a><a class="btn g" href="${siteUrl}#condiciones">Condiciones de alquiler</a></div>
  <h2>${unitsHeading}</h2>
  ${pUnits.length ? `<ul class="cards">${pUnits.map(u => unitCardHtml(u, p, siteUrl, '')).join('')}</ul>`
    : `<p>Todavía no hay viviendas publicadas en esta promoción. <a href="${siteUrl}#inicio">Apúntate a la lista prioritaria</a> y te avisaremos antes que a nadie.</p>`}
  <p style="margin-top:24px"><a href="${hubUrl}">← Todas las promociones</a></p>`;
    const ld = [{
      '@context': 'https://schema.org',
      '@type': 'ApartmentComplex',
      name: p.name,
      url,
      description,
      ...(img ? { image: img } : {}),
      address: { '@type': 'PostalAddress', addressLocality: city, addressRegion: REGION, addressCountry: 'ES', ...(p.location && p.location !== city ? { streetAddress: p.location } : {}) },
      ...(pUnits.length ? { numberOfAccommodationUnits: pUnits.length } : {}),
      containsPlace: pUnits.map(u => ({ '@type': 'Apartment', name: `${u.ref} · ${u.nombre || unitKind(u)}`, url: `${siteUrl}${unitPath(u)}` }))
    }];
    write(promoPath(p), pageShell({ siteUrl, url, title, description, image: img, jsonLdBlocks: ld, body, breadcrumbs: [{ name: 'Promociones', url: hubUrl }, { name: p.name, url }] }));
    urls.push({ loc: url, priority: '0.8' });
  });

  // 3) Una página por vivienda publicada
  units.forEach(u => {
    const standalone = String(u.promoId || '') === SIN_PROMO_ID;
    const p = standalone ? null : promosById.get(String(u.promoId || 'cadmia'));
    const url = `${siteUrl}${unitPath(u)}`;
    const placeText = (standalone ? String(u.ubicacion || '') : p?.location) || '';
    const city = cityOf(placeText);
    const newBuild = !standalone && isNewBuildPromo(p) ? 'de obra nueva ' : '';
    const kind = unitKind(u);
    const housing = isHousing(u);
    const photos = unitPhotoSources(u)
      .map((src, i) => materializeImage(src, { outDir, relDir: unitPath(u), baseName: `foto-${i + 1}`, siteUrl }))
      .filter(Boolean);
    const img = photos[0] || promoCovers.get(p?.id) || '';
    const rent = Number(u.r) > 0 ? Number(u.r) : 0;
    const title = seoTitle(`${kind}${housing && u.h ? ` de ${u.h} habitaci${Number(u.h) === 1 ? 'ón' : 'ones'}` : ''} en alquiler en ${city}${rent ? ` · ${eur(rent)}/mes` : ''} · ${u.ref}`);
    const extras = [u.t ? 'terraza' : '', u.g ? 'plaza de garaje' : '', u.tr ? 'trastero' : ''].filter(Boolean);
    const descParts = structureDescription(u.desc || '');
    const descSectionsHtml = descParts.sections.length ? `
  <h2>Descripción</h2>
  <div class="desc">${descParts.sections.map(sec => sec.group
      ? `<h3 class="grp">${esc(sec.title)}</h3>`
      : `<section><h3>${esc(sec.title)}${sec.subtitle ? ` <small>${esc(sec.subtitle)}</small>` : ''}</h3>${sec.items.length > 1 ? `<ul>${sec.items.map(it => `<li>${esc(it)}</li>`).join('')}</ul>` : `<p>${esc(sec.items[0] || '')}</p>`}</section>`).join('')}</div>` : '';
    const description = clip(`${kind} ${newBuild}en alquiler en ${placeText || city}${p ? ` (${p.name})` : ''}: ${[u.h ? `${u.h} hab.` : '', u.b ? `${u.b} baño${Number(u.b) === 1 ? '' : 's'}` : '', u.m2 ? `${u.m2} m²` : ''].filter(Boolean).join(', ')}${extras.length ? `, ${extras.join(', ')}` : ''}${rent ? `. ${eur(rent)}/mes` : ''}. Alquiler directo, sin intermediarios.`, 158);
    const facts = [
      rent ? [`${eur(rent)}/mes`, 'Alquiler'] : null,
      u.h ? [`${u.h}`, 'Habitaciones'] : null,
      u.b ? [`${u.b}`, 'Baños'] : null,
      u.m2 ? [`${u.m2} m²`, 'Superficie'] : null,
      u.pl !== undefined && u.pl !== null && u.pl !== '' ? [Number(u.pl) === 0 ? 'Bajo' : `${u.pl}ª`, 'Planta'] : null,
      u.portal ? [u.portal, 'Portal'] : null,
      u.ori ? [u.ori, 'Orientación'] : null,
      (() => { const ce = resolveEnergyCert(u, p); return ce.pending ? ['Pendiente', 'Certificado energético'] : [`${ce.letter || '—'}${ce.cert?.provisional ? ' (provisional)' : ''}`, 'Certificado energético']; })(),
      resolveElevator(u).manual ? [resolveElevator(u).label, 'Ascensor'] : null,
      extras.length ? [extras.join(', '), 'Incluye'] : null,
      [({ R: 'Reservada', C: 'En preparación', P: 'Próximamente' })[String(u.st || 'D')] || 'Disponible', 'Estado']
    ].filter(Boolean);
    const body = `
  <span class="tag">${esc(standalone ? 'Vivienda independiente' : (p?.name || 'Alquiler directo'))}</span>
  <h1>${esc(u.nombre || kind)} · ${esc(u.ref)}</h1>
  <p class="lead">${esc(`${kind} ${newBuild}en alquiler en ${placeText || city}.`)} ${esc(descParts.lead)}</p>
  ${img ? `<img class="hero" src="${esc(img)}" alt="${esc(`${kind} ${u.ref} en ${p?.name || city}`)}">` : ''}
  <ul class="facts">${facts.map(([v, k]) => `<li><b>${esc(v)}</b><span>${esc(k)}</span></li>`).join('')}</ul>
  <div class="cta"><a class="btn" href="${siteUrl}#ficha/${encodeURIComponent(u.ref)}">Ver ficha, planos y solicitar</a><a class="btn g" href="${siteUrl}#condiciones">Requisitos y condiciones</a></div>
  ${descSectionsHtml}
  ${photos.length > 1 ? `<h2>Fotos</h2><div class="gallery">${photos.slice(1).map((src, i) => `<img src="${esc(src)}" alt="${esc(`${u.ref} · foto ${i + 2}`)}" loading="lazy">`).join('')}</div>` : ''}
  ${p ? `<p style="margin-top:24px"><a href="${siteUrl}${promoPath(p)}">← Más viviendas en ${esc(p.name)}</a></p>` : ''}`;
    const residence = {
      '@type': housing ? 'Apartment' : 'Place',
      name: `${u.nombre || kind} · ${u.ref}`,
      ...(housing && u.h ? { numberOfRooms: Number(u.h), numberOfBedrooms: Number(u.h) } : {}),
      ...(housing && u.b ? { numberOfBathroomsTotal: Number(u.b) } : {}),
      ...(u.m2 ? { floorSize: { '@type': 'QuantitativeValue', value: Number(u.m2), unitCode: 'MTK' } } : {}),
      address: { '@type': 'PostalAddress', addressLocality: city, addressRegion: REGION, addressCountry: 'ES', ...(standalone && placeText && placeText !== city ? { streetAddress: placeText } : {}) },
      ...(p ? { containedInPlace: { '@type': 'ApartmentComplex', name: p.name, url: `${siteUrl}${promoPath(p)}` } } : {})
    };
    const ld = [{
      '@context': 'https://schema.org',
      '@type': 'RealEstateListing',
      name: title.replace(` | ${BRAND}`, '').replace(/…$/, ''),
      url,
      description,
      ...(img ? { image: photos.length ? photos : [img] } : {}),
      about: residence,
      ...(rent ? {
        offers: {
          '@type': 'Offer',
          businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut',
          priceCurrency: 'EUR',
          price: rent,
          priceSpecification: { '@type': 'UnitPriceSpecification', price: rent, priceCurrency: 'EUR', unitCode: 'MON', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } },
          availability: ({ R: 'https://schema.org/LimitedAvailability', P: 'https://schema.org/PreOrder', C: 'https://schema.org/PreOrder' })[String(u.st || 'D')] || 'https://schema.org/InStock',
          seller: { '@id': `${siteUrl}#organizacion` }
        }
      } : {})
    }];
    write(unitPath(u), pageShell({
      siteUrl, url, title, description, image: img, jsonLdBlocks: ld, body,
      breadcrumbs: [{ name: 'Promociones', url: hubUrl }, ...(p ? [{ name: p.name, url: `${siteUrl}${promoPath(p)}` }] : []), { name: u.ref, url }]
    }));
    urls.push({ loc: url, priority: '0.7' });
  });

  return { urls, promoCount: promos.length, unitCount: units.length, covers: promoCovers };
}

/** sitemap.xml con la portada y todas las páginas SEO. */
export function buildFullSitemapXml(siteUrl, pages = [], lastmod = new Date().toISOString().slice(0, 10)) {
  const all = [{ loc: siteUrl, priority: '1.0' }, ...pages];
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map(u => `  <url>
    <loc>${x(u.loc)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${u.priority === '1.0' || u.priority === '0.9' ? 'daily' : 'weekly'}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>
`;
}
