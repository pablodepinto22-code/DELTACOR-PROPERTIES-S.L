/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Iconos, tema y cookies (assets/js/app/tema-y-cookies.js)
   Logotipo, iconos, fotos de ejemplo, modo claro/oscuro y barra de cookies.
   ========================================================================== */
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { $, notify, safeSetItem } from './utilidades.js';
import { initAnalyticsIfConsented } from './firebase.js';

/* Emblema Vectorial Deltacor Properties (para iconos compactos y respaldo ligero) */
export const LOGO = () => `<svg viewBox="0 0 120 74" role="img" aria-label="Deltacor Properties"><path d="M8 60h17l19-24 19 24h26v-5H66L44 27 22 55H8z" fill="#3f4f5c"/><path d="M51 35l19-24 27 35h15v5H92L70 22 57 38z" fill="#84bd38"/><rect x="38" y="45" width="12" height="10" rx="5" fill="#c3cad0"/><rect x="64" y="34" width="13" height="14" rx="6" fill="#c3cad0"/><path d="M20 54l3-15 3 15zM28 54l4-22 4 22zM98 54l5-25 5 25z" fill="#84bd38"/></svg>`;

/* Respaldo de logotipo vectorial sin atributo inline onerror + cierre delegado de modales */
(() => {
  const logoImg = $('brandLogoImg');
  const logoWrap = $('lgS');
  const applyFallback = () => {
    if (logoWrap && !logoWrap.dataset.svgFallback) {
      logoWrap.dataset.svgFallback = '1';
      logoWrap.innerHTML = LOGO();
    }
  };
  if (logoImg) {
    logoImg.addEventListener('error', applyFallback, { once: true });
    if (logoImg.complete && logoImg.naturalWidth === 0) applyFallback();
  }
  const dlgEl = $('dlg');
  if (dlgEl) {
    let dlgMouseDownOnBackdrop = false;
    dlgEl.addEventListener('mousedown', e => { dlgMouseDownOnBackdrop = (e.target === dlgEl); });
    dlgEl.addEventListener('click', e => {
      if (e.target.closest('[data-close-dlg]')) dlgEl.close();
      else if (e.target === dlgEl && dlgMouseDownOnBackdrop && !dlgEl.querySelector('#promoEditorForm, #unitEditorForm')) {
        dlgEl.close();
      }
      dlgMouseDownOnBackdrop = false;
    });
    dlgEl.addEventListener('close', () => {
      dlgEl.classList.remove('wide');
      dlgEl.oncancel = null;
    });
  }
})();
const ICONS = {
  building: '<path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
  thermo: '<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  ruler: '<path d="M21.3 8.7 8.7 21.3c-1 1-2.5 1-3.4 0l-2.6-2.6c-1-1-1-2.5 0-3.4L15.3 2.7c1-1 2.5-1 3.4 0l2.6 2.6c1 1 1 2.5 0 3.4zM7.5 10.5l2 2M10.5 7.5l2 2M13.5 4.5l2 2"/>',
  bath: '<path d="M4 12h16v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4zM6 12V5a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  car: '<path d="M5 17h14v-5l-2-5H7L5 12v5z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18V3z"/>',
  chevron: '<polyline points="6 9 12 15 18 9"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="1"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  whatsapp: '<path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.34.14 11.91c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.86 11.86 0 0 0 5.73 1.46h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.18-1.24-6.17-3.47-8.4zm-8.46 18.3h-.01a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.75.98 1-3.66-.24-.38a9.85 9.85 0 0 1-1.51-5.24c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.13 1.03 6.99 2.9a9.84 9.84 0 0 1 2.9 7c0 5.45-4.44 9.88-9.88 9.88zm5.42-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z" fill="currentColor" stroke="none"/>',
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  cube: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/>'
};
export const ICO = (name, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* Galería de imágenes arquitectónicas optimizadas en WebP (carga diferida, sustituibles desde el panel) */
export const DEMO_PHOTOS = [
  {"file": "fachada_residencial_cadmia.webp", "caption": "Fachada Residencial Cadmia · Móstoles", "src": "./assets/demo/fachada_residencial_cadmia.webp"},
  {"file": "salon_mirador_sur.webp", "caption": "Salón-Comedor Mirador con salida a terraza", "src": "./assets/demo/salon_mirador_sur.webp"},
  {"file": "cocina_roble_norte.webp", "caption": "Cocina Equipada Roble Norte y encimera de cuarzo", "src": "./assets/demo/cocina_roble_norte.webp"},
  {"file": "suite_principal_obra_nueva.webp", "caption": "Dormitorio Principal Suite con armario empotrado", "src": "./assets/demo/suite_principal_obra_nueva.webp"},
  {"file": "terraza_panoramica_mostoles.webp", "caption": "Terraza Privada Exterior con barandilla acristalada", "src": "./assets/demo/terraza_panoramica_mostoles.webp"},
  {"file": "bano_porcelanico_gres.webp", "caption": "Baño Completo en gres porcelánico y ducha efecto lluvia", "src": "./assets/demo/bano_porcelanico_gres.webp"}
];

/* Tema Claro / Oscuro */
const applyTheme = t => {
  const safeT = t === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', safeT);
  // El navegador no debe repintar la web con su modo oscuro forzado (Xiaomi, Samsung…)
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', `only ${safeT}`);
  safeSetItem(localStorage, 'inv-theme', safeT);
};
let savedTheme = null;
let savedCookies = null;
try { savedTheme = localStorage.getItem('inv-theme'); } catch {}
try { savedCookies = localStorage.getItem('inv-ck'); } catch {}
applyTheme(savedTheme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'));
$('themeBtn').onclick = () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');

/* Banner Cookies RGPD (Firebase Analytics solo se carga tras consentimiento explícito) */
export const syncCookieOffset = () => {
  const ck = $('cookieBar');
  const cmp = $('compareBar');
  const wa = $('waFab');
  const visible = Boolean(ck && !ck.hidden);
  const cmpVis = Boolean(cmp && !cmp.hidden);
  const hasWa = Boolean(wa && !wa.hidden);
  // Read layout geometry first to avoid forced synchronous reflow between writes
  const ckH = visible ? Math.ceil(ck.getBoundingClientRect().height || ck.offsetHeight || 0) : 0;
  const cmpH = cmpVis ? Math.ceil(cmp.getBoundingClientRect().height || cmp.offsetHeight || 0) : 0;
  const rootStyle = document.documentElement.style;
  if (ckH > 0) rootStyle.setProperty('--ck-h', `${ckH}px`);
  else rootStyle.removeProperty('--ck-h');
  if (cmpH > 0) rootStyle.setProperty('--cmp-h', `${cmpH}px`);
  else rootStyle.removeProperty('--cmp-h');
  $('chatFab')?.classList.toggle('has-cookie', visible);
  wa?.classList.toggle('has-cookie', visible);
  $('igFab')?.classList.toggle('has-cookie', visible);
  $('igFab')?.classList.toggle('has-wa', hasWa);
  $('chatPanel')?.classList.toggle('has-cookie', visible);
  cmp?.classList.toggle('has-cookie', visible);
};
{
  let ckResizeRaf = 0;
  window.addEventListener('resize', () => {
    const ck = $('cookieBar');
    const cmp = $('compareBar');
    if (((!ck || ck.hidden) && (!cmp || cmp.hidden)) || ckResizeRaf) return;
    ckResizeRaf = requestAnimationFrame(() => { ckResizeRaf = 0; syncCookieOffset(); });
  }, { passive: true });
}
if (!savedCookies) {
  $('cookieBar').hidden = false;
  syncCookieOffset();
} else if (savedCookies === 'all') {
  initAnalyticsIfConsented();
}
$('ckAccept').onclick = () => {
  safeSetItem(localStorage, 'inv-ck', 'all');
  $('cookieBar').hidden = true;
  syncCookieOffset();
  initAnalyticsIfConsented();
  notify('Preferencias de cookies guardadas');
};
$('ckReject').onclick = () => { safeSetItem(localStorage, 'inv-ck', 'essential'); $('cookieBar').hidden = true; syncCookieOffset(); };
