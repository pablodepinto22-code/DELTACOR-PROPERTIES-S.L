/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Enrutador (assets/js/app/enrutador.js)
   Rutas de la web (#inicio, #viviendas, #ficha/REF…) y títulos de página.
   ========================================================================== */
import { ALLOWED_ROUTES, ROUTE_TITLES } from '../../../src/config.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { renderAdmin } from './panel.js';
import { $, notify, safeDecodeParam } from './utilidades.js';
import { V } from './catalogo.js';
import { closeClientMenu } from './cabecera.js';
import {
  addUnitsToSelection, CMP, MAX_SEL_UNITS, openWaitlistModal, setCmp, syncFavUi, toggleFav
} from './navegacion.js';
import { openPlanViewerModal } from './planos.js';
import { bindUniqueForm, renderUniqueForm } from './formulario.js';
import { renderMiSolicitud } from './area-clientes.js';
import { renderFicha } from './ficha.js';

/* ==========================================================================
   ENRUTADOR SPA (ALLOWED_ROUTES y ROUTE_TITLES importados desde src/config.js)
   ========================================================================== */
let LAST_ROUTE_NAME = '';
let LAST_ROUTE_KEY = '';

export function route(opts = {}) {
  const silent = Boolean(opts && typeof opts === 'object' && opts.silent);
  const raw = location.hash.slice(1) || 'inicio';
  const [rawName, rawParam] = raw.split('/');
  const routeName = ALLOWED_ROUTES.has(rawName) ? rawName : 'inicio';
  const isClientRoute = routeName === 'area-clientes' || routeName === 'mi-solicitud';
  const param = safeDecodeParam(rawParam || '');
  const routeKey = `${isClientRoute ? 'area-clientes' : routeName}/${param}`;

  if (routeName !== 'ficha') {
    document.title = (isClientRoute && param === 'historial')
      ? 'Área de clientes · Historial | Deltacor Properties'
      : (isClientRoute && param === 'visitas')
        ? 'Área de clientes · Mis visitas | Deltacor Properties'
        : (ROUTE_TITLES[routeName] || ROUTE_TITLES.inicio);
  }

  const targetEl = $(isClientRoute ? 'v-mi-solicitud' : ('v-' + routeName)) || $('v-inicio');
  const sameView = Boolean(targetEl && targetEl.classList.contains('on'));
  const sameRouteKey = LAST_ROUTE_KEY === routeKey;
  const isInitialBoot = !LAST_ROUTE_NAME;

  document.querySelectorAll('.view').forEach(v => {
    if (v !== targetEl) v.classList.remove('on', 'no-anim');
  });
  if (targetEl && !sameView) {
    targetEl.classList.toggle('no-anim', Boolean(silent || isInitialBoot));
    targetEl.classList.add('on');
  }

  const navActiveRoute = isClientRoute ? 'area-clientes' : routeName;
  document.querySelectorAll('.links a').forEach(a => a.classList.toggle('on', a.dataset.r === navActiveRoute));
  const mobTabActive = routeName === 'ficha' ? 'viviendas' : routeName;
  document.querySelectorAll('#mobTabbar .mob-tab').forEach(a => a.classList.toggle('on', a.dataset.r === mobTabActive));

  if (!silent) {
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    closeClientMenu();
  }

  // Evita duplicación de #fm y libera DOM pesado de vistas inactivas
  if (routeName !== 'ficha' && $('v-ficha')) $('v-ficha').innerHTML = '';
  if (routeName !== 'contacto' && $('mainFormContainer')) $('mainFormContainer').innerHTML = '';
  if (routeName !== 'admin' && $('v-admin')) $('v-admin').innerHTML = '';
  if (routeName !== 'viviendas' && $('gr')) $('gr').innerHTML = '';
  if (routeName !== 'alzado' && $('alzadoApp')) $('alzadoApp').innerHTML = '';
  if (!isClientRoute && $('v-mi-solicitud')) $('v-mi-solicitud').innerHTML = '';
  if (routeName !== 'promociones') {
    if ($('promosPageGrid')) $('promosPageGrid').innerHTML = '';
    if ($('promosAlertBox')) { $('promosAlertBox').innerHTML = ''; delete $('promosAlertBox').dataset.mounted; }
  }

  if (!silent && !isInitialBoot && (!sameRouteKey || !sameView)) {
    if ($('dlg')?.open) $('dlg').close();
    scrollTo({ top: 0 });
  }

  if (routeName === 'ficha') {
    renderFicha(param);
  } else if (routeName === 'promociones') {
    renderPromocionesPage();
  } else if (routeName === 'admin') {
    renderAdmin(param || 'promociones');
  } else if (routeName === 'contacto') {
    const host = $('mainFormContainer');
    if (host && (!silent || !host.querySelector('#fm'))) {
      host.innerHTML = renderUniqueForm();
      bindUniqueForm(host);
    }
  } else if (routeName === 'viviendas') {
    renderCatalog();
  } else if (routeName === 'alzado') {
    renderAlzadoPage();
  } else if (routeName === 'condiciones') {
    if (window.updateCondicionesSim) window.updateCondicionesSim();
  } else if (isClientRoute) {
    renderMiSolicitud(param);
  } else if (routeName === 'inicio' || !targetEl) {
    refreshInicio();
  }
  LAST_ROUTE_NAME = routeName;
  LAST_ROUTE_KEY = routeKey;
  syncFavUi();
  if (window.syncCmpUi) syncCmpUi();
  renderCompareBar();
}

document.addEventListener('click', e => {
  const descBtn = e.target.closest('[data-desc-toggle]');
  if (descBtn) {
    const box = document.getElementById(descBtn.dataset.descToggle);
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    descBtn.setAttribute('aria-expanded', String(open));
    descBtn.querySelector('.desc-toggle-txt b').textContent = open ? 'Ocultar descripción' : 'Ver descripción completa';
    const hintEl = descBtn.querySelector('.desc-toggle-txt small');
    if (hintEl) hintEl.hidden = open;
    if (!open) descBtn.closest('.desc-block')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const applyBtn = e.target.closest('[data-quick-apply]');
  if (applyBtn) {
    const ref = applyBtn.dataset.quickApply;
    const { capped } = addUnitsToSelection(ref);
    if (capped) notify(`Ya tienes el máximo de ${MAX_SEL_UNITS} viviendas en tu candidatura`);
    location.hash = 'contacto';
    return;
  }
  const favBtn = e.target.closest('[data-fav]');
  if (favBtn) {
    e.preventDefault();
    toggleFav(favBtn.dataset.fav);
    return;
  }
  const wlBtn = e.target.closest('[data-waitlist]');
  if (wlBtn) {
    e.preventDefault();
    const ref = wlBtn.dataset.waitlist;
    const unit = V.find(v => v.ref === ref);
    if (unit) openWaitlistModal(unit);
    return;
  }
  const planZoomEl = e.target.closest('[data-open-plan-zoom]');
  if (planZoomEl) {
    if (e.target.closest('a, iframe')) return;
    e.preventDefault();
    const ref = planZoomEl.dataset.openPlanZoom;
    const unit = V.find(v => v.ref === ref);
    if (unit) openPlanViewerModal(unit, { initialMode: planZoomEl.dataset.planMode || '' });
    return;
  }
  const cmpBtn = e.target.closest('[data-cmp]');
  if (cmpBtn) {
    const ref = cmpBtn.dataset.cmp;
    if (CMP.includes(ref)) {
      setCmp(CMP.filter(r => r !== ref));
    } else {
      if (CMP.length >= 3) { notify('Puedes comparar un máximo de 3 viviendas a la vez'); return; }
      CMP.push(ref);
    }
    if (window.syncCmpUi) syncCmpUi();
    else cmpBtn.classList.toggle('on', CMP.includes(ref));
    renderCompareBar();
  }
});

$('bur').onclick = e => {
  e.stopPropagation();
  window.__closeFloatingChat?.();
  closeClientMenu();
  $('userMenu')?.classList.remove('open');
  $('userBtn')?.setAttribute('aria-expanded', 'false');
  const open = $('nl').classList.toggle('open');
  $('bur').setAttribute('aria-expanded', String(open));
};
addEventListener('hashchange', () => route());
