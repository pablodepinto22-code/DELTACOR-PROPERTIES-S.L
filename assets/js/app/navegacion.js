/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Navegación y selección (assets/js/app/navegacion.js)
   Menú público, viviendas elegidas, favoritos, documentación, lista de espera y estado de filtros.
   ========================================================================== */
import { esc } from '../../../src/security.js';
import { isNaveUnit, isStandaloneUnit } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './cabecera.js';
import { PUBLIC_SYNC_DONE } from './firebase.js';
import {
  $, checkRateLimit, eur, notify, safeGetJson, safeSetItem, safeShowModal, sendContactMessage
} from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { CURRENT_USER } from './sesion.js';
import {
  getPromoById, getPublicUnits, isUnitBookable, unitOrigin, unitPlaceLabel, unitRoomsShort, V
} from './catalogo.js';
import { floorFullLabel, stLabel } from './tarjetas.js';

/* ==========================================================================
   NAVEGACIÓN PÚBLICA (100% limpia, sin enlaces de administración visibles)
   ========================================================================== */
const NAV_ITEMS = [
  ['inicio', 'Inicio'],
  ['promociones', 'Promociones'],
  ['viviendas', 'Viviendas'],
  ['alzado', 'Alzado'],
  ['condiciones', 'Condiciones'],
  ['quienes', 'Quiénes somos'],
  ['consejos', 'Consejos'],
  ['contacto', 'Solicitar'],
  ['area-clientes', 'Área de clientes']
];
if ($('nl').children.length !== NAV_ITEMS.length) {
  $('nl').innerHTML = NAV_ITEMS.map(r => r[0] === 'area-clientes'
    ? `<a href="#area-clientes" data-r="area-clientes" id="clientAreaBtn" class="nav-client-btn" aria-expanded="false" aria-haspopup="true" aria-controls="clientAreaMenu">${r[1]} <svg class="nav-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></a>`
    : `<a href="#${r[0]}" data-r="${r[0]}">${r[1]}</a>`).join('');
} else {
  const navVivInit = $('nl').querySelector('a[data-r="viviendas"]');
  if (navVivInit) navVivInit.textContent = 'Viviendas';
}

export const MAX_SEL_UNITS = 10;
export let SEL = [];
export let CMP = [];

export function addUnitsToSelection(refs) {
  const list = Array.isArray(refs) ? refs : [refs];
  SEL = SEL.filter(r => V.some(v => v.ref === r && isUnitBookable(v)));
  let added = 0;
  let capped = false;
  for (const raw of list) {
    const r = String(raw || '').trim().toUpperCase();
    if (!r || SEL.includes(r)) continue;
    const unit = V.find(v => v.ref === r);
    if (!unit || !isUnitBookable(unit)) continue;
    if (SEL.length >= MAX_SEL_UNITS) {
      capped = true;
      break;
    }
    SEL.push(r);
    added++;
  }
  return { added, capped };
}

const FAV_STORAGE_KEY = 'dc-favs-v1';
function loadFavs() {
  const parsed = safeGetJson(localStorage, FAV_STORAGE_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return [...new Set(parsed.filter(r => typeof r === 'string' && r.trim()).map(r => r.trim().toUpperCase()))].slice(0, 40);
}
export function saveFavs() {
  safeSetItem(localStorage, FAV_STORAGE_KEY, JSON.stringify(FAVS));
}
export let FAVS = loadFavs();

export function syncFavUi() {
  if (PUBLIC_SYNC_DONE) {
    const pubRefs = new Set(getPublicUnits('ALL').map(v => v.ref));
    const cleaned = FAVS.filter(r => pubRefs.has(r));
    if (cleaned.length !== FAVS.length) {
      FAVS = cleaned;
      saveFavs();
    }
  }
  document.querySelectorAll('[data-fav]').forEach(btn => {
    const ref = btn.dataset.fav;
    const on = FAVS.includes(ref);
    if (btn.classList.contains('on') !== on) btn.classList.toggle('on', on);
    const pressedStr = String(on);
    if (btn.getAttribute('aria-pressed') !== pressedStr) btn.setAttribute('aria-pressed', pressedStr);
    const nextTitle = on ? 'Quitar de favoritas' : 'Guardar en favoritas';
    if (btn.title !== nextTitle) btn.title = nextTitle;
    const lbl = btn.querySelector('.fav-lbl');
    const nextLbl = on ? ' Guardada' : ' Favorita';
    if (lbl && lbl.textContent !== nextLbl) lbl.textContent = nextLbl;
  });
  if ($('favCountChip') && $('favCountChip').textContent !== String(FAVS.length)) {
    $('favCountChip').textContent = String(FAVS.length);
  }
}

export function toggleFav(ref) {
  const clean = String(ref || '').trim().toUpperCase();
  if (!clean || !V.some(v => v.ref === clean)) return;
  const had = FAVS.includes(clean);
  if (had) {
    FAVS = FAVS.filter(r => r !== clean);
  } else {
    if (FAVS.length >= 20) {
      notify('Puedes guardar hasta 20 viviendas favoritas');
      return;
    }
    FAVS = [...FAVS, clean];
  }
  saveFavs();
  syncFavUi();
  if (location.hash === '#viviendas' && typeof renderCatalog === 'function') renderCatalog();
  notify(had ? `${clean} eliminada de tus favoritas` : `${clean} guardada en tus favoritas`);
}

const DOC_CHK_KEY = 'dc-doc-chk-v1';
export const DOC_PROFILES = {
  asalariado: {
    label: 'Asalariado',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de todos los titulares mayores de edad' },
      { id: 'contrato', text: 'Contrato de trabajo indefinido (o antigüedad demostrable)' },
      { id: 'nominas', text: '3 últimas nóminas (la renta no debe superar el 40 % de los ingresos netos)' },
      { id: 'vida', text: 'Informe de Vida Laboral actualizado (Tesorería SS)' },
      { id: 'irpf', text: 'Última declaración de la Renta (IRPF) o certificado de retenciones' }
    ]
  },
  autonomo: {
    label: 'Autónomo',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de todos los titulares' },
      { id: 'alta', text: 'Alta en RETA / Modelo 036-037 y últimos recibos de cuota' },
      { id: 'irpf', text: 'Última declaración anual de la Renta (Modelo 100)' },
      { id: 'trim', text: 'Modelos trimestrales del año en curso (130/131 y 303 de IVA)' },
      { id: 'banco', text: 'Extracto bancario reciente que refleje estabilidad de ingresos' }
    ]
  },
  avalista: {
    label: 'Con avalista',
    items: [
      { id: 'dni', text: 'DNI o NIE en vigor de titulares y del avalista solidario' },
      { id: 'ing_tit', text: 'Justificante de ingresos, beca o contrato de los titulares' },
      { id: 'ing_av', text: '3 últimas nóminas o IRPF del avalista (que cubra el criterio del 40 %)' },
      { id: 'vida_av', text: 'Contrato laboral o Vida Laboral actualizada del avalista' },
      { id: 'aval_alt', text: 'Opcional: pre-aprobación de aval bancario o seguro de caución' }
    ]
  }
};
export function loadDocChecks() {
  const parsed = safeGetJson(localStorage, DOC_CHK_KEY, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}
export function saveDocChecks(map) {
  safeSetItem(localStorage, DOC_CHK_KEY, JSON.stringify(map || {}));
}

export function formatWaPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D+/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 9 && /^[6789]/.test(digits)) digits = '34' + digits;
  if (digits.length < 9 || digits.length > 15) return '';
  return digits;
}


export function openWaitlistModal(unit) {
  if (!unit) return;
  const dlg = $('dlg');
  if (!dlg) return;
  dlg.oncancel = null;
  dlg.classList.remove('wide');
  const promo = getPromoById(unit.promoId);
  const savedChat = safeGetJson(sessionStorage, 'inv-chat-user-v1', {});
  const preName = (CURRENT_USER?.name || savedChat?.name || '').trim();
  const preEmail = (CURRENT_USER?.email || savedChat?.email || '').trim();
  const prePhone = (savedChat?.phone || '').trim();
  const safeRef = esc(unit.ref);
  const safeSt = ['D', 'R', 'A', 'C', 'P'].includes(unit.st) ? unit.st : 'R';
  const standalone = isStandaloneUnit(unit);
  const origin = unitOrigin(unit);
  const placeTxt = unitPlaceLabel(unit, floorFullLabel);
  const inOriginTxt = standalone ? '' : ` en ${origin}`;

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px">
      <div>
        <h3>Lista de espera · ${safeRef}</h3>
        <p class="m" style="margin-top:2px">${esc(origin)} · ${esc(unit.nombre || unitRoomsShort(unit))} (${eur(unit.r)}/mes · ${stLabel(safeSt)})</p>
      </div>
      <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
    </div>
    <p class="m" style="margin-bottom:12px">Si esta vivienda vuelve a quedar disponible —o se libera una unidad similar${esc(inOriginTxt)}— te avisaremos por correo de forma prioritaria.</p>
    <form id="waitlistForm" novalidate>
      <input type="text" name="wl_hp" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="row">
        <label>Nombre y apellidos *<input id="wlName" required maxlength="120" value="${esc(preName)}" placeholder="Tu nombre completo"></label>
        <label>Email de aviso *<input id="wlEmail" type="email" required maxlength="160" value="${esc(preEmail)}" placeholder="tu@email.com"></label>
      </div>
      <label>Teléfono (opcional, para aviso rápido)<input id="wlPhone" type="tel" maxlength="24" value="${esc(prePhone)}" placeholder="600 000 000"></label>
      <label class="ck" style="margin-top:8px"><input type="checkbox" id="wlSimilar" checked><span>Avísame también si queda libre ${isNaveUnit(unit) ? 'otra nave similar' : 'otra vivienda similar'} (${esc(unitRoomsShort(unit))}${esc(inOriginTxt)})</span></label>
      <label class="ck" style="margin-top:6px"><input type="checkbox" id="wlRgpd" required><span>Acepto recibir este aviso puntual de disponibilidad conforme a la <a href="#privacidad" data-close-dlg style="color:var(--b1)">Política de Privacidad</a>.</span></label>
      <div id="wlErr" class="m" style="color:var(--bad-tx);margin-top:6px" hidden></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;flex-wrap:wrap">
        <button type="button" class="btn g sm" data-close-dlg>Cancelar</button>
        <button type="submit" class="btn sm" id="wlSubmitBtn">${ICO('bell')} Apuntarme al aviso</button>
      </div>
    </form>`;
  safeShowModal(dlg);

  $('waitlistForm').onsubmit = async e => {
    e.preventDefault();
    const fm = e.target;
    if (fm.wl_hp && fm.wl_hp.value) return;
    const errEl = $('wlErr');
    errEl.hidden = true;
    const name = $('wlName').value.trim().slice(0, 120);
    const email = $('wlEmail').value.trim().toLowerCase().slice(0, 160);
    const phone = $('wlPhone').value.trim().slice(0, 24);
    const similar = $('wlSimilar').checked;
    if (name.length < 2) {
      errEl.textContent = 'Introduce tu nombre para poder avisarte.';
      errEl.hidden = false;
      $('wlName').focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      errEl.textContent = 'Introduce un correo electrónico válido.';
      errEl.hidden = false;
      $('wlEmail').focus();
      return;
    }
    if (!$('wlRgpd').checked) {
      errEl.textContent = 'Debes aceptar el aviso de privacidad para continuar.';
      errEl.hidden = false;
      return;
    }
    const lim = checkRateLimit('waitlist', 8000);
    if (!lim.allowed) {
      errEl.textContent = `Espera ${lim.waitSec}s antes de enviar otro aviso.`;
      errEl.hidden = false;
      return;
    }
    const btn = $('wlSubmitBtn');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      safeSetItem(sessionStorage, 'inv-chat-user-v1', JSON.stringify({ name, email, phone }));
    } catch {}
    const waitlistUnitInfo = [unit.ref, origin, placeTxt, unitRoomsShort(unit), `${eur(unit.r)}/mes (Estado actual: ${stLabel(safeSt)})`].filter(Boolean).join(' · ');
    const res = await sendContactMessage({
      tipo: 'lista_espera',
      nombre: name,
      email,
      telefono: phone || '',
      referencia: `${unit.ref} · ${origin}`,
      mensaje: `Quiere apuntarse a la lista de espera de ${waitlistUnitInfo}.\n${similar ? 'También quiere aviso de viviendas similares disponibles.' : 'Solo le interesa esta referencia exacta.'}`,
      origen: 'Lista de espera'
    }, {
      subject: `Lista de espera [${unit.ref}] · ${origin} - ${name}`,
      name,
      email,
      replyto: email,
      telefono: phone || 'No indicado',
      vivienda_solicitada: waitlistUnitInfo,
      avisar_similares: similar ? 'Sí, avisar también de viviendas similares disponibles' : 'Solo esta referencia exacta',
      origen: 'Lista de espera · Deltacor Properties'
    });
    btn.disabled = false;
    btn.innerHTML = `${ICO('bell')} Apuntarme al aviso`;
    if (res.ok) {
      dlg.close();
      notify(`Aviso registrado para ${unit.ref}. Te escribiremos a ${email} si queda libre.`);
    } else {
      errEl.textContent = 'No se pudo registrar ahora mismo. Comprueba tu conexión e inténtalo de nuevo.';
      errEl.hidden = false;
    }
  };
}

export let activePortal = 'ALL';
export let activeCatalogPromo = 'ALL';
export let activeAlzadoPromo = 'cadmia';
export let alzadoShowInactive = false;
export let adminInvPromo = 'ALL';
export let adminInvVis = 'ALL';
export let previewRef = 'REF-01';
export let alzadoColorMode = 'status';
export let alzadoInspTab = 'specs';
export let alzadoIncome = '';
export let alzadoFilters = { st: 'ALL', h: 0, ori: 'ALL', maxR: 0, fl: null, t: false, g: false, tr: false };
export let adminTab = 'promociones';

// Asignación desde otros módulos (un import solo se puede leer)
export function setSel(value) { SEL = value; return value; }
export function setCmp(value) { CMP = value; return value; }
export function setFavs(value) { FAVS = value; return value; }
export function setActivePortal(value) { activePortal = value; return value; }
export function setActiveCatalogPromo(value) { activeCatalogPromo = value; return value; }
export function setActiveAlzadoPromo(value) { activeAlzadoPromo = value; return value; }
export function setAlzadoShowInactive(value) { alzadoShowInactive = value; return value; }
export function setAdminInvPromo(value) { adminInvPromo = value; return value; }
export function setAdminInvVis(value) { adminInvVis = value; return value; }
export function setPreviewRef(value) { previewRef = value; return value; }
export function setAlzadoColorMode(value) { alzadoColorMode = value; return value; }
export function setAlzadoInspTab(value) { alzadoInspTab = value; return value; }
export function setAlzadoIncome(value) { alzadoIncome = value; return value; }
export function setAlzadoFilters(value) { alzadoFilters = value; return value; }
export function setAdminTab(value) { adminTab = value; return value; }
