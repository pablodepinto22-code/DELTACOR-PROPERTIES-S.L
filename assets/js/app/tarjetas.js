/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Tarjetas de vivienda (assets/js/app/tarjetas.js)
   Etiquetas de estado y planta, y tarjeta de vivienda del catálogo.
   ========================================================================== */
import { minIncomeForRent } from '../../../src/config.js';
import { esc } from '../../../src/security.js';
import { isNaveUnit } from '../../../src/units.js';
import { normalizeModel3dRef } from '../../../src/model3d.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './planos.js';
import { eur } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { ceeShort, getPromoById, getUnitPhotos, isUnitBookable, normalizeUnitSt, unitOrigin } from './catalogo.js';
import { CMP, FAVS } from './navegacion.js';

// Botón de lista de espera: «Próximamente» aún no está libre; el resto (reservada, alquilada…) puede quedar libre
export const waitlistLabel = st => (st === 'P' ? 'Avísame cuando esté disponible' : 'Avísame si queda libre');
export const stLabel = s => ({ D: 'Disponible', R: 'Reservada', A: 'Alquilada', C: 'En preparación', P: 'Próximamente' }[s] || 'Disponible');
export const floorShortLabel = fl => (fl === null || fl === undefined || fl === '' || Number.isNaN(Number(fl))) ? '' : (Number(fl) === 0 ? 'PB' : `P${Number(fl)}`);
export const floorFullLabel = fl => (fl === null || fl === undefined || fl === '' || Number.isNaN(Number(fl))) ? '' : (Number(fl) === 0 ? 'Planta Baja' : `Planta ${Number(fl)}`);

export const propertyCard = v => {
  const photos = getUnitPhotos(v);
  const cover = photos[0];
  const pr = getPromoById(v.promoId);
  const isNave = isNaveUnit(v);
  const canBook = isUnitBookable(v);
  const isFav = FAVS.includes(v.ref);
  const safeRef = esc(v.ref);
  const safeRefUri = encodeURIComponent(v.ref);
  const safeSt = normalizeUnitSt(v.st);
  const promoInlineTag = pr.status === 'usada'
    ? ' <span class="st U" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">USADA</span>'
    : (pr.isNew ? ' <span class="st NEW" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">NUEVA</span>' : '');
  const naveTag = isNave ? ' <span class="st NAVE" style="font-size:.6rem;padding:1px 6px;margin-left:4px;vertical-align:middle">NAVE</span>' : '';
  const has3d = Boolean(normalizeModel3dRef(v.model3d));
  return `
<article class="card">
  <div class="card-media">
    <a href="#ficha/${safeRefUri}" style="display:block;width:100%;height:100%">
      <img src="${esc(cover.src)}" alt="${safeRef} · ${esc(cover.caption)}" loading="lazy" decoding="async">
    </a>
    ${has3d ? `<a class="card-3d" href="#ficha/${safeRefUri}" title="Con recorrido virtual 3D" aria-label="${safeRef}: con recorrido virtual 3D">${ICO('cube')} 3D</a>` : ''}
    <div class="card-top">
      <span class="ref-badge">${safeRef}${v.portal ? ` · ${esc(v.portal)}` : ''}</span>
      <span class="st ${safeSt}">${stLabel(safeSt)}</span>
    </div>
    <div class="card-media-bot">
      <span>${floorFullLabel(v.pl)} · Orientación ${esc(v.ori)}</span>
      <span>${photos.length} foto${photos.length === 1 ? '' : 's'} · CEE ${esc(ceeShort(v))}</span>
    </div>
  </div>
  <div class="card-body">
    <div>
      <div class="card-title">${esc(v.nombre || (isNave ? `Nave · ${Number(v.m2) || 0} m²` : (v.h + ' Habitaciones')))}</div>
      <div class="card-sub">${esc(unitOrigin(v))}${promoInlineTag}${naveTag} · ${isNave ? (Number(v.h) > 0 ? `${Number(v.h)} desp.` : 'Diáfana') : `${Number(v.h) || 0} dorm.`} · ${Number(v.m2) || 0} m²</div>
    </div>
    <div class="card-feats">
      <span>${ICO('ruler')} ${Number(v.m2) || 0} m²</span>
      ${Number(v.b) > 0 ? `<span>${ICO('bath')} ${Number(v.b)} ${isNave ? (Number(v.b) > 1 ? 'aseos' : 'aseo') : (Number(v.b) > 1 ? 'baños' : 'baño')}</span>` : ''}
      ${v.t ? `<span>${ICO('sun')} ${isNave ? 'Patio/Muelle' : 'Terraza'}</span>` : ''}
      ${v.g ? `<span>${ICO('car')} ${isNave ? 'Parking/Carga' : 'Garaje'}</span>` : ''}
      ${v.tr ? `<span>${ICO('box')} ${isNave ? 'Oficina/Almacén' : 'Trastero'}</span>` : ''}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:auto;padding-top:6px;border-top:1px solid var(--line)">
      <span class="price">${eur(v.r)}<small class="m">/mes</small></span>
      <span class="m">Ingresos mín.: ${eur(minIncomeForRent(v.r))}</span>
    </div>
    <div class="card-actions">
      <a class="btn g sm" style="flex:1" href="#ficha/${safeRefUri}">Ver ficha y fotos</a>
      <button type="button" class="btn g sm btn-fav ${isFav ? 'on' : ''}" data-fav="${safeRef}" aria-pressed="${isFav}" title="${isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'}">${ICO('heart')}</button>
      <button type="button" class="btn g sm btn-cmp ${CMP.includes(v.ref) ? 'on' : ''}" data-cmp="${safeRef}" title="Comparar hasta 3 viviendas">${ICO('columns')}<span class="card-cmp-lbl"> Comparar</span></button>
      ${canBook
        ? `<button type="button" class="btn sm btn-apply-full" data-quick-apply="${safeRef}">Solicitar</button>`
        : `<button type="button" class="btn g sm btn-apply-full" data-waitlist="${safeRef}" title="Apuntarme a la lista de espera">${ICO('bell')} ${waitlistLabel(v.st)}</button>`}
    </div>
  </div>
</article>`;
};
