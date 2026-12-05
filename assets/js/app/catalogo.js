/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Catálogo (assets/js/app/catalogo.js)
   Promociones, viviendas, textos de la web y consejos: datos de ejemplo, lectura y reglas de publicación.
   ========================================================================== */
import { DEFAULT_HERO_TEXTS, modernizeHeroTexts, modernizePromoTexts } from '../../../src/config.js';
import { isSafeImageSrc, normalizeLegalDoc } from '../../../src/security.js';
import { normSolStatus } from '../../../src/solicitations.js';
import {
  isNaveUnit, normalizeEnergyCert, resolveEnergyCert, SIN_PROMO_ID, STANDALONE_PROMO, unitOriginLabel
} from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { isVerifiedAdmin } from './sesion.js';
import { trackBgOp } from './integraciones.js';
import { $, safeGetJson, safeSetItem } from './utilidades.js';
import { DEMO_PHOTOS } from './tema-y-cookies.js';
import { cloudSavePromo } from './nube.js';
import { updateUserHeader } from './cabecera.js';
import { floorFullLabel } from './tarjetas.js';

/* ==========================================================================
   BASE DE DATOS INICIAL (45 Viviendas + Artículos + Analítica)
   ========================================================================== */
export function seedViviendas() {
  const orientations = ['Sur', 'Sureste', 'Suroeste', 'Este', 'Oeste'];
  const modelos2 = ['Tipología Brisa · 2D', 'Tipología Mirador · 2D', 'Tipología Solano · 2D'];
  const modelos3 = ['Tipología Cadmia · 3D', 'Tipología Parque · 3D', 'Tipología Horizonte · 3D'];
  const modelos4 = ['Tipología Familiar · 4D', 'Tipología Esquina Sur · 4D', 'Ático Cadmia · 4D'];
  const list = [];
  for (let i = 1; i <= 45; i++) {
    const h = i % 3 === 0 ? 4 : i % 3 === 1 ? 2 : 3;
    const pl = 1 + (i % 6);
    const t = i % 2 === 0;
    const g = i % 3 !== 2;
    const tr = i % 2 === 1;
    const st = [7, 19, 33].includes(i) ? 'A' : [4, 12, 26, 40].includes(i) ? 'R' : 'D';
    const m2 = (h === 2 ? 68 : h === 3 ? 86 : 108) + (i % 5) * 2;
    const b = h === 2 ? 1 : 2;
    const r = (h === 2 ? 890 : h === 3 ? 1120 : 1420) + pl * 12 + (t ? 35 : 0) + (g ? 55 : 0);
    const portal = i <= 15 ? 'Portal A' : i <= 30 ? 'Portal B' : 'Portal C';
    const nombre = pl === 6 && h === 4 ? 'Ático Mirador Cadmia' : (h === 2 ? modelos2[i % 3] : h === 3 ? modelos3[i % 3] : modelos4[i % 3]);
    list.push({
      ref: 'REF-' + String(i).padStart(2, '0'),
      promoId: 'cadmia',
      active: true,
      nombre,
      portal, h, pl, m2, b, t, g, tr,
      ori: orientations[i % orientations.length],
      r, st,
      cee: 'A',
      photoIdx: (i % 5) + 1, // Rota entre salón, cocina, suite, terraza y baño como portada de tarjeta
      customPhotoUrl: '',
      rentgerUrl: `https://app.rentger.com/candidatura/deltacor-cadmia-ref-${String(i).padStart(2, '0')}`,
      desc: `${nombre} en Residencial Cadmia (${portal}, Planta ${pl}), con orientación ${orientations[i % orientations.length]} y excelente luminosidad natural. Salón-comedor amplio, cocina equipada con electrodomésticos eficientes, climatización por aerotermia suelo radiante/refrescante${t ? ', amplia terraza exterior' : ''}${g ? ', plaza de garaje incluida' : ''}${tr ? ' y trastero' : ''}.`
    });
  }
  return list;
}

/* isSafeImageSrc importada desde src/security.js */


/** Enlace a un PDF para abrir/descargar en la web (rutas /certificados/... o /planos/... del propio sitio). */
export const certPdfHref = pdf => {
  if (!pdf?.url) return '';
  return /^https:\/\//i.test(pdf.url) ? pdf.url : `${location.origin}/${String(pdf.url).replace(/^\.?\//, '')}`;
};
export const planPdfHref = certPdfHref;
export const isSameOriginHref = href => {
  try { return Boolean(href) && new URL(href, location.origin).origin === location.origin; } catch { return false; }
};


export function getNextUnitRef() {
  let maxNum = 0;
  V.forEach(u => {
    const m = String(u.ref || '').match(/(\d+)/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  });
  return 'REF-' + String(maxNum + 1).padStart(2, '0');
}

/** Certificado que aplica a la vivienda (individual > global de la promoción > antiguo > pendiente). */
export const unitCertInfo = v => resolveEnergyCert(v, getPromoById(v?.promoId || 'cadmia'));
/** «Residencial Cadmia» o «Vivienda independiente · Calle Mayor 3, Alcorcón». */
export const unitOrigin = v => unitOriginLabel(v, getPromoById(v?.promoId || 'cadmia'));
/** «Portal A · Planta 1» (las viviendas independientes pueden no tener portal). */
export const unitPlaceLabel = (v, floorFn = floorFullLabel) => [String(v?.portal || '').trim(), floorFn(v?.pl)].filter(Boolean).join(' · ');
export const ceeShort = v => unitCertInfo(v).letter || 'pendiente';

export function getUnitCustomPhotos(v) {
  if (!v) return [];
  if (Array.isArray(v.customPhotos) && v.customPhotos.length) {
    return v.customPhotos
      .filter(p => p && isSafeImageSrc(p.src))
      .map((p, idx) => ({
        file: p.file || `${String(v.ref || 'vivienda').toLowerCase()}_foto_${idx + 1}.jpg`,
        caption: p.caption || `${v.ref} · Fotografía ${idx + 1}`,
        src: String(p.src).trim()
      }));
  }
  if (v.customPhotoUrl && isSafeImageSrc(v.customPhotoUrl)) {
    return [{
      file: `${String(v.ref || 'vivienda').toLowerCase()}_principal.jpg`,
      caption: `${v.ref} · Fotografía principal`,
      src: String(v.customPhotoUrl).trim()
    }];
  }
  return [];
}

export function getUnitPhotos(v) {
  const custom = getUnitCustomPhotos(v);
  if (Array.isArray(v?.customPhotos) && custom.length) {
    return custom;
  }
  const baseIdx = Number.isInteger(v?.photoIdx) ? v.photoIdx % DEMO_PHOTOS.length : 1;
  const ordered = [DEMO_PHOTOS[baseIdx], ...DEMO_PHOTOS.filter((_, idx) => idx !== baseIdx)];
  if (custom.length) {
    return [custom[0], ...ordered];
  }
  return ordered;
}

export const DEFAULT_PROMOS = [
  {
    id: 'cadmia',
    name: 'Residencial Cadmia',
    location: 'PAU-4 · Móstoles (Madrid)',
    status: 'nueva',
    isNew: true,
    isFeatured: true,
    visible: true,
    badge: 'NUEVA · OBRA NUEVA',
    delivery: 'Obra nueva a estrenar · Entrega inmediata',
    portalsLabel: '3 Portales · 6 Plantas · CEE A',
    summary: 'Nueva promoción de obra nueva en alquiler directo con viviendas de 2, 3 y 4 dormitorios, terraza, garaje, trastero y climatización por aerotermia.',
    description: 'Residencial Cadmia inaugura la nueva generación de viviendas en alquiler de Deltacor Properties en el PAU-4 de Móstoles, junto a MetroSur, Cercanías C-5, parques y zonas comerciales.',
    coverUrl: '',
    createdAt: '2026-11-01T00:00:00.000Z'
  }
];

export function normalizePromo(rawPromo) {
  if (!rawPromo || typeof rawPromo !== 'object') return null;
  // «En construcción» guardado en textos antiguos → «En preparación»
  const p = modernizePromoTexts(rawPromo);
  const id = String(p.id || '').trim() || ('promo-' + Date.now());
  const st = ['nueva', 'activa', 'usada', 'construccion', 'oculta'].includes(p.status) ? p.status : (p.isNew ? 'nueva' : 'activa');
  const feat = p.isFeatured !== undefined ? Boolean(p.isFeatured) : (p.featured !== undefined ? Boolean(p.featured) : (id === 'cadmia'));
  const isNewVal = st === 'usada' ? false : (p.isNew !== undefined ? Boolean(p.isNew) : (st === 'nueva'));
  const ordRaw = Number(p.order);
  const order = Number.isFinite(ordRaw) && ordRaw > 0 ? ordRaw : (id === 'cadmia' ? 1 : 99);
  return {
    id,
    name: String(p.name || 'Promoción Residencial').trim(),
    location: String(p.location || 'Madrid').trim(),
    status: st,
    isNew: isNewVal,
    isFeatured: feat,
    visible: p.visible !== false && st !== 'oculta',
    badge: String(p.badge || (st === 'nueva' || isNewVal ? 'NUEVA · OBRA NUEVA' : st === 'usada' ? 'USADAS' : st === 'construccion' ? 'EN PREPARACIÓN' : 'EN COMERCIALIZACIÓN')).trim(),
    // Si el admin deja el texto vacío se respeta (la web muestra un texto genérico al pintarlo)
    delivery: p.delivery !== undefined && p.delivery !== null ? String(p.delivery).trim() : (st === 'construccion' ? 'Próximamente · En preparación' : st === 'usada' ? 'Usadas · Alquiler directo' : 'Obra nueva · Alquiler directo'),
    portalsLabel: p.portalsLabel !== undefined && p.portalsLabel !== null ? String(p.portalsLabel).trim() : (st === 'usada' ? 'Inmuebles usados' : 'Obra nueva'),
    summary: String(p.summary || '').trim(),
    description: String(p.description || '').trim(),
    coverUrl: p.coverUrl && isSafeImageSrc(p.coverUrl) ? String(p.coverUrl).trim() : '',
    order,
    createdAt: p.createdAt || new Date().toISOString(),
    // Certificado energético global de la promoción (solo metadatos; el PDF está en R2)
    ...(normalizeEnergyCert(p.energyCert, 'promo') ? { energyCert: normalizeEnergyCert(p.energyCert, 'promo') } : {})
  };
}

export function sortPromos(list) {
  return (list || []).sort((a, b) =>
    (Number(a?.order || 99) - Number(b?.order || 99)) ||
    String(a?.createdAt || '').localeCompare(String(b?.createdAt || '')) ||
    String(a?.name || '').localeCompare(String(b?.name || ''), 'es')
  );
}

function loadPromosInitial() {
  const saved = safeGetJson(localStorage, 'dc-promos-v1', null);
  if (Array.isArray(saved) && saved.length) {
    const clean = sortPromos(saved.map(normalizePromo).filter(Boolean));
    if (clean.length) return clean;
  }
  return DEFAULT_PROMOS.map(normalizePromo);
}

export let PROMOS = loadPromosInitial();
let _promoMap = null;
let _promoMapRef = null;
let _promoMapLen = -1;
export const savePromos = () => {
  _promoMap = null;
  safeSetItem(localStorage, 'dc-promos-v1', JSON.stringify(PROMOS));
};

export function isPromoPublic(p) {
  return Boolean(p && p.visible !== false && p.status !== 'oculta');
}
export function getPromoById(id) {
  if (!_promoMap || _promoMapRef !== PROMOS || _promoMapLen !== PROMOS.length) {
    _promoMap = new Map();
    for (let i = 0; i < PROMOS.length; i++) _promoMap.set(PROMOS[i].id, PROMOS[i]);
    _promoMapRef = PROMOS;
    _promoMapLen = PROMOS.length;
  }
  const pid = String(id || 'cadmia');
  if (pid === SIN_PROMO_ID) return STANDALONE_PROMO; // viviendas independientes (sin promoción)
  return _promoMap.get(pid) || PROMOS[0] || DEFAULT_PROMOS[0];
}
export function getPublicPromos() {
  return PROMOS.filter(isPromoPublic);
}
export function getFeaturedPromo() {
  const pub = getPublicPromos();
  if (!pub.length) return null;
  return pub.find(p => p.isFeatured) || pub.find(p => p.isNew) || pub[0];
}
export function setFeaturedPromo(promoId) {
  const target = PROMOS.find(p => p.id === promoId);
  if (!target) return null;
  PROMOS.forEach(p => {
    const next = p.id === promoId;
    if (Boolean(p.isFeatured) !== next) {
      p.isFeatured = next;
      trackBgOp(cloudSavePromo(p));
    } else {
      p.isFeatured = next;
    }
  });
  savePromos();
  return target;
}
export function getPromoStatusMeta(p) {
  const st = p?.status || 'activa';
  if (st === 'oculta' || p?.visible === false) return { label: 'Oculta en web', cls: 'OFF' };
  if (st === 'construccion') return { label: 'En preparación', cls: 'C' };
  if (st === 'usada') return { label: 'Usadas', cls: 'U' };
  if (st === 'nueva' || p?.isNew) return { label: 'NUEVA · Obra nueva', cls: 'NEW' };
  return { label: 'En comercialización', cls: 'D' };
}
// Portadas que index.html ya trae como archivo (portada pre-generada en el build): si la foto de Firestore
// es la misma (misma firma), se sigue usando el archivo ya pintado en vez del data:URI equivalente.
export const PRERENDER_COVERS = new Map();
const _coverSigCache = new Map();
function coverSig(src) {
  const t = String(src || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16)}:${t.length}`;
}
function prerenderedCoverFor(p) {
  const pre = PRERENDER_COVERS.get(String(p?.id || ''));
  if (!pre || !p?.coverUrl) return '';
  let cached = _coverSigCache.get(p.id);
  if (!cached || cached.src !== p.coverUrl) {
    cached = { src: p.coverUrl, sig: coverSig(p.coverUrl) };
    _coverSigCache.set(p.id, cached);
  }
  return cached.sig === pre.sig ? pre.url : '';
}
export function getPromoCover(p) {
  const preCover = prerenderedCoverFor(p);
  if (preCover) return preCover;
  if (p?.coverUrl && isSafeImageSrc(p.coverUrl)) return p.coverUrl;
  const pubPhotos = getPromoPhotos();
  if (p?.id === 'cadmia' && pubPhotos[0]?.src) return pubPhotos[0].src;
  const unitWithPhoto = V.find(v => (v.promoId || 'cadmia') === p?.id && getUnitCustomPhotos(v).length);
  if (unitWithPhoto) return getUnitCustomPhotos(unitWithPhoto)[0].src;
  return DEMO_PHOTOS[0].src;
}
export function isUnitPublic(v) {
  if (!v || v.deleted || v.active === false || v.needsDetails === true) return false;
  const p = getPromoById(v.promoId || 'cadmia');
  return Boolean(p && p.visible !== false && p.status !== 'oculta');
}
export const normalizeUnitSt = st => ['D', 'R', 'A', 'C', 'P'].includes(st) ? st : 'D';
export const isUnitOpenSt = st => normalizeUnitSt(st) === 'D';
export function isUnitBookable(v) {
  if (!isUnitPublic(v) || normalizeUnitSt(v.st) !== 'D') return false;
  const p = getPromoById(v.promoId || 'cadmia');
  return Boolean(p && p.status !== 'construccion');
}
export function getPublicUnits(promoId = 'ALL') {
  return V.filter(v => isUnitPublic(v) && (promoId === 'ALL' || String(v.promoId || 'cadmia') === String(promoId)));
}
export function getAllPromoUnits(promoId = 'ALL') {
  return V.filter(v => !v.deleted && (promoId === 'ALL' || String(v.promoId || 'cadmia') === String(promoId)));
}

export function refreshAllPropertyViews() {
  const navViv = document.querySelector('#nl a[data-r="viviendas"]');
  if (navViv) navViv.textContent = 'Viviendas';
  if (isVerifiedAdmin() && typeof updateUserHeader === 'function') updateUserHeader();
  if (window.applySiteContent) window.applySiteContent();
  const isInicioOn = $('v-inicio')?.classList.contains('on');
  const isPromosOn = $('v-promociones')?.classList.contains('on');
  const isViviendasOn = $('v-viviendas')?.classList.contains('on');
  const isAlzadoOn = $('v-alzado')?.classList.contains('on');
  if ((isInicioOn || isPromosOn) && window.renderPromocionesPage) window.renderPromocionesPage();
  if (isViviendasOn && window.renderCatalog) window.renderCatalog();
  if (isInicioOn && window.refreshInicio) window.refreshInicio({ includePromos: false });
  if (isAlzadoOn && window.renderBuildingExplorer) window.renderBuildingExplorer();
  if (window.renderCompareBar) window.renderCompareBar();
  if (window.__refreshChatWelcome) window.__refreshChatWelcome();
}

export const DEFAULT_SITE_CONTENT = {
  heroTag: DEFAULT_HERO_TEXTS.heroTag,
  heroTitle: DEFAULT_HERO_TEXTS.heroTitle,
  heroSubtitle: DEFAULT_HERO_TEXTS.heroSubtitle,
  promoName: 'Residencial Cadmia',
  promoSubtitle: 'Imágenes arquitectónicas y especificaciones comunes de nuestra nueva promoción Residencial Cadmia.',
  heroBadge: 'NUEVA OBRA · PAU-4 MÓSTOLES',
  heroCardCaption: '3 Portales · 6 Plantas · Obra nueva con CEE A',
  promoPhotos: [
    { src: '', caption: 'Fachada Residencial Cadmia · PAU-4 Móstoles', file: 'fachada_residencial_cadmia.jpg' },
    { src: '', caption: 'Salón comedor exterior con terraza', file: 'salon_comedor.jpg' },
    { src: '', caption: 'Cocina de diseño equipada con electrodomésticos', file: 'cocina_equipada.jpg' }
  ],
  calidades: [
    { icon: 'pin', title: 'Ubicación PAU-4 Móstoles', text: 'Residencial Cadmia, junto a MetroSur, Cercanías C-5, Hospital Rey Juan Carlos y parques.' },
    { icon: 'thermo', title: 'Aerotermia y confort', text: 'Climatización frío/calor por suelo radiante-refrescante y carpintería con rotura de puente térmico.' },
    { icon: 'shield', title: 'Zonas comunes privadas', text: 'Control de acceso, zonas ajardinadas, ascensores de última generación y garaje subterráneo.' },
    { icon: 'file', title: 'Certificación Energética A', text: 'Edificio de consumo energético casi nulo con certificado general y específico por inmueble.' }
  ],
  condiciones: [
    { title: '1. Solvencia económica mínima (renta ≤ 40 % de los ingresos)', text: 'La renta mensual de la vivienda elegida no puede superar el 40 % de la suma de ingresos netos mensuales demostrables de los titulares del contrato (equivale a ingresos de al menos 2,5 veces la renta).' },
    { title: '2. Fianza legal y garantías adicionales', text: 'Se solicita 1 mensualidad de fianza legal (depositada en la Agencia de Vivienda Social de la Comunidad de Madrid). En caso de no alcanzar el ratio de solvencia, valoramos positivamente la presentación de aval bancario o avalista personal de acreditada solvencia.' },
    { title: '3. Documentación necesaria (solo tras pre-aprobación)', text: 'No pedimos documentación sensible en el primer paso. Únicamente si tu candidatura pasa a estado Pre-aprobada te habilitaremos el enlace seguro de Rentger para adjuntar DNI/NIE, últimas 3 nóminas, contrato laboral y vida laboral.' },
    { title: '4. Fases hasta la firma y entrega de llaves', text: '① Envío de solicitud única → ② Estudio preliminar → ③ Pre-aprobación y subida documental en Rentger → ④ Visita presencial a la vivienda → ⑤ Firma de contrato y entrega.' }
  ],
  aboutTitle: 'Deltacor Properties S.L.',
  aboutP1: 'Somos una sociedad patrimonialista especializada en la gestión y el arrendamiento directo de pisos, casas y naves, principalmente en la Comunidad de Madrid, y en el desarrollo de promociones residenciales de obra nueva.',
  aboutP2: 'Gestionamos desde un único portal todos nuestros inmuebles y promociones, presentes y futuros, bajo un modelo digital ágil, sin comisiones de agencia para el inquilino y con seguimiento online de cada candidatura.',
  aboutBullets: [
    { lead: 'Trato directo con la propiedad:', text: 'Sin honorarios de intermediación.' },
    { lead: 'Inmuebles revisados:', text: 'Pisos, casas y naves listos para entrar, y obra nueva a estrenar.' },
    { lead: 'Transparencia total:', text: 'Conoces desde el inicio la renta, condiciones y estado real de disponibilidad.' },
    { lead: 'Portal único:', text: 'Todos los inmuebles y promociones de Deltacor Properties en un solo lugar.' }
  ],
  officeTitle: 'Oficina de atención · Deltacor Properties',
  officeAddress: 'Residencial Cadmia · Deltacor Properties, Móstoles (28931, Madrid)',
  officeHours: 'Lunes a Viernes de 9:30 a 14:00 y de 16:30 a 19:30',
  officeEmail: 'deltacor.properties@gmail.com',
  officePhone: '',
  whatsappPhone: '',
  instagramUrl: 'https://www.instagram.com/deltacor.properties',
  mapUrl: 'https://www.openstreetmap.org/export/embed.html?bbox=-3.8820%2C40.3120%2C-3.8500%2C40.3320&layer=mapnik&marker=40.3223%2C-3.8649',
  legalTitular: 'En cumplimiento de la Ley 34/2002 (LSSI-CE), se informa que el presente sitio web es titularidad de Deltacor Properties S.L., con domicilio en Móstoles (Madrid).',
  legalRgpd: 'Responsable: Deltacor Properties S.L. · Finalidad: Gestionar las solicitudes de arrendamiento, evaluar preliminarmente la solvencia económica y habilitar el acceso al área privada y plataforma documental Rentger. · Legitimación: Consentimiento expreso del interesado y aplicación de medidas precontractuales (art. 6.1.a y 6.1.b RGPD). · Destinatarios: Herramientas de gestión interna (Google Workspace/Sheets) y plataforma de validación documental Rentger únicamente en caso de pre-aprobación. · Derechos: Acceso, rectificación, supresión y oposición mediante solicitud escrita a deltacor.properties@gmail.com.',
  legalCookies: 'Este sitio emplea almacenamiento técnico local necesario para conservar la sesión del candidato y analítica básica agregada de accesos desde cartelería QR.'
};

// Los textos que escribe el administrador se guardan y muestran TAL CUAL. (Antes una migración de
// la marca antigua sustituía «Invercor Patrimonio»/«INVERCOR» por «Deltacor Properties» en cualquier
// texto, incluso en el que se acababa de escribir. Firestore ya no contiene textos de la marca antigua.)

export function migrateLegacyUnit(u) {
  if (!u || typeof u !== 'object') return u;
  const needsDetails = Boolean(u.needsDetails);
  return {
    ...u,
    promoId: String(u.promoId || 'cadmia').trim() || 'cadmia',
    tipoInmueble: String(u.tipoInmueble || 'piso').toLowerCase() === 'nave' ? 'nave' : 'piso',
    st: normalizeUnitSt(u.st),
    needsDetails,
    active: needsDetails ? false : (u.active !== false),
    nombre: u.nombre || '',
    desc: u.desc || ''
  };
}

/* isNaveUnit importada desde src/units.js */
export const unitRoomsShort = v => {
  if (isNaveUnit(v)) return Number(v?.h) > 0 ? `Nave · ${Number(v.h)} est.` : 'Nave';
  return `${Number(v?.h) || 0} hab.`;
};
export const unitDistLabel = v => {
  const h = Number(v?.h) || 0;
  const b = Number(v?.b) || 0;
  if (isNaveUnit(v)) {
    const parts = [h > 0 ? `${h} despacho${h > 1 ? 's' : ''}` : 'Nave diáfana'];
    if (b > 0) parts.push(`${b} aseo${b > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }
  return `${h} hab · ${b} baño${b > 1 ? 's' : ''}`;
};

// Textos antiguos del criterio de solvencia (ingresos ≥ 3 × renta) guardados tal cual en Firestore:
// si coinciden EXACTAMENTE con el texto por defecto anterior se sustituyen por el nuevo (renta ≤ 40 %).
// Cualquier texto personalizado desde el panel se respeta sin cambios.
const LEGACY_SOLVENCY_TEXTS = new Map([
  ['1. Solvencia económica mínima (Ratio 3x)', '1. Solvencia económica mínima (renta ≤ 40 % de los ingresos)'],
  ['La suma de ingresos netos mensuales demostrables de los titulares del contrato debe ser igual o superior a 3 veces la renta mensual de la vivienda elegida.', 'La renta mensual de la vivienda elegida no puede superar el 40 % de la suma de ingresos netos mensuales demostrables de los titulares del contrato (equivale a ingresos de al menos 2,5 veces la renta).']
]);
const migrateLegacySolvencyText = txt => LEGACY_SOLVENCY_TEXTS.get(String(txt).trim()) || txt;

export function mergeSiteContent(raw) {
  // Los textos de portada antiguos sin personalizar (solo obra nueva en Móstoles) pasan a los actuales
  const src = raw && typeof raw === 'object' ? modernizeHeroTexts(raw) : {};
  const d = DEFAULT_SITE_CONTENT;
  return {
    ...d,
    ...src,
    heroTag: src.heroTag !== undefined ? String(src.heroTag) : d.heroTag,
    heroTitle: src.heroTitle !== undefined ? String(src.heroTitle) : d.heroTitle,
    heroSubtitle: src.heroSubtitle !== undefined ? String(src.heroSubtitle) : d.heroSubtitle,
    promoName: src.promoName !== undefined ? String(src.promoName) : d.promoName,
    promoSubtitle: src.promoSubtitle !== undefined ? String(src.promoSubtitle) : d.promoSubtitle,
    aboutTitle: src.aboutTitle !== undefined ? String(src.aboutTitle) : d.aboutTitle,
    aboutP1: src.aboutP1 !== undefined ? String(src.aboutP1) : d.aboutP1,
    aboutP2: src.aboutP2 !== undefined ? String(src.aboutP2) : d.aboutP2,
    officeTitle: src.officeTitle !== undefined ? String(src.officeTitle) : d.officeTitle,
    officeAddress: src.officeAddress !== undefined ? String(src.officeAddress) : d.officeAddress,
    officeEmail: src.officeEmail !== undefined ? String(src.officeEmail) : d.officeEmail,
    legalTitular: src.legalTitular !== undefined ? String(src.legalTitular) : d.legalTitular,
    legalRgpd: src.legalRgpd !== undefined ? String(src.legalRgpd) : d.legalRgpd,
    // Aviso legal por apartados (vacío = se usan los tres textos de arriba)
    legalDoc: normalizeLegalDoc(src.legalDoc),
    promoPhotos: d.promoPhotos.map((defItem, i) => {
      const incoming = Array.isArray(src.promoPhotos) ? src.promoPhotos[i] : null;
      return {
        src: incoming && isSafeImageSrc(incoming.src) ? String(incoming.src).trim() : '',
        caption: incoming?.caption !== undefined ? String(incoming.caption) : defItem.caption,
        file: incoming?.file || defItem.file
      };
    }),
    calidades: d.calidades.map((defItem, i) => {
      const incoming = Array.isArray(src.calidades) ? src.calidades[i] : null;
      return {
        icon: defItem.icon,
        title: incoming?.title !== undefined ? String(incoming.title) : defItem.title,
        text: incoming?.text !== undefined ? String(incoming.text) : defItem.text
      };
    }),
    condiciones: d.condiciones.map((defItem, i) => {
      const incoming = Array.isArray(src.condiciones) ? src.condiciones[i] : null;
      return {
        title: migrateLegacySolvencyText(incoming?.title !== undefined ? String(incoming.title) : defItem.title),
        text: migrateLegacySolvencyText(incoming?.text !== undefined ? String(incoming.text) : defItem.text)
      };
    }),
    aboutBullets: d.aboutBullets.map((defItem, i) => {
      const incoming = Array.isArray(src.aboutBullets) ? src.aboutBullets[i] : null;
      return {
        lead: incoming?.lead !== undefined ? String(incoming.lead) : defItem.lead,
        text: incoming?.text !== undefined ? String(incoming.text) : defItem.text
      };
    })
  };
}

export let SITE_CONTENT = mergeSiteContent(safeGetJson(localStorage, 'inv-site-content', null));
export const saveSiteContent = () => safeSetItem(localStorage, 'inv-site-content', JSON.stringify(SITE_CONTENT));

// Los nombres de archivo (p. ej. "salon_comedor.jpg") son datos internos: no se muestran al público
export function photoFileLabel(file) {
  const f = String(file || '').trim();
  return /\.(jpe?g|png|webp|gif|avif|heic|svg)$/i.test(f) ? '' : f;
}

export function getPromoPhotos() {
  return SITE_CONTENT.promoPhotos.map((ph, idx) => {
    const fallback = DEMO_PHOTOS[idx] || DEMO_PHOTOS[0];
    return {
      src: ph.src && isSafeImageSrc(ph.src) ? ph.src : fallback.src,
      caption: ph.caption || fallback.caption,
      file: ph.file || fallback.file
    };
  });
}

const DEFAULT_BLOG = [
  { id: 1, title: 'Cómo preparar tu solicitud y acelerar la pre-aprobación', date: '10 Nov 2026', cat: 'Guía Candidatos', body: 'Antes de enviar tu candidatura, comprueba que la renta mensual no supere el 40 % de la suma de ingresos netos mensuales de los titulares (es decir, que los ingresos sean al menos 2,5 veces la renta). Ten preparados en formato PDF tu DNI/NIE, las 3 últimas nóminas, el contrato laboral y tu vida laboral actualizada para subirlos a Rentger en cuanto recibas la pre-aprobación.' },
  { id: 2, title: 'Ventajas de vivir en una promoción de obra nueva con calificación A', date: '04 Nov 2026', cat: 'Eficiencia y Hogar', body: 'Todas las viviendas de nuestra promoción en Móstoles cuentan con aislamiento térmico reforzado, carpintería con rotura de puente térmico y sistema de aerotermia, lo que reduce hasta un 45 % el consumo energético mensual frente a viviendas convencionales.' },
  { id: 3, title: 'Normas básicas de convivencia y uso de zonas comunes', date: '28 Oct 2026', cat: 'Comunidad', body: 'Para garantizar el descanso y bienestar de los vecinos, te recordamos respetar los horarios de silencio nocturno, mantener limpios los accesos a garajes y trasteros, y cumplir con la normativa interna de la comunidad.' }
];

const SESSION_RECEIPTS_KEY = 'dc-my-receipts-v1';
export const getSessionReceipts = () => {
  const list = safeGetJson(sessionStorage, SESSION_RECEIPTS_KEY, []);
  return Array.isArray(list) ? list : [];
};
export const saveSessionReceipt = sol => {
  if (!sol || !sol.id) return;
  const clean = {
    id: String(sol.id),
    fecha: String(sol.fecha || ''),
    nombre: String(sol.nombre || ''),
    email: String(sol.email || '').trim().toLowerCase(),
    dniLast4: String(sol.dni || '').trim().toUpperCase().slice(-4),
    selecciones: Array.isArray(sol.selecciones) ? sol.selecciones.map(x => ({ ref: String(x.ref || ''), estado: normSolStatus(x.estado) })) : []
  };
  const next = [clean, ...getSessionReceipts().filter(r => r && r.id !== clean.id)].slice(0, 10);
  safeSetItem(sessionStorage, SESSION_RECEIPTS_KEY, JSON.stringify(next));
};

export let V = (safeGetJson(localStorage, 'inv-viv-v8', null) || seedViviendas()).map(migrateLegacyUnit);
export let BLOG = safeGetJson(localStorage, 'inv-blog', null) || DEFAULT_BLOG;
// Por privacidad RGPD, las solicitudes con DNI/ingresos y suscriptores nunca se persisten en localStorage
export let SOLS = [];
export let SUBS = [];
export let STATS = safeGetJson(localStorage, 'inv-stats', { qrScans: 0, views: {} });

// Asignación desde otros módulos (un import solo se puede leer)
export function setPromos(value) { PROMOS = value; return value; }
export function setSiteContent(value) { SITE_CONTENT = value; return value; }
export function setV(value) { V = value; return value; }
export function setBlog(value) { BLOG = value; return value; }
export function setSols(value) { SOLS = value; return value; }
export function setSubs(value) { SUBS = value; return value; }
