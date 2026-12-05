/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Integraciones (assets/js/app/integraciones.js)
   Google Sheets, Apps Script y correos automáticos de cambio de estado.
   ========================================================================== */
import {
  ARCHIVE_HEADERS, ARCHIVE_SHEET_NAME, DEFAULT_INTEGRATIONS, getRuntimeBaseUrl, maxRentForIncome,
  SHEET_HEADERS
} from '../../../src/config.js';
import { esc, isSafeHttpUrl, sanitizeSheetCell, sanitizeSheetName, sha256Hex } from '../../../src/security.js';
import {
  getSolOverallStatus, isVisitStatus, normSolStatus, SOL_STATES, solStatusLabel
} from '../../../src/solicitations.js';
import { availableSlotsForInvite, formatVisitDate, groupSlotsByDate } from '../../../src/visits.js';
import { isStandaloneUnit } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { fbAuth } from './firebase.js';
import { $, copyTextToClipboard, eur, getCfg, notify, safeSetItem } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { isVerifiedAdmin } from './sesion.js';
import { getFeaturedPromo, getPromoById, PROMOS, SITE_CONTENT, SOLS, unitRoomsShort, V } from './catalogo.js';
import { cloudSaveConfig } from './nube.js';
import { getClientInviteFor, VISIT_SLOTS } from './visitas.js';
import { floorFullLabel } from './tarjetas.js';

/* ==========================================================================
   CONFIGURACIÓN DE INTEGRACIONES (importada desde src/config.js)
   ========================================================================== */
export const DEFAULT_CFG = {
  baseUrl: getRuntimeBaseUrl(),
  ...DEFAULT_INTEGRATIONS
};

export function solToSheetRow(s) {
  return [
    sanitizeSheetCell(s.id || ''),
    sanitizeSheetCell(s.fecha || ''),
    sanitizeSheetCell(s.nombre || ''),
    sanitizeSheetCell(`${s.tipoDoc || 'DNI'}: ${s.dni || ''}`),
    sanitizeSheetCell(s.email || ''),
    sanitizeSheetCell(getSolOverallStatus(s)),
    sanitizeSheetCell(s.telefono || ''),
    Number(s.adultos || 0),
    Number(s.ninos || 0),
    sanitizeSheetCell(s.mascotas || 'No'),
    Number(s.ingresos || 0),
    maxRentForIncome(s.ingresos),
    sanitizeSheetCell(s.aval || 'No'),
    sanitizeSheetCell((s.selecciones || []).map(x => `${x.ref} (${normSolStatus(x.estado)})`).join(' | ')),
    sanitizeSheetCell(s.otrasOpciones || 'No'),
    sanitizeSheetCell(s.habitacionesDeseadas || 'Indiferente'),
    sanitizeSheetCell(s.comentario || '')
  ];
}

export function getSolSheetNames(s) {
  const names = [];
  const addName = raw => {
    const clean = sanitizeSheetName(raw);
    if (clean && !names.some(n => n.toLowerCase() === clean.toLowerCase())) names.push(clean);
  };
  if (s && Array.isArray(s.selecciones) && typeof V !== 'undefined' && Array.isArray(V)) {
    s.selecciones.forEach(sel => {
      const unit = V.find(v => String(v.ref || '').toUpperCase() === String(sel?.ref || '').toUpperCase());
      if (unit) {
        const promo = typeof getPromoById === 'function' ? getPromoById(unit.promoId || 'cadmia') : null;
        if (promo?.name) addName(promo.name);
      }
    });
  }
  if (!names.length && s?.archivePromo) addName(s.archivePromo);
  if (!names.length && s?.promoName) addName(s.promoName);
  if (!names.length) {
    const fallback = (typeof getFeaturedPromo === 'function' && getFeaturedPromo())
      || (typeof PROMOS !== 'undefined' && PROMOS[0])
      || { name: 'Residencial Cadmia' };
    addName(fallback.name);
  }
  return names;
}

export function getSolPromoLabel(s) {
  if (s?.archivePromo) return String(s.archivePromo).trim();
  const names = getSolSheetNames(s);
  return names.join(' · ') || 'Residencial Cadmia';
}

/* normSolStatus importada desde src/solicitations.js */

export function getActiveSols() {
  return SOLS.filter(s => !s.archived && !s.deleted && !s.clientHistoryOnly);
}

export function getArchivedSols() {
  return SOLS.filter(s => Boolean(s.archived) && !s.deleted && !s.clientHistoryOnly);
}

function solToArchiveRow(s) {
  return [
    ...solToSheetRow(s),
    sanitizeSheetCell(getSolPromoLabel(s)),
    sanitizeSheetCell(s.archiveReason || 'Archivada'),
    sanitizeSheetCell(s.archivedAt || new Date().toLocaleString('es-ES')),
    sanitizeSheetCell(s.archivedBy || '')
  ];
}

export const SHEET_SYNC_CACHE_KEY = 'inv-sheets-synced-v5';
const SHEET_BATCH_SIZE = 100;
export const SHEET_PENDING_QUEUE = new Map();
export let sheetFlushTimer = null;

function solSyncHash(s) {
  return sha256Hex(JSON.stringify({ sheets: getSolSheetNames(s), row: solToSheetRow(s) }));
}

function getSyncedSheetHashes() {
  try {
    const raw = JSON.parse(localStorage.getItem(SHEET_SYNC_CACHE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function markSolsSynced(list) {
  const map = getSyncedSheetHashes();
  (list || []).forEach(s => {
    if (s && s.id) map[String(s.id)] = solSyncHash(s);
  });
  try { localStorage.setItem(SHEET_SYNC_CACHE_KEY, JSON.stringify(map)); } catch {}
}

function unmarkSolSynced(id) {
  const map = getSyncedSheetHashes();
  delete map[String(id)];
  try { localStorage.setItem(SHEET_SYNC_CACHE_KEY, JSON.stringify(map)); } catch {}
}

export function getPendingSheetSols(list = getActiveSols()) {
  const map = getSyncedSheetHashes();
  return (list || []).filter(s => s && s.id && !s.archived && map[String(s.id)] !== solSyncHash(s));
}

export function updateSheetSyncBadge() {
  const btn = $('syncSheetsBtn');
  if (!btn || btn.disabled) return;
  const pending = getPendingSheetSols(getActiveSols()).length;
  btn.innerHTML = pending > 0
    ? `${ICO('check')} Sincronizar cambios (${pending})`
    : `${ICO('check')} Sincronizar pendientes`;
}

export let LAST_APPS_SCRIPT_CHECK = { url: '', version: null, checkedAt: 0, mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };

export function updateMailQuotaBadge() {
  const badge = $('mailQuotaBadge');
  if (!badge) return;
  const info = LAST_APPS_SCRIPT_CHECK;
  if (info.version !== null && info.version < 4.6) {
    badge.textContent = 'Actualiza Apps Script a v5.0 para activar envíos automáticos';
    badge.style.color = 'var(--warn-tx)';
  } else if (typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0) {
    badge.textContent = `${info.remainingEmailQuota} correos disponibles hoy`;
    badge.style.color = info.remainingEmailQuota > 5 ? 'var(--ok-tx)' : 'var(--warn-tx)';
  } else if (info.version >= 4.6 && info.remainingEmailQuota === -1) {
    badge.textContent = 'Falta ejecutar «autorizarPermisos» (▶) una vez en Apps Script';
    badge.style.color = 'var(--warn-tx)';
  } else if (info.version >= 4.6) {
    badge.textContent = `Apps Script v${Number(info.version).toFixed(1)} listo`;
    badge.style.color = 'var(--ok-tx)';
  }
}

export async function checkAppsScriptVersion(force = false) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url) return { ok: false, version: 0, configured: false };
  if (!force && LAST_APPS_SCRIPT_CHECK.url === url && Date.now() - LAST_APPS_SCRIPT_CHECK.checkedAt < 300000) {
    updateMailQuotaBadge();
    return {
      ok: true,
      version: LAST_APPS_SCRIPT_CHECK.version,
      configured: true,
      mainSheet: LAST_APPS_SCRIPT_CHECK.mainSheet,
      archiveSheet: LAST_APPS_SCRIPT_CHECK.archiveSheet,
      promoSheets: LAST_APPS_SCRIPT_CHECK.promoSheets || [],
      emailEnabled: Boolean(LAST_APPS_SCRIPT_CHECK.emailEnabled),
      remainingEmailQuota: LAST_APPS_SCRIPT_CHECK.remainingEmailQuota,
      mailProvider: LAST_APPS_SCRIPT_CHECK.mailProvider || 'gmail'
    };
  }
  try {
    const res = await fetch(url, { method: 'GET', cache: 'no-store' });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!data || typeof data !== 'object') {
      return { ok: false, version: null, configured: true, invalidResponse: true };
    }
    const ver = Number(data.version || (data.ok ? 1 : 0));
    const pSheets = Array.isArray(data.promoSheets) ? data.promoSheets : (data.mainSheet ? [data.mainSheet] : []);
    const remQuota = typeof data.remainingEmailQuota === 'number' ? data.remainingEmailQuota : null;
    LAST_APPS_SCRIPT_CHECK = {
      url,
      version: ver,
      checkedAt: Date.now(),
      mainSheet: data.mainSheet || pSheets[0] || '',
      archiveSheet: data.archiveSheet || '',
      promoSheets: pSheets,
      emailEnabled: Boolean(data.emailEnabled || ver >= 4.6),
      remainingEmailQuota: remQuota,
      mailProvider: data.mailProvider === 'brevo' ? 'brevo' : 'gmail'
    };
    updateMailQuotaBadge();
    return {
      ok: Boolean(data.ok),
      version: ver,
      configured: true,
      status: data.status || '',
      mainSheet: data.mainSheet || pSheets[0] || '',
      archiveSheet: data.archiveSheet || '',
      promoSheets: pSheets,
      emailEnabled: Boolean(data.emailEnabled || ver >= 4.6),
      remainingEmailQuota: remQuota,
      mailProvider: data.mailProvider === 'brevo' ? 'brevo' : 'gmail'
    };
  } catch {
    return { ok: false, version: null, configured: true };
  }
}

export async function renderScriptVersionBanner(hostId) {
  const host = $(hostId);
  if (!host) return;
  const info = await checkAppsScriptVersion();
  const currentHost = $(hostId);
  if (!currentHost || !info.configured) return;

  if (info.version !== null && info.version < 4.6) {
    const curUrl = getCfg().appsScriptUrl || '';
    const isEmailUpgradeOnly = info.version >= 4.5;
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:14px 16px;background:var(--warn-bg);border-color:rgba(245,158,11,.5)">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:260px">
            <b style="color:var(--warn-tx);font-size:.92rem">${isEmailUpgradeOnly
              ? `Actualización disponible de Google Apps Script (v${esc(info.version)} → nueva v5.0 · Endurecido + Emails + Consultas + Visitas)`
              : `Actualización recomendada de Google Apps Script (versión activa: v${esc(info.version)} → nueva v5.0)`}</b>
            <div style="font-size:.82rem;color:var(--tx);margin-top:5px;line-height:1.5">
              ${isEmailUpgradeOnly
                ? 'La versión <b>v5.0</b> refuerza la seguridad anti-abuso (cuotas por correo, Custom Claims y protección contra sobrescritura) y mantiene el <b>envío automático de correos HTML</b> y la pestaña <b>Suscriptores</b>:'
                : 'Actualiza a <b>v5.0</b> para activar <b>autenticación segura de administrador (Firebase Token + Custom Claims)</b>, <b>cuotas anti-abuso</b>, <b>emails automáticos</b>, pestaña <b>Suscriptores</b> y colores de Estado:'}
              <ol style="margin:6px 0 0 18px;padding:0">
                <li>Pulsa <b>Copiar Apps Script v5.0</b> y pégalo entero en <b>Extensiones → Apps Script</b> (sustituyendo el código anterior) y guarda.</li>
                <li>En la barra superior del editor elige <code>autorizarPermisos</code> y pulsa <b>▶ Ejecutar</b> una sola vez (acepta los permisos de verificación y correo).</li>
                <li>Pulsa <b>Implementar → Administrar implementaciones → Editar (lápiz) → Versión: Nueva versión → Implementar</b>.</li>
              </ol>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
              <button type="button" class="btn sm" id="${esc(hostId)}CopyBtn">${ICO('file')} Copiar Apps Script v5.0</button>
              <button type="button" class="btn g sm" id="${esc(hostId)}RecheckBtn">Comprobar ahora</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">
              <input type="url" id="${esc(hostId)}UrlInput" value="${esc(curUrl)}" placeholder="https://script.google.com/macros/s/.../exec" style="flex:1;min-width:220px;margin:0;padding:7px 10px;font-size:.8rem">
              <button type="button" class="btn g sm" id="${esc(hostId)}SaveUrlBtn">Guardar URL</button>
            </div>
          </div>
        </div>
      </div>`;
    const copyBtn = $(`${hostId}CopyBtn`);
    const recheckBtn = $(`${hostId}RecheckBtn`);
    const saveUrlBtn = $(`${hostId}SaveUrlBtn`);
    const urlInput = $(`${hostId}UrlInput`);
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const tpl = await loadAppsScriptTemplate();
        if (!tpl) { notify('No se pudo cargar la plantilla de Apps Script'); return; }
        copyTextToClipboard(
          tpl,
          'Apps Script v5.0 copiado: pégalo en Apps Script, ejecuta «autorizarPermisos» (▶) y publica «Nueva versión»',
          'No se pudo copiar automáticamente'
        );
      };
    }
    if (recheckBtn) {
      recheckBtn.onclick = async () => {
        recheckBtn.disabled = true;
        recheckBtn.textContent = 'Comprobando…';
        const next = await checkAppsScriptVersion(true);
        if (next.version >= 4.6) {
          renderScriptVersionBanner(hostId);
          notify(`Apps Script v${next.version} seguro + emails automáticos conectados`);
        } else {
          recheckBtn.disabled = false;
          recheckBtn.textContent = 'Comprobar ahora';
          notify(next.invalidResponse
            ? 'La URL no devolvió JSON válido. Revisa que el acceso esté en «Cualquier usuario».'
            : `Sigue respondiendo v${next.version || 1}. En Apps Script recuerda elegir «Nueva versión» o pegar la nueva URL /exec.`);
        }
      };
    }
    if (saveUrlBtn && urlInput) {
      saveUrlBtn.onclick = async () => {
        const nextUrl = urlInput.value.trim();
        if (!isSafeHttpUrl(nextUrl, ['script.google.com'])) {
          notify('Pega una URL válida de Google Apps Script (https://script.google.com/macros/s/.../exec)');
          return;
        }
        saveUrlBtn.disabled = true;
        saveUrlBtn.textContent = 'Guardando…';
        LAST_APPS_SCRIPT_CHECK = { url: '', version: null, checkedAt: 0, mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };
        const savedOk = await cloudSaveConfig({ ...getCfg(), appsScriptUrl: nextUrl });
        if (!savedOk) {
          saveUrlBtn.disabled = false;
          saveUrlBtn.textContent = 'Guardar URL';
          return;
        }
        const next = await checkAppsScriptVersion(true);
        if (next.version >= 4.6) {
          renderScriptVersionBanner(hostId);
          notify(`URL guardada y verificada: Apps Script v${next.version} con emails automáticos activo`);
        } else {
          saveUrlBtn.disabled = false;
          saveUrlBtn.textContent = 'Guardar URL';
          notify(next.invalidResponse
            ? 'URL guardada, pero Apps Script devolvió error/login. Configura Acceso: «Cualquier usuario».'
            : `URL guardada, pero responde v${next.version || 1}. Publica una «Nueva versión» con el código v5.0.`);
        }
      };
    }
  } else if (info.version >= 4.6 && info.remainingEmailQuota === -1) {
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:12px 15px;background:var(--warn-bg);border-color:rgba(245,158,11,.5);color:var(--tx);font-size:.83rem">
        <b style="color:var(--warn-tx)">Apps Script v${esc(info.version)} conectado, pero faltan permisos de Google (Verificación + Correo).</b><br>
        Abre <b>Extensiones → Apps Script</b>, selecciona <code>autorizarPermisos</code> en la barra superior y pulsa <b>▶ Ejecutar</b> una sola vez para conceder permisos.
      </div>`;
  } else if (info.version >= 4.6 && hostId === 'cfgScriptBanner') {
    const pList = (info.promoSheets || []).length ? info.promoSheets.join(', ') : (info.mainSheet || 'Por promoción');
    const qInfo = typeof info.remainingEmailQuota === 'number' && info.remainingEmailQuota >= 0
      ? ` · Emails automáticos: <b>${info.remainingEmailQuota} disp. hoy</b>`
      : ' · Emails automáticos activos';
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:11px 14px;background:var(--ok-bg);border-color:rgba(16,185,129,.35);color:var(--ok-tx);font-size:.84rem">
        <b>Apps Script v${esc(info.version)} conectado y protegido</b> · Hojas: <b>${esc(pList)}</b> · Archivo: <b>${esc(info.archiveSheet || 'Archivo')}</b>${qInfo}
      </div>`;
  } else if (info.invalidResponse) {
    currentHost.innerHTML = `
      <div class="panel" style="margin-bottom:14px;padding:12px 15px;background:var(--bad-bg);border-color:rgba(239,68,68,.35);color:var(--bad-tx);font-size:.83rem">
        <b>La URL de Google Apps Script no devolvió JSON.</b> Verifica en Google Apps Script que la implementación esté publicada como <b>Aplicación web</b> con acceso para <b>Cualquier usuario</b>.
      </div>`;
  } else {
    currentHost.innerHTML = '';
  }
}

export async function postToAppsScript(url, body, _forceRefresh = false) {
  const payload = { ...(body || {}) };
  if (fbAuth.currentUser && typeof fbAuth.currentUser.getIdToken === 'function') {
    try { payload.idToken = await fbAuth.currentUser.getIdToken(_forceRefresh); } catch (_) {}
  }
  const serialized = JSON.stringify(payload);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: serialized
    });
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      if (data && typeof data.version === 'number') {
        LAST_APPS_SCRIPT_CHECK = {
          url,
          version: data.version,
          checkedAt: Date.now(),
          mainSheet: data.mainSheet || LAST_APPS_SCRIPT_CHECK.mainSheet || '',
          archiveSheet: data.archiveSheet || LAST_APPS_SCRIPT_CHECK.archiveSheet || '',
          promoSheets: Array.isArray(data.promoSheets) ? data.promoSheets : (LAST_APPS_SCRIPT_CHECK.promoSheets || []),
          emailEnabled: Boolean(data.emailEnabled || data.version >= 4.6 || LAST_APPS_SCRIPT_CHECK.emailEnabled),
          remainingEmailQuota: typeof data.remainingQuota === 'number'
            ? data.remainingQuota
            : (typeof data.remainingEmailQuota === 'number' ? data.remainingEmailQuota : LAST_APPS_SCRIPT_CHECK.remainingEmailQuota)
        };
        updateMailQuotaBadge();
      } else if (data && data.ok) {
        LAST_APPS_SCRIPT_CHECK = { url, version: 1, checkedAt: Date.now(), mainSheet: '', archiveSheet: '', promoSheets: [], emailEnabled: false, remainingEmailQuota: null };
      }
      if (data && data.error === 'admin_auth_required' && !_forceRefresh && fbAuth.currentUser && (data.reason === 'lookup_400' || !data.reason)) {
        return postToAppsScript(url, body, true);
      }
      if (data && data.error === 'script_permission_required') {
        notify('Falta autorizar permisos en Google Apps Script: abre Extensiones → Apps Script, elige «autorizarPermisos» y pulsa ▶ Ejecutar una sola vez.');
      } else if (data && data.error === 'admin_auth_required') {
        const hint = data.reason === 'not_admin'
          ? 'Tu correo no figura como administrador en Firestore (/admins).'
          : data.reason === 'email_not_verified'
          ? 'Verifica primero tu correo electrónico.'
          : data.reason === 'lookup_403'
          ? 'La API Key de Firebase bloqueó la verificación desde Apps Script.'
          : 'Si ya eres admin, abre Apps Script y pulsa ▶ Ejecutar en «autorizarPermisos» una vez.';
        notify(`Google Sheets rechazó la operación: ${hint}`);
      }
      return { ok: res.ok && data.ok !== false, data, error: data?.error || '', opaque: false };
    } catch {
      return { ok: false, data: null, opaque: false, invalidResponse: true, error: 'Respuesta no JSON de Apps Script' };
    }
  } catch (corsOrNetErr) {
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: serialized
      });
      return { ok: true, data: null, opaque: true };
    } catch (err) {
      console.warn('Google Sheets sync error:', err || corsOrNetErr);
      return { ok: false, error: err || corsOrNetErr };
    }
  }
}

export async function syncToGoogleSheets(mode, payloadOrAll, options = {}) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url) return { ok: false, skipped: true };

  const isOutdatedV4 = res => {
    if (!res.opaque && res.data && Number(res.data.version || 0) < 4.2) return true;
    if (res.opaque && LAST_APPS_SCRIPT_CHECK.url === url && LAST_APPS_SCRIPT_CHECK.version !== null && LAST_APPS_SCRIPT_CHECK.version < 4.2) return true;
    return false;
  };

  if (mode === 'upsert') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const body = {
      action: 'upsert',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: sheetNames[0],
      sheetNames,
      id: sol.id,
      row: solToSheetRow(sol)
    };
    if (options.changedCols && Object.keys(options.changedCols).length) {
      body.changedCols = options.changedCols;
    }
    const res = await postToAppsScript(url, body);
    if (res.ok) {
      markSolsSynced([sol]);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'upsert_batch') {
    const list = (payloadOrAll || []).filter(s => s && s.id && !s.archived);
    if (!list.length) return { ok: true, skipped: true, count: 0 };
    if (list.length === 1) {
      return syncToGoogleSheets('upsert', list[0], options);
    }
    let syncedCount = 0;
    for (let i = 0; i < list.length; i += SHEET_BATCH_SIZE) {
      const chunk = list.slice(i, i + SHEET_BATCH_SIZE);
      const res = await postToAppsScript(url, {
        action: 'upsert_batch',
        headers: SHEET_HEADERS,
        archiveSheet: ARCHIVE_SHEET_NAME,
        items: chunk.map(s => {
          const sNames = getSolSheetNames(s);
          return { id: s.id, sheetName: sNames[0], sheetNames: sNames, row: solToSheetRow(s) };
        })
      });
      if (!res.ok) return { ok: false, count: syncedCount, error: res.error };
      markSolsSynced(chunk);
      syncedCount += chunk.length;
    }
    updateSheetSyncBadge();
    return { ok: true, count: syncedCount };
  }

  if (mode === 'delete') {
    const id = typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.id;
    if (!id) return { ok: false, skipped: true };
    const res = await postToAppsScript(url, {
      action: 'delete',
      id,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: options.sheetName || ''
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok && !options.sheetName) {
      unmarkSolSynced(id);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'archive') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const res = await postToAppsScript(url, {
      action: 'archive',
      id: sol.id,
      promoName: getSolPromoLabel(sol),
      sheetNames,
      archiveSheet: ARCHIVE_SHEET_NAME,
      archiveHeaders: ARCHIVE_HEADERS,
      archiveRow: solToArchiveRow(sol)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      unmarkSolSynced(sol.id);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'restore') {
    const sol = payloadOrAll;
    if (!sol || !sol.id) return { ok: false, skipped: true };
    const sheetNames = getSolSheetNames(sol);
    const res = await postToAppsScript(url, {
      action: 'restore',
      id: sol.id,
      sheetName: sheetNames[0],
      sheetNames,
      headers: SHEET_HEADERS,
      row: solToSheetRow(sol),
      archiveSheet: ARCHIVE_SHEET_NAME
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      markSolsSynced([sol]);
      updateSheetSyncBadge();
    }
    return { ...res, count: 1 };
  }

  if (mode === 'sync_archive') {
    const list = (payloadOrAll || []).filter(s => s && s.id && s.archived && !s.deleted && !s.clientHistoryOnly);
    const res = await postToAppsScript(url, {
      action: 'sync_archive',
      archiveSheet: ARCHIVE_SHEET_NAME,
      archiveHeaders: ARCHIVE_HEADERS,
      rows: list.map(solToArchiveRow)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    return { ...res, count: list.length };
  }

  if (mode === 'sync_all') {
    const list = (payloadOrAll || []).filter(s => s && s.id && !s.archived);
    const bySheet = new Map();
    if (typeof PROMOS !== 'undefined' && Array.isArray(PROMOS)) {
      PROMOS.forEach(p => {
        if (p?.name) bySheet.set(sanitizeSheetName(p.name), []);
      });
    }
    list.forEach(s => {
      const sNames = getSolSheetNames(s);
      const row = solToSheetRow(s);
      sNames.forEach(sn => {
        if (!bySheet.has(sn)) bySheet.set(sn, []);
        bySheet.get(sn).push(row);
      });
    });
    const sheetsPayload = Array.from(bySheet.entries()).map(([name, rows]) => ({ name, rows }));
    const res = await postToAppsScript(url, {
      action: 'sync_all',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheets: sheetsPayload,
      rows: list.map(solToSheetRow)
    });
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) {
      markSolsSynced(list);
      updateSheetSyncBadge();
    }
    return { ...res, count: list.length, sheetsCount: sheetsPayload.length };
  }

  if (mode === 'ensure_promo_sheet') {
    const promoName = sanitizeSheetName(typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.name);
    if (!promoName) return { ok: false, skipped: true };
    const oldSheetName = options.oldName ? sanitizeSheetName(options.oldName) : '';
    const body = {
      action: 'ensure_promo_sheet',
      headers: SHEET_HEADERS,
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: promoName,
      sheetNames: [promoName]
    };
    if (oldSheetName && oldSheetName.toLowerCase() !== promoName.toLowerCase()) {
      body.oldSheetName = oldSheetName;
    }
    const res = await postToAppsScript(url, body);
    if (isOutdatedV4(res)) return { ok: false, outdatedScript: true, version: Number(res.data?.version || LAST_APPS_SCRIPT_CHECK.version || 1) };
    if (res.ok) LAST_APPS_SCRIPT_CHECK.checkedAt = 0;
    return { ...res, sheetName: promoName };
  }

  if (mode === 'delete_promo_sheet') {
    const promoName = sanitizeSheetName(typeof payloadOrAll === 'string' ? payloadOrAll : payloadOrAll?.name);
    if (!promoName || promoName.toLowerCase() === ARCHIVE_SHEET_NAME.toLowerCase()) {
      return { ok: false, skipped: true };
    }
    const verInfo = await checkAppsScriptVersion(true);
    if (verInfo.version !== null && verInfo.version < 4.4) {
      return { ok: false, outdatedScript: true, version: verInfo.version, sheetName: promoName };
    }
    const res = await postToAppsScript(url, {
      action: 'delete_promo_sheet',
      archiveSheet: ARCHIVE_SHEET_NAME,
      sheetName: promoName
    });
    const respVer = Number(res.data?.version || verInfo.version || 0);
    if (isOutdatedV4(res) || (res.ok && res.data && res.data.action !== 'delete_promo_sheet') || (respVer > 0 && respVer < 4.4)) {
      return { ok: false, outdatedScript: true, version: respVer || 1, sheetName: promoName };
    }
    if (res.ok) LAST_APPS_SCRIPT_CHECK.checkedAt = 0;
    return { ...res, sheetName: promoName };
  }

  return { ok: false, skipped: true };
}

export function queueSheetUpsert(sol, changedCols = null) {
  if (!sol || !sol.id || sol.archived || !getCfg().appsScriptUrl) return;
  const prev = SHEET_PENDING_QUEUE.get(sol.id);
  const mergedCols = prev && prev.changedCols && changedCols
    ? { ...prev.changedCols, ...changedCols }
    : (prev ? null : changedCols);
  SHEET_PENDING_QUEUE.set(sol.id, { sol, changedCols: mergedCols });
  updateSheetSyncBadge();
  clearTimeout(sheetFlushTimer);
  sheetFlushTimer = setTimeout(flushSheetQueue, 650);
}

let SHEET_BG_CHAIN = Promise.resolve();
let BG_OPS_INFLIGHT = 0;

window.addEventListener('beforeunload', e => {
  if (BG_OPS_INFLIGHT > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});

export function trackBgOp(promise) {
  BG_OPS_INFLIGHT++;
  return Promise.resolve(promise).finally(() => {
    BG_OPS_INFLIGHT = Math.max(0, BG_OPS_INFLIGHT - 1);
  });
}

export function enqueueSheetOp(mode, payload, options = {}, onResult = null) {
  if (!getCfg().appsScriptUrl) return Promise.resolve({ ok: true, skipped: true });
  const job = SHEET_BG_CHAIN.then(async () => {
    const res = await syncToGoogleSheets(mode, payload, options);
    if (typeof onResult === 'function') onResult(res);
    return res;
  }).catch(err => {
    console.warn('Background Sheets sync error:', err);
    const fail = { ok: false, error: err?.message || String(err) };
    if (typeof onResult === 'function') onResult(fail);
    return fail;
  });
  SHEET_BG_CHAIN = job.then(() => undefined, () => undefined);
  return trackBgOp(job);
}

async function flushSheetQueue() {
  if (!SHEET_PENDING_QUEUE.size) return;
  const entries = Array.from(SHEET_PENDING_QUEUE.values()).filter(e => e.sol && !e.sol.archived);
  SHEET_PENDING_QUEUE.clear();
  if (!entries.length) return;
  if (entries.length === 1) {
    enqueueSheetOp('upsert', entries[0].sol, { changedCols: entries[0].changedCols });
  } else {
    enqueueSheetOp('upsert_batch', entries.map(e => e.sol));
  }
}

const AUTO_EMAIL_PREF_KEY = 'inv-auto-email-v1';

export function getAutoEmailEnabled() {
  try {
    return localStorage.getItem(AUTO_EMAIL_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAutoEmailEnabled(enabled) {
  safeSetItem(localStorage, AUTO_EMAIL_PREF_KEY, enabled ? '1' : '0');
}

export async function sendStatusChangeEmail(sol, { ref = '', status = '', prop = null, notifyResult = true } = {}) {
  const url = String(getCfg().appsScriptUrl || '').trim();
  if (!url || !isVerifiedAdmin() || !sol || !sol.email) {
    return { ok: false, skipped: true };
  }
  const cleanEmail = String(sol.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return { ok: false, skipped: true, error: 'invalid_email' };
  }
  // «Visita realizada» es un aviso (no un estado de la candidatura): se envía tal cual
  const st = status === 'Visita realizada' ? 'Visita realizada' : normSolStatus(status || getSolOverallStatus(sol));
  const isVisitMail = isVisitStatus(st) || st === 'Visita realizada';
  if (isVisitMail) {
    // Apps Script < 5.0 no conoce estos avisos y enviaría un correo «En revisión» por error
    const info = await checkAppsScriptVersion();
    if (!(Number(info.version) >= 5)) {
      if (notifyResult) notify('Estado actualizado. Para enviar los correos de visitas, actualiza Google Apps Script a v5.0 (Configuración → Copiar Apps Script).');
      return { ok: false, skipped: true, needsV50: true };
    }
  }
  const unitRef = String(ref || (Array.isArray(sol.selecciones) ? sol.selecciones.map(x => x.ref).join(', ') : '')).trim();
  const unitInfo = prop
    ? [unitRoomsShort(prop), floorFullLabel(prop.pl), `${eur(prop.r)}/mes`].filter(Boolean).join(' · ')
    : '';
  const promoName = (prop ? getPromoById(prop.promoId || 'cadmia')?.name : '') || getSolPromoLabel(sol);
  const rentgerUrl = (prop?.rentgerUrl && isSafeHttpUrl(prop.rentgerUrl)) ? prop.rentgerUrl : '';
  const rawBase = String(getCfg().baseUrl || (location.origin + location.pathname)).trim().replace(/\/+$/, '');
  const portalUrl = isSafeHttpUrl(rawBase) ? `${rawBase}/#${isVisitMail ? 'area-clientes/visitas' : 'mi-solicitud'}` : '';
  const rawReplyTo = String(SITE_CONTENT?.officeEmail || '').trim();
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawReplyTo) ? rawReplyTo : '';
  // Visitas: próximos días con huecos libres (invitación) o día y hora reservados (confirmación)
  let visitDays = [];
  let visitSlot = '';
  let visitAddress = '';
  if (isVisitMail) {
    const promo = prop ? getPromoById(prop.promoId || 'cadmia') : null;
    visitAddress = String((prop && isStandaloneUnit(prop) ? prop.ubicacion : promo?.location) || '').slice(0, 140);
    const inv = getClientInviteFor(sol.id, String(ref || '').split(',')[0].trim());
    if (st === SOL_STATES.VISIT_TO_SCHEDULE && inv) {
      const byDay = groupSlotsByDate(availableSlotsForInvite(VISIT_SLOTS, inv));
      visitDays = [...byDay.entries()].slice(0, 8).map(([date, list]) => `${formatVisitDate(date)}: ${list.slice(0, 8).map(x => x.time).join(', ')}${list.length > 8 ? '…' : ''}`);
    }
    if (inv?.slotLabel) visitSlot = String(inv.slotLabel).slice(0, 120);
  }

  const res = await trackBgOp(postToAppsScript(url, {
    action: 'send_status_email',
    to: cleanEmail,
    candidateName: String(sol.nombre || 'Solicitante').trim().slice(0, 120),
    solId: String(sol.id || '').trim().slice(0, 40),
    status: st,
    unitRef: unitRef.slice(0, 120),
    unitInfo: unitInfo.slice(0, 140),
    promoName: String(promoName || 'Deltacor Properties').trim().slice(0, 120),
    rentgerUrl,
    portalUrl,
    replyTo,
    visitDays,
    visitSlot,
    visitAddress
  }));

  if (res.ok && (res.data?.sent || res.opaque)) {
    if (notifyResult) {
      const stLbl = st === 'Visita realizada' ? st : solStatusLabel(st);
      notify(res.opaque
        ? `Aviso de estado («${stLbl}») enviado a ${cleanEmail}`
        : `Correo de aviso («${stLbl}») enviado automáticamente a ${cleanEmail}`);
    }
    return { ok: true, sent: true, opaque: Boolean(res.opaque), remainingQuota: res.data?.remainingQuota };
  }

  const errCode = String(res.error || res.data?.error || '');
  const needsV46 = errCode.startsWith('unknown_action') || (res.data && Number(res.data.version || 0) < 4.6);
  if (notifyResult) {
    if (needsV46) {
      notify('Estado actualizado. Para enviar correos automáticos, actualiza Apps Script a v5.0 («Nueva versión»).');
    } else if (errCode === 'mail_permission_required') {
      notify('Estado actualizado, pero falta autorizar el permiso de correo en Google Apps Script (v5.0).');
    } else if (errCode === 'mail_quota_exceeded') {
      notify('Estado actualizado, pero se alcanzó el límite diario de correos de Gmail hoy.');
    } else if (errCode !== 'admin_auth_required' && errCode !== 'script_permission_required') {
      notify(`Estado actualizado, pero no se pudo enviar el correo automático (${errCode || 'revisa Apps Script v5.0'}).`);
    }
  }
  return { ok: false, needsV46, error: errCode };
}

let _cachedAppsScriptTemplate = '';
export async function loadAppsScriptTemplate() {
  if (_cachedAppsScriptTemplate) return _cachedAppsScriptTemplate;
  try {
    const mod = await import('../../../src/apps-script-template.js');
    _cachedAppsScriptTemplate = String(mod.APPS_SCRIPT_TEMPLATE || '');
    return _cachedAppsScriptTemplate;
  } catch (err) {
    console.warn('No se pudo cargar src/apps-script-template.js:', err);
    return '';
  }
}

// Asignación desde otros módulos (un import solo se puede leer)
export function setSheetFlushTimer(value) { sheetFlushTimer = value; return value; }
export function setLastAppsScriptCheck(value) { LAST_APPS_SCRIPT_CHECK = value; return value; }
