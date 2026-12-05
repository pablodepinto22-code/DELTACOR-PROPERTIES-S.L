/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Utilidades (assets/js/app/utilidades.js)
   Lectura segura de localStorage, configuración, envío de formularios, formatos y avisos.
   ========================================================================== */
import { meetsSolvency, minIncomeForRent, resolveWeb3FormsKey, SOLVENCY_MAX_RENT_PCT } from '../../../src/config.js';
import { isSafeHttpUrl } from '../../../src/security.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { DEFAULT_CFG, postToAppsScript } from './integraciones.js';

export const GOOGLE_ICON = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
export const safeGetJson = (storage, key, fallback) => {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
};
export const safeSetItem = (storage, key, value) => {
  try { storage.setItem(key, value); } catch {}
};

/* isSafeHttpUrl, isSafeMapUrl, isValidPhone y esc importadas desde src/security.js */

export const safeDecodeParam = val => {
  try { return decodeURIComponent(String(val || '')); } catch { return String(val || ''); }
};

export const generateSolId = () => {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const arr = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(arr);
  else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  const rand = Array.from(arr, b => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(0, 4);
  return `SOL-${ts}${rand}`;
};

const RATE_LIMIT_MAP = new Map();
export const checkRateLimit = (key, cooldownMs = 15000) => {
  const now = Date.now();
  const prev = RATE_LIMIT_MAP.get(key) || 0;
  if (now - prev < cooldownMs) {
    const waitSec = Math.max(1, Math.ceil((cooldownMs - (now - prev)) / 1000));
    return { ok: false, allowed: false, waitSec };
  }
  RATE_LIMIT_MAP.set(key, now);
  return { ok: true, allowed: true, waitSec: 0 };
};

// Tras migrar a OVH, un dominio de GitHub Pages guardado en #admin/config dejaría los QR y los
// enlaces de los correos apuntando a la web antigua: si la web ya se sirve por HTTPS desde otro
// dominio, se usa automáticamente el dominio actual. En GitHub Pages y en local no cambia nada.
function isStaleHostingBase(savedBase) {
  try {
    const saved = new URL(savedBase);
    const isOldHost = /(^|\.)(github\.io|pages\.dev)$/i.test(saved.hostname);
    return isOldHost && location.protocol === 'https:' && saved.hostname.toLowerCase() !== location.hostname.toLowerCase();
  } catch (_) {
    return false;
  }
}

function normalizeBaseUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (!u.pathname || u.pathname === '/') return `${u.origin}/`;
    return s;
  } catch (_) {
    return s;
  }
}

export const getCfg = () => {
  const saved = safeGetJson(localStorage, 'inv-cfg', {});
  const liveBase = normalizeBaseUrl(location.href.split('#')[0].split('?')[0]);
  const savedBase = normalizeBaseUrl(saved.baseUrl);
  const baseUrl = (!savedBase || /\/ivencor\b/i.test(savedBase) || !isSafeHttpUrl(savedBase) || isStaleHostingBase(savedBase)) ? liveBase : savedBase;
  const googleSheetUrl = isSafeHttpUrl(saved.googleSheetUrl, ['docs.google.com']) ? saved.googleSheetUrl : DEFAULT_CFG.googleSheetUrl;
  const appsScriptUrl = isSafeHttpUrl(saved.appsScriptUrl, ['script.google.com']) ? saved.appsScriptUrl : DEFAULT_CFG.appsScriptUrl;
  return {
    ...DEFAULT_CFG,
    baseUrl,
    googleSheetUrl,
    appsScriptUrl,
    web3formsKey: resolveWeb3FormsKey(saved.web3formsKey)
  };
};
export async function sendWeb3Forms(fields) {
  const key = resolveWeb3FormsKey(getCfg().web3formsKey);
  if (!key) return { ok: false, skipped: true, message: 'Falta Access Key de Web3Forms' };
  try {
    const formData = new FormData();
    formData.append('access_key', key);
    formData.append('from_name', 'Web Deltacor Properties');
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') formData.append(k, String(v));
    });
    const res = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: formData
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok && data.success === true;
    if (!ok) console.warn('Web3Forms respuesta:', res.status, data);
    return { ok, data, message: data.message || '' };
  } catch (err) {
    console.warn('Web3Forms error de red:', err);
    return { ok: false, error: err, message: err?.message || 'Error de conexión' };
  }
}
// Formularios de contacto (consulta rápida, chat, lista de espera y aviso de candidatura).
// Apps Script v4.9 los guarda en la pestaña «Consultas» y avisa por correo sin servicios de terceros.
// Si el script desplegado aún es una versión anterior o no responde, se usa Web3Forms como respaldo,
// así que ningún mensaje se pierde mientras se actualiza el script.
export async function sendContactMessage(contact, web3Fields) {
  const url = getCfg().appsScriptUrl;
  if (url) {
    try {
      const res = await postToAppsScript(url, { action: 'contact_message', ...contact });
      if (res && res.ok === true && !res.opaque && res.data && res.data.action === 'contact_message') {
        return { ok: true, via: 'apps-script', data: res.data, message: '' };
      }
    } catch (_) {}
  }
  const fallback = await sendWeb3Forms(web3Fields);
  return { ...fallback, via: 'web3forms' };
}

export const saveCfg = (c) => {
  const clean = {
    baseUrl: isSafeHttpUrl(c?.baseUrl) ? normalizeBaseUrl(c.baseUrl) : normalizeBaseUrl(DEFAULT_CFG.baseUrl),
    googleSheetUrl: isSafeHttpUrl(c?.googleSheetUrl, ['docs.google.com']) ? String(c.googleSheetUrl).trim() : '',
    appsScriptUrl: isSafeHttpUrl(c?.appsScriptUrl, ['script.google.com']) ? String(c.appsScriptUrl).trim() : '',
    web3formsKey: resolveWeb3FormsKey(c?.web3formsKey)
  };
  safeSetItem(localStorage, 'inv-cfg', JSON.stringify(clean));
};

/* Helpers */
export const $ = id => document.getElementById(id);
// Números con punto de miles SIEMPRE: en 'es-ES' los navegadores no agrupan los de 4 cifras («3125»).
// 'de-DE' usa las mismas convenciones (punto de miles, coma decimal) y agrupa todos: «3.125».
export const fmtNum = (n, opts = {}) => Number(n || 0).toLocaleString('de-DE', opts);
export const eur = n => fmtNum(n) + ' €';
// Solvencia (src/config.js): la renta no puede superar el SOLVENCY_MAX_RENT_PCT (40 %) de los ingresos netos
export const solvencyPct = (rent, income) => (Number(income) > 0 ? Math.round((Number(rent) / Number(income)) * 1000) / 10 : 0);
export const fmtPct = p => `${Number(p || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`;
export function solvencyVerdict(rent, income) {
  const pct = solvencyPct(rent, income);
  if (meetsSolvency(income, rent)) {
    return { ok: true, cls: 'ok', pct, text: `Cumples la solvencia: la renta es el ${fmtPct(pct)} de tus ingresos (máximo ${SOLVENCY_MAX_RENT_PCT}%).` };
  }
  return {
    ok: false,
    cls: 'bad',
    pct,
    text: `La renta supone el ${fmtPct(pct)} de tus ingresos y supera el máximo del ${SOLVENCY_MAX_RENT_PCT}%. Necesitas ingresos conjuntos de al menos ${eur(minIncomeForRent(rent))}/mes (sumando un cotitular) o aportar aval.`
  };
}
export const notify = m => { const t = $('toast'); if (!t) return; t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3200); };
export const safeShowModal = (dlg = $('dlg')) => {
  if (!dlg) return;
  if (!dlg.open) {
    try { dlg.showModal(); } catch (_) {}
  }
};
export const copyTextToClipboard = async (text, okMsg = 'Copiado al portapapeles', failMsg = 'No se pudo copiar automáticamente') => {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(str);
      if (okMsg) notify(okMsg);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand?.('copy');
    ta.remove();
    if (ok) {
      if (okMsg) notify(okMsg);
      return true;
    }
  } catch (_) {}
  if (failMsg) notify(failMsg);
  return false;
};
