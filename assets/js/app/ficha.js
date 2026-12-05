/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Ficha de vivienda (assets/js/app/ficha.js)
   Ficha individual (#ficha/REF): galería, datos, plano, 3D y solicitud.
   ========================================================================== */
import { minIncomeForRent, SOLVENCY_MAX_RENT_PCT } from '../../../src/config.js';
import { esc, isSafeImageSrc } from '../../../src/security.js';
import {
  canActivateUnit, CEE_LETTERS, isNaveUnit, isStandaloneUnit, normalizePlanPdf, resolveElevator,
  structureDescription
} from '../../../src/units.js';
import { model3dHref, normalizeModel3dRef } from '../../../src/model3d.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './area-clientes.js';
import { trackBgOp } from './integraciones.js';
import { $, copyTextToClipboard, eur, getCfg, notify, safeDecodeParam, safeShowModal } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { isVerifiedAdmin } from './sesion.js';
import {
  certPdfHref, getPromoById, getPublicUnits, getUnitPhotos, isSameOriginHref, isUnitBookable, isUnitPublic,
  normalizeUnitSt, photoFileLabel, planPdfHref, refreshAllPropertyViews, STATS, unitCertInfo, unitDistLabel,
  unitOrigin, unitPlaceLabel, unitRoomsShort, V
} from './catalogo.js';
import { cloudSaveUnit, saveStats } from './nube.js';
import { downloadQrPng, downloadQrSvg, makeQrSvg } from './qr.js';
import { DOC_PROFILES, FAVS, loadDocChecks, saveDocChecks } from './navegacion.js';
import { buildPlanSvg, openPlanViewerModal } from './planos.js';
import { floorFullLabel, stLabel, waitlistLabel } from './tarjetas.js';
import { bindUniqueForm, renderUniqueForm } from './formulario.js';
import { openUnitEditorModal } from './panel.js';

/* ==========================================================================
   FICHA INDIVIDUAL (#ficha/REF-XX)
   ========================================================================== */
/** Descripción de vivienda: resumen visible + apartados ordenados tras «Ver descripción completa». */
function renderUnitDescriptionHtml(text, idBase = 'unitDesc') {
  const d = structureDescription(text);
  if (!d.lead && !d.sections.length) return '';
  const secHtml = d.sections.map(sec => sec.group
    ? `<h4 class="desc-group">${esc(sec.title)}</h4>`
    : `<section class="desc-sec">
        <h5>${esc(sec.title)}${sec.subtitle ? ` <small>${esc(sec.subtitle)}</small>` : ''}</h5>
        ${sec.items.length > 1 ? `<ul>${sec.items.map(it => `<li>${esc(it)}</li>`).join('')}</ul>` : `<p>${esc(sec.items[0] || '')}</p>`}
      </section>`).join('');
  const titles = d.sections.filter(sec => !sec.group && sec.title !== 'Más detalles').map(sec => sec.title.toLowerCase());
  const hint = titles.length ? `<small>${esc(titles.slice(0, 4).join(' · '))}${titles.length > 4 ? ' · …' : ''}</small>` : '';
  return `
      <div class="desc-block">
        <p class="desc-lead">${esc(d.lead)}</p>
        ${d.sections.length ? `
        <div class="desc-more" id="${idBase}More" hidden>${secHtml}</div>
        <button type="button" class="desc-toggle" data-desc-toggle="${idBase}More" aria-expanded="false" aria-controls="${idBase}More"><span class="desc-toggle-txt"><b>Ver descripción completa</b>${hint}</span><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>` : ''}
      </div>`;
}

export function renderFicha(ref) {
  const decodedRef = safeDecodeParam(ref).trim().toUpperCase();
  const isAdmin = isVerifiedAdmin();
  const exactUnit = decodedRef ? V.find(x => String(x.ref || '').toUpperCase() === decodedRef) : null;
  if (decodedRef && !exactUnit) {
    // Referencia renombrada: los enlaces y QR antiguos llevan a la vivienda con su referencia actual
    const aliasUnit = V.find(x => !x.deleted && Array.isArray(x.refAliases) && x.refAliases.some(a => String(a || '').toUpperCase() === decodedRef));
    if (aliasUnit) {
      location.replace(`#ficha/${encodeURIComponent(aliasUnit.ref)}`);
      return;
    }
    document.title = `${decodedRef} · Vivienda no encontrada | Deltacor Properties`;
    $('v-ficha').innerHTML = `
      <div class="ficha-bar">
        <a class="btn g sm" href="#viviendas">← Volver al listado</a>
      </div>
      <div class="panel" style="margin-top:16px;text-align:center;padding:34px 20px">
        <span class="st OFF" style="margin-bottom:10px">REFERENCIA NO ENCONTRADA</span>
        <h2 style="margin:6px 0 8px">No encontramos la vivienda ${esc(decodedRef)}</h2>
        <p class="m" style="max-width:480px;margin:0 auto 18px">Es posible que esta referencia haya sido retirada o que el enlace tenga una errata. Explora nuestras viviendas disponibles en tiempo real.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <a class="btn sm" href="#viviendas">Ver viviendas disponibles</a>
          <a class="btn g sm" href="#promociones">Ver promociones</a>
        </div>
      </div>`;
    return;
  }
  const v = exactUnit || getPublicUnits()[0] || V[0];
  if (!v) return;
  const promo = getPromoById(v.promoId);
  const unitPublic = isUnitPublic(v);
  const bookable = isUnitBookable(v);
  const safeRef = esc(v.ref);
  const safeRefUri = encodeURIComponent(v.ref);
  const safeSt = normalizeUnitSt(v.st);

  if (!unitPublic && !isAdmin) {
    document.title = 'Vivienda no disponible | Deltacor Properties';
    $('v-ficha').innerHTML = `
      <div class="ficha-bar">
        <a class="btn g sm" href="#viviendas">← Volver al listado</a>
      </div>
      <div class="panel" style="margin-top:16px;text-align:center;padding:34px 20px">
        <span class="st OFF" style="margin-bottom:10px">NO DISPONIBLE</span>
        <h2 style="margin:6px 0 8px">Esta vivienda no está disponible actualmente</h2>
        <p class="m" style="max-width:480px;margin:0 auto 18px">La referencia solicitada está oculta o fuera de comercialización en este momento. Explora nuestras viviendas activas disponibles.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <a class="btn sm" href="#viviendas">Ver viviendas disponibles</a>
          <a class="btn g sm" href="#promociones">Ver promociones</a>
        </div>
      </div>`;
    return;
  }

  const isNave = isNaveUnit(v);
  document.title = `${v.ref} · ${v.nombre || unitRoomsShort(v)} · ${promo.name} | Deltacor Properties`;

  STATS.views[v.ref] = (STATS.views[v.ref] || 0) + 1;
  saveStats();

  const photos = getUnitPhotos(v);
  const shareUrl = getCfg().baseUrl + '?qr=1&ref=' + safeRefUri + '#ficha/' + safeRefUri;
  const waText = encodeURIComponent(`Deltacor Properties · ${promo.name} (${v.ref} · ${v.nombre || unitRoomsShort(v)}): ${v.m2} m², ${eur(v.r)}/mes -> ${shareUrl}`);

  const planSvg = buildPlanSvg(v);
  const planImgOk = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const planPdf = normalizePlanPdf(v.planPdf);
  const planPdfUrl = planPdf ? planPdfHref(planPdf) : '';
  const model3d = normalizeModel3dRef(v.model3d);
  const isFav = FAVS.includes(v.ref);
  const certInfo = unitCertInfo(v);
  const elevator = resolveElevator(v);
  const rentVal = Number(v.r) || 0;

  $('v-ficha').innerHTML = `
  <div class="ficha-bar">
    <a class="btn g sm" href="#viviendas">← Volver al listado</a>
    <div class="ficha-share-row">
      ${isAdmin ? `<button type="button" class="vis-toggle ${v.active !== false ? 'is-on' : 'is-off'}" id="fichaToggleActBtn">${v.active !== false ? 'Activa en web' : 'Oculta en web'}</button>` : ''}
      ${isAdmin ? `<button type="button" class="btn sm" id="fichaEditUnitBtn">${ICO('edit')} Editar ${isNave ? 'nave' : 'vivienda'}</button>` : ''}
      <a class="btn g sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${waText}">WhatsApp</a>
      <a class="btn g sm" href="mailto:?subject=${encodeURIComponent(`Deltacor Properties · ${promo.name} · ${v.ref}`)}&body=${waText}">Email</a>
      <button type="button" class="btn g sm" id="copyFichaLink">Copiar enlace</button>
    </div>
  </div>

  ${!unitPublic ? `
  <div class="panel" style="margin-top:14px;border-style:dashed;background:var(--card2);padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <span class="m" style="font-size:.84rem"><b>Aviso:</b> ${isNave ? 'Esta nave' : 'Esta vivienda'} está actualmente <b>desactivada / oculta</b> en el catálogo público (por ejemplo, por encontrarse ocupada o en preparación).</span>
    ${isAdmin ? `<span class="st OFF">Solo visible para administración</span>` : ''}
  </div>` : ''}

  <div class="ficha-hero">
    <div>
      <div class="gallery-stage">
        <div class="gallery-media">
        ${model3d ? `<button type="button" class="v3d-cta" data-v3d-open title="Recorre la vivienda en 3D">${ICO('cube')}<span><b>Ver en 3D</b><small>Recorrido virtual</small></span></button>` : ''}
        <div class="gallery-main" id="galMain" title="Pulsa para ampliar en pantalla completa" style="touch-action:pan-y">
          <img id="galImg" src="${esc(photos[0].src)}" alt="${esc(photos[0].caption)}" decoding="async" fetchpriority="high">
          <div class="gallery-overlay">
            <span class="ref-badge">${safeRef} · ${esc(unitPlaceLabel(v))}</span>
            <span class="st ${safeSt}">${stLabel(safeSt)}</span>
          </div>
          <span class="gallery-counter" id="galCounter">1 / ${photos.length}</span>
        </div>
        </div>
        <div class="gallery-bar">
          <div>
            <b id="galCaption" style="font-size:.86rem;display:block">${esc(photos[0].caption)}</b>
            <small id="galFile">${esc(photoFileLabel(photos[0].file))}</small>
          </div>
          <button type="button" class="btn g sm" id="openLightboxBtn">${ICO('search')} Ampliar</button>
        </div>
      </div>

      <div class="thumb-strip" id="galThumbs">
        ${photos.map((ph, idx) => `
          <button type="button" class="thumb-btn ${idx === 0 ? 'on' : ''}" data-slide="${idx}" title="${esc(ph.caption)}">
            <img src="${esc(ph.src)}" alt="${esc(ph.caption)}" loading="lazy" decoding="async">
          </button>`).join('')}
        <button type="button" class="thumb-btn plan-tb" data-slide="plan" title="${planPdf ? 'Ver plano técnico (PDF)' : 'Ver plano arquitectónico'}">
          ${planImgOk
            ? `<img src="${esc(v.customPlanUrl)}" alt="Plano ${safeRef}" loading="lazy" decoding="async" style="opacity:.88">`
            : planPdf
              ? `<span>${ICO('file')}<br>Plano PDF</span>`
              : `<span>${ICO('ruler')}<br>Plano</span>`}
        </button>
        ${model3d ? `<button type="button" class="thumb-btn v3d-tb" data-v3d-open title="Recorrido 3D de la tipología"><span>${ICO('cube')}<br>Ver en 3D</span></button>` : ''}
      </div>
    </div>

    <div class="panel">
      <div class="ficha-head-block">
        <div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px">
            <span class="tag" style="margin:0">${esc(unitOrigin(v).toUpperCase())}</span>
            ${promo.status === 'usada' ? '<span class="st U">USADAS</span>' : (promo.isNew ? '<span class="st NEW">NUEVA · OBRA NUEVA</span>' : '')}
            ${isNave ? '<span class="st NAVE">NAVE</span>' : ''}
            <span class="m" style="font-size:.76rem;font-weight:700">${esc(unitPlaceLabel(v))}</span>
          </div>
          <h2 style="font-size:1.72rem">${safeRef} · ${esc(v.nombre || (isNave ? `Nave · ${Number(v.m2)} m²` : (v.h + ' Habitaciones')))}</h2>
        </div>
        <div class="ficha-price-col">
          <div class="price" style="font-size:1.7rem">${eur(rentVal)}<small class="m">/mes</small></div>
          <span class="cee-badge ${certInfo.pending ? 'pending' : ''}">CEE: ${certInfo.pending ? 'Pendiente' : esc(certInfo.letter || '—')}</span>
        </div>
      </div>

      ${renderUnitDescriptionHtml(v.desc, 'fichaDesc')}

      <div class="specs-grid">
        <div class="spec-box">${isStandaloneUnit(v) ? `<small>Ubicación</small><b>${esc(v.ubicacion || 'Vivienda independiente')}</b>` : `<small>Promoción</small><b>${esc(promo.name)}</b>`}</div>
        <div class="spec-box"><small>Superficie</small><b>${Number(v.m2)} m²</b></div>
        <div class="spec-box"><small>${isNave ? 'Tipo / Distribución' : 'Distribución'}</small><b>${esc(unitDistLabel(v))}</b></div>
        <div class="spec-box"><small>${isNave ? (elevator.manual ? 'Planta / Ascensor' : 'Planta / Acceso') : 'Planta / Ascensor'}</small><b>${isNave && !elevator.manual ? (Number(v.pl) === 0 ? 'Planta baja · Acceso rodado' : floorFullLabel(v.pl)) : `${floorFullLabel(v.pl)} · ${esc(elevator.label)}`}</b></div>
        <div class="spec-box"><small>Orientación</small><b>${esc(v.ori)}</b></div>
        <div class="spec-box"><small>${isNave ? 'Patio / Muelle' : 'Terraza'}</small><b>${v.t ? (isNave ? 'Sí, incluido' : 'Sí, incluida') : 'No'}</b></div>
        <div class="spec-box"><small>${isNave ? 'Parking y Oficina' : 'Garaje y Trastero'}</small><b>${isNave ? `${v.g ? 'Parking sí' : 'Sin parking'} · ${v.tr ? 'Oficina sí' : 'Sin oficina'}` : `${v.g ? 'Garaje sí' : 'Sin garaje'} · ${v.tr ? 'Trastero sí' : 'Sin trastero'}`}</b></div>
        <div class="spec-box"><small>Ingresos mínimos</small><b>${eur(minIncomeForRent(rentVal))}/mes</b></div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
        <button type="button" class="btn g sm btn-fav ${isFav ? 'on' : ''}" data-fav="${safeRef}" aria-pressed="${isFav}" title="${isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}<span class="fav-lbl">${isFav ? ' Guardada' : ' Favorita'}</span></button>
        ${model3d ? `<button type="button" class="btn sm btn-3d" data-v3d-open>${ICO('cube')} Ver en 3D</button>` : ''}
        ${planPdfUrl ? `<a class="btn g sm" href="${esc(planPdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Plano (PDF)</a>` : ''}
        <button type="button" class="btn g sm" id="dlCeeBtn">${ICO('file')} Certificado Energético (${certInfo.pending ? 'pendiente' : esc(certInfo.letter || 'ver')})</button>
        ${bookable
          ? `<button type="button" class="btn sm" id="scrollToFormBtn">Solicitar ${isNave ? 'nave' : 'vivienda'} ↓</button>`
          : unitPublic
            ? `<button type="button" class="btn sm" data-waitlist="${safeRef}">${ICO('bell')} ${waitlistLabel(safeSt)}</button><span class="st ${safeSt}">${stLabel(safeSt)}</span>`
            : `<span class="st ${safeSt}">${isNave ? 'Nave' : 'Vivienda'} oculta en web</span>`}
      </div>

      <div class="unit-qr-box">
        <div class="mini-qr">${makeQrSvg(shareUrl)}</div>
        <div style="flex:1;min-width:0">
          <b style="font-size:.82rem;display:block">Código QR de ${safeRef}</b>
          <span class="m" style="font-size:.76rem;display:block;margin-bottom:6px">Escaneable para abrir esta ficha desde móvil.</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn g sm" id="dlUnitQrPng">${ICO('download')} PNG</button>
            <button type="button" class="btn g sm" id="dlUnitQrSvg">${ICO('file')} SVG</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="ficha-prep-grid" aria-label="Desglose de entrada y documentación">
    <div class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0;font-size:1rem">Desglose orientativo para entrar</h3>
        <span class="st D">0 € comisión agencia</span>
      </div>
      <div class="prep-row"><span>1.ª mensualidad de renta</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row"><span>Fianza legal (1 mes · AVS Madrid)</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row"><span>Garantía adicional (1 mes · recuperable)</span><b>${eur(rentVal)}</b></div>
      <div class="prep-row total"><span>Total estimado a la firma</span><b>${eur(rentVal * 3)}</b></div>
      <div class="prep-row" style="margin-top:4px"><span>Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)</span><b>${eur(minIncomeForRent(rentVal))}/mes</b></div>
      <p class="m" style="font-size:.77rem;margin-top:8px">Arrendamiento directo con la propiedad (Deltacor Properties S.L.). La fianza y la garantía se devuelven al finalizar el contrato conforme a la LAU.</p>
    </div>

    <div class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 style="margin:0;font-size:1rem">Checklist de documentación (Rentger)</h3>
        <span class="doc-progress" id="docProgressBadge">0 / 5 preparados</span>
      </div>
      <p class="m" style="font-size:.78rem;margin-top:4px">Marca lo que ya tienes listo según tu perfil antes de la fase de validación:</p>
      <div class="doc-tabs" id="fichaDocTabs" role="tablist">
        ${Object.entries(DOC_PROFILES).map(([key, prof], idx) => `
          <button type="button" role="tab" class="${idx === 0 ? 'on' : ''}" data-doc-tab="${key}" aria-selected="${idx === 0}">${esc(prof.label)}</button>`).join('')}
      </div>
      <div class="doc-checklist" id="fichaDocChecklist"></div>
      <p class="m" style="font-size:.74rem;margin-top:8px">Se guarda solo en tu navegador como recordatorio. Los archivos se suben en Rentger tras la pre-aprobación.</p>
    </div>
  </div>

  <div class="panel" style="margin-top:24px" id="ficha-form-anchor">
    <div style="margin-bottom:14px">
      <h3>${bookable ? `Solicitar ${isNave ? 'la nave' : 'la vivienda'} ${safeRef}` : (V.some(isUnitBookable) ? 'Solicitar otras unidades disponibles' : `¿Te interesa ${isNave ? 'una nave' : 'una vivienda'} similar?`)}</h3>
      <p class="m">${bookable
        ? `Hemos pre-marcado automáticamente <b>${safeRef}</b> en tu candidatura. Puedes añadir todas las demás referencias que te interesen.`
        : (V.some(isUnitBookable)
          ? `${isNave ? 'La nave' : 'La vivienda'} ${safeRef} no admite nuevas solicitudes actualmente, pero puedes elegir cualquier otra unidad disponible en el selector o apuntarte a la lista de espera arriba.`
          : `${isNave ? 'La nave' : 'La vivienda'} ${safeRef} no admite nuevas solicitudes actualmente y no hay otras unidades libres en este momento. Puedes apuntarte a su lista de espera arriba o activar nuestros avisos prioritarios.`)}</p>
    </div>
    ${renderUniqueForm(bookable ? v.ref : null)}
  </div>
  `;

  bindUniqueForm($('v-ficha'));

  let activeDocProfile = 'asalariado';
  const renderDocChecklist = () => {
    const prof = DOC_PROFILES[activeDocProfile] || DOC_PROFILES.asalariado;
    const saved = loadDocChecks();
    const listEl = $('fichaDocChecklist');
    if (!listEl) return;
    let doneCount = 0;
    listEl.innerHTML = prof.items.map(it => {
      const k = `${activeDocProfile}:${it.id}`;
      const checked = Boolean(saved[k]);
      if (checked) doneCount++;
      return `
        <label class="doc-chk-item ${checked ? 'done' : ''}">
          <input type="checkbox" data-doc-key="${esc(k)}" ${checked ? 'checked' : ''}>
          <span>${esc(it.text)}</span>
        </label>`;
    }).join('');
    if ($('docProgressBadge')) {
      $('docProgressBadge').textContent = `${doneCount} / ${prof.items.length} preparados`;
    }
  };
  if ($('fichaDocTabs')) {
    $('fichaDocTabs').onclick = e => {
      const tab = e.target.closest('[data-doc-tab]');
      if (!tab) return;
      activeDocProfile = tab.dataset.docTab;
      $('fichaDocTabs').querySelectorAll('[data-doc-tab]').forEach(b => {
        const on = b === tab;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      renderDocChecklist();
    };
  }
  if ($('fichaDocChecklist')) {
    $('fichaDocChecklist').onchange = e => {
      const cb = e.target.closest('input[data-doc-key]');
      if (!cb) return;
      const saved = loadDocChecks();
      saved[cb.dataset.docKey] = cb.checked;
      saveDocChecks(saved);
      renderDocChecklist();
    };
  }
  renderDocChecklist();

  const slideOrder = [...photos.map((_, idx) => idx), 'plan'];
  let currentSlide = 0;
  const setSlide = s => {
    [...$('galThumbs').children].forEach(b => b.classList.toggle('on', String(b.dataset.slide) === String(s)));
    // El botón «Ver en 3D» va sobre las fotos; en el plano (imagen o PDF) estorbaría
    const cta3d = $('v-ficha').querySelector('.v3d-cta');
    if (cta3d) cta3d.hidden = s === 'plan';
    if (s === 'plan') {
      currentSlide = 'plan';
      const isPdfOnly = Boolean(!planImgOk && planPdfUrl && isSameOriginHref(planPdfUrl));
      $('galMain').innerHTML = `<div class="plan-wrap ${isPdfOnly ? 'has-pdf-only' : ''}">${planSvg}</div><div class="gallery-overlay"><span class="ref-badge">${safeRef} · PLANO TÉCNICO</span><span class="st ${safeSt}">${stLabel(safeSt)}</span></div><span class="gallery-counter" id="galCounter">${planPdf && !planImgOk ? 'Plano PDF' : 'Plano'}</span>`;
      const hasCustomPlan = Boolean(planImgOk || planPdf);
      $('galCaption').textContent = v.planNote
        ? `Plano Técnico · ${v.ref} — ${v.planNote}`
        : `${hasCustomPlan ? 'Plano Técnico Oficial' : 'Plano Arquitectónico Orientativo'} · ${v.ref} (${v.m2} m²)`;
      $('galFile').textContent = planPdf
        ? planPdf.name
        : hasCustomPlan
          ? `plano_${v.ref.toLowerCase()}_personalizado`
          : `plano_${v.ref.toLowerCase()}_${isNave ? 'nave' : `${v.h}hab`}.svg`;
      if ($('openLightboxBtn')) $('openLightboxBtn').innerHTML = `${ICO('search')} Ampliar y zoom`;
    } else {
      currentSlide = Number(s);
      const ph = photos[currentSlide] || photos[0];
      $('galMain').innerHTML = `<img id="galImg" src="${esc(ph.src)}" alt="${esc(ph.caption)}" decoding="async"><div class="gallery-overlay"><span class="ref-badge">${safeRef} · ${esc(unitPlaceLabel(v))}</span><span class="st ${safeSt}">${stLabel(safeSt)}</span></div><span class="gallery-counter" id="galCounter">${currentSlide + 1} / ${photos.length}</span>`;
      $('galCaption').textContent = ph.caption;
      $('galFile').textContent = photoFileLabel(ph.file);
      if ($('openLightboxBtn')) $('openLightboxBtn').innerHTML = `${ICO('search')} Ampliar`;
    }
  };

  // Recorrido 3D de la tipología: el visor (three.js) solo se descarga al pulsar el botón
  $('v-ficha').querySelectorAll('[data-v3d-open]').forEach(btn => {
    btn.onclick = async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      try {
        const mod = await import('../viewer3d.js');
        await mod.open3dViewer({
          href: model3dHref(model3d),
          title: `${v.ref} · ${v.nombre || unitRoomsShort(v)}`,
          subtitle: model3d.name && model3d.name !== v.nombre ? model3d.name : 'Recorrido 3D de la tipología'
        });
      } catch (err) {
        console.warn('No se pudo abrir el recorrido 3D:', err);
        notify('No se pudo abrir el recorrido 3D. Recarga la página e inténtalo de nuevo.');
      } finally {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
      }
    };
  });

  $('galThumbs').onclick = e => {
    const b = e.target.closest('[data-slide]');
    if (b) setSlide(b.dataset.slide);
  };
  const openFull = () => {
    if (currentSlide === 'plan') {
      openPlanViewerModal(v);
    } else {
      openPhotoLightbox(photos, currentSlide);
    }
  };

  let galTouchX = null;
  let galSwiped = false;
  $('galMain').ontouchstart = e => {
    galTouchX = e.touches?.[0]?.clientX ?? null;
    galSwiped = false;
  };
  $('galMain').ontouchend = e => {
    if (galTouchX === null) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? galTouchX) - galTouchX;
    galTouchX = null;
    if (Math.abs(dx) > 42 && slideOrder.length > 1) {
      galSwiped = true;
      const curPos = slideOrder.indexOf(currentSlide);
      const nextPos = (curPos + (dx < 0 ? 1 : -1) + slideOrder.length) % slideOrder.length;
      setSlide(slideOrder[nextPos]);
    }
  };
  $('galMain').onclick = e => {
    if (galSwiped) { galSwiped = false; return; }
    if (e.target.closest('a, button, iframe')) return;
    openFull();
  };
  $('openLightboxBtn').onclick = openFull;

  $('copyFichaLink').onclick = () => copyTextToClipboard(shareUrl, 'Enlace de ' + v.ref + ' copiado');
  if ($('fichaEditUnitBtn')) {
    $('fichaEditUnitBtn').onclick = () => openUnitEditorModal(v, saved => renderFicha(saved.ref));
  }
  if ($('fichaToggleActBtn')) {
    $('fichaToggleActBtn').onclick = () => {
      if (!isVerifiedAdmin()) return;
      const wantsActive = v.active === false || Boolean(v.needsDetails);
      if (wantsActive) {
        const check = canActivateUnit(v);
        if (!check.ok) {
          notify(`Completa los detalles de ${v.ref} antes de activarla (faltan: ${check.missing.slice(0, 3).join(', ')})`);
          return;
        }
      }
      v.active = wantsActive;
      trackBgOp(cloudSaveUnit(v));
      refreshAllPropertyViews();
      renderFicha(v.ref);
      notify(v.active ? `${v.ref} activada en la web pública` : `${v.ref} ocultada de la web pública`);
    };
  }
  if ($('scrollToFormBtn')) $('scrollToFormBtn').onclick = () => $('ficha-form-anchor')?.scrollIntoView({ behavior: 'smooth' });
  const qrKindLbl = isNave ? 'NAVE' : `${v.h} HAB`;
  $('dlUnitQrPng').onclick = () => downloadQrPng(shareUrl, `QR_${v.ref}_Deltacor`, `DELTACOR · ${v.ref}`, `${unitOrigin(v).toUpperCase()} · ${qrKindLbl} · ${eur(v.r)}/MES`);
  $('dlUnitQrSvg').onclick = () => downloadQrSvg(shareUrl, `QR_${v.ref}_Deltacor`, `DELTACOR · ${v.ref}`, `${unitOrigin(v).toUpperCase()} · ${qrKindLbl} · ${eur(v.r)}/MES`);

  $('dlCeeBtn').onclick = () => {
    const info = unitCertInfo(v);
    const c = info.cert;
    const scale = (label, letter, value, unit) => letter ? `
        <div class="cee-row"><span class="cee-row-lbl">${label}</span>
          <div class="cee-scale" aria-label="${label}: clase ${letter}">${CEE_LETTERS.map(l => `<span class="cee-step cee-${l} ${l === letter ? 'on' : ''}">${l}</span>`).join('')}</div>
          ${value !== null && value !== undefined ? `<span class="m" style="font-size:.8rem">${String(value).replace('.', ',')} ${unit}</span>` : ''}
        </div>` : '';
    const pdfHref = c?.pdf ? certPdfHref(c.pdf) : '';
    $('dlg').classList.remove('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
        <h3>Certificado de Eficiencia Energética · ${safeRef}</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <p class="m" style="margin:6px 0 10px">${esc(promo.name)} · Deltacor Properties S.L.</p>
      ${info.pending
        ? `<div class="cert-pending"><b>Certificado pendiente</b><br><span class="m">El certificado de eficiencia energética de esta vivienda aún no está disponible. Puedes solicitarlo junto con tu candidatura.</span></div>`
        : `<p class="cert-tag-row">${info.source === 'promo' ? '<span class="cert-tag global">Global de la promoción</span>' : info.source === 'unit' ? '<span class="cert-tag own">Certificado individual de la vivienda</span>' : '<span class="cert-tag">Calificación indicada</span>'}${c?.provisional ? ' <span class="cert-tag prov">Provisional</span>' : ''}</p>
        ${scale('Consumo de energía', c?.consumo, c?.consumoValor, 'kWh/m²·año')}
        ${scale('Emisiones de CO₂', c?.emisiones, c?.emisionesValor, 'kg CO₂/m²·año')}
        ${c?.registro || c?.fecha ? `<p class="m" style="font-size:.8rem;margin-top:8px">${c.registro ? `Nº de registro: <b>${esc(c.registro)}</b>` : ''}${c.registro && c.fecha ? ' · ' : ''}${c.fecha ? `Fecha: <b>${esc(new Date(`${c.fecha}T12:00:00`).toLocaleDateString('es-ES'))}</b>` : ''}</p>` : ''}
        ${info.source === 'promo' ? '<p class="m" style="font-size:.78rem;margin-top:8px">Certificado común a las viviendas de la promoción.</p>' : ''}
        ${pdfHref
          ? `<div class="cta" style="margin-top:12px"><a class="btn sm" href="${esc(pdfHref)}" target="_blank" rel="noopener">${ICO('file')} Ver certificado (PDF)</a><a class="btn g sm" href="${esc(pdfHref)}" download="${esc(c.pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a></div>`
          : '<p class="m" style="margin-top:10px;font-size:.8rem">El documento del certificado se facilita junto con el contrato de arrendamiento o bajo petición.</p>'}`}
      <div style="margin-top:14px;text-align:right"><button type="button" class="btn g sm" data-close-dlg>Cerrar</button></div>`;
    safeShowModal($('dlg'));
  };
}
