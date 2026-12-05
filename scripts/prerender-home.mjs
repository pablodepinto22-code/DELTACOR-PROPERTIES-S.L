// Portada pre-generada dentro de index.html (build).
//
// La web se pinta con JavaScript: sin este paso, quien lee el HTML sin ejecutarlo (resúmenes de IA,
// ChatGPT, Bing, vistas previas…) solo ve «Cargando Deltacor Properties…». Con los mismos datos
// públicos de Firestore que usan las páginas SEO se escribe el contenido real de la portada:
// titular, foto de la promoción destacada, promociones con enlace a su página, quiénes somos y contacto.
//
// Para el visitante no cambia nada: app.js reutiliza estos textos, la foto y las tarjetas al arrancar
// (renderApp → readPrerenderedHome), así que no hay parpadeo ni saltos. Si se entra por un enlace
// profundo (#viviendas, #ficha/…), un script inline oculta la portada y muestra «Cargando…» hasta
// que la web pinta esa sección.
//
// Las reglas (promoción destacada, etiqueta, botón, estados) replican las de assets/js/app/ (catalogo.js y vistas.js);
// tests/prerender-home.test.mjs comprueba que siguen alineadas.
import { isPromoPublic, isUnitPublic, promoPath } from './seo-pages.mjs';
import { DEFAULT_HERO_TEXTS, modernizeHeroTexts, modernizePromoTexts } from '../src/config.js';
import { SIN_PROMO_ID } from '../src/units.js';
import { richTextToHtml } from '../src/security.js';

/** Mismos valores por defecto que app.js (los textos de portada vienen de src/config.js, compartido). */
export const DEFAULT_HERO = {
  tag: DEFAULT_HERO_TEXTS.heroTag,
  title: DEFAULT_HERO_TEXTS.heroTitle,
  desc: DEFAULT_HERO_TEXTS.heroSubtitle,
  cardCaption: 'Obra nueva'
};
export const DEMO_COVER = './assets/demo/fachada_residencial_cadmia.webp';

/**
 * Firma corta de una imagen (FNV-1a 32 bits + longitud). app.js calcula la misma (coverSig) para saber que
 * la portada que llega de Firestore (data:URI) es la misma foto ya pintada desde su archivo y no repintarla.
 */
export function coverSig(src) {
  const t = String(src || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16)}:${t.length}`;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = v => String(v ?? '').trim();
const eur = n => `${Math.round(Number(n) || 0).toLocaleString('de-DE')} €`;

// ---- Reglas copiadas de app.js -------------------------------------------------------------------
const normalizeUnitSt = st => (['D', 'R', 'A', 'C', 'P'].includes(st) ? st : 'D');
export function promoStatusMeta(p) {
  const st = p?.status || 'activa';
  if (st === 'oculta' || p?.visible === false) return { label: 'Oculta en web', cls: 'OFF' };
  if (st === 'construccion') return { label: 'En preparación', cls: 'C' };
  if (st === 'usada') return { label: 'Usadas', cls: 'U' };
  if (st === 'nueva' || p?.isNew) return { label: 'NUEVA · Obra nueva', cls: 'NEW' };
  return { label: 'En comercialización', cls: 'D' };
}
export function heroUnitsBtnLabel(n, avail = n) {
  if (n > 1) return 'Explorar viviendas'; // sin número: el botón no muestra cuántas hay
  if (n === 1) return avail > 0 ? 'Ver la vivienda disponible' : 'Ver vivienda publicada';
  return 'Avísame de nuevas viviendas';
}
const sortPromos = list => [...list].sort((a, b) =>
  (Number(a?.order || 99) - Number(b?.order || 99)) ||
  String(a?.createdAt || '').localeCompare(String(b?.createdAt || '')) ||
  String(a?.name || '').localeCompare(String(b?.name || ''), 'es'));
export function featuredPromoOf(publicPromos) {
  if (!publicPromos.length) return null;
  return publicPromos.find(p => p.isFeatured) || publicPromos.find(p => p.isNew) || publicPromos[0];
}
/** Etiqueta general de portada (Admin → Web); la promoción destacada se presenta en su tarjeta. */
export function heroTagFor(sc) {
  return str(sc.heroTag) || DEFAULT_HERO.tag;
}
/** Titular con la marca resaltada en <em>, igual que applySiteContent(). */
export function heroTitleHtml(title) {
  const t = str(title) || DEFAULT_HERO.title;
  const m = t.match(/Deltacor Properties/i);
  if (!m) return esc(t);
  return `${esc(t.slice(0, m.index))}<em>${esc(m[0])}</em>${esc(t.slice(m.index + m[0].length))}`;
}
const cleanInstagram = url => {
  try {
    const u = new URL(str(url));
    if (u.protocol !== 'https:' || !/(^|\.)instagram\.com$/i.test(u.hostname)) return '';
    return `${u.origin}${u.pathname}`;
  } catch (_) { return ''; }
};
const waLink = phone => {
  const digits = str(phone).replace(/\D/g, '');
  return digits.length >= 9 ? `https://wa.me/${digits.length === 9 ? `34${digits}` : digits}` : '';
};

/**
 * HTML de la portada (sección #v-inicio visible) o '' si no hay datos.
 * @param {object} opts
 * @param {{promos:object[], units:object[], siteContent?:object}|null} opts.catalog datos públicos de Firestore
 * @param {Map<string,string>|object} [opts.covers] portada de cada promoción ya convertida en archivo (seo-pages)
 * @param {string} [opts.promoBase] prefijo de los enlaces a las páginas de promoción ('' = relativo)
 */
export function renderHomeSnapshot({ catalog, covers = new Map(), promoBase = '', siteUrl = '' } = {}) {
  if (!catalog || !Array.isArray(catalog.promos)) return '';
  // Igual que mergeSiteContent() de app.js: textos antiguos sin personalizar → textos actuales
  const sc = modernizeHeroTexts(catalog.siteContent || {});
  // Rutas relativas: la misma portada sirve en el dominio y en github.io (la cabecera CORP same-origin
  // bloquearía una imagen pedida a otro dominio)
  const coverOf = p => {
    const url = String((covers instanceof Map ? covers.get(p.id) : covers[p.id]) || '');
    return siteUrl && url.startsWith(siteUrl) ? `./${url.slice(siteUrl.length)}` : url;
  };
  const coverAttrs = p => {
    const file = coverOf(p);
    return file ? ` data-cover-of="${esc(p.id)}" data-cover-sig="${esc(coverSig(p.coverUrl))}"` : '';
  };
  const promosAll = catalog.promos.filter(p => p && p.id && !p.deleted).map(modernizePromoTexts);
  const promosById = new Map(promosAll.map(p => [String(p.id), p]));
  const publicPromos = sortPromos(promosAll.filter(isPromoPublic));
  const units = (catalog.units || []).filter(u => u && !u.deleted);
  const publicUnits = units.filter(u => isUnitPublic(u, promosById));
  const bookableUnits = publicUnits.filter(u => {
    if (normalizeUnitSt(u.st) !== 'D') return false;
    if (String(u.promoId || '') === SIN_PROMO_ID) return true;
    return promosById.get(String(u.promoId || 'cadmia'))?.status !== 'construccion';
  });
  const featured = featuredPromoOf(publicPromos);

  // ---- Titular
  const heroCopy = `
      <div class="hero-copy">
        <span class="tag new-launch" id="heroTag">${esc(heroTagFor(sc))}</span>
        <h1 id="heroTitle">${heroTitleHtml(sc.heroTitle)}</h1>
        <p id="heroDesc">${esc(str(sc.heroSubtitle) || DEFAULT_HERO.desc)}</p>
        <div class="cta">
          <a class="btn" id="heroBtnUnits" href="#viviendas">${esc(heroUnitsBtnLabel(publicUnits.length, bookableUnits.length))}</a>
          <a class="btn g" href="#promociones">Ver promociones</a>
          <a class="btn g" href="#alzado">Alzado interactivo</a>
        </div>
      </div>`;

  // ---- Foto de la promoción destacada (misma estructura que app.js para reutilizarla al arrancar)
  let heroVisual = '';
  if (featured) {
    const fUnits = publicUnits.filter(u => String(u.promoId || 'cadmia') === featured.id);
    const fDisp = fUnits.filter(u => normalizeUnitSt(u.st) === 'D' && featured.status !== 'construccion');
    const rooms = [...new Set(fUnits.map(u => Number(u.h)).filter(n => n > 0))].sort((a, b) => a - b);
    const portals = [...new Set(fUnits.map(u => str(u.portal || 'Portal A')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    const meta = promoStatusMeta(featured);
    const statusTxt = featured.isNew ? 'NUEVA · OBRA NUEVA' : meta.label;
    const badge = fDisp.length ? `${fDisp.length} libres · ${featured.location}` : str(featured.location);
    const cap = `${str(featured.delivery) || str(sc.heroCardCaption) || DEFAULT_HERO.cardCaption}${fUnits.length ? ` · ${fUnits.length} vivienda${fUnits.length === 1 ? '' : 's'} activa${fUnits.length === 1 ? '' : 's'}` : ''}${rooms.length ? ` · ${rooms.join('·')} dorm.` : ''}`;
    const portalsTxt = portals.length ? (portals.length <= 3 ? portals.join(', ') : `${portals.length} Portales`) : (str(featured.portalsLabel) || 'Obra nueva');
    heroVisual = `
              <div class="hero-visual-media" id="heroFacadeClick">
                <img src="${esc(coverOf(featured) || DEMO_COVER)}" alt="${esc(featured.name)}" decoding="async" fetchpriority="high"${coverAttrs(featured)}>
                <div class="hero-visual-top">
                  <span class="st ${meta.cls}">${esc(statusTxt)}</span>
                  <span class="ref-badge">${esc(badge)}</span>
                </div>
                <div class="hero-visual-cap">
                  <b>${esc(featured.name)}</b>
                  <small>${esc(cap)}</small>
                </div>
              </div>
              <div class="hero-visual-foot">
                <div class="hero-visual-meta">
                  <span>${esc(portalsTxt)}</span>
                  <span>Terrazas y Áticos</span>
                  <span>Garaje + Trastero</span>
                </div>
                <a class="btn sm" id="heroOpenAlzadoBtn" href="#alzado">Abrir alzado →</a>
              </div>`;
  }

  // ---- Promociones (misma tarjeta que la web pública, con enlace a la página de cada promoción)
  const cards = publicPromos.map(p => {
    const meta = promoStatusMeta(p);
    const active = units.filter(u => String(u.promoId || 'cadmia') === p.id && u.active !== false && u.needsDetails !== true);
    const avail = active.filter(u => normalizeUnitSt(u.st) === 'D');
    const minRent = avail.length ? Math.min(...avail.map(u => Number(u.r) || 0)) : active.length ? Math.min(...active.map(u => Number(u.r) || 0)) : 0;
    const sub = str(p.delivery) || (p.status === 'construccion' ? 'En preparación · Próximamente' : p.status === 'usada' ? 'Usadas · Alquiler directo' : 'Alquiler obra nueva');
    return `
      <article class="promo-card ${p.isNew ? 'is-new' : ''} ${p.isFeatured ? 'is-featured' : ''}">
        <div class="promo-card-media">
          <img src="${esc(coverOf(p) || DEMO_COVER)}" alt="${esc(p.name)}" loading="lazy" decoding="async"${coverAttrs(p)}>
          <div class="promo-card-top">
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <span class="st ${meta.cls}">${esc(meta.label)}</span>
              ${p.isFeatured ? '<span class="st FEAT">★ Portada</span>' : ''}
            </div>
            <span class="ref-badge">${esc(p.location)}</span>
          </div>
          <div class="promo-card-bot">
            <h3>${esc(p.name)}</h3>
            <small>${esc(sub)}${p.portalsLabel ? ` · ${esc(p.portalsLabel)}` : ''}</small>
          </div>
        </div>
        <div class="promo-card-body">
          <p class="promo-card-desc">${esc(p.summary || p.description || '')}</p>
          ${!active.length ? `
          <div class="promo-kpis promo-kpis-soon"><div><b>Viviendas en preparación</b><span>Apúntate a la lista prioritaria y te avisamos antes de publicarlas</span></div></div>` : `
          <div class="promo-kpis">
            <div><b>${active.length}</b><span>Viviendas</span></div>
            <div><b>${avail.length}</b><span>Disponibles</span></div>
            <div><b>${minRent > 0 ? eur(minRent) : 'Próximamente'}</b><span>${minRent > 0 ? 'Desde / mes' : 'En preparación'}</span></div>
          </div>`}
          <div class="promo-card-acts">
            <a class="btn sm" href="${esc(promoBase + promoPath(p))}">Ver promoción</a>
          </div>
        </div>
      </article>`;
  }).join('');

  // ---- Quiénes somos y contacto (texto real que la web muestra en sus secciones)
  const bullets = (Array.isArray(sc.aboutBullets) ? sc.aboutBullets : [])
    .filter(b => b && (str(b.lead) || str(b.text)))
    .map(b => `<li><b>${esc(b.lead)}</b> ${esc(b.text)}</li>`).join('');
  const aboutParas = [sc.aboutP1, sc.aboutP2].map(str).filter(Boolean).map(t => richTextToHtml(t)).join('');
  const contactItems = [
    str(sc.officeAddress) && `<li>${esc(sc.officeAddress)}</li>`,
    str(sc.officeHours) && `<li>${esc(sc.officeHours)}</li>`,
    str(sc.officeEmail) && `<li><a href="mailto:${esc(sc.officeEmail)}">${esc(sc.officeEmail)}</a></li>`,
    waLink(sc.whatsappPhone) && `<li><a href="${esc(waLink(sc.whatsappPhone))}" rel="noopener">WhatsApp ${esc(sc.whatsappPhone)}</a></li>`,
    cleanInstagram(sc.instagramUrl) && `<li><a href="${esc(cleanInstagram(sc.instagramUrl))}" rel="noopener">Instagram @deltacor.properties</a></li>`
  ].filter(Boolean).join('');
  const extra = (aboutParas || contactItems) ? `
    <div class="prerender-extra">
      ${aboutParas ? `<div class="panel"><h2>${esc(str(sc.aboutTitle) || 'Quiénes somos')}</h2>${aboutParas}${bullets ? `<ul>${bullets}</ul>` : ''}</div>` : ''}
      ${contactItems ? `<div class="panel"><h2>Contacto</h2><ul>${contactItems}</ul><p><a class="btn sm" href="#contacto">Solicitar vivienda</a> <a class="btn g sm" href="${esc(promoBase)}promociones/">Todas las promociones</a></p></div>` : ''}
    </div>` : '';

  return `<section class="view on" id="v-inicio" data-prerender>
    <div class="hero">${heroCopy}
      <div class="hero-visual" id="homeHeroVisual">${heroVisual}</div>
    </div>

    <div class="tick">
      <span>Pisos, casas y naves</span>
      <span>Certificado energético en cada ficha</span>
      <span>Acceso directo por QR</span>
      <span>Gestión directa sin intermediarios</span>
    </div>

    <div class="head" id="homePromosHead">
      <div>
        <h2>Nuestras Promociones</h2>
        <p>Promociones activas y próximos lanzamientos gestionados directamente por <span class="nowrap">Deltacor Properties</span>.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" id="homePromosActs">
        <a class="btn g sm" href="${esc(promoBase)}promociones/">Ver todas (${publicPromos.length}) →</a>
      </div>
    </div>
    <div class="promos-grid" id="homePromosGrid">${cards || '<div class="panel"><p class="m">Próximamente anunciaremos nuevas promociones.</p></div>'}</div>
    ${extra}
  </section>`;
}

const BOOT_RE = /<main id="app"><div class="app-boot"([^>]*)>([\s\S]*?)<\/div><\/div><\/main>/;

/**
 * Inserta la portada en <main id="app">. «Cargando…» se conserva oculto: solo se ve si se entra por un
 * enlace profundo (clase .deep-link puesta por el script inline del <head>).
 */
export function injectHomeSnapshot(indexHtml, snapshotHtml) {
  if (!snapshotHtml) return indexHtml;
  const m = BOOT_RE.exec(indexHtml);
  if (!m) throw new Error('Portada pre-generada: no se encontró <main id="app"><div class="app-boot"> en index.html');
  return indexHtml.replace(BOOT_RE, `<main id="app"><div class="app-boot app-boot-pre"${m[1]} hidden>${m[2]}</div></div>${snapshotHtml}</main>`);
}
