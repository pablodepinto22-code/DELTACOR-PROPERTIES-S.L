/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Vistas principales (assets/js/app/vistas.js)
   Portada, promociones, catálogo, alzado, condiciones, consejos y contacto (renderApp).
   ========================================================================== */
import {
  DEFAULT_HERO_TEXTS, maxRentForIncome, minIncomeForRent, SOLVENCY_MAX_RENT_PCT
} from '../../../src/config.js';
import {
  cleanInstagramUrl, esc, getLegalDoc, isSafeImageSrc, isSafeMapUrl, legalDocToHtml, richTextToHtml
} from '../../../src/security.js';
import {
  canActivateUnit, isNaveUnit, normalizePlanPdf, SIN_PROMO_ID, STANDALONE_GROUP_NAME, structureDescription
} from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './formulario.js';
import { HOME_AWAITING_CLOUD, PUBLIC_SYNC_DONE, releasePrerenderedHome, setHomeAwaitingCloud } from './firebase.js';
import { postToAppsScript, trackBgOp } from './integraciones.js';
import {
  $, checkRateLimit, eur, getCfg, notify, safeShowModal, sendContactMessage, sendWeb3Forms, solvencyVerdict
} from './utilidades.js';
import { ICO, syncCookieOffset } from './tema-y-cookies.js';
import { isVerifiedAdmin } from './sesion.js';
import {
  BLOG, ceeShort, DEFAULT_SITE_CONTENT, getAllPromoUnits, getFeaturedPromo, getPromoById, getPromoCover,
  getPromoPhotos, getPromoStatusMeta, getPublicPromos, getPublicUnits, getUnitPhotos, isPromoPublic,
  isUnitBookable, isUnitOpenSt, normalizeUnitSt, photoFileLabel, PRERENDER_COVERS, PROMOS,
  refreshAllPropertyViews, savePromos, setFeaturedPromo, setSubs, SITE_CONTENT, SUBS, unitDistLabel,
  unitOrigin, unitPlaceLabel, V
} from './catalogo.js';
import { cloudSavePromo, cloudSaveSubscriber, cloudSaveUnit } from './nube.js';
import { downloadQrPng, downloadQrSvg, makeQrSvg } from './qr.js';
import {
  activeAlzadoPromo, activeCatalogPromo, activePortal, addUnitsToSelection, adminInvPromo, adminInvVis,
  alzadoColorMode, alzadoFilters, alzadoIncome, alzadoInspTab, alzadoShowInactive, CMP, FAVS, MAX_SEL_UNITS,
  previewRef, saveFavs, setActiveAlzadoPromo, setActiveCatalogPromo, setActivePortal, setAdminInvPromo,
  setAdminInvVis, setAlzadoColorMode, setAlzadoFilters, setAlzadoIncome, setAlzadoInspTab,
  setAlzadoShowInactive, setCmp, setFavs, setPreviewRef, syncFavUi
} from './navegacion.js';
import { buildPlanSvg } from './planos.js';
import { floorFullLabel, floorShortLabel, propertyCard, stLabel, waitlistLabel } from './tarjetas.js';
import {
  openBulkUnitsModal, openPromoEditorModal, openUnitEditorModal, PENDING_EDIT_BLOG_ID, setPendingEditBlogId
} from './panel.js';

/* ==========================================================================
   VISTAS PRINCIPALES
   ========================================================================== */
function heroUnitsBtnLabel(n, avail = n) {
  if (n > 1) return 'Explorar viviendas'; // sin número: el botón no muestra cuántas hay
  if (n === 1) return avail > 0 ? 'Ver la vivienda disponible' : 'Ver vivienda publicada';
  return 'Avísame de nuevas viviendas';
}
// Lleva al bloque "Entérate antes que nadie" visible en la vista actual
function scrollToAlertBox() {
  const box = document.querySelector('.view.on #homeAlertBox, .view.on #promosAlertBox');
  if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return Boolean(box);
}
function syncHeroUnitsBtn(n, avail = n) {
  const btn = $('heroBtnUnits');
  if (!btn) return;
  btn.textContent = heroUnitsBtnLabel(n, avail);
  btn.onclick = n > 0 ? null : e => { if (scrollToAlertBox()) e.preventDefault(); };
}

// La portada llega pre-generada en index.html (build: scripts/prerender-home.mjs) para quien lee la web sin
// JavaScript. Al arrancar se reutilizan sus textos, la foto principal y las tarjetas de promociones, así la
// portada no parpadea ni salta mientras llegan los datos (después se actualizan como siempre).
function readPrerenderedHome() {
  const root = document.querySelector('#app [data-prerender]');
  if (!root) return null;
  const text = id => String(root.querySelector(`#${id}`)?.textContent || '').trim();
  const visual = root.querySelector('#homeHeroVisual');
  const promos = root.querySelector('#homePromosGrid');
  root.querySelectorAll('img[data-cover-of][data-cover-sig]').forEach(img => {
    const src = img.getAttribute('src') || '';
    if (/^(?:\.\/)?promociones\/[a-z0-9-]+\/portada\.(?:webp|jpg|png)$/i.test(src)) {
      PRERENDER_COVERS.set(img.dataset.coverOf, { url: src, sig: img.dataset.coverSig });
    }
  });
  return {
    tag: text('heroTag'),
    title: text('heroTitle'),
    desc: text('heroDesc'),
    btnText: text('heroBtnUnits'),
    // HTML generado y escapado en el build, servido por la propia web (no procede de datos del usuario)
    visualHtml: visual && visual.querySelector('#heroFacadeClick img') ? visual.innerHTML : '',
    promosHtml: promos ? promos.innerHTML : ''
  };
}
function heroTitleHtml(title) {
  const t = String(title || '');
  const m = t.match(/Deltacor Properties/i);
  return m ? `${esc(t.slice(0, m.index))}<em>${esc(m[0])}</em>${esc(t.slice(m.index + m[0].length))}` : esc(t);
}

export function renderApp() {
  const pre = readPrerenderedHome();
  setHomeAwaitingCloud(Boolean(pre) && !PUBLIC_SYNC_DONE);
  // Red lenta o caída: como mucho 8 s con la portada pre-generada (sus datos son reales, del último build)
  if (HOME_AWAITING_CLOUD) setTimeout(() => { if (releasePrerenderedHome()) refreshAllPropertyViews(); }, 8000);
  const initPubUnits = getPublicUnits();

  $('app').innerHTML = `
  <!-- 1. INICIO -->
  <section class="view" id="v-inicio">
    <div class="hero">
      <div class="hero-copy">
        <span class="tag new-launch" id="heroTag">${esc(pre?.tag || DEFAULT_HERO_TEXTS.heroTag)}</span>
        <h1 id="heroTitle">${heroTitleHtml(pre?.title || DEFAULT_HERO_TEXTS.heroTitle)}</h1>
        <p id="heroDesc">${esc(pre?.desc || DEFAULT_HERO_TEXTS.heroSubtitle)}</p>
        <div class="cta">
          <a class="btn" id="heroBtnUnits" href="#viviendas">${esc(pre?.btnText || heroUnitsBtnLabel(initPubUnits.length, initPubUnits.filter(isUnitBookable).length))}</a>
          <a class="btn g" href="#promociones">${ICO('building')} Ver promociones</a>
          <a class="btn g" href="#alzado">Alzado interactivo</a>
        </div>
      </div>
      <div class="hero-visual" id="homeHeroVisual">${pre?.visualHtml || ''}</div>
    </div>

    <div class="tick">
      <span>${ICO('building')} Pisos, casas y naves</span>
      <span>${ICO('bolt')} Certificado energético en cada ficha</span>
      <span>${ICO('qr')} Acceso directo por QR</span>
      <span>${ICO('search')} Gestión directa sin intermediarios</span>
    </div>

    <div class="stats" id="homeStats"></div>

    <div class="head" id="homePromosHead">
      <div>
        <h2>Nuestras Promociones</h2>
        <p>Promociones activas y próximos lanzamientos gestionados directamente por <span class="nowrap">Deltacor Properties</span>.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" id="homePromosActs">
        <a class="btn g sm" href="#promociones">Ver todas las promociones →</a>
      </div>
    </div>
    <div class="promos-grid" id="homePromosGrid">${pre?.promosHtml || ''}</div>
    <div id="homeAlertTopSlot"></div>

    <div class="head">
      <div>
        <h2 id="promoTitle">Residencial Cadmia · Galería y calidades</h2>
        <p id="promoSub">Imágenes arquitectónicas y especificaciones de nuestra promoción de obra nueva en alquiler.</p>
      </div>
    </div>
    <div class="promo-box">
      <div class="promo-gallery" id="promoGallery"></div>
      <div class="promo-grid" id="promoGrid"></div>
    </div>

    <div class="head" id="homeFeaturedHead">
      <div>
        <h2>Viviendas destacadas disponibles</h2>
        <p>Consulta la ficha completa con galería fotográfica, plano técnico, QR individual y formulario pre-marcado.</p>
      </div>
      <a class="btn g sm" href="#viviendas">Ver catálogo completo →</a>
    </div>
    <div class="grid" id="homeFeatured"></div>

    <div id="homeAlertBottomSlot"><div id="homeAlertBox"></div></div>

    <div class="qr-showcase" id="homeQrShowcase" hidden></div>
  </section>

  <!-- 1B. PROMOCIONES -->
  <section class="view" id="v-promociones">
    <div class="head">
      <div>
        <h2>Promociones · Deltacor Properties</h2>
        <p>Explora nuestras promociones y los inmuebles en alquiler: obra nueva, pisos, casas y naves.</p>
      </div>
      <div id="promosPageActs" style="display:flex;gap:8px;flex-wrap:wrap"></div>
    </div>
    <div class="promos-grid" id="promosPageGrid"></div>
    <div id="promosAlertBox"></div>
  </section>

  <!-- 2. CATÁLOGO DE VIVIENDAS -->
  <section class="view" id="v-viviendas">
    <div class="head">
      <div>
        <h2>Catálogo de viviendas en alquiler</h2>
        <p>Selecciona una promoción y filtra en tiempo real por dormitorios, extras, precio máximo, estado o referencia.</p>
      </div>
    </div>

    <div class="promo-switcher" id="catPromoSwitcher"></div>

    <div class="filter-bar">
      <div class="chips" id="ch">
        <button type="button" class="chip on" data-h="0">Todas</button>
        <button type="button" class="chip" data-h="2">2 habitaciones</button>
        <button type="button" class="chip" data-h="3">3 habitaciones</button>
        <button type="button" class="chip" data-h="4">4 habitaciones</button>
        <button type="button" class="chip" data-kind="nave" id="naveFilterChip" hidden>${ICO('building')} Naves</button>
        <button type="button" class="chip" data-x="onlyU" id="usadaFilterChip" hidden>Usadas</button>
        <button type="button" class="chip" data-x="t">${ICO('sun')} Con terraza</button>
        <button type="button" class="chip" data-x="g">${ICO('car')} Con garaje</button>
        <button type="button" class="chip" data-x="tr">${ICO('box')} Con trastero</button>
        <button type="button" class="chip" data-x="onlyD">${ICO('check')} Solo disponibles</button>
        <button type="button" class="chip" data-x="onlyFav" id="favFilterChip">${ICO('heart')} Favoritas (<span id="favCountChip">0</span>)</button>
      </div>
      <div class="mob-filter-bar">
        <button type="button" class="btn g sm" id="catAdvToggleBtn" aria-expanded="false" aria-controls="catAdvFilters" style="width:100%;justify-content:space-between">
          <span>${ICO('sliders')} Buscar, planta y presupuesto <span id="catAdvCount" class="st D" style="margin-left:6px;display:none">0</span></span>
          <span id="catAdvChev">${ICO('chevron')}</span>
        </button>
      </div>
      <div class="filter-adv-wrap" id="catAdvFilters" data-collapsed="true">
        <div class="filter-inputs">
          <label style="margin:0">Buscar referencia<input id="q" maxlength="40" placeholder="Ej. REF-14" autocapitalize="characters" autocorrect="off" spellcheck="false"></label>
          <label style="margin:0">Planta<select id="fPl"><option value="ALL">Todas las plantas</option></select></label>
          <div class="price-slider-box">
            <div class="price-slider-hd">
              <label for="mx" style="margin:0">Presupuesto máximo</label>
              <div class="price-slider-val">
                <span id="mxVal">Sin límite</span>
                <button type="button" class="price-reset-btn" id="mxReset" hidden>Sin límite</button>
              </div>
            </div>
            <input class="price-range" id="mx" type="range" min="800" max="2000" step="25" value="2000" aria-label="Presupuesto máximo mensual">
            <div class="price-slider-scale">
              <span id="mxMinLbl">800 €</span>
              <span id="mxMidLbl">1.400 €</span>
              <span id="mxMaxLbl">2.000 €</span>
            </div>
          </div>
        </div>
      </div>
      <div class="filter-foot">
        <div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center">
          <span id="catCountHint">Mostrando viviendas disponibles</span>
          <span id="catSolvHint"></span>
        </div>
        <div class="cat-sort-wrap">
          <label for="fSort">Ordenar:</label>
          <select id="fSort" aria-label="Ordenar viviendas">
            <option value="avail">Disponibles primero</option>
            <option value="price-asc">Precio: menor a mayor</option>
            <option value="price-desc">Precio: mayor a menor</option>
            <option value="m2-desc">Mayor superficie (m²)</option>
            <option value="pl-desc">Plantas más altas</option>
            <option value="ref">Referencia (A–Z)</option>
          </select>
        </div>
      </div>
    </div>
    <div class="fav-banner" id="favBanner" hidden></div>
    <div class="grid" id="gr"></div>
  </section>

  <!-- 3. FICHA INDIVIDUAL DE VIVIENDA -->
  <section class="view" id="v-ficha"></section>

  <!-- 2B. ALZADO INTERACTIVO PROFUNDO -->
  <section class="view" id="v-alzado">
    <div class="head">
      <div>
        <h2 id="alzadoTitle">Alzado Interactivo · Residencial Cadmia</h2>
        <p>Explora el edificio completo por promoción, portal y planta, resalta viviendas según tus criterios e inspecciona su plano y solvencia al instante.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn g sm" href="#viviendas">Ver en modo catálogo</a>
        <a class="btn sm" href="#contacto">Enviar candidatura</a>
      </div>
    </div>
    <div id="alzadoApp"></div>
  </section>

<section class="view" id="v-condiciones">
    <div class="head">
      <div>
        <h2>Condiciones de arrendamiento</h2>
        <p>Requisitos transparentes de solvencia, garantías y fases del proceso de selección.</p>
      </div>
    </div>
    <div class="split">
      <div id="condList"></div>
      <div class="panel">
        <h3>Simulador rápido de solvencia</h3>
        <p class="m" style="margin-bottom:12px">Calcula al instante qué viviendas de la promoción encajan con los ingresos netos de tu unidad familiar.</p>
        <label>Ingresos netos mensuales conjuntos (€)
          <input id="ing" type="number" inputmode="decimal" value="3300" min="0" max="1000000" step="100">
        </label>
        <div class="est">
          <span>Renta mensual máxima recomendada</span><br>
          <b id="mxr">1.100 €</b>
        </div>
        <div id="sim" class="m"></div>
      </div>
    </div>
  </section>

  <!-- 5. QUIÉNES SOMOS -->
  <section class="view" id="v-quienes">
    <div class="head"><div><h2>Quiénes somos</h2><p>Gestión patrimonial directa, transparente y sin intermediarios.</p></div></div>
    <div class="split">
      <div class="panel">
        <h3 id="quienesTitle">Deltacor Properties S.L.</h3>
        <div id="quienesP1" class="rt" style="margin-top:10px;color:var(--mut)"></div>
        <div id="quienesP2" class="rt" style="margin-top:10px;color:var(--mut)"></div>
      </div>
      <div class="panel">
        <h3>Nuestro compromiso con el inquilino</h3>
        <ul id="quienesList" style="margin-top:10px;padding-left:18px;color:var(--mut);display:grid;gap:8px"></ul>
      </div>
    </div>
  </section>

  <!-- 6. CONSEJOS DE ALQUILER (CMS) -->
  <section class="view" id="v-consejos">
    <div class="head"><div><h2>Consejos y guías de alquiler</h2><p>Recomendaciones prácticas para candidatos e inquilinos.</p></div></div>
    <div id="blogList"></div>
  </section>

  <!-- 7. FORMULARIO ÚNICO Y CONTACTO -->
  <section class="view" id="v-contacto">
    <div class="head">
      <div>
        <h2>Solicitud de alquiler y contacto</h2>
        <p>Rellena este único formulario para postularte a una o varias viviendas simultáneamente.</p>
      </div>
    </div>
    <div class="split">
      <div class="panel" id="mainFormContainer"></div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="panel">
          <h3 id="oficinaTitle">Oficina de atención</h3>
          <p class="m" id="oficinaDir" style="margin-top:8px"></p>
          <p class="m" id="oficinaHor" style="margin-top:6px"></p>
          <p class="m" id="oficinaEmail" style="margin-top:6px"></p>
          <p class="m" id="oficinaTel" style="margin-top:6px" hidden></p>
          <div id="oficinaWaWrap" style="margin-top:10px" hidden></div>
          <div id="oficinaMapWrap" style="margin-top:14px;border-radius:6px;overflow:hidden;border:1px solid var(--line)"></div>
        </div>
        <div class="panel">
          <h3>Consulta general rápida</h3>
          <form id="quickContact" novalidate>
            <input type="text" name="qc_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
            <label>Nombre<input id="qcName" required minlength="2" maxlength="100" autocomplete="name" autocapitalize="words" placeholder="Tu nombre"></label>
            <label>Email<input id="qcEmail" type="email" required maxlength="160" autocomplete="email" placeholder="tu@email.com"></label>
            <label>Mensaje<textarea id="qcMsg" rows="2" required minlength="4" maxlength="1000" placeholder="¿Tienes alguna duda antes de enviar tu candidatura?"></textarea></label>
            <button class="btn g sm" id="qcSubmit" type="submit" style="width:100%">Enviar consulta</button>
          </form>
        </div>
      </div>
    </div>
  </section>

  <!-- 8. ÁREA DE USUARIOS / MI SOLICITUD -->
  <section class="view" id="v-mi-solicitud"></section>

  <!-- 9. VISTAS DE ADMINISTRACIÓN (Accesibles solo mediante el desplegable de usuario admin) -->
  <section class="view" id="v-admin"></section>

  <!-- 10. TEXTOS LEGALES RGPD / LSSI-CE -->
  <section class="view" id="v-privacidad">
    <div class="head"><div><h2>Aviso Legal, Política de Privacidad y Cookies</h2></div></div>
    <div class="panel legal" id="legalBox"></div>
  </section>
  `;

  let alzadoFiltersExpanded = false;

  const sunProfile = ori => ({
    'Sur': 'Máxima luminosidad todo el día',
    'Sureste': 'Sol de mañana y mediodía',
    'Suroeste': 'Sol de tarde y atardeceres',
    'Este': 'Sol directo por la mañana',
    'Oeste': 'Sol directo por la tarde',
    'Norte': 'Luz indirecta uniforme y gran confort térmico',
    'Noreste': 'Sol suave a primera hora y frescor por la tarde',
    'Noroeste': 'Luz estable y sol de última hora'
  }[ori] || 'Buena ventilación cruzada');

  const unitMatchesAlzado = v => {
    const f = alzadoFilters;
    if (f.st !== 'ALL' && v.st !== f.st) return false;
    if (f.h && Number(v.h) !== f.h) return false;
    if (f.ori !== 'ALL' && String(v.ori || '') !== f.ori) return false;
    if (f.maxR && Number(v.r) > f.maxR) return false;
    if (f.fl !== null && f.fl !== undefined && Number(v.pl) !== Number(f.fl)) return false;
    if (f.t && !v.t) return false;
    if (f.g && !v.g) return false;
    if (f.tr && !v.tr) return false;
    return true;
  };

  const alzadoColorClass = v => {
    if (alzadoColorMode === 'rooms') {
      const h = Math.max(1, Math.min(5, Number(v.h) || 2));
      return `m-h-${h}`;
    }
    if (alzadoColorMode === 'price') return Number(v.r) <= 1050 ? 'm-p-low' : Number(v.r) <= 1350 ? 'm-p-mid' : 'm-p-high';
    const safeSt = normalizeUnitSt(v.st);
    return `m-st-${safeSt}`;
  };

  const renderPromoCardHtml = (p, isAdmin = false) => {
    const meta = getPromoStatusMeta(p);
    const allUnits = getAllPromoUnits(p.id);
    const activeUnits = allUnits.filter(u => u.active !== false);
    const hiddenUnits = allUnits.length - activeUnits.length;
    const availUnits = activeUnits.filter(u => isUnitOpenSt(u.st));
    const minRent = availUnits.length
      ? Math.min(...availUnits.map(u => Number(u.r) || 0))
      : activeUnits.length ? Math.min(...activeUnits.map(u => Number(u.r) || 0)) : 0;
    const isHiddenPromo = !isPromoPublic(p);
    const isFeatured = Boolean(p.isFeatured);
    const coverSrc = getPromoCover(p);
    const canOpenAlzado = isAdmin ? true : (!isHiddenPromo && activeUnits.length > 0);
    return `
      <article class="promo-card ${p.isNew && !isHiddenPromo ? 'is-new' : ''} ${isFeatured ? 'is-featured' : ''} ${isHiddenPromo ? 'is-hidden-promo' : ''}">
        <div class="promo-card-media">
          <img src="${esc(coverSrc)}" alt="${esc(p.name)}" loading="lazy" decoding="async">
          <div class="promo-card-top">
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <span class="st ${meta.cls}">${esc(meta.label)}</span>
              ${isFeatured ? '<span class="st FEAT">★ Portada</span>' : ''}
            </div>
            <span class="ref-badge">${esc(p.location)}</span>
          </div>
          <div class="promo-card-bot">
            <h3>${esc(p.name)}</h3>
            <small>${esc(p.delivery || (p.status === 'construccion' ? 'En preparación · Próximamente' : p.status === 'usada' ? 'Usadas · Alquiler directo' : 'Alquiler obra nueva'))}${p.portalsLabel ? ` · ${esc(p.portalsLabel)}` : ''}</small>
          </div>
        </div>
        <div class="promo-card-body">
          <p class="promo-card-desc">${esc(p.summary || p.description || '')}</p>
          ${!isAdmin && !activeUnits.length ? `
          <div class="promo-kpis promo-kpis-soon"><div><b>Viviendas en preparación</b><span>Apúntate a la lista prioritaria y te avisamos antes de publicarlas</span></div></div>` : `
          <div class="promo-kpis">
            <div><b>${activeUnits.length}${isAdmin && hiddenUnits ? `<small style="font-size:.68rem;color:var(--mut);font-weight:700"> /${allUnits.length}</small>` : ''}</b><span>${isAdmin && hiddenUnits ? 'Activas / Total' : 'Viviendas'}</span></div>
            <div><b>${availUnits.length}</b><span>Disponibles</span></div>
            <div><b>${minRent > 0 ? eur(minRent) : 'Próximamente'}</b><span>${minRent > 0 ? 'Desde / mes' : 'En preparación'}</span></div>
          </div>`}
          ${isAdmin && (isHiddenPromo || hiddenUnits > 0) ? `
            <div style="font-size:.74rem;color:var(--mut);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${isHiddenPromo ? '<span class="st OFF">Promoción oculta en web pública y alzado</span>' : ''}
              ${hiddenUnits > 0 ? `<span class="st OFF">${hiddenUnits} vivienda${hiddenUnits === 1 ? '' : 's'} desactivada${hiddenUnits === 1 ? '' : 's'}</span>` : ''}
            </div>` : ''}
          <div class="promo-card-acts">
            ${!activeUnits.length && !isAdmin
              ? `<button type="button" class="btn sm" data-promo-notify="${esc(p.id)}">${ICO('bell')} Avísame</button>`
              : `<button type="button" class="btn sm" data-open-promo-cat="${esc(p.id)}">Ver viviendas</button>`}
            ${canOpenAlzado ? `<button type="button" class="btn g sm" data-open-promo-alz="${esc(p.id)}">Alzado</button>` : ''}
            ${isAdmin ? `
              <button type="button" class="feat-btn ${isFeatured ? 'is-on' : ''}" data-promo-feature="${esc(p.id)}" title="${isFeatured ? 'Esta promoción es la portada principal de Inicio' : 'Mostrar esta promoción como portada principal en Inicio'}">${isFeatured ? '★ En portada' : '☆ Marcar como portada'}</button>
              <button type="button" class="btn g sm" data-promo-edit="${esc(p.id)}">${ICO('edit')} Editar</button>
              <button type="button" class="vis-toggle ${!isHiddenPromo ? 'is-on' : 'is-off'}" data-promo-toggle="${esc(p.id)}" title="Mostrar u ocultar esta promoción en la web pública y en el alzado interactivo">${!isHiddenPromo ? 'Activa en web' : 'Oculta en web'}</button>
              <button type="button" class="btn g sm" data-promo-add-unit="${esc(p.id)}">${ICO('plus')} Vivienda</button>
              <button type="button" class="btn g sm" data-promo-bulk-units="${esc(p.id)}">${ICO('plus')} Varias</button>
            ` : ''}
          </div>
        </div>
      </article>`;
  };

  const bindPromoGridActions = container => {
    if (!container) return;
    container.onclick = e => {
      if (e.target.closest('[data-promo-notify]')) {
        scrollToAlertBox();
        return;
      }
      const catBtn = e.target.closest('[data-open-promo-cat]');
      if (catBtn) {
        setActiveCatalogPromo(catBtn.dataset.openPromoCat);
        location.hash = 'viviendas';
        return;
      }
      const alzBtn = e.target.closest('[data-open-promo-alz]');
      if (alzBtn) {
        const pid = alzBtn.dataset.openPromoAlz;
        const pr = PROMOS.find(p => p.id === pid);
        if (pr && !isPromoPublic(pr) && isVerifiedAdmin()) {
          setAlzadoShowInactive(true);
        }
        setActiveAlzadoPromo(pid);
        setActivePortal('ALL');
        location.hash = 'alzado';
        return;
      }
      const featBtn = e.target.closest('[data-promo-feature]');
      if (featBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = setFeaturedPromo(featBtn.dataset.promoFeature);
        if (!pr) return;
        refreshAllPropertyViews();
        notify(isPromoPublic(pr)
          ? `«${pr.name}» ahora es la promoción de portada en Inicio`
          : `«${pr.name}» marcada como portada (actívala para mostrarla en Inicio)`);
        return;
      }
      const editBtn = e.target.closest('[data-promo-edit]');
      if (editBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = PROMOS.find(p => p.id === editBtn.dataset.promoEdit);
        if (pr) openPromoEditorModal(pr);
        return;
      }
      const togBtn = e.target.closest('[data-promo-toggle]');
      if (togBtn) {
        if (!isVerifiedAdmin()) return;
        const pr = PROMOS.find(p => p.id === togBtn.dataset.promoToggle);
        if (!pr) return;
        const currentlyVisible = isPromoPublic(pr);
        pr.visible = !currentlyVisible;
        if (pr.visible && pr.status === 'oculta') pr.status = pr.isNew ? 'nueva' : 'activa';
        if (!pr.visible) pr.status = 'oculta';
        savePromos();
        trackBgOp(cloudSavePromo(pr));
        refreshAllPropertyViews();
        notify(pr.visible ? `${pr.name} activada en la web y en el alzado` : `${pr.name} ocultada de la web y del alzado`);
        return;
      }
      const bulkBtn = e.target.closest('[data-promo-bulk-units]');
      if (bulkBtn) {
        if (!isVerifiedAdmin()) return;
        const pid = bulkBtn.dataset.promoBulkUnits;
        openBulkUnitsModal(pid, (_created, promoId) => {
          setAdminInvPromo(promoId);
          setAdminInvVis('PENDING');
          location.hash = 'admin/inventario';
        });
        return;
      }
      const addUnitBtn = e.target.closest('[data-promo-add-unit]');
      if (addUnitBtn) {
        if (!isVerifiedAdmin()) return;
        setAdminInvPromo(addUnitBtn.dataset.promoAddUnit);
        openUnitEditorModal(null, saved => {
          setActiveAlzadoPromo(saved.promoId || adminInvPromo);
          setPreviewRef(saved.ref);
        }, addUnitBtn.dataset.promoAddUnit);
      }
    };
  };

  window.renderPromocionesPage = () => {
    const isAdmin = isVerifiedAdmin();
    const list = isAdmin ? PROMOS : getPublicPromos();
    const isPromosActive = Boolean($('v-promociones')?.classList.contains('on'));
    if (isPromosActive) {
      if ($('promosPageActs')) {
        $('promosPageActs').innerHTML = isAdmin
          ? `<button type="button" class="btn sm" id="pubAddPromoBtn">${ICO('plus')} Añadir nueva promoción</button>
             <a class="btn g sm" href="#admin/promociones">${ICO('sliders')} Panel de promociones</a>`
          : `<a class="btn sm" href="#contacto">Enviar candidatura</a>`;
        if ($('pubAddPromoBtn')) {
          $('pubAddPromoBtn').onclick = () => openPromoEditorModal(null);
        }
      }
      if ($('promosPageGrid')) {
        $('promosPageGrid').innerHTML = list.length
          ? list.map(p => renderPromoCardHtml(p, isAdmin)).join('')
          : `<div class="panel"><p class="m">No hay promociones activas en este momento.</p></div>`;
        bindPromoGridActions($('promosPageGrid'));
      }
      if (window.mountNewHomesAlert) window.mountNewHomesAlert('promosAlertBox', 'Promociones');
    }
    if ($('homePromosActs') && !HOME_AWAITING_CLOUD) {
      $('homePromosActs').innerHTML = `
        ${isAdmin ? `<button type="button" class="btn sm" id="homeAddPromoBtn">${ICO('plus')} Añadir promoción</button>` : ''}
        <a class="btn g sm" href="#promociones">Ver todas (${list.length}) →</a>`;
      if ($('homeAddPromoBtn')) {
        $('homeAddPromoBtn').onclick = () => openPromoEditorModal(null);
      }
    }
    if ($('homePromosGrid') && !HOME_AWAITING_CLOUD) {
      $('homePromosGrid').innerHTML = list.length
        ? list.map(p => renderPromoCardHtml(p, isAdmin)).join('')
        : `<div class="panel"><p class="m">Próximamente anunciaremos nuevas promociones.</p></div>`;
      bindPromoGridActions($('homePromosGrid'));
    }
  };

  window.renderAlzadoPage = () => {
    const root = $('alzadoApp');
    if (!root) return;

    const isAdmin = isVerifiedAdmin();
    const publicPromos = getPublicPromos();
    const hiddenPromos = PROMOS.filter(p => !isPromoPublic(p));
    const visiblePromos = (isAdmin && alzadoShowInactive) ? PROMOS : publicPromos;

    if (!visiblePromos.length) {
      if ($('alzadoTitle')) $('alzadoTitle').textContent = 'Alzado Interactivo · Deltacor Properties';
      root.innerHTML = `
        <div class="panel" style="text-align:center;padding:38px 24px">
          <h3 style="margin-bottom:8px">Sin promociones activas en el alzado interactivo</h3>
          <p class="m" style="max-width:560px;margin:0 auto 16px">${isAdmin && hiddenPromos.length
            ? `Hay ${hiddenPromos.length} promoción${hiddenPromos.length === 1 ? '' : 'es'} desactivada${hiddenPromos.length === 1 ? '' : 's'}, por lo que sus viviendas están ocultas del alzado interactivo público.`
            : 'Actualmente no hay promociones activas publicadas en el alzado interactivo.'}</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${isAdmin && hiddenPromos.length ? `<button type="button" class="btn g sm" id="alzShowHiddenEmptyBtn">Mostrar promociones ocultas (${hiddenPromos.length})</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn sm" id="alzAddPromoEmptyBtn">${ICO('plus')} Añadir nueva promoción</button>` : ''}
            <a class="btn g sm" href="#promociones">Ver promociones</a>
          </div>
        </div>`;
      root.onclick = e => {
        if (e.target.closest('#alzShowHiddenEmptyBtn')) {
          setAlzadoShowInactive(true);
          renderAlzadoPage();
          return;
        }
        if (e.target.closest('#alzAddPromoEmptyBtn')) {
          openPromoEditorModal(null, saved => {
            setActiveAlzadoPromo(saved.id);
            setActivePortal('ALL');
            if (!isPromoPublic(saved)) setAlzadoShowInactive(true);
            renderAlzadoPage();
          });
        }
      };
      return;
    }

    if (!visiblePromos.some(p => p.id === activeAlzadoPromo)) {
      const feat = getFeaturedPromo();
      setActiveAlzadoPromo((feat && visiblePromos.some(p => p.id === feat.id) ? feat : visiblePromos[0]).id);
    }
    const curPromo = visiblePromos.find(p => p.id === activeAlzadoPromo) || visiblePromos[0];
    const curPromoIsHidden = !isPromoPublic(curPromo);
    if ($('alzadoTitle')) {
      $('alzadoTitle').textContent = `Alzado Interactivo · ${curPromo.name}`;
    }

    const promoAllUnits = getAllPromoUnits(curPromo.id);
    const promoPublicUnits = curPromoIsHidden ? [] : promoAllUnits.filter(u => u.active !== false);
    const hiddenCount = promoAllUnits.length - promoPublicUnits.length;
    const baseUnits = (isAdmin && alzadoShowInactive) ? promoAllUnits : promoPublicUnits;
    const hasAnyHidden = hiddenPromos.length > 0 || hiddenCount > 0;
    const hiddenSummaryParts = [];
    if (hiddenPromos.length > 0) hiddenSummaryParts.push(`${hiddenPromos.length} prom.`);
    if (hiddenCount > 0) hiddenSummaryParts.push(`${hiddenCount} viv.`);
    const hiddenSummaryText = hiddenSummaryParts.join(' · ');

    const promoSelectorHtml = visiblePromos.length > 0 ? `
      <div class="promo-switcher" id="alzPromoBar" style="margin-bottom:0">
        ${visiblePromos.map(p => {
          const pAll = getAllPromoUnits(p.id);
          const pHidden = !isPromoPublic(p);
          const pAct = pHidden ? 0 : pAll.filter(u => u.active !== false).length;
          return `<button type="button" class="chip ${p.id === curPromo.id ? 'on' : ''}" data-alz-promo="${esc(p.id)}">
            ${p.isFeatured && !pHidden ? '<span title="Promoción de portada" style="color:var(--b1)">★</span> ' : ''}${esc(p.name)}
            ${p.isNew && !pHidden ? '<span class="new-tag-inline">NUEVA</span>' : ''}
            ${pHidden ? '<span class="off-tag-inline">OCULTA</span>' : ''}
            ${p.status === 'construccion' ? '<span style="font-size:.66rem;opacity:.85">· En preparación</span>' : ''}
            ${isAdmin ? `<span style="opacity:.8">(${pAct}/${pAll.length})</span>` : ''}
          </button>`;
        }).join('')}
        ${isAdmin && (hasAnyHidden || alzadoShowInactive) ? `
          <button type="button" class="chip ${alzadoShowInactive ? 'on' : ''}" id="alzToggleInactiveBtn" style="margin-left:auto">
            ${alzadoShowInactive ? 'Ocultar desactivadas' : `Mostrar ocultas (${hiddenSummaryText})`}
          </button>` : ''}
      </div>` : '';

    if (!baseUnits.length) {
      root.innerHTML = `
        <div class="alz-toolbar">${promoSelectorHtml}</div>
        <div class="panel" style="text-align:center;padding:36px 24px">
          <h3 style="margin-bottom:8px">${isAdmin ? `Alzado automático · ${esc(curPromo.name)}` : `Próximamente · ${esc(curPromo.name)}`}</h3>
          <p class="m" style="max-width:560px;margin:0 auto 14px">${isAdmin
            ? (hiddenCount > 0
              ? `Esta promoción tiene ${hiddenCount} vivienda${hiddenCount === 1 ? '' : 's'} desactivada${hiddenCount === 1 ? '' : 's'} o en una promoción oculta.`
              : `Todavía no hay viviendas activas en <b>${esc(curPromo.name)}</b>. El alzado interactivo se construye automáticamente por portales y plantas a medida que añades viviendas a esta promoción.`)
            : `Todavía no hay viviendas publicadas en <b>${esc(curPromo.name)}</b>. Apúntate a la lista prioritaria y te avisaremos antes que a nadie cuando abran las solicitudes.`}</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${isAdmin && hiddenCount > 0 ? `<button type="button" class="btn g sm" id="alzShowHiddenEmptyBtn">Mostrar viviendas ocultas (${hiddenCount})</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn g sm" id="alzBulkUnitsBtn">${ICO('plus')} Crear varias viviendas</button>` : ''}
            ${isAdmin ? `<button type="button" class="btn sm" id="alzAddFirstBtn">${ICO('plus')} Añadir primera vivienda a ${esc(curPromo.name)}</button>` : ''}
            ${!isAdmin ? `<a class="btn sm" href="#promociones">${ICO('bell')} Avisarme de novedades</a><a class="btn g sm" href="#viviendas">Ver catálogo publicado</a>` : ''}
          </div>
        </div>`;
      root.onclick = e => {
        const prBtn = e.target.closest('[data-alz-promo]');
        if (prBtn) { setActiveAlzadoPromo(prBtn.dataset.alzPromo); setActivePortal('ALL'); renderAlzadoPage(); return; }
        if (e.target.closest('#alzToggleInactiveBtn') || e.target.closest('#alzShowHiddenEmptyBtn')) {
          setAlzadoShowInactive(!alzadoShowInactive);
          renderAlzadoPage();
          return;
        }
        if (e.target.closest('#alzBulkUnitsBtn')) {
          openBulkUnitsModal(curPromo.id, (_created, promoId) => {
            setAdminInvPromo(promoId);
            setAdminInvVis('PENDING');
            location.hash = 'admin/inventario';
          });
          return;
        }
        if (e.target.closest('#alzAddFirstBtn')) {
          openUnitEditorModal(null, saved => {
            setActiveAlzadoPromo(saved.promoId || curPromo.id);
            setPreviewRef(saved.ref);
            setActivePortal('ALL');
            renderAlzadoPage();
          }, curPromo.id);
        }
      };
      return;
    }

    const portals = [...new Set(baseUnits.map(v => String(v.portal || 'Portal A').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    if (activePortal !== 'ALL' && !portals.includes(activePortal)) {
      setActivePortal('ALL');
    }
    const visiblePortals = activePortal === 'ALL' ? portals : [activePortal];
    const scopeUnits = baseUnits.filter(v => visiblePortals.includes(String(v.portal || 'Portal A').trim()));

    const allFloors = [...new Set(scopeUnits.map(v => Number(v.pl)).filter(Number.isFinite))].sort((a, b) => b - a);
    const maxFloor = allFloors.length ? Math.max(...allFloors) : 6;
    if (alzadoFilters.fl !== null && !allFloors.includes(Number(alzadoFilters.fl))) {
      alzadoFilters.fl = null;
    }

    const roomCounts = [...new Set(baseUnits.map(v => Number(v.h)).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
    if (alzadoFilters.h && !roomCounts.includes(alzadoFilters.h)) {
      alzadoFilters.h = 0;
    }

    const orientations = [...new Set(baseUnits.map(v => String(v.ori || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    if (alzadoFilters.ori !== 'ALL' && !orientations.includes(alzadoFilters.ori)) {
      alzadoFilters.ori = 'ALL';
    }

    const highestRent = Math.max(...baseUnits.map(v => Number(v.r) || 0), 1500);
    const rentThresholds = [1050, 1250, 1500];
    if (highestRent > 1500) rentThresholds.push(1800);
    if (highestRent > 1800) rentThresholds.push(2200);
    if (highestRent > 2200) rentThresholds.push(3000);

    const matchedUnits = scopeUnits.filter(unitMatchesAlzado);

    if (!scopeUnits.some(v => v.ref === previewRef)) {
      setPreviewRef((matchedUnits.find(v => isUnitOpenSt(v.st)) || matchedUnits[0] || scopeUnits[0] || baseUnits[0]).ref);
    }
    const cur = baseUnits.find(v => v.ref === previewRef) || scopeUnits[0] || baseUnits[0];
    const curSafeSt = normalizeUnitSt(cur.st);
    const curRefUri = encodeURIComponent(cur.ref);
    const photos = getUnitPhotos(cur);
    const inCmp = CMP.includes(cur.ref);
    const curBookable = isUnitBookable(cur);

    const cntD = scopeUnits.filter(v => isUnitOpenSt(v.st)).length;
    const cntR = scopeUnits.filter(v => v.st === 'R').length;
    const cntA = scopeUnits.filter(v => v.st === 'A').length;
    const cntC = scopeUnits.filter(v => v.st === 'C').length;
    const cntP = scopeUnits.filter(v => v.st === 'P').length;
    const tot = scopeUnits.length || 1;
    const pctD = (cntD / tot * 100).toFixed(1);
    const pctR = (cntR / tot * 100).toFixed(1);
    const pctA = (cntA / tot * 100).toFixed(1);
    const pctC = (cntC / tot * 100).toFixed(1);
    const pctP = (cntP / tot * 100).toFixed(1);

    const activeFilterCount =
      (alzadoFilters.st !== 'ALL' ? 1 : 0) +
      (alzadoFilters.h ? 1 : 0) +
      (alzadoFilters.ori !== 'ALL' ? 1 : 0) +
      (alzadoFilters.maxR ? 1 : 0) +
      (alzadoFilters.fl !== null ? 1 : 0) +
      (alzadoFilters.t ? 1 : 0) +
      (alzadoFilters.g ? 1 : 0) +
      (alzadoFilters.tr ? 1 : 0);
    const hasFilters = activeFilterCount > 0;
    const priceM2 = cur.m2 > 0 ? (cur.r / cur.m2).toFixed(1) : '0.0';
    const fianza = cur.r;
    const garantia = cur.r;
    const entrada = cur.r + fianza + garantia;
    const incNum = Number(alzadoIncome) || 0;
    const ratioVerdict = incNum > 0 ? solvencyVerdict(cur.r, incNum) : null;
    const ratioCls = ratioVerdict ? ratioVerdict.cls : '';
    const ratioMsg = ratioVerdict
      ? ratioVerdict.text
      : `Introduce tus ingresos netos mensuales para comprobar la solvencia sobre esta vivienda (ingresos mínimos: ${eur(minIncomeForRent(cur.r))}/mes).`;

    const roomPalette = { 1: '#a3d959', 2: '#84bd38', 3: '#5a8e1b', 4: '#3c4d5b', 5: '#24303a' };
    const legendHtml = alzadoColorMode === 'status'
      ? `<span><i class="dot ok"></i>Disponible (${cntD})</span><span><i class="dot warn"></i>Reservada (${cntR})</span><span><i class="dot bad"></i>Alquilada (${cntA})</span>${cntC > 0 ? `<span><i class="dot" style="background:#546777"></i>En preparación (${cntC})</span>` : ''}${cntP > 0 ? `<span><i class="dot" style="background:#0e7490"></i>Próximamente (${cntP})</span>` : ''}`
      : alzadoColorMode === 'rooms'
        ? roomCounts.map(n => `<span><i class="dot" style="background:${roomPalette[Math.min(5, n)] || '#3c4d5b'}"></i>${n} Dormitorio${n > 1 ? 's' : ''}</span>`).join('')
        : `<span><i class="dot ok"></i>Hasta 1.050 €/mes</span><span><i class="dot" style="background:#3c4d5b"></i>1.051 – 1.350 €/mes</span><span><i class="dot" style="background:#8a5624"></i>Más de 1.350 €/mes</span>`;

    const colsCls = visiblePortals.length === 1 ? 'cols-1' : visiblePortals.length === 2 ? 'cols-2' : visiblePortals.length === 3 ? 'cols-3' : 'cols-4';
    const hasCustomPlan = Boolean((cur.customPlanUrl && isSafeImageSrc(cur.customPlanUrl)) || normalizePlanPdf(cur.planPdf));
    const salonM2Show = Number(cur.planSalonM2) > 0 ? Number(cur.planSalonM2) : Math.round(cur.m2 * 0.34);

    const curIsNave = isNaveUnit(cur);
    const renderInspectorBody = () => {
      if (alzadoInspTab === 'plan') {
        const planSpecs = curIsNave
          ? `
            <div><small>Zona diáfana aprox.</small><b>${Math.round(cur.m2 * 0.78)} m²</b></div>
            <div><small>Oficina / Despachos</small><b>${Number(cur.h) > 0 ? `${Number(cur.h)} despacho${Number(cur.h) > 1 ? 's' : ''}` : 'Espacio diáfano'}</b></div>
            <div><small>Aseos / Vestuarios</small><b>${Number(cur.b) > 0 ? `${Number(cur.b)} aseo${Number(cur.b) > 1 ? 's' : ''}` : 'A consultar'}</b></div>
            <div><small>${cur.t ? 'Patio / Muelle' : 'Superficie total'}</small><b>${cur.t ? 'Exterior ' + esc(cur.ori) : Number(cur.m2) + ' m² construidos'}</b></div>`
          : `
            <div><small>Salón-comedor aprox.</small><b>${salonM2Show} m²</b></div>
            <div><small>Dormitorio suite</small><b>${Math.round(cur.m2 * 0.17)} m²</b></div>
            <div><small>Cocina y zona día</small><b>${Math.round(cur.m2 * 0.14)} m²</b></div>
            <div><small>${cur.t ? 'Terraza privada' : 'Distribución total'}</small><b>${cur.t ? 'Exterior ' + esc(cur.ori) : Number(cur.m2) + ' m² construidos'}</b></div>`;
        return `
          <div class="alz-plan-clickable" data-open-plan-zoom="${esc(cur.ref)}" title="Pulsa para ampliar y hacer zoom" style="text-align:center;margin-bottom:8px">${buildPlanSvg(cur)}</div>
          <button type="button" class="btn g sm full" data-open-plan-zoom="${esc(cur.ref)}" style="margin-bottom:10px">${ICO('search')} Ampliar plano y hacer zoom</button>
          <div class="alz-spec-mini">${planSpecs}</div>
          <p class="m" style="font-size:.77rem">${cur.planNote ? esc(cur.planNote) : `${hasCustomPlan ? 'Plano técnico de' : 'Plano esquemático orientativo de'} <b>${esc(cur.nombre)}</b>. Solicita el dossier acotado en tu visita o candidatura.`}</p>`;
      }
      if (alzadoInspTab === 'sim') {
        return `
          <div style="margin-bottom:10px">
            <div class="alz-sim-row"><span>Renta mensual</span><b>${eur(cur.r)} / mes</b></div>
            <div class="alz-sim-row"><span>Fianza legal (1 mes · AVS Madrid)</span><b>${eur(fianza)}</b></div>
            <div class="alz-sim-row"><span>Garantía adicional (1 mes)</span><b>${eur(garantia)}</b></div>
            <div class="alz-sim-row"><span>Total estimado a la firma</span><b style="color:var(--b1)">${eur(entrada)}</b></div>
            <div class="alz-sim-row"><span>Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)</span><b>${eur(minIncomeForRent(cur.r))} / mes</b></div>
          </div>
          <label style="margin-bottom:6px;font-size:.78rem">Tus ingresos netos mensuales (€)
            <input id="alzIncomeInp" type="number" inputmode="decimal" min="0" max="1000000" step="any" value="${esc(alzadoIncome)}" placeholder="Ej: 3200">
          </label>
          <div id="alzRatioBox" class="alz-ratio-box ${incNum > 0 ? ratioCls : ''}">${ratioMsg}</div>`;
      }
      const curExtras = curIsNave
        ? [cur.t ? 'Patio/Muelle' : '', cur.g ? 'Parking/Carga' : '', cur.tr ? 'Oficina/Almacén' : ''].filter(Boolean).join(' · ')
        : [cur.t ? 'Terraza' : '', cur.g ? 'Garaje' : '', cur.tr ? 'Trastero' : ''].filter(Boolean).join(' · ');
      return `
        <div class="alz-spec-mini">
          <div><small>Promoción</small><b>${esc(curPromo.name)}</b></div>
          <div><small>Superficie</small><b>${Number(cur.m2)} m² (${priceM2} €/m²)</b></div>
          <div><small>${curIsNave ? 'Tipo / Distribución' : 'Distribución'}</small><b>${esc(unitDistLabel(cur))}</b></div>
          <div><small>Ubicación</small><b>${esc(cur.portal)} · ${floorFullLabel(cur.pl)}</b></div>
          <div><small>Orientación</small><b>${esc(cur.ori)} · CEE ${esc(ceeShort(cur))}</b></div>
          <div><small>Equipamiento</small><b>${curExtras || 'Sin extras'}</b></div>
        </div>
        <p class="m" style="font-size:.82rem;line-height:1.55">${esc(structureDescription(cur.desc).lead)}${structureDescription(cur.desc).sections.length ? ` <a href="#ficha/${encodeURIComponent(cur.ref)}" style="font-weight:700;color:var(--b1)">Ver descripción completa →</a>` : ''}</p>`;
    };

    root.innerHTML = `
      <div class="alz-toolbar">
        ${promoSelectorHtml}
        <div class="alz-top-row">
          <div class="alz-seg" role="tablist" aria-label="Seleccionar vista de portal">
            <button type="button" class="${activePortal === 'ALL' ? 'on' : ''}" data-alz-portal="ALL">Edificio completo (${baseUnits.length})</button>
            ${portals.map(p => {
              const free = baseUnits.filter(v => String(v.portal || 'Portal A').trim() === p && isUnitOpenSt(v.st)).length;
              return `<button type="button" class="${activePortal === p ? 'on' : ''}" data-alz-portal="${esc(p)}">${esc(p)} (${free} libres)</button>`;
            }).join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <div class="alz-seg" aria-label="Modo de visualización">
              <button type="button" class="${alzadoColorMode === 'status' ? 'on' : ''}" data-alz-mode="status">Por estado</button>
              <button type="button" class="${alzadoColorMode === 'rooms' ? 'on' : ''}" data-alz-mode="rooms">Por dormitorios</button>
              <button type="button" class="${alzadoColorMode === 'price' ? 'on' : ''}" data-alz-mode="price">Mapa de renta</button>
            </div>
            ${isAdmin ? `<button type="button" class="btn g sm" id="alzBulkUnitsBtn">${ICO('plus')} Varias</button><button type="button" class="btn sm" id="alzAddUnitBtn">${ICO('plus')} Añadir vivienda</button>` : ''}
          </div>
        </div>

        <div class="mob-filter-bar" style="margin-bottom:0">
          <button type="button" class="btn g sm" id="alzFiltersToggleBtn" aria-expanded="${alzadoFiltersExpanded ? 'true' : 'false'}" style="width:100%;justify-content:space-between">
            <span>${ICO('sliders')} Filtros del alzado${activeFilterCount ? ` <span class="st D" style="margin-left:6px">${activeFilterCount}</span>` : ''}</span>
            <span>${alzadoFiltersExpanded ? 'Ocultar' : 'Mostrar'}</span>
          </button>
        </div>

        <div class="alz-filters-wrap" data-collapsed="${alzadoFiltersExpanded ? 'false' : 'true'}">
          <div class="alz-filters">
            <label>Estado
              <select id="alzFSt">
                <option value="ALL" ${alzadoFilters.st === 'ALL' ? 'selected' : ''}>Todos los estados</option>
                <option value="D" ${alzadoFilters.st === 'D' ? 'selected' : ''}>Solo disponibles</option>
                <option value="R" ${alzadoFilters.st === 'R' ? 'selected' : ''}>Reservadas</option>
                <option value="A" ${alzadoFilters.st === 'A' ? 'selected' : ''}>Alquiladas</option>
                <option value="C" ${alzadoFilters.st === 'C' ? 'selected' : ''}>En preparación</option>
                <option value="P" ${alzadoFilters.st === 'P' ? 'selected' : ''}>Próximamente</option>
              </select>
            </label>
            <label>Dormitorios
              <select id="alzFH">
                <option value="0" ${alzadoFilters.h === 0 ? 'selected' : ''}>Cualquiera</option>
                ${roomCounts.map(n => `<option value="${n}" ${alzadoFilters.h === n ? 'selected' : ''}>${n} Habitaci${n === 1 ? 'ón' : 'ones'}</option>`).join('')}
              </select>
            </label>
            <label>Orientación
              <select id="alzFOri">
                <option value="ALL" ${alzadoFilters.ori === 'ALL' ? 'selected' : ''}>Todas</option>
                ${orientations.map(o => `<option value="${esc(o)}" ${alzadoFilters.ori === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
              </select>
            </label>
            <label>Renta máxima
              <select id="alzFMaxR">
                <option value="0" ${alzadoFilters.maxR === 0 ? 'selected' : ''}>Sin límite</option>
                ${rentThresholds.map(rt => `<option value="${rt}" ${alzadoFilters.maxR === rt ? 'selected' : ''}>Hasta ${eur(rt)}/mes</option>`).join('')}
              </select>
            </label>
            <div class="alz-extras">
              <button type="button" class="chip ${alzadoFilters.t ? 'on' : ''}" data-alz-extra="t">${ICO('sun')} Terraza</button>
              <button type="button" class="chip ${alzadoFilters.g ? 'on' : ''}" data-alz-extra="g">${ICO('car')} Garaje</button>
              <button type="button" class="chip ${alzadoFilters.tr ? 'on' : ''}" data-alz-extra="tr">${ICO('box')} Trastero</button>
              ${hasFilters ? `<button type="button" class="chip" id="alzResetBtn" style="color:#dc2626;border-color:#dc2626">Limpiar</button>` : ''}
            </div>
          </div>
        </div>

        <div class="alz-occ">
          <div class="alz-occ-meta">
            <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">${legendHtml}</div>
            <span class="st ${matchedUnits.length ? 'D' : 'R'}">${matchedUnits.length} de ${scopeUnits.length} viviendas resaltadas${alzadoFilters.fl !== null ? ' · ' + floorFullLabel(alzadoFilters.fl) : ''}</span>
          </div>
          <div class="alz-occ-bar" title="Disponibles ${pctD}% · Reservadas ${pctR}% · Alquiladas ${pctA}%${cntC ? ` · En preparación ${pctC}%` : ''}${cntP ? ` · Próximamente ${pctP}%` : ''}">
            <div class="seg-d" style="width:${pctD}%"></div>
            <div class="seg-r" style="width:${pctR}%"></div>
            <div class="seg-a" style="width:${pctA}%"></div>
            <div class="seg-c" style="width:${pctC}%"></div>
            <div class="seg-p" style="width:${pctP}%"></div>
          </div>
        </div>
      </div>

      <div class="alz-layout">
        <div>
          <div class="alz-building" id="alzBuildingAnchor">
            <div class="alz-roof">
              <span>${ICO('building')} CUBIERTA · ${esc(curPromo.name.toUpperCase())}${curPromo.isNew && !curPromoIsHidden ? ' · NUEVA OBRA' : ''}${curPromoIsHidden ? ' · PROMOCIÓN OCULTA EN WEB' : ''}</span>
              <span>${esc(curPromo.location.toUpperCase())} · ${portals.length} PORTAL${portals.length === 1 ? '' : 'ES'}</span>
            </div>
            <div class="alz-portals ${colsCls}">
              ${visiblePortals.map(portal => {
                const pAll = baseUnits.filter(v => String(v.portal || 'Portal A').trim() === portal);
                const pFree = pAll.filter(v => isUnitOpenSt(v.st)).length;
                return `
                <div class="alz-portal-col">
                  <div class="alz-portal-hd">
                    <b>${esc(portal)}</b>
                    <small>${pFree}/${pAll.length} libres</small>
                  </div>
                  ${allFloors.map(fl => {
                    const fUnits = pAll
                      .filter(v => Number(v.pl) === fl)
                      .sort((a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true }));
                    if (!fUnits.length) return '';
                    const isAttic = fl === maxFloor && maxFloor >= 4 && fUnits.some(u => /ático|atico/i.test(u.nombre || '') || fl >= 6);
                    return `
                    <div class="alz-floor-row">
                      <button type="button" class="alz-fl-tag ${alzadoFilters.fl === fl ? 'on' : ''}" data-alz-fl="${fl}" title="Filtrar ${floorFullLabel(fl)}">
                        <span>${floorShortLabel(fl)}</span>
                        ${fl === 0 ? '<small>Bajo</small>' : (isAttic ? '<small>Ático</small>' : '')}
                      </button>
                      <div class="alz-fl-units">
                        ${fUnits.map(v => {
                          const match = unitMatchesAlzado(v);
                          const sel = v.ref === cur.ref;
                          const isOff = v.active === false;
                          const vNave = isNaveUnit(v);
                          return `
                          <button type="button" class="alz-unit ${alzadoColorClass(v)} ${sel ? 'sel' : ''} ${match ? '' : 'dim'} ${isOff ? 'is-off' : ''}" data-alz-ref="${esc(v.ref)}" title="${esc(v.ref)} · ${esc(v.nombre)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes (${stLabel(v.st)})${isOff ? ' · Oculta en web' : ''}${v.t ? (vNave ? ' · Patio/Muelle' : ' · Terraza') : ''}${v.g ? (vNave ? ' · Parking/Carga' : ' · Garaje') : ''}${v.tr ? (vNave ? ' · Oficina/Almacén' : ' · Trastero') : ''}">
                            <div class="alz-unit-top">
                              <b>${esc(v.ref)}</b>
                              <span style="font-size:.63rem;font-weight:800;color:var(--mut)">${isOff ? 'OFF' : (vNave ? 'NAVE' : `${Number(v.h)}D`)}</span>
                            </div>
                            <div class="alz-unit-mid">${Number(v.m2)} m² · ${esc(v.ori)}</div>
                            <div class="alz-unit-bot">
                              <span>${eur(v.r)}</span>
                              <span class="alz-badges">${v.t ? `<i class="b-t" title="${vNave ? 'Patio / Muelle' : 'Terraza'}">${vNave ? 'P' : 'T'}</i>` : ''}${v.g ? `<i class="b-g" title="${vNave ? 'Parking / Carga' : 'Garaje'}">${vNave ? 'C' : 'G'}</i>` : ''}${v.tr ? `<i class="b-tr" title="${vNave ? 'Oficina / Almacén' : 'Trastero'}">${vNave ? 'Of' : 'Tr'}</i>` : ''}</span>
                            </div>
                          </button>`;
                        }).join('')}
                      </div>
                    </div>`;
                  }).join('')}
                </div>`;
              }).join('')}
            </div>
            <div class="alz-ground">
              <span>PLANTA BAJA · PORTALES DE ACCESO, ZONAS COMUNES Y PATIO AJARDINADO</span>
              <span class="m" style="font-size:.71rem">Accesibilidad universal · Ascensores</span>
            </div>
            <div class="alz-basement">
              <span>SÓTANO -1 / -2 · ${scopeUnits.filter(v => v.g).length} PLAZAS DE GARAJE · ${scopeUnits.filter(v => v.tr).length} TRASTEROS</span>
              <span>Acceso directo por ascensor</span>
            </div>
          </div>

          <div class="panel alz-floor-tbl">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              <h3 style="font-size:1.1rem">Resumen por altura (${activePortal === 'ALL' ? esc(curPromo.name) : esc(activePortal)})</h3>
              <span class="m" style="font-size:.77rem">Pulsa una planta para resaltarla en el alzado</span>
            </div>
            <div class="tbl-wrap">
              <table>
                <thead>
                  <tr><th>Planta</th><th>Libres</th><th>Tipologías</th><th>Rango renta</th><th>Sup. media</th><th>Media €/m²</th></tr>
                </thead>
                <tbody>
                  ${allFloors.map(fl => {
                    const flAll = scopeUnits.filter(v => Number(v.pl) === fl);
                    if (!flAll.length) return '';
                    const flFree = flAll.filter(v => isUnitOpenSt(v.st));
                    const minR = Math.min(...flAll.map(v => v.r));
                    const maxR = Math.max(...flAll.map(v => v.r));
                    const avgM2 = Math.round(flAll.reduce((a, b) => a + b.m2, 0) / flAll.length);
                    const avgPm2 = (flAll.reduce((a, b) => a + (b.m2 > 0 ? b.r / b.m2 : 0), 0) / flAll.length).toFixed(1);
                    const rooms = [...new Set(flAll.map(v => isNaveUnit(v) ? 'Nave' : `${Number(v.h)}D`))].sort((a, b) => (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99)).join(' · ');
                    const isAttic = fl === maxFloor && maxFloor >= 4 && flAll.some(u => /ático|atico/i.test(u.nombre || '') || fl >= 6);
                    return `
                    <tr class="${alzadoFilters.fl === fl ? 'on' : ''}" data-alz-fl="${fl}">
                      <td><b>${floorFullLabel(fl)}</b> ${isAttic ? '<span class="st D" style="margin-left:4px">Áticos</span>' : ''}</td>
                      <td><b>${flFree.length}</b> / ${flAll.length}</td>
                      <td>${rooms}</td>
                      <td>${minR === maxR ? eur(minR) : `${eur(minR)} – ${eur(maxR)}`}</td>
                      <td>${avgM2} m²</td>
                      <td>${avgPm2} €/m²</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <aside class="alz-inspector" aria-label="Detalle de vivienda seleccionada">
          <div class="alz-insp-media" id="alzInspMedia">
            <img src="${esc(photos[0].src)}" alt="${esc(cur.ref)} · ${esc(cur.nombre)}" decoding="async">
            <div class="alz-insp-top">
              <span class="ref-badge">${esc(cur.ref)} · ${esc(cur.portal)} · ${floorShortLabel(cur.pl)}</span>
              <span class="st ${curSafeSt}">${stLabel(curSafeSt)}</span>
            </div>
            <div class="alz-insp-bot">
              <div>
                <b>${esc(cur.nombre)}${curIsNave ? ' <span class="st NAVE" style="font-size:.6rem;padding:1px 6px;vertical-align:middle">NAVE</span>' : ''}</b>
                <small>${esc(curPromo.name)} · ${esc(unitDistLabel(cur))} · ${Number(cur.m2)} m² · ${esc(cur.ori)}</small>
              </div>
              <span class="ref-badge">${photos.length} foto${photos.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div class="alz-insp-body">
            <button type="button" class="btn g sm mob-back-alz" id="alzBackTopBtn" style="width:100%">↑ Volver al alzado del edificio</button>
            ${isAdmin && cur.active === false ? `<div style="margin-bottom:10px"><span class="st OFF">Desactivada / Oculta en web pública</span></div>` : ''}
            <div class="alz-insp-price">
              <span class="price">${eur(cur.r)}<small style="font:600 .8rem 'Plus Jakarta Sans',sans-serif;color:var(--mut)"> /mes</small></span>
              <span class="m" style="font-size:.78rem">Ingresos mín.: <b>${eur(minIncomeForRent(cur.r))}</b></span>
            </div>
            <div class="alz-insp-tabs">
              <button type="button" class="${alzadoInspTab === 'specs' ? 'on' : ''}" data-alz-itab="specs">Resumen</button>
              <button type="button" class="${alzadoInspTab === 'plan' ? 'on' : ''}" data-alz-itab="plan">Plano</button>
              <button type="button" class="${alzadoInspTab === 'sim' ? 'on' : ''}" data-alz-itab="sim">Simulador</button>
            </div>
            ${renderInspectorBody()}
            <div class="alz-insp-actions">
              <a class="btn g sm full" href="#ficha/${curRefUri}">Ver ficha completa</a>
              <button type="button" class="btn g sm btn-cmp ${inCmp ? 'on' : ''}" data-cmp="${esc(cur.ref)}" aria-pressed="${inCmp}">${ICO('columns')}<span class="cmp-lbl"> ${inCmp ? 'En comparador' : 'Comparar'}</span></button>
              <button type="button" class="btn g sm btn-fav ${FAVS.includes(cur.ref) ? 'on' : ''}" data-fav="${esc(cur.ref)}" aria-pressed="${FAVS.includes(cur.ref)}" title="${FAVS.includes(cur.ref) ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}<span class="fav-lbl">${FAVS.includes(cur.ref) ? ' Guardada' : ' Favorita'}</span></button>
              ${isAdmin ? `
                <button type="button" class="btn g sm" id="alzEditUnitBtn">${ICO('edit')} Editar ${esc(cur.ref)}</button>
                <button type="button" class="vis-toggle ${cur.active !== false ? 'is-on' : 'is-off'}" id="alzToggleUnitActBtn" style="justify-content:center">${cur.active !== false ? 'Activa en web' : 'Oculta en web'}</button>
              ` : ''}
              ${curBookable
                ? `<button type="button" class="btn sm full" data-quick-apply="${esc(cur.ref)}">Solicitar ${esc(cur.ref)} ahora →</button>`
                : cur.active === false
                  ? `<button type="button" class="btn g sm full" disabled style="opacity:.6;cursor:not-allowed">Vivienda oculta en web</button>`
                  : `<button type="button" class="btn g sm full" data-waitlist="${esc(cur.ref)}">${ICO('bell')} ${waitlistLabel(cur.st)} (${esc(cur.ref)})</button>`}
            </div>
          </div>
        </aside>
      </div>`;

    root.onclick = e => {
      if (e.target.closest('#alzFiltersToggleBtn')) {
        alzadoFiltersExpanded = !alzadoFiltersExpanded;
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzBackTopBtn')) {
        $('alzBuildingAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const prBtn = e.target.closest('[data-alz-promo]');
      if (prBtn) {
        setActiveAlzadoPromo(prBtn.dataset.alzPromo);
        setActivePortal('ALL');
        alzadoFilters.fl = null;
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzToggleInactiveBtn')) {
        setAlzadoShowInactive(!alzadoShowInactive);
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzAddUnitBtn')) {
        openUnitEditorModal(null, saved => {
          setActiveAlzadoPromo(saved.promoId || curPromo.id);
          setPreviewRef(saved.ref);
          if (activePortal !== 'ALL' && activePortal !== saved.portal) setActivePortal('ALL');
          renderAlzadoPage();
        }, curPromo.id);
        return;
      }
      if (e.target.closest('#alzBulkUnitsBtn')) {
        openBulkUnitsModal(curPromo.id, (_created, promoId) => {
          setAdminInvPromo(promoId);
          setAdminInvVis('PENDING');
          location.hash = 'admin/inventario';
        });
        return;
      }
      if (e.target.closest('#alzEditUnitBtn')) {
        openUnitEditorModal(cur, saved => {
          setActiveAlzadoPromo(saved.promoId || curPromo.id);
          setPreviewRef(saved.ref);
          if (activePortal !== 'ALL' && activePortal !== saved.portal) setActivePortal('ALL');
          renderAlzadoPage();
        });
        return;
      }
      if (e.target.closest('#alzToggleUnitActBtn')) {
        if (!isVerifiedAdmin()) return;
        const wantsActive = cur.active === false || Boolean(cur.needsDetails);
        if (wantsActive) {
          const check = canActivateUnit(cur);
          if (!check.ok) {
            notify(`Completa los detalles de ${cur.ref} antes de activarla (faltan: ${check.missing.slice(0, 3).join(', ')})`);
            return;
          }
        }
        cur.active = wantsActive;
        trackBgOp(cloudSaveUnit(cur));
        refreshAllPropertyViews();
        notify(cur.active ? `${cur.ref} activada en la web pública` : `${cur.ref} desactivada de la web pública`);
        return;
      }
      const pBtn = e.target.closest('[data-alz-portal]');
      if (pBtn) { setActivePortal(pBtn.dataset.alzPortal); renderAlzadoPage(); return; }
      const mBtn = e.target.closest('[data-alz-mode]');
      if (mBtn) { setAlzadoColorMode(mBtn.dataset.alzMode); renderAlzadoPage(); return; }
      const exBtn = e.target.closest('[data-alz-extra]');
      if (exBtn) { const k = exBtn.dataset.alzExtra; alzadoFilters[k] = !alzadoFilters[k]; renderAlzadoPage(); return; }
      const flBtn = e.target.closest('[data-alz-fl]');
      if (flBtn) {
        const fl = Number(flBtn.dataset.alzFl);
        alzadoFilters.fl = alzadoFilters.fl === fl ? null : fl;
        renderAlzadoPage();
        return;
      }
      const refBtn = e.target.closest('[data-alz-ref]');
      if (refBtn) {
        setPreviewRef(refBtn.dataset.alzRef);
        renderAlzadoPage();
        if (window.innerWidth <= 980) {
          requestAnimationFrame(() => {
            root.querySelector('.alz-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
        return;
      }
      const itab = e.target.closest('[data-alz-itab]');
      if (itab) { setAlzadoInspTab(itab.dataset.alzItab); renderAlzadoPage(); return; }
      if (e.target.closest('#alzResetBtn')) {
        setAlzadoFilters({ st: 'ALL', h: 0, ori: 'ALL', maxR: 0, fl: null, t: false, g: false, tr: false });
        renderAlzadoPage();
        return;
      }
      if (e.target.closest('#alzInspMedia')) {
        openPhotoLightbox(photos, 0);
      }
    };

    const bindSel = (id, fn) => { const el = $(id); if (el) el.onchange = () => { fn(el.value); renderAlzadoPage(); }; };
    bindSel('alzFSt', val => alzadoFilters.st = val);
    bindSel('alzFH', val => alzadoFilters.h = Number(val));
    bindSel('alzFOri', val => alzadoFilters.ori = val);
    bindSel('alzFMaxR', val => alzadoFilters.maxR = Number(val));

    const incInp = $('alzIncomeInp');
    if (incInp) {
      incInp.oninput = () => {
        setAlzadoIncome(incInp.value);
        const n = Number(alzadoIncome) || 0;
        const box = $('alzRatioBox');
        if (!box) return;
        if (n <= 0) {
          box.className = 'alz-ratio-box';
          box.textContent = `Introduce tus ingresos netos mensuales para comprobar la solvencia sobre esta vivienda (ingresos mínimos: ${eur(minIncomeForRent(cur.r))}/mes).`;
          return;
        }
        const verdict = solvencyVerdict(cur.r, n);
        box.className = 'alz-ratio-box ' + verdict.cls;
        box.textContent = verdict.text;
      };
    }
  };

  window.renderBuildingExplorer = () => {
    if ($('v-alzado')?.classList.contains('on')) renderAlzadoPage();
  };

  window.applySiteContent = () => {
    const sc = SITE_CONTENT;
    const pubUnits = getPublicUnits();
    const featuredPromo = getFeaturedPromo();
    // Etiqueta general (editable en Admin → Web); la promoción destacada ya se presenta en su tarjeta
    if ($('heroTag') && !HOME_AWAITING_CLOUD) $('heroTag').textContent = sc.heroTag;
    if ($('heroTitle') && !HOME_AWAITING_CLOUD) {
      const ht = $('heroTitle');
      const titleStr = String(sc.heroTitle || '');
      const brandMatch = titleStr.match(/Deltacor Properties/i);
      ht.textContent = '';
      if (brandMatch) {
        const idx = brandMatch.index;
        ht.appendChild(document.createTextNode(titleStr.slice(0, idx)));
        const em = document.createElement('em');
        em.textContent = brandMatch[0];
        ht.appendChild(em);
        ht.appendChild(document.createTextNode(titleStr.slice(idx + brandMatch[0].length)));
      } else {
        ht.textContent = titleStr;
      }
    }
    if ($('heroDesc') && !HOME_AWAITING_CLOUD) $('heroDesc').textContent = sc.heroSubtitle;
    if (!HOME_AWAITING_CLOUD) syncHeroUnitsBtn(pubUnits.length, pubUnits.filter(isUnitBookable).length);
    if ($('promoTitle')) {
      const pname = featuredPromo?.name || sc.promoName;
      $('promoTitle').textContent = `${pname} · Nueva obra, galería y calidades`;
    }
    if ($('promoSub')) { $('promoSub').textContent = sc.promoSubtitle; $('promoSub').hidden = !sc.promoSubtitle; }
    if ($('alzadoTitle')) {
      const pubPromos = getPublicPromos();
      const alzP = pubPromos.find(p => p.id === activeAlzadoPromo) || pubPromos[0];
      $('alzadoTitle').textContent = alzP ? `Alzado Interactivo · ${alzP.name}` : 'Alzado Interactivo · Deltacor Properties';
    }

    const promoPhotos = getPromoPhotos();
    if ($('promoGallery')) {
      const gallerySig = JSON.stringify(promoPhotos.map(ph => [ph.src, ph.caption, ph.file]));
      if ($('promoGallery').dataset.sig !== gallerySig) {
        $('promoGallery').dataset.sig = gallerySig;
        $('promoGallery').innerHTML = promoPhotos.map((ph, idx) => `
          <div class="pg-item ${idx === 0 ? 'pg-main' : ''}" data-lightbox-idx="${idx}">
            <img src="${esc(ph.src)}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
            <div class="pg-cap">
              <span>${esc(ph.caption)}</span>
              ${photoFileLabel(ph.file) ? `<small>${esc(photoFileLabel(ph.file))}</small>` : ''}
            </div>
          </div>`).join('');
      }
    }
    if ($('promoGrid')) {
      $('promoGrid').innerHTML = sc.calidades.map(item => `
        <div class="promo-item">
          <div class="promo-item-hd">${ICO(item.icon || 'pin', 'ico-lg')}<b>${esc(item.title)}</b></div>
          <span>${esc(item.text)}</span>
        </div>`).join('');
    }
    if ($('condList')) {
      $('condList').innerHTML = sc.condiciones.map((c, idx) => `
        <details ${idx === 0 ? 'open' : ''}><summary>${esc(c.title)}</summary><p>${esc(c.text)}</p></details>`).join('');
    }
    if ($('quienesTitle')) $('quienesTitle').textContent = sc.aboutTitle;
    if ($('quienesP1')) $('quienesP1').innerHTML = richTextToHtml(sc.aboutP1);
    if ($('quienesP2')) { $('quienesP2').innerHTML = richTextToHtml(sc.aboutP2); $('quienesP2').hidden = !String(sc.aboutP2 || '').trim(); }
    if ($('quienesList')) {
      const bullets = sc.aboutBullets.filter(b => b.lead || b.text);
      $('quienesList').innerHTML = bullets.map(b => `<li>${b.lead ? `<b>${esc(b.lead)}</b> ` : ''}${esc(b.text)}</li>`).join('');
      $('quienesList').hidden = !bullets.length;
    }
    if ($('oficinaTitle')) $('oficinaTitle').textContent = sc.officeTitle;
    if ($('oficinaDir')) { $('oficinaDir').innerHTML = `${ICO('pin')} <b>Ubicación:</b> ${esc(sc.officeAddress)}`; $('oficinaDir').hidden = !sc.officeAddress; }
    if ($('oficinaHor')) { $('oficinaHor').innerHTML = `${ICO('bolt')} <b>Horario:</b> ${esc(sc.officeHours)}`; $('oficinaHor').hidden = !sc.officeHours; }
    if ($('oficinaEmail')) $('oficinaEmail').innerHTML = `${ICO('file')} <b>Email:</b> ${esc(sc.officeEmail)}`;
    if ($('oficinaTel')) {
      if (sc.officePhone && sc.officePhone.trim()) {
        $('oficinaTel').hidden = false;
        $('oficinaTel').innerHTML = `${ICO('users')} <b>Teléfono:</b> ${esc(sc.officePhone.trim())}`;
      } else {
        $('oficinaTel').hidden = true;
      }
    }
    const getConfiguredWhatsApp = () => {
      const rawWa = String(sc.whatsappPhone || '').trim();
      const rawPh = String(sc.officePhone || '').trim();
      const chosen = rawWa || (/^(\+?34)?\s*[67]\d/.test(rawPh) ? rawPh : '');
      const digits = chosen.replace(/\D/g, '');
      if (digits.length < 9) return '';
      return digits.length === 9 ? '34' + digits : digits;
    };
    const waDigits = getConfiguredWhatsApp();
    const waHref = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent('Hola, me gustaría recibir información sobre las nuevas viviendas en alquiler de Deltacor Properties.')}`
      : '';
    const rawIg = String(sc.instagramUrl !== undefined ? sc.instagramUrl : DEFAULT_SITE_CONTENT.instagramUrl).trim();
    const igHref = cleanInstagramUrl(rawIg);
    if ($('igNavBtn')) {
      if (igHref) {
        $('igNavBtn').href = igHref;
        $('igNavBtn').hidden = false;
      } else {
        $('igNavBtn').hidden = true;
      }
    }
    if ($('footerSocial') && $('igFooterLink')) {
      if (igHref) {
        $('igFooterLink').href = igHref;
        $('footerSocial').hidden = false;
      } else {
        $('footerSocial').hidden = true;
      }
    }
    if ($('waFab')) {
      if (waHref) {
        $('waFab').href = waHref;
        $('waFab').hidden = false;
      } else {
        $('waFab').hidden = true;
      }
    }
    if ($('igFab')) {
      if (igHref) {
        $('igFab').href = igHref;
        $('igFab').hidden = false;
      } else {
        $('igFab').hidden = true;
      }
      $('igFab').classList.toggle('has-wa', Boolean(waHref));
    }
    if ($('fabMenuIg')) {
      if (igHref) {
        $('fabMenuIg').href = igHref;
        $('fabMenuIg').hidden = false;
      } else {
        $('fabMenuIg').hidden = true;
      }
    }
    syncCookieOffset();
    if ($('oficinaWaWrap')) {
      const socialBtns = [];
      if (waHref) socialBtns.push(`<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} Escribir por WhatsApp</a>`);
      if (igHref) socialBtns.push(`<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Instagram</a>`);
      if (socialBtns.length) {
        $('oficinaWaWrap').hidden = false;
        $('oficinaWaWrap').innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">${socialBtns.join('')}</div>`;
      } else {
        $('oficinaWaWrap').hidden = true;
        $('oficinaWaWrap').innerHTML = '';
      }
    }
    document.querySelectorAll('[data-alert-wa-slot]').forEach(slot => {
      const btns = [];
      if (waHref) btns.push(`<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} WhatsApp</a>`);
      if (igHref) btns.push(`<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Seguir en Instagram</a>`);
      if (btns.length) {
        slot.hidden = false;
        slot.innerHTML = `<span class="m" style="font-size:.8rem">¿Prefieres contacto o novedades directas?</span>${btns.join('')}`;
      } else {
        slot.hidden = true;
        slot.innerHTML = '';
      }
    });
    if ($('oficinaMapWrap')) {
      const candidateMap = String(sc.mapUrl || '').trim();
      const safeMap = isSafeMapUrl(candidateMap) ? candidateMap : DEFAULT_SITE_CONTENT.mapUrl;
      const curMapIframe = $('oficinaMapWrap').querySelector('iframe');
      if (!curMapIframe || curMapIframe.getAttribute('src') !== safeMap) {
        $('oficinaMapWrap').innerHTML = `<iframe title="Mapa de ubicación" width="100%" height="210" style="border:0;display:block" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" src="${esc(safeMap)}"></iframe>`;
      }
    }
    if ($('legalBox')) {
      // Títulos principales (I, II…) y subtítulos (1, 2…) que se añaden desde el panel
      $('legalBox').innerHTML = legalDocToHtml(getLegalDoc(sc));
    }
  };

  let lastAlertSubAt = 0;
  let lastAlertSubEmail = '';
  const mountNewHomesAlert = (hostId, originLabel = 'Portada') => {
    const host = $(hostId);
    if (!host) return;
    if (host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';
    const p = hostId;
    const rawWa = String(SITE_CONTENT.whatsappPhone || '').trim();
    const rawPh = String(SITE_CONTENT.officePhone || '').trim();
    const chosenWa = rawWa || (/^(\+?34)?\s*[67]\d/.test(rawPh) ? rawPh : '');
    const waDigits = chosenWa.replace(/\D/g, '');
    const waNum = waDigits.length >= 9 ? (waDigits.length === 9 ? '34' + waDigits : waDigits) : '';
    const waHref = waNum
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('Hola, quiero apuntarme a los avisos de nuevas viviendas de Deltacor Properties.')}`
      : '';
    const rawIg = String(SITE_CONTENT.instagramUrl !== undefined ? SITE_CONTENT.instagramUrl : DEFAULT_SITE_CONTENT.instagramUrl).trim();
    const igHref = cleanInstagramUrl(rawIg);

    const drawForm = () => {
      const card = $(`${p}Card`);
      if (!card) return;
      card.innerHTML = `
        <form id="${p}Form" novalidate>
          <input type="text" name="al_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div class="alert-form-grid">
            <label>Nombre *
              <input id="${p}Name" required minlength="2" maxlength="120" autocomplete="name" autocapitalize="words" placeholder="Tu nombre">
            </label>
            <label>Correo electrónico *
              <input id="${p}Email" type="email" required maxlength="180" autocomplete="email" placeholder="tu@correo.com">
            </label>
          </div>
          <div class="alert-form-grid">
            <label>Dormitorios
              <select id="${p}Rooms">
                <option value="Cualquiera">Cualquiera</option>
                <option value="1 dormitorio">1 dormitorio</option>
                <option value="2 dormitorios">2 dormitorios</option>
                <option value="3 dormitorios">3 dormitorios</option>
                <option value="4 o más dormitorios">4 o más dormitorios</option>
              </select>
            </label>
            <label>Presupuesto máximo
              <select id="${p}Budget">
                <option value="Sin límite">Sin límite</option>
                <option value="Hasta 950 €/mes">Hasta 950 €/mes</option>
                <option value="Hasta 1.150 €/mes">Hasta 1.150 €/mes</option>
                <option value="Hasta 1.350 €/mes">Hasta 1.350 €/mes</option>
                <option value="Hasta 1.600 €/mes">Hasta 1.600 €/mes</option>
                <option value="Más de 1.600 €/mes">Más de 1.600 €/mes</option>
              </select>
            </label>
          </div>
          <label>Teléfono / WhatsApp (opcional)
            <input id="${p}Phone" type="tel" maxlength="24" autocomplete="tel" placeholder="Ej. 600 000 000">
          </label>
          <label class="alert-rgpd">
            <input type="checkbox" id="${p}Rgpd" required>
            <span>Acepto la <a href="#privacidad">Política de Privacidad</a> y recibir avisos prioritarios de nuevas viviendas de Deltacor Properties (baja en cualquier momento).</span>
          </label>
          <div id="${p}Err" style="color:var(--bad-tx);font-size:.79rem;font-weight:600;margin-bottom:10px" hidden></div>
          <button type="submit" class="btn" id="${p}Submit" style="width:100%">${ICO('bell')} Avisarme antes que nadie</button>
        </form>`;

      const form = $(`${p}Form`);
      const errBox = $(`${p}Err`);
      const showErr = msg => {
        if (!errBox) return;
        errBox.textContent = msg;
        errBox.hidden = !msg;
      };

      form.onsubmit = async e => {
        e.preventDefault();
        showErr('');
        if (form.querySelector('[name="al_hp"]')?.value) {
          notify('¡Suscripción registrada!');
          return;
        }
        const nombre = $(`${p}Name`).value.trim();
        const email = $(`${p}Email`).value.trim().toLowerCase();
        const telefono = $(`${p}Phone`).value.trim();
        const habitaciones = $(`${p}Rooms`).value;
        const presupuesto = $(`${p}Budget`).value;
        const rgpdOk = $(`${p}Rgpd`).checked;

        if (nombre.length < 2) { showErr('Introduce tu nombre (mínimo 2 caracteres).'); $(`${p}Name`).focus(); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 180) { showErr('Introduce un correo electrónico válido.'); $(`${p}Email`).focus(); return; }
        if (telefono && telefono.replace(/\D/g, '').length < 9) { showErr('Si indicas teléfono, introduce al menos 9 dígitos.'); $(`${p}Phone`).focus(); return; }
        if (!rgpdOk) { showErr('Debes aceptar la Política de Privacidad para suscribirte.'); $(`${p}Rgpd`).focus(); return; }

        const now = Date.now();
        if (email === lastAlertSubEmail && now - lastAlertSubAt < 30000) {
          showErr('Ya acabas de registrar este correo hace unos segundos.');
          return;
        }

        const btn = $(`${p}Submit`);
        const prevHtml = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = 'Registrando aviso…';

        const randPart = (typeof crypto !== 'undefined' && crypto.getRandomValues)
          ? Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(36)).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
          : Math.random().toString(36).slice(2, 10).toUpperCase();
        const subRecord = {
          id: `SUB-${randPart.padEnd(6, '0')}`,
          fecha: new Date().toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }),
          nombre: nombre.slice(0, 140),
          email: email.slice(0, 180),
          telefono: telefono.slice(0, 24),
          habitaciones: String(habitaciones || 'Cualquiera').slice(0, 40),
          presupuesto: String(presupuesto || 'Sin límite').slice(0, 40),
          origen: String(originLabel || 'Web').slice(0, 60),
          estado: 'Activo'
        };

        const cfg = getCfg();
        const [cloudOk, sheetRes] = await Promise.all([
          cloudSaveSubscriber(subRecord),
          cfg.appsScriptUrl
            ? postToAppsScript(cfg.appsScriptUrl, { action: 'subscribe_alert', ...subRecord }).catch(() => ({ ok: false }))
            : Promise.resolve({ ok: false })
        ]);
        const sheetOk = Boolean(sheetRes && sheetRes.ok && !sheetRes.opaque);

        let fallbackMailOk = false;
        // Fallback automático a Web3Forms solo si Firestore y Apps Script v4.7 aún no están activos (0 consumo en operación normal)
        if (!cloudOk && !sheetOk) {
          const mailRes = await sendWeb3Forms({
            subject: `[Lista Prioritaria] Nueva suscripción · ${subRecord.nombre}`,
            nombre: subRecord.nombre,
            email: subRecord.email,
            telefono: subRecord.telefono || 'No indicado',
            dormitorios: subRecord.habitaciones,
            presupuesto: subRecord.presupuesto,
            origen: subRecord.origen
          });
          fallbackMailOk = Boolean(mailRes && mailRes.ok);
        }

        if (!cloudOk && !sheetOk && !fallbackMailOk) {
          btn.disabled = false;
          btn.innerHTML = prevHtml;
          showErr('No pudimos guardar tu suscripción en este momento. Revisa tu conexión e inténtalo de nuevo.');
          return;
        }

        lastAlertSubAt = Date.now();
        lastAlertSubEmail = email;
        if (isVerifiedAdmin()) {
          setSubs([subRecord, ...SUBS.filter(x => String(x.email || '').toLowerCase() !== email)]);
        }
        notify('¡Apuntado! Te avisaremos antes que nadie de las nuevas viviendas.');
        card.innerHTML = `
          <div class="alert-success">
            <div class="alert-success-ico">${ICO('check')}</div>
            <h3>¡Ya estás en la lista prioritaria!</h3>
            <p>Hemos registrado <b>${esc(subRecord.email)}</b>. En cuanto abramos una nueva promoción o quede disponible una vivienda compatible, te avisaremos antes de publicarla en portales.</p>
            <div class="alert-pref-pills">
              <span>${ICO('building')} ${esc(subRecord.habitaciones)}</span>
              <span>${ICO('sliders')} ${esc(subRecord.presupuesto)}</span>
              ${subRecord.telefono ? `<span>${ICO('whatsapp')} ${esc(subRecord.telefono)}</span>` : ''}
            </div>
            <button type="button" class="btn g sm" id="${p}Again">Registrar otro correo</button>
          </div>`;
        const againBtn = $(`${p}Again`);
        if (againBtn) againBtn.onclick = () => drawForm();
      };
    };

    host.innerHTML = `
      <div class="alert-band" aria-label="Suscripción a alertas de nuevas viviendas">
        <div class="alert-band-inner">
          <div class="alert-copy">
            <div class="alert-kicker">${ICO('bell')} Lista prioritaria · Próximas viviendas</div>
            <h2>Entérate antes que nadie de las nuevas viviendas</h2>
            <p>Suscríbete y recibe un aviso directo en cuanto tengamos pisos, casas, naves o nuevas promociones disponibles que encajen con tus criterios, antes de publicarlos en portales.</p>
            <ul class="alert-perks">
              <li>${ICO('check')} <span><b>Acceso anticipado</b> a nuevos lanzamientos y bajas de viviendas en alquiler directo.</span></li>
              <li>${ICO('check')} <span><b>Solo lo que buscas:</b> filtramos por dormitorios y presupuesto orientativo.</span></li>
              <li>${ICO('check')} <span><b>Sin spam ni intermediarios:</b> trato directo con la propiedad y baja inmediata.</span></li>
            </ul>
            <div class="alert-wa-row" data-alert-wa-slot ${(waHref || igHref) ? '' : 'hidden'}>
              ${(waHref || igHref) ? `<span class="m" style="font-size:.8rem">¿Prefieres contacto o novedades directas?</span>${waHref ? `<a class="btn ok sm" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${ICO('whatsapp')} WhatsApp</a>` : ''}${igHref ? `<a class="btn btn-ig sm" href="${esc(igHref)}" target="_blank" rel="noopener noreferrer">${ICO('instagram')} Seguir en Instagram</a>` : ''}` : ''}
            </div>
          </div>
          <div class="alert-form-card" id="${p}Card"></div>
        </div>
      </div>`;
    drawForm();
  };
  window.mountNewHomesAlert = mountNewHomesAlert;

  window.refreshInicio = (opts = {}) => {
    if (HOME_AWAITING_CLOUD) return;
    const sc = SITE_CONTENT;
    const isAdmin = isVerifiedAdmin();
    const promoPhotos = getPromoPhotos();
    const pubPromos = getPublicPromos();
    const featuredPromo = getFeaturedPromo();
    const pubUnits = getPublicUnits();
    const dispNow = pubUnits.filter(isUnitBookable);
    const featUnits = featuredPromo ? getPublicUnits(featuredPromo.id) : [];
    const featDisp = featUnits.filter(isUnitBookable);
    const minNow = dispNow.length ? Math.min(...dispNow.map(v => v.r)) : (pubUnits.length ? Math.min(...pubUnits.map(v => v.r)) : 890);
    const featRoomCounts = [...new Set(featUnits.map(v => Number(v.h)).filter(n => n > 0))].sort((a, b) => a - b);
    const portals = [...new Set(featUnits.map(v => String(v.portal || 'Portal A').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));

    if ($('heroTag')) $('heroTag').textContent = sc.heroTag;
    syncHeroUnitsBtn(pubUnits.length, dispNow.length);
    if ($('homeStats')) {
      // Solo se muestran cifras con valor: un "0" en portada transmite abandono
      const tiles = [];
      if (pubPromos.length) tiles.push([pubPromos.length, pubPromos.length === 1 ? 'Promoción activa' : 'Promociones activas']);
      if (pubUnits.length) {
        tiles.push([pubUnits.length, pubUnits.length === 1 ? 'Vivienda activa' : 'Viviendas activas']);
        if (dispNow.length) tiles.push([dispNow.length, 'Disponibles ahora']);
        tiles.push([`desde ${eur(minNow)}`, 'Renta mensual']);
      } else {
        tiles.push(['Próximamente', 'Nuevas viviendas en preparación']);
      }
      $('homeStats').innerHTML = tiles.map(([b, l]) => `<div><b>${esc(String(b))}</b><span>${esc(l)}</span></div>`).join('');
    }
    if (opts.includePromos !== false) renderPromocionesPage();

    // Sin viviendas disponibles se oculta la sección: el bloque de alertas de debajo ya cubre ese caso
    if ($('homeFeaturedHead')) $('homeFeaturedHead').hidden = !dispNow.length;
    if ($('homeFeatured')) $('homeFeatured').hidden = !dispNow.length;
    if ($('homeFeatured')) {
      $('homeFeatured').innerHTML = dispNow.length
        ? dispNow.slice(0, 4).map(propertyCard).join('')
        : `<div class="panel"><p class="m">Actualmente no hay viviendas disponibles activas. Consulta nuestras promociones para próximos lanzamientos.</p></div>`;
    }
    mountNewHomesAlert('homeAlertBox', 'Portada');
    // Sin viviendas disponibles, la lista prioritaria es lo más útil: se sube justo bajo las promociones.
    // Se mueve el mismo bloque (no se vuelve a crear), así no se pierde lo que el visitante haya escrito.
    {
      const alertBox = $('homeAlertBox');
      const slot = dispNow.length ? $('homeAlertBottomSlot') : $('homeAlertTopSlot');
      if (alertBox && slot && alertBox.parentNode !== slot) slot.appendChild(alertBox);
    }
    // El QR de cartelería es una herramienta interna: solo lo ven los administradores
    if ($('homeQrShowcase') && !isAdmin) {
      $('homeQrShowcase').hidden = true;
      $('homeQrShowcase').innerHTML = '';
      $('homeQrShowcase').dataset.sig = '';
    } else if ($('homeQrShowcase')) {
      $('homeQrShowcase').hidden = false;
      const qrUrl = getCfg().baseUrl + '?qr=1#viviendas';
      const qrSub = featuredPromo ? `${featuredPromo.name.toUpperCase()} · ALQUILER DIRECTO` : 'DELTACOR PROPERTIES · ALQUILER DIRECTO';
      const qrSig = `${qrUrl}|${pubUnits.length}|${qrSub}`;
      if ($('homeQrShowcase').dataset.sig !== qrSig) {
        $('homeQrShowcase').dataset.sig = qrSig;
        $('homeQrShowcase').innerHTML = `
          <div class="qr-box-frame">${makeQrSvg(qrUrl, 'DELTACOR PROPERTIES', `CATÁLOGO ${pubUnits.length} VIVIENDAS`)}</div>
          <div>
            <span class="tag" style="margin-bottom:8px">CÓDIGO QR ESCANEABLE · CARTELERÍA Y FOLLETOS</span>
            <h3 style="font-size:1.4rem;margin-bottom:6px">Acceso móvil directo a Deltacor Properties</h3>
            <p class="m" style="margin-bottom:12px">Este código QR cumple el estándar <b>ISO/IEC 18004</b> y es 100 % escaneable desde cualquier teléfono. Dirige directamente al catálogo actualizado de promociones y viviendas activas.</p>
            <div class="cta">
              <button type="button" class="btn sm" id="homeDlQrPng">${ICO('download')} Descargar PNG Alta Res.</button>
              <button type="button" class="btn g sm" id="homeDlQrSvg">${ICO('file')} Descargar SVG Vectorial</button>
            </div>
          </div>`;
        $('homeDlQrPng').onclick = () => downloadQrPng(qrUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', qrSub);
        $('homeDlQrSvg').onclick = () => downloadQrSvg(qrUrl, 'QR_General_Deltacor_Properties', 'DELTACOR PROPERTIES', qrSub);
      }
    }
    if ($('promoGallery')) {
      $('promoGallery').onclick = e => {
        const card = e.target.closest('[data-lightbox-idx]');
        if (card) openPhotoLightbox(getPromoPhotos(), Number(card.dataset.lightboxIdx));
      };
    }
    if ($('homeHeroVisual')) {
      if (!featuredPromo) {
        const emptyHeroSig = `empty|${isAdmin}`;
        if ($('homeHeroVisual').dataset.sig !== emptyHeroSig) {
          $('homeHeroVisual').dataset.sig = emptyHeroSig;
          $('homeHeroVisual').innerHTML = `
            <div class="panel" style="padding:28px;text-align:center;min-height:240px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px">
              <span class="st OFF">SIN PROMOCIONES ACTIVAS</span>
              <h3 style="margin:0">Próximos lanzamientos de Deltacor Properties</h3>
              <p class="m" style="margin:0;max-width:360px">Actualmente no hay promociones visibles en la web pública.</p>
              ${isAdmin ? `<a class="btn sm" href="#admin/promociones" style="margin-top:4px">${ICO('sliders')} Gestionar promociones</a>` : ''}
            </div>`;
        }
      } else {
        const facadeSrc = getPromoCover(featuredPromo) || promoPhotos[0].src;
        const fMeta = getPromoStatusMeta(featuredPromo);
        const featRoomsTxt = featRoomCounts.length ? ` · ${featRoomCounts.join('·')} dorm.` : '';
        const featPortalsTxt = portals.length
          ? (portals.length <= 3 ? portals.join(', ') : `${portals.length} Portales`)
          : (featuredPromo.portalsLabel || 'Obra nueva');
        const heroSig = JSON.stringify([
          featuredPromo.id, featuredPromo.name, featuredPromo.location, featuredPromo.status,
          Boolean(featuredPromo.isNew), featuredPromo.delivery || sc.heroCardCaption,
          facadeSrc, featDisp.length, featUnits.length, featRoomsTxt, featPortalsTxt
        ]);
        if ($('homeHeroVisual').dataset.sig !== heroSig) {
          $('homeHeroVisual').dataset.sig = heroSig;
          const existingMedia = $('heroFacadeClick');
          const existingImg = existingMedia?.querySelector('img');
          const statusCls = `st ${fMeta.cls}`;
          const statusTxt = featuredPromo.isNew ? 'NUEVA · OBRA NUEVA' : fMeta.label;
          const badgeTxt = featDisp.length ? `${featDisp.length} libres · ${featuredPromo.location}` : featuredPromo.location;
          const capSmall = `${featuredPromo.delivery || sc.heroCardCaption}${featUnits.length ? ` · ${featUnits.length} vivienda${featUnits.length === 1 ? '' : 's'} activa${featUnits.length === 1 ? '' : 's'}` : ''}${featRoomsTxt}`;
          if (existingMedia && existingImg && $('heroOpenAlzadoBtn')) {
            if (existingImg.getAttribute('src') !== facadeSrc) existingImg.setAttribute('src', facadeSrc);
            existingImg.setAttribute('alt', featuredPromo.name);
            const topSt = existingMedia.querySelector('.hero-visual-top .st');
            const topBadge = existingMedia.querySelector('.hero-visual-top .ref-badge');
            const capB = existingMedia.querySelector('.hero-visual-cap b');
            const capSm = existingMedia.querySelector('.hero-visual-cap small');
            const metaPortal = $('homeHeroVisual').querySelector('.hero-visual-meta span');
            if (topSt) { topSt.className = statusCls; topSt.textContent = statusTxt; }
            if (topBadge) topBadge.textContent = badgeTxt;
            if (capB) capB.textContent = featuredPromo.name;
            if (capSm) capSm.textContent = capSmall;
            const metaRow = $('homeHeroVisual').querySelector('.hero-visual-meta');
            if (metaRow) {
              metaRow.innerHTML = `
                  <span>${ICO('building')} ${esc(featPortalsTxt)}</span>
                  <span>${ICO('sun')} Terrazas y Áticos</span>
                  <span>${ICO('car')} Garaje + Trastero</span>`;
            } else if (metaPortal) {
              metaPortal.innerHTML = `${ICO('building')} ${esc(featPortalsTxt)}`;
            }
          } else {
            $('homeHeroVisual').innerHTML = `
              <div class="hero-visual-media" id="heroFacadeClick">
                <img src="${esc(facadeSrc)}" alt="${esc(featuredPromo.name)}" decoding="async" fetchpriority="high">
                <div class="hero-visual-top">
                  <span class="${statusCls}">${esc(statusTxt)}</span>
                  <span class="ref-badge">${esc(badgeTxt)}</span>
                </div>
                <div class="hero-visual-cap">
                  <b>${esc(featuredPromo.name)}</b>
                  <small>${esc(capSmall)}</small>
                </div>
              </div>
              <div class="hero-visual-foot">
                <div class="hero-visual-meta">
                  <span>${ICO('building')} ${esc(featPortalsTxt)}</span>
                  <span>${ICO('sun')} Terrazas y Áticos</span>
                  <span>${ICO('car')} Garaje + Trastero</span>
                </div>
                <button type="button" class="btn sm" id="heroOpenAlzadoBtn">Abrir alzado →</button>
              </div>`;
          }
          $('heroFacadeClick').onclick = () => {
            if (featuredPromo.id === 'cadmia') {
              openPhotoLightbox(getPromoPhotos(), 0);
            } else {
              openPhotoLightbox([{ src: facadeSrc, caption: featuredPromo.name, file: featuredPromo.location }], 0);
            }
          };
          $('heroOpenAlzadoBtn').onclick = () => {
            setActiveAlzadoPromo(featuredPromo.id);
            setActivePortal('ALL');
            location.hash = 'alzado';
          };
        }
      }
    }
  };

  let activeLightboxCleanup = null;
  window.openPhotoLightbox = (photos, startIdx = 0) => {
    if (!Array.isArray(photos) || !photos.length) return;
    if (activeLightboxCleanup) {
      activeLightboxCleanup();
      activeLightboxCleanup = null;
    }
    let idx = Math.max(0, Math.min(photos.length - 1, Number(startIdx) || 0));
    const dlg = $('dlg');
    const step = delta => {
      if (photos.length <= 1) return;
      idx = (idx + delta + photos.length) % photos.length;
      draw();
    };
    const onKey = e => {
      if (!dlg.open) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    };
    const cleanup = () => {
      document.removeEventListener('keydown', onKey);
      dlg.removeEventListener('close', cleanup);
      if (activeLightboxCleanup === cleanup) activeLightboxCleanup = null;
    };
    activeLightboxCleanup = cleanup;
    document.addEventListener('keydown', onKey);
    dlg.addEventListener('close', cleanup, { once: true });

    const draw = () => {
      const ph = photos[idx] || photos[0];
      dlg.classList.add('wide');
      dlg.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px">
          <div style="min-width:0">
            <b style="font-size:.95rem;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ph.caption || 'Imagen')}</b>
            <div class="m" style="font-family:ui-monospace,monospace;font-size:.74rem">${esc(photoFileLabel(ph.file))}${photoFileLabel(ph.file) ? ' · ' : ''}${idx + 1} / ${photos.length}</div>
          </div>
          <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
        </div>
        <div id="lbStage" style="border-radius:6px;overflow:hidden;border:1px solid var(--line);background:#0f171d;touch-action:pan-y">
          <img src="${esc(ph.src)}" alt="${esc(ph.caption || 'Imagen')}" decoding="async" style="width:100%;max-height:66vh;object-fit:contain;display:block;user-select:none">
        </div>
        ${photos.length > 1 ? `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px">
          <button type="button" class="btn g sm" id="lbPrev">← Anterior</button>
          <span class="m" style="font-size:.76rem">${idx + 1} / ${photos.length}</span>
          <button type="button" class="btn g sm" id="lbNext">Siguiente →</button>
        </div>` : ''}`;
      safeShowModal(dlg);
      if ($('lbPrev')) $('lbPrev').onclick = () => step(-1);
      if ($('lbNext')) $('lbNext').onclick = () => step(1);
      const stage = $('lbStage');
      if (stage && photos.length > 1) {
        let touchX = null;
        stage.ontouchstart = e => { touchX = e.touches?.[0]?.clientX ?? null; };
        stage.ontouchend = e => {
          if (touchX === null) return;
          const dx = (e.changedTouches?.[0]?.clientX ?? touchX) - touchX;
          touchX = null;
          if (Math.abs(dx) > 42) step(dx < 0 ? 1 : -1);
        };
      }
    };
    draw();
  };

  window.syncCmpUi = () => {
    document.querySelectorAll('[data-cmp]').forEach(el => {
      const active = CMP.includes(el.dataset.cmp);
      el.classList.toggle('on', active);
      el.setAttribute('aria-pressed', String(active));
      const lbl = el.querySelector('.cmp-lbl');
      if (lbl) lbl.textContent = active ? ' En comparador' : ' Comparar';
    });
  };

  window.renderCompareBar = () => {
    const bar = $('compareBar');
    if (!bar) return;
    if (!CMP.length) {
      bar.hidden = true;
      $('chatFab')?.classList.remove('has-cmp');
      $('waFab')?.classList.remove('has-cmp');
      $('igFab')?.classList.remove('has-cmp');
      $('chatPanel')?.classList.remove('has-cmp');
      syncCookieOffset();
      return;
    }
    bar.hidden = false;
    $('chatFab')?.classList.add('has-cmp');
    $('waFab')?.classList.add('has-cmp');
    $('igFab')?.classList.add('has-cmp');
    $('chatPanel')?.classList.add('has-cmp');
    bar.innerHTML = `
      <span style="font-size:.82rem;font-weight:700">${ICO('columns')} Comparador (${CMP.length}/3):</span>
      <div class="cmp-chips">${CMP.map(r => `<span>${esc(r)}</span>`).join('')}</div>
      <div style="display:flex;gap:6px;margin-left:auto">
        <button type="button" class="btn sm" id="openCmpModalBtn">Comparar</button>
        <button type="button" class="btn g sm" id="clearCmpBtn" style="color:var(--tx)">Limpiar</button>
      </div>`;
    syncCookieOffset();
    $('openCmpModalBtn').onclick = openCompareModal;
    $('clearCmpBtn').onclick = () => {
      setCmp([]);
      syncCmpUi();
      renderCompareBar();
    };
  };

  window.openCompareModal = () => {
    const items = CMP.map(r => V.find(v => v.ref === r)).filter(Boolean);
    if (!items.length) return;
    const availIds = items.filter(isUnitBookable).map(v => v.ref);
    const rows = [
      ['Promoción', v => esc(unitOrigin(v))],
      ['Tipo', v => isNaveUnit(v) ? '<span class="st NAVE">Nave</span>' : 'Vivienda'],
      ['Estado', v => { const s = normalizeUnitSt(v.st); return `<span class="st ${s}">${stLabel(s)}</span>`; }],
      ['Ubicación', v => esc(unitPlaceLabel(v))],
      ['Distribución', v => esc(unitDistLabel(v))],
      ['Superficie', v => `${Number(v.m2)} m²`],
      ['Orientación', v => esc(v.ori)],
      ['Terraza / Patio', v => v.t ? (isNaveUnit(v) ? 'Patio / Muelle' : 'Sí') : 'No'],
      ['Garaje / Extras', v => isNaveUnit(v)
        ? `${v.g ? 'Parking/Carga sí' : 'Sin parking'} · ${v.tr ? 'Oficina/Almacén sí' : 'Sin oficina'}`
        : `${v.g ? 'Garaje sí' : 'Sin garaje'} · ${v.tr ? 'Trastero sí' : 'Sin trastero'}`],
      ['Renta mensual', v => `<b style="color:var(--b1)">${eur(v.r)}/mes</b>`],
      ['Fianza legal (1 mes)', v => eur(v.r)],
      [`Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, v => `<b>${eur(minIncomeForRent(v.r))}/mes</b>`]
    ];
    $('dlg').classList.add('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3>Comparativa de Viviendas (${items.length})</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Característica</th>
              ${items.map(v => `<th><a href="#ficha/${encodeURIComponent(v.ref)}" data-close-dlg style="color:var(--b1);text-decoration:none">${esc(v.ref)}</a></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows.map(([label, fn]) => `<tr><td><b>${label}</b></td>${items.map(v => `<td>${fn(v)}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px">
        <button type="button" class="btn g sm" data-close-dlg>Cerrar</button>
        ${availIds.length ? `<button type="button" class="btn sm" id="applyComparedBtn">Solicitar las ${availIds.length} disponibles juntas →</button>` : ''}
      </div>`;
    safeShowModal($('dlg'));
    if ($('applyComparedBtn')) {
      $('applyComparedBtn').onclick = () => {
        const { added, capped } = addUnitsToSelection(availIds);
        $('dlg').close();
        location.hash = 'contacto';
        notify(capped
          ? `Añadidas hasta el máximo de ${MAX_SEL_UNITS} viviendas en tu candidatura única`
          : `${added || availIds.length} vivienda(s) listas en tu candidatura única`);
      };
    }
  };

  const F = { h: 0, kind: 'ALL', onlyU: false, t: false, g: false, tr: false, onlyD: false, onlyFav: false, maxPrice: null, sort: 'avail' };
  window.renderCatalog = () => {
    const pubPromos = getPublicPromos();
    const pubStandalone = getPublicUnits(SIN_PROMO_ID).length;
    if (activeCatalogPromo !== 'ALL' && !pubPromos.some(p => p.id === activeCatalogPromo) && !(activeCatalogPromo === SIN_PROMO_ID && pubStandalone)) {
      setActiveCatalogPromo('ALL');
    }
    const allPubUnits = getPublicUnits('ALL');
    if (PUBLIC_SYNC_DONE) {
      const pubRefSet = new Set(allPubUnits.map(v => v.ref));
      const prunedFavs = FAVS.filter(r => pubRefSet.has(r));
      if (prunedFavs.length !== FAVS.length) {
        setFavs(prunedFavs);
        saveFavs();
      }
    }
    const hasPubNaves = allPubUnits.some(isNaveUnit);
    if ($('naveFilterChip')) {
      $('naveFilterChip').hidden = !hasPubNaves;
      if (!hasPubNaves && F.kind === 'nave') {
        F.kind = 'ALL';
        $('naveFilterChip').classList.remove('on');
        $('ch')?.querySelector('[data-h="0"]')?.classList.add('on');
      }
    }
    const isUsadaUnit = v => getPromoById(v.promoId).status === 'usada';
    const hasPubUsadas = allPubUnits.some(isUsadaUnit);
    if ($('usadaFilterChip')) {
      $('usadaFilterChip').hidden = !hasPubUsadas;
      if (!hasPubUsadas && F.onlyU) {
        F.onlyU = false;
        $('usadaFilterChip').classList.remove('on');
      }
    }
    if ($('favCountChip')) $('favCountChip').textContent = String(FAVS.length);
    if ($('fSort')) $('fSort').value = F.sort;

    const sw = $('catPromoSwitcher');
    if (sw) {
      sw.innerHTML = `
        <button type="button" class="chip ${activeCatalogPromo === 'ALL' ? 'on' : ''}" data-cat-promo="ALL">Todas las promociones</button>
        ${pubPromos.map(p => `<button type="button" class="chip ${activeCatalogPromo === p.id ? 'on' : ''}" data-cat-promo="${esc(p.id)}">
            ${esc(p.name)}
            ${p.status === 'usada' ? '<span class="st U" style="font-size:.58rem;padding:1px 5px;margin-left:4px">USADAS</span>' : (p.isNew ? '<span class="new-tag-inline">NUEVA</span>' : '')}
          </button>`).join('')}
        ${pubStandalone ? `<button type="button" class="chip ${activeCatalogPromo === SIN_PROMO_ID ? 'on' : ''}" data-cat-promo="${SIN_PROMO_ID}">${esc(STANDALONE_GROUP_NAME)}</button>` : ''}`;
      sw.onclick = e => {
        const b = e.target.closest('[data-cat-promo]');
        if (!b) return;
        setActiveCatalogPromo(b.dataset.catPromo);
        F.maxPrice = null;
        renderCatalog();
      };
    }

    const baseUnits = getPublicUnits(activeCatalogPromo);
    const fPlEl = $('fPl');
    if (fPlEl) {
      const prevVal = fPlEl.value || 'ALL';
      const dynFloors = [...new Set(baseUnits.map(v => Number(v.pl)).filter(Number.isFinite))].sort((a, b) => a - b);
      fPlEl.innerHTML = `<option value="ALL">Todas las plantas</option>` +
        dynFloors.map(p => `<option value="${p}">${p === 0 ? 'Planta Baja (0)' : `Planta ${p}`}</option>`).join('');
      fPlEl.value = prevVal === 'ALL' || dynFloors.includes(Number(prevVal)) ? prevVal : 'ALL';
    }

    const rents = baseUnits.map(v => Number(v.r)).filter(n => Number.isFinite(n) && n > 0);
    const rawMin = rents.length ? Math.min(...rents) : 800;
    const rawMax = rents.length ? Math.max(...rents) : 2000;
    const minBound = Math.max(300, Math.floor(rawMin / 50) * 50);
    const maxBound = Math.max(minBound + 100, Math.ceil(rawMax / 50) * 50);
    const mxEl = $('mx');
    if (mxEl) {
      mxEl.min = String(minBound);
      mxEl.max = String(maxBound);
      const activeVal = (F.maxPrice !== null && F.maxPrice >= minBound && F.maxPrice < maxBound) ? F.maxPrice : maxBound;
      mxEl.value = String(activeVal);
      const pct = maxBound > minBound ? ((activeVal - minBound) / (maxBound - minBound)) * 100 : 100;
      mxEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
      const isUnlimited = activeVal >= maxBound;
      if ($('mxVal')) $('mxVal').textContent = isUnlimited ? `Sin límite (${eur(maxBound)})` : `Hasta ${eur(activeVal)}/mes`;
      if ($('mxReset')) $('mxReset').hidden = isUnlimited;
      if ($('mxMinLbl')) $('mxMinLbl').textContent = eur(minBound);
      if ($('mxMidLbl')) $('mxMidLbl').textContent = eur(Math.round((minBound + maxBound) / 2 / 25) * 25);
      if ($('mxMaxLbl')) $('mxMaxLbl').textContent = eur(maxBound);
    }

    const q = ($('q')?.value || '').trim().toUpperCase();
    const mx = (F.maxPrice !== null && F.maxPrice < maxBound) ? F.maxPrice : Infinity;
    const plRaw = $('fPl')?.value ?? 'ALL';
    const plFilter = plRaw === 'ALL' ? null : Number(plRaw);
    const advCount = (q ? 1 : 0) + (plFilter !== null ? 1 : 0) + (mx < Infinity ? 1 : 0);
    if ($('catAdvCount')) {
      $('catAdvCount').textContent = String(advCount);
      $('catAdvCount').style.display = advCount > 0 ? 'inline-flex' : 'none';
    }
    const res = baseUnits.filter(v =>
      (F.kind === 'ALL' || (F.kind === 'nave' && isNaveUnit(v))) &&
      (!F.onlyU || isUsadaUnit(v)) &&
      (!F.h || (!isNaveUnit(v) && Number(v.h) === F.h)) &&
      (!F.t || v.t) &&
      (!F.g || v.g) &&
      (!F.tr || v.tr) &&
      (!F.onlyD || isUnitBookable(v)) &&
      (!F.onlyFav || FAVS.includes(v.ref)) &&
      (plFilter === null || Number(v.pl) === plFilter) &&
      Number(v.r) <= mx &&
      (String(v.ref || '').toUpperCase().includes(q) || String(v.portal || '').toUpperCase().includes(q) || String(v.nombre || '').toUpperCase().includes(q) || (isNaveUnit(v) ? 'NAVE INDUSTRIAL' : 'PISO VIVIENDA').includes(q) || (isUsadaUnit(v) ? 'USADA USADAS' : '').includes(q) || unitOrigin(v).toUpperCase().includes(q))
    );

    const cmpRef = (a, b) => String(a.ref || '').localeCompare(String(b.ref || ''), 'es', { numeric: true });
    res.sort((a, b) => {
      if (F.sort === 'price-asc') return (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'price-desc') return (Number(b.r) - Number(a.r)) || cmpRef(a, b);
      if (F.sort === 'm2-desc') return (Number(b.m2) - Number(a.m2)) || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'pl-desc') return (Number(b.pl) - Number(a.pl)) || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
      if (F.sort === 'ref') return cmpRef(a, b);
      const bookDiff = (isUnitBookable(b) ? 1 : 0) - (isUnitBookable(a) ? 1 : 0);
      return bookDiff || (Number(a.r) - Number(b.r)) || cmpRef(a, b);
    });

    const favBanner = $('favBanner');
    if (favBanner) {
      const favUnits = FAVS.map(r => allPubUnits.find(v => v.ref === r)).filter(Boolean);
      if (favUnits.length) {
        const bookableFavs = favUnits.filter(isUnitBookable).map(v => v.ref);
        const refsPreview = favUnits.slice(0, 5).map(v => esc(v.ref)).join(', ') + (favUnits.length > 5 ? ` y ${favUnits.length - 5} más` : '');
        favBanner.hidden = false;
        favBanner.innerHTML = `
          <div>
            <b>${ICO('heart')} ${favUnits.length} vivienda${favUnits.length === 1 ? '' : 's'} favorita${favUnits.length === 1 ? '' : 's'}:</b>
            <span class="m">${refsPreview}</span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            ${bookableFavs.length
              ? `<button type="button" class="btn sm" id="applyFavsBtn">${bookableFavs.length === 1 ? 'Solicitar favorita disponible →' : `Solicitar ${bookableFavs.length} favoritas disponibles juntas →`}</button>`
              : `<span class="m" style="font-size:.78rem">Ninguna libre ahora (usa «Avísame»)</span>`}
            <button type="button" class="btn g sm" id="clearFavsBtn">Limpiar</button>
          </div>`;
        if ($('applyFavsBtn')) {
          $('applyFavsBtn').onclick = () => {
            const { added, capped } = addUnitsToSelection(bookableFavs);
            location.hash = 'contacto';
            notify(capped
              ? `Añadidas hasta el máximo de ${MAX_SEL_UNITS} favoritas en tu candidatura única`
              : `${added || bookableFavs.length} favorita(s) disponible(s) listas en tu candidatura única`);
          };
        }
        if ($('clearFavsBtn')) {
          $('clearFavsBtn').onclick = () => {
            setFavs([]);
            saveFavs();
            if (F.onlyFav) {
              F.onlyFav = false;
              $('favFilterChip')?.classList.remove('on');
            }
            syncFavUi();
            renderCatalog();
            notify('Lista de favoritas limpiada');
          };
        }
      } else {
        favBanner.hidden = true;
        favBanner.innerHTML = '';
      }
    }

    if ($('catCountHint')) {
      $('catCountHint').innerHTML = `Mostrando <b>${res.length}</b> de ${baseUnits.length} vivienda${baseUnits.length === 1 ? '' : 's'} activa${baseUnits.length === 1 ? '' : 's'}`;
    }
    if ($('catSolvHint')) {
      $('catSolvHint').innerHTML = mx < Infinity
        ? `Presupuesto ≤ <b>${eur(mx)}/mes</b> · Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%): <b>${eur(minIncomeForRent(mx))}/mes</b>`
        : `Rango actual: <b>${eur(rawMin)} – ${eur(rawMax)}/mes</b>`;
    }
    $('gr').innerHTML = res.length
      ? res.map(propertyCard).join('')
      : `<div class="panel"><p class="m">${F.onlyFav ? 'No tienes viviendas favoritas que coincidan con los filtros activos. Pulsa el corazón en cualquier vivienda para guardarla aquí.' : 'No hay viviendas activas que coincidan con esos filtros. Prueba a subir el presupuesto máximo o limpiar algún filtro.'}</p></div>`;
  };

  if ($('catAdvToggleBtn') && $('catAdvFilters')) {
    $('catAdvToggleBtn').onclick = () => {
      const wrap = $('catAdvFilters');
      const collapsed = wrap.getAttribute('data-collapsed') !== 'false';
      wrap.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
      $('catAdvToggleBtn').setAttribute('aria-expanded', collapsed ? 'true' : 'false');
    };
  }

  $('ch').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.h !== undefined) {
      F.h = Number(b.dataset.h);
      F.kind = 'ALL';
      [...$('ch').children].forEach(c => {
        if (c.dataset.h !== undefined) c.classList.toggle('on', c === b);
        if (c.dataset.kind !== undefined) c.classList.remove('on');
      });
    } else if (b.dataset.kind !== undefined) {
      F.kind = F.kind === b.dataset.kind ? 'ALL' : b.dataset.kind;
      if (F.kind !== 'ALL') F.h = 0;
      [...$('ch').children].forEach(c => {
        if (c.dataset.kind !== undefined) c.classList.toggle('on', F.kind === c.dataset.kind);
        if (c.dataset.h !== undefined) c.classList.toggle('on', F.kind === 'ALL' && Number(c.dataset.h) === F.h);
      });
    } else {
      const k = b.dataset.x; F[k] = !F[k]; b.classList.toggle('on', F[k]);
    }
    renderCatalog();
  };
  let catSearchTimer = null;
  $('q').oninput = () => {
    clearTimeout(catSearchTimer);
    catSearchTimer = setTimeout(renderCatalog, 120);
  };
  $('fPl').onchange = renderCatalog;
  if ($('fSort')) {
    $('fSort').onchange = () => {
      F.sort = $('fSort').value || 'avail';
      renderCatalog();
    };
  }
  let catSliderRaf = 0;
  $('mx').oninput = () => {
    const val = Number($('mx').value);
    const minB = Number($('mx').min);
    const maxB = Number($('mx').max);
    F.maxPrice = val >= maxB ? null : val;
    const pct = maxB > minB ? ((val - minB) / (maxB - minB)) * 100 : 100;
    $('mx').style.setProperty('--pct', `${pct.toFixed(1)}%`);
    if ($('mxVal')) $('mxVal').textContent = val >= maxB ? `Sin límite (${eur(maxB)})` : `Hasta ${eur(val)}/mes`;
    if (!catSliderRaf) {
      catSliderRaf = requestAnimationFrame(() => {
        catSliderRaf = 0;
        renderCatalog();
      });
    }
  };
  $('mxReset').onclick = () => {
    F.maxPrice = null;
    renderCatalog();
  };

  const updateSim = () => {
    const inc = Math.max(0, Number($('ing').value || 0));
    const maxR = maxRentForIncome(inc);
    $('mxr').textContent = eur(maxR);
    const opts = V.filter(v => isUnitBookable(v) && v.r <= maxR);
    $('sim').innerHTML = opts.length
      ? `Con <b>${eur(inc)}/mes</b> calificas directamente para <b>${opts.length} viviendas disponibles</b>: ${opts.slice(0, 10).map(v => `<a href="#ficha/${encodeURIComponent(v.ref)}" style="color:var(--b1);font-weight:700">${esc(v.ref)}</a>`).join(', ')}${opts.length > 10 ? '…' : ''}`
      : 'Con estos ingresos necesitarías presentar aval bancario o avalista solvente.';
  };
  $('ing').oninput = updateSim; updateSim();
  window.updateCondicionesSim = updateSim;

  window.renderBlogList = () => {
    const isAdmin = isVerifiedAdmin();
    const host = $('blogList');
    if (!host) return;
    host.innerHTML = BLOG.map(b => `
      <details open>
        <summary>
          <span><span class="tag" style="margin:0 8px 0 0">${esc(b.cat)}</span>${esc(b.title)}</span>
          ${isAdmin ? `<button type="button" class="btn g sm" data-pub-edit-blog="${Number(b.id)}" style="margin-left:auto">${ICO('edit')} Editar</button>` : ''}
        </summary>
        ${b.image && isSafeImageSrc(b.image) ? `<img class="blog-cover" src="${esc(b.image)}" alt="${esc(b.title)}" loading="lazy" decoding="async">` : ''}
        <p style="font-size:.78rem;margin-top:6px">Publicado el ${esc(b.date)}</p>
        <div class="rt">${richTextToHtml(b.body)}</div>
      </details>`).join('');
    host.onclick = e => {
      const editBtn = e.target.closest('[data-pub-edit-blog]');
      if (!editBtn) return;
      e.preventDefault();
      e.stopPropagation();
      setPendingEditBlogId(Number(editBtn.dataset.pubEditBlog));
      location.hash = 'admin/blog';
    };
  };
  renderBlogList();

  $('quickContact').onsubmit = async e => {
    e.preventDefault();
    const fm = e.target;
    if (fm.qc_hp && fm.qc_hp.value) return;
    if (!fm.checkValidity()) { fm.reportValidity(); return; }
    const name = $('qcName').value.trim().slice(0, 100);
    const email = $('qcEmail').value.trim().toLowerCase().slice(0, 160);
    const msg = $('qcMsg').value.trim().slice(0, 1000);
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || msg.length < 4) {
      notify('Completa correctamente tu nombre, email y mensaje');
      return;
    }
    const lim = checkRateLimit('quick-contact', 8000);
    if (!lim.allowed) {
      notify(`Espera ${lim.waitSec}s antes de enviar otra consulta`);
      return;
    }
    const btn = $('qcSubmit');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    const res = await sendContactMessage({
      tipo: 'consulta',
      nombre: name,
      email,
      mensaje: msg,
      origen: 'Formulario de consulta rápida'
    }, {
      subject: `Consulta rápida Web Deltacor Properties - ${name}`,
      name,
      email,
      replyto: email,
      message: msg
    });
    btn.disabled = false;
    btn.textContent = 'Enviar consulta';
    if (res.ok) {
      fm.reset();
      notify('Consulta enviada correctamente al equipo de Deltacor Properties');
    } else {
      notify('No se pudo enviar la consulta ahora. Inténtalo de nuevo.');
    }
  };

  applySiteContent();
}
