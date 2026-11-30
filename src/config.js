/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Configuración centralizada (src/config.js)
   Compatible con el hosting actual y preparada para entorno futuro en OVH.
   Permite sobrescribir parámetros por entorno mediante globalThis.__DELTACOR_CONFIG__
   sin hardcodear un dominio definitivo aún no operativo.
   ========================================================================== */

const RUNTIME_OVERRIDE =
  (typeof globalThis !== 'undefined' && globalThis.__DELTACOR_CONFIG__ && typeof globalThis.__DELTACOR_CONFIG__ === 'object')
    ? globalThis.__DELTACOR_CONFIG__
    : {};

export const FIREBASE_CONFIG = Object.freeze({
  apiKey: "AIzaSyAl7NBWnMGu5sTDTs4drdh7SsfxRCozpIg",
  authDomain: "invencor-a1477.firebaseapp.com",
  projectId: "invencor-a1477",
  storageBucket: "invencor-a1477.firebasestorage.app",
  messagingSenderId: "854322995409",
  appId: "1:854322995409:web:33a69404b0dacd741be5f0",
  measurementId: "G-DJ189245ZM",
  ...(RUNTIME_OVERRIDE.firebase || {})
});

// Hashes SHA-256 inmutables de administradores iniciales.
// La autorización real la imponen firestore.rules, Firebase Custom Claims y Apps Script v4.8.
export const BOOTSTRAP_ADMIN_HASHES = Object.freeze([
  '903e23eb94b38ba15327c7c90992115ceddf9b4b9be735ee048f6fb8f9f5190a',
  '8f9aa0c233df946c880c56989f73f927a558a9b8c06ca8e6c1d9f6731378f06d'
]);

export function getRuntimeBaseUrl() {
  if (typeof RUNTIME_OVERRIDE.baseUrl === 'string' && RUNTIME_OVERRIDE.baseUrl.trim()) {
    return RUNTIME_OVERRIDE.baseUrl.trim();
  }
  if (typeof location !== 'undefined' && location?.href) {
    return location.href.split('#')[0].split('?')[0];
  }
  return '';
}

export const DEFAULT_INTEGRATIONS = Object.freeze({
  // Por privacidad RGPD el enlace del Google Sheet nunca se expone en el código público;
  // únicamente se carga para administradores verificados desde Firestore (/config/general).
  googleSheetUrl: '',
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyPk_Wo2xtTrDYwgb3oqMCbNrb-EjWWvwevFNEV4s87fnKYZqxH8HSgnzFn8lmp3BXW/exec',
  web3formsKey: '1f42df2b-5bbc-47da-8453-9d42c617c9c0',
  ...(RUNTIME_OVERRIDE.integrations || {})
});

export const LEGACY_WEB3FORMS_KEYS = new Set([
  'c05241c5-d58b-4fc9-8cb0-6dc3525388b9'
]);

export function resolveWeb3FormsKey(raw, fallbackKey = DEFAULT_INTEGRATIONS.web3formsKey) {
  const k = String(raw || '').trim();
  return (!k || LEGACY_WEB3FORMS_KEYS.has(k)) ? fallbackKey : k;
}

// Criterio de solvencia: la renta mensual NO puede superar el 40 % de los ingresos netos mensuales
// (equivale a ingresos ≥ renta × 2,5). Única fuente de verdad para la web y la hoja de cálculo.
export const SOLVENCY_MAX_RENT_PCT = 40;

/** Renta mensual máxima que permite un nivel de ingresos (redondeada hacia abajo al euro). */
export function maxRentForIncome(income) {
  const inc = Math.max(0, Number(income) || 0);
  return Math.floor((inc * SOLVENCY_MAX_RENT_PCT) / 100);
}

/** Ingresos netos mensuales mínimos para una renta (redondeados hacia arriba al euro). */
export function minIncomeForRent(rent) {
  const r = Math.max(0, Number(rent) || 0);
  return Math.ceil((r * 100) / SOLVENCY_MAX_RENT_PCT);
}

/** ¿Cumple la solvencia? Comparación sin decimales: 40,4 % no se redondea a 40 %. */
export function meetsSolvency(income, rent) {
  const inc = Number(income) || 0;
  const r = Number(rent) || 0;
  return inc > 0 && r > 0 && inc * SOLVENCY_MAX_RENT_PCT >= r * 100;
}

export const SHEET_HEADERS = Object.freeze([
  'ID', 'Fecha', 'Nombre', 'Documento', 'Email', 'Estado', 'Teléfono',
  'Adultos', 'Niños', 'Mascotas', 'Ingresos (€/mes)', 'Renta máx. 40% (€)',
  'Aval', 'Viviendas y estados', 'Otras opciones', 'Habitaciones', 'Comentarios'
]);

export const ARCHIVE_SHEET_NAME = 'Archivo';

export const ARCHIVE_HEADERS = Object.freeze([
  ...SHEET_HEADERS,
  'Promoción', 'Motivo archivo', 'Fecha archivo', 'Archivado por'
]);

export const ALLOWED_ROUTES = new Set([
  'inicio', 'promociones', 'viviendas', 'ficha', 'alzado',
  'condiciones', 'quienes', 'consejos', 'contacto',
  'area-clientes', 'mi-solicitud', 'admin', 'privacidad'
]);

export const ROUTE_TITLES = Object.freeze({
  inicio: 'Pisos de obra nueva en alquiler en Móstoles (Madrid) · Deltacor Properties',
  promociones: 'Promociones de obra nueva en alquiler en Móstoles | Deltacor Properties',
  viviendas: 'Catálogo de viviendas en alquiler | Deltacor Properties',
  alzado: 'Alzado interactivo del edificio | Deltacor Properties',
  condiciones: 'Condiciones de arrendamiento y solvencia | Deltacor Properties',
  quienes: 'Quiénes somos | Deltacor Properties S.L.',
  consejos: 'Consejos y guías de alquiler | Deltacor Properties',
  contacto: 'Solicitar vivienda · Candidatura única | Deltacor Properties',
  'area-clientes': 'Área de clientes · Mis solicitudes | Deltacor Properties',
  'mi-solicitud': 'Área de clientes · Mis solicitudes | Deltacor Properties',
  admin: 'Panel de administración | Deltacor Properties',
  privacidad: 'Política de Privacidad y Protección de Datos | Deltacor Properties'
});

export const SOCIAL_LINKS = Object.freeze({
  instagramUrl: 'https://www.instagram.com/deltacor.properties?knvt=a2lycWp6Y2NqbWt0',
  ...(RUNTIME_OVERRIDE.social || {})
});
