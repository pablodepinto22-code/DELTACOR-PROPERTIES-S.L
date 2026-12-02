/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Plantilla Google Apps Script v5.0 (Endurecida + Consultas + Visitas)
   Cargada bajo demanda únicamente en el panel de administración (lazy import)
   para reducir ~65 KB de carga inicial a los visitantes públicos.
   ========================================================================== */

export const APPS_SCRIPT_VERSION = 5.0;

export const APPS_SCRIPT_TEMPLATE = `// DELTACOR PROPERTIES · Google Sheets Sync, Emails, Suscriptores, Consultas & Visitas v5.0 (Endurecido)
// IMPORTANTE (solo 1 vez tras pegar): elige «autorizarPermisos» arriba y pulsa ▶ Ejecutar para conceder permisos de Sheets + Firebase + Correo.
// Después pulsa Implementar → Administrar implementaciones → Editar (lápiz) → Nueva versión → Implementar.
var SCRIPT_VERSION = 5.0;
var DEFAULT_ARCHIVE_SHEET = 'Archivo';
var SUBSCRIBERS_SHEET_NAME = 'Suscriptores';
var CONTACT_SHEET_NAME = 'Consultas';
// Opcional: correo que recibe los avisos de consultas de la web. Vacío = la cuenta propietaria del script.
var NOTIFY_EMAIL = '';
// Correos diarios reservados para los avisos de estado a candidatos: por debajo de esta cuota, las
// consultas públicas se guardan en la pestaña Consultas pero no envían aviso (evita agotar la cuota).
var CONTACT_MAIL_RESERVE = 20;
var CONTACT_TYPES = { consulta: 'Consulta rápida', chat: 'Chat de la web', lista_espera: 'Lista de espera', candidatura: 'Nueva candidatura' };
var DEFAULT_HEADERS = ['ID','Fecha','Nombre','Documento','Email','Estado','Teléfono','Adultos','Niños','Mascotas','Ingresos (€/mes)','Renta máx. 40% (€)','Aval','Viviendas y estados','Otras opciones','Habitaciones','Comentarios'];
var DEFAULT_ARCHIVE_HEADERS = DEFAULT_HEADERS.concat(['Promoción', 'Motivo archivo', 'Fecha archivo', 'Archivado por']);
var MAX_PAYLOAD_BYTES = 524288; // 512 KB máximo por petición
var MAX_BATCH_ITEMS = 500;
var MAX_SYNC_SHEETS = 30;
var MAX_SYNC_ROWS = 5000;
var ADMIN_MAIL_HOURLY_CAP = 60;
var FIREBASE_PROJECT_ID = 'invencor-a1477';
var FIREBASE_API_KEY = 'AIzaSyAl7NBWnMGu5sTDTs4drdh7SsfxRCozpIg';
// Hashes SHA-256 de administradores iniciales (también se aceptan Custom Claims admin=true y Firestore /admins/{email})
var BOOTSTRAP_ADMIN_HASHES = [
  '903e23eb94b38ba15327c7c90992115ceddf9b4b9be735ee048f6fb8f9f5190a',
  '8f9aa0c233df946c880c56989f73f927a558a9b8c06ca8e6c1d9f6731378f06d'
];

// ---------------------------------------------------------------------------
// CORREOS AUTOMÁTICOS · Brevo (remitente de tu dominio) con Gmail como respaldo
// La clave de Brevo NUNCA se escribe en este código: se guarda en
// ⚙️ Configuración del proyecto → Propiedades del script:
//   BREVO_API_KEY       (obligatoria)  clave API de Brevo
//   BREVO_SENDER_EMAIL  (obligatoria)  remitente verificado en Brevo, p. ej. candidaturas@tudominio.es
//   BREVO_SENDER_NAME   (opcional)     nombre visible, por defecto «Deltacor Properties»
//   BREVO_REPLY_TO      (opcional)     buzón que recibe las respuestas, p. ej. info@tudominio.es
// Sin clave o remitente, o si Brevo falla, los correos salen por Gmail (MailApp) como siempre.
// ---------------------------------------------------------------------------
var BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function getBrevoConfig_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var key = String(props.getProperty('BREVO_API_KEY') || '').trim();
    var sender = stripHeaderCrlf_(props.getProperty('BREVO_SENDER_EMAIL') || '').toLowerCase();
    if (key.length < 20 || !isValidEmail_(sender)) return null;
    var replyTo = stripHeaderCrlf_(props.getProperty('BREVO_REPLY_TO') || '').toLowerCase();
    return {
      key: key,
      sender: sender,
      senderName: stripHeaderCrlf_(props.getProperty('BREVO_SENDER_NAME') || 'Deltacor Properties').slice(0, 70) || 'Deltacor Properties',
      replyTo: isValidEmail_(replyTo) ? replyTo : ''
    };
  } catch (e) {
    return null;
  }
}

function isBrevoConfigured_() {
  return Boolean(getBrevoConfig_());
}

function sendViaBrevo_(cfg, opts) {
  var payload = {
    sender: { email: cfg.sender, name: stripHeaderCrlf_(opts.name || cfg.senderName).slice(0, 70) },
    to: [{ email: opts.to }],
    subject: stripHeaderCrlf_(opts.subject).slice(0, 200),
    htmlContent: String(opts.htmlBody || ''),
    textContent: String(opts.body || '')
  };
  var reply = opts.replyTo || cfg.replyTo;
  if (reply) payload.replyTo = { email: reply };
  if (opts.listUnsubscribe) payload.headers = { 'List-Unsubscribe': opts.listUnsubscribe };
  if (opts.tag) payload.tags = [String(opts.tag).slice(0, 40)];
  var res = UrlFetchApp.fetch(BREVO_API_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'api-key': cfg.key, accept: 'application/json' },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  return code >= 200 && code < 300;
}

// opts: { to, subject, body, htmlBody, name, replyTo?, listUnsubscribe?, tag? } → { via: 'brevo' | 'gmail' }
// Lanza una excepción solo si fallan Brevo y Gmail (los llamadores ya traducen el error).
function sendMail_(opts) {
  var brevo = getBrevoConfig_();
  if (brevo) {
    try {
      if (sendViaBrevo_(brevo, opts)) return { via: 'brevo' };
    } catch (brevoErr) {}
  }
  var gmailOpts = { to: opts.to, subject: opts.subject, body: opts.body, htmlBody: opts.htmlBody, name: opts.name || 'Deltacor Properties' };
  var replyTo = opts.replyTo || (brevo ? brevo.replyTo : '');
  if (replyTo) gmailOpts.replyTo = replyTo;
  MailApp.sendEmail(gmailOpts);
  return { via: 'gmail' };
}

// Ejecuta esta función UNA VEZ (botón ▶ Ejecutar) para autorizar Sheets + UrlFetchApp (Firebase y Brevo)
// + MailApp (Emails) + Propiedades del script. Comprueba también la clave de Brevo sin mostrarla.
function autorizarPermisos() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var quota = MailApp.getRemainingDailyQuota();
  var ping = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: 'ping' }), muteHttpExceptions: true }
  );
  var props = PropertiesService.getScriptProperties();
  var brevoKey = String(props.getProperty('BREVO_API_KEY') || '').trim();
  var brevoSender = String(props.getProperty('BREVO_SENDER_EMAIL') || '').trim();
  var brevoStatus = 'sin configurar (los correos salen por Gmail)';
  if (brevoKey) {
    var acc = UrlFetchApp.fetch('https://api.brevo.com/v3/account', {
      method: 'get',
      headers: { 'api-key': brevoKey, accept: 'application/json' },
      muteHttpExceptions: true
    });
    var accCode = acc.getResponseCode();
    // Motivo que devuelve Brevo (su respuesta nunca incluye la clave)
    var brevoReason = '';
    try {
      var accBody = JSON.parse(acc.getContentText() || '{}');
      brevoReason = stripHeaderCrlf_([accBody.code, accBody.message].filter(Boolean).join(': ')).slice(0, 220);
    } catch (parseErr) {}
    var reasonTxt = brevoReason ? ' · motivo de Brevo: «' + brevoReason + '»' : '';
    if (accCode === 200) {
      brevoStatus = isValidEmail_(brevoSender)
        ? 'clave OK · remitente ' + brevoSender + ' (debe estar verificado en Brevo)'
        : 'clave OK · FALTA BREVO_SENDER_EMAIL (hasta entonces se usa Gmail)';
    } else if (accCode === 401) {
      brevoStatus = 'clave rechazada (401): revisa la clave o desactiva «IPs autorizadas» en Brevo → Seguridad' + reasonTxt;
    } else if (accCode === 403) {
      brevoStatus = 'acceso denegado (403): suele ser una cuenta de Brevo sin activar o con el perfil incompleto, o el bloqueo de IPs (Brevo → Seguridad → IPs autorizadas)' + reasonTxt;
    } else {
      brevoStatus = 'respuesta HTTP ' + accCode + ' de Brevo' + reasonTxt;
    }
  }
  Logger.log('PERMISOS OK · Hoja: ' + ss.getName() + ' · Cuota Gmail hoy: ' + quota + ' · Auth HTTP: ' + ping.getResponseCode() + ' · Brevo: ' + brevoStatus);
  return { ok: true, sheet: ss.getName(), quota: quota, authHttp: ping.getResponseCode(), brevo: brevoStatus };
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sha256Hex_(str) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str || ''), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    var b = (raw[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function stripHeaderCrlf_(val) {
  return String(val || '').replace(/[\\r\\n\\u0000]+/g, ' ').trim();
}

function isValidEmail_(raw) {
  var s = stripHeaderCrlf_(raw).toLowerCase();
  return s.length >= 5 && s.length <= 180 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(s);
}

function isProtectedSheetName_(name, archiveName) {
  var low = String(name || '').trim().toLowerCase();
  var archLow = String(archiveName || DEFAULT_ARCHIVE_SHEET).trim().toLowerCase();
  var subLow = String(SUBSCRIBERS_SHEET_NAME || 'Suscriptores').trim().toLowerCase();
  var contactLow = String(CONTACT_SHEET_NAME || 'Consultas').trim().toLowerCase();
  return !low || low === archLow || low === subLow || low === contactLow;
}

function hasAdminCustomClaim_(userObj) {
  if (!userObj || !userObj.customAttributes) return false;
  try {
    var claims = typeof userObj.customAttributes === 'string'
      ? JSON.parse(userObj.customAttributes)
      : userObj.customAttributes;
    return Boolean(claims && (claims.admin === true || String(claims.role || '').trim().toLowerCase() === 'admin'));
  } catch (e) {
    return false;
  }
}

function verifyAdminToken_(idToken) {
  var token = String(idToken || '').trim();
  if (!token || token.length < 40 || token.length > 8192) return { ok: false, reason: 'missing_token' };
  var cache = null;
  var cacheKey = '';
  try {
    cache = CacheService.getScriptCache();
    cacheKey = 'adm_v48_' + sha256Hex_(token).slice(0, 32);
    var cached = cache.get(cacheKey);
    if (cached) {
      var parts = cached.split('|');
      return { ok: true, email: parts[0], uid: parts[1] || '' };
    }
  } catch (e) {}

  try {
    var lookupRes = UrlFetchApp.fetch(
      'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY,
      {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ idToken: token }),
        muteHttpExceptions: true
      }
    );
    var lookupCode = lookupRes.getResponseCode();
    if (lookupCode !== 200) return { ok: false, reason: 'lookup_' + lookupCode };
    var body = JSON.parse(lookupRes.getContentText() || '{}');
    var user = (body.users && body.users[0]) || null;
    if (!user || user.disabled || !user.email) return { ok: false, reason: 'invalid_user' };
    if (user.emailVerified !== true) return { ok: false, reason: 'email_not_verified' };
    var email = String(user.email).trim().toLowerCase();
    var uid = String(user.localId || '').trim();
    var authorized = hasAdminCustomClaim_(user) || BOOTSTRAP_ADMIN_HASHES.indexOf(sha256Hex_(email)) !== -1;

    if (!authorized) {
      var fsRes = UrlFetchApp.fetch(
        'https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID +
        '/databases/(default)/documents/admins/' + encodeURIComponent(email),
        {
          method: 'get',
          headers: { Authorization: 'Bearer ' + token },
          muteHttpExceptions: true
        }
      );
      if (fsRes.getResponseCode() === 200) {
        var doc = JSON.parse(fsRes.getContentText() || '{}');
        var roleVal = doc && doc.fields && doc.fields.role && doc.fields.role.stringValue;
        // Requiere rol explícito 'admin' en Firestore (no autoriza documentos sin campo role)
        authorized = Boolean(roleVal) && String(roleVal).trim().toLowerCase() === 'admin';
      }
    }
    if (!authorized) return { ok: false, reason: 'not_admin' };
    if (cache && cacheKey) {
      try { cache.put(cacheKey, email + '|' + uid, 120); } catch (ce) {}
    }
    return { ok: true, email: email, uid: uid };
  } catch (err) {
    var msg = String(err && err.message || err).toLowerCase();
    if (msg.indexOf('permission') !== -1 || msg.indexOf('permiso') !== -1 || msg.indexOf('authorization') !== -1 || msg.indexOf('external_request') !== -1) {
      return { ok: false, error: 'script_permission_required', reason: 'urlfetch_permission' };
    }
    return { ok: false, reason: 'verify_exception' };
  }
}

// Limitación multicapa para acciones públicas: por identidad/email + ventana global por acción + techo diario.
// Fail-closed ante errores inesperados de CacheService para evitar evasión de cuotas.
function checkPublicRateLimit_(action, identifier) {
  try {
    var cache = CacheService.getScriptCache();
    var now = Date.now();
    var win10m = Math.floor(now / 600000);
    var dayBucket = Math.floor(now / 86400000);
    var actKey = String(action || 'public').replace(/[^a-z0-9_]/gi, '').slice(0, 24);
    var cleanId = String(identifier || '').trim().toLowerCase();

    var globalWinKey = 'pub_w_' + actKey + '_' + win10m;
    var globalWinCount = Number(cache.get(globalWinKey) || '0');
    if (globalWinCount >= 25) return { allowed: false, reason: 'global_window_limit' };

    var globalDayKey = 'pub_d_' + actKey + '_' + dayBucket;
    var globalDayCount = Number(cache.get(globalDayKey) || '0');
    if (globalDayCount >= 300) return { allowed: false, reason: 'daily_limit' };

    var idKey = '';
    var idCount = 0;
    if (cleanId) {
      idKey = 'pub_id_' + actKey + '_' + win10m + '_' + sha256Hex_(cleanId).slice(0, 20);
      idCount = Number(cache.get(idKey) || '0');
      if (idCount >= 3) return { allowed: false, reason: 'identity_window_limit' };
    }

    cache.put(globalWinKey, String(globalWinCount + 1), 660);
    cache.put(globalDayKey, String(globalDayCount + 1), 21600);
    if (idKey) cache.put(idKey, String(idCount + 1), 660);
    return { allowed: true };
  } catch (e) {
    return { allowed: false, reason: 'rate_limit_unavailable' };
  }
}

// Techo horario por administrador para prevenir envíos masivos accidentales o abuso de sesión comprometida
function checkAdminMailRateLimit_(adminEmail) {
  try {
    var cache = CacheService.getScriptCache();
    var hourBucket = Math.floor(Date.now() / 3600000);
    var key = 'adm_mail_' + hourBucket + '_' + sha256Hex_(String(adminEmail || 'admin').toLowerCase()).slice(0, 20);
    var cur = Number(cache.get(key) || '0');
    if (cur >= ADMIN_MAIL_HOURLY_CAP) return false;
    cache.put(key, String(cur + 1), 3900);
    return true;
  } catch (e) {
    return false;
  }
}

function sanitizeSheetName_(name) {
  return String(name || 'Residencial Cadmia')
    .replace(/[:\\\\/?*\\[\\]]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 95) || 'Residencial Cadmia';
}

function findSheetByNameInsensitive_(ss, name) {
  if (!name) return null;
  var exact = ss.getSheetByName(name);
  if (exact) return exact;
  var target = String(name).trim().toLowerCase();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName() || '').trim().toLowerCase() === target) {
      return sheets[i];
    }
  }
  return null;
}

function getPromoSheets_(ss, archiveName) {
  // Una única fuente de verdad: Archivo, Suscriptores y Consultas nunca son hojas de promoción
  var out = [];
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (!isProtectedSheetName_(sheets[i].getName(), archiveName || DEFAULT_ARCHIVE_SHEET)) {
      out.push(sheets[i]);
    }
  }
  return out;
}

function getStatusColIndex_(headers) {
  if (!headers || !headers.length) return 6;
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim().toLowerCase() === 'estado') return i + 1;
  }
  return 6;
}

function getStatusStyle_(value) {
  var st = String(value || '').trim().toLowerCase();
  if (st === 'en revisión' || st === 'en revision' || st === 'en estudio') {
    return { bg: '#fef08a', fg: '#854d0e' };
  }
  if (st === 'aprobado' || st === 'aprobada' || st === 'pre-aprobada') {
    return { bg: '#dcfce7', fg: '#166534' };
  }
  if (st === 'vendido' || st === 'vendida') {
    return { bg: '#bfdbfe', fg: '#1e40af' };
  }
  if (st === 'programar visita') {
    return { bg: '#e0e7ff', fg: '#3730a3' };
  }
  if (st === 'visita programada') {
    return { bg: '#ccfbf1', fg: '#115e59' };
  }
  if (st === 'rechazada' || st === 'rechazado' || st === 'no aprobada') {
    return { bg: '#fecaca', fg: '#991b1b' };
  }
  return { bg: null, fg: null };
}

function styleStatusCell_(sheet, rowNum, statusCol, value) {
  if (!sheet || rowNum < 2 || statusCol < 1) return;
  var style = getStatusStyle_(value);
  var cell = sheet.getRange(rowNum, statusCol);
  cell.setBackground(style.bg);
  cell.setFontColor(style.fg);
  cell.setFontWeight(style.bg ? 'bold' : 'normal');
  cell.setHorizontalAlignment('center');
}

function styleStatusColumn_(sheet, startRow, rowsData, statusCol) {
  if (!sheet || !rowsData || !rowsData.length || statusCol < 1) return;
  var bgs = [];
  var fgs = [];
  var wts = [];
  var als = [];
  var idx = statusCol - 1;
  for (var i = 0; i < rowsData.length; i++) {
    var style = getStatusStyle_(rowsData[i][idx]);
    bgs.push([style.bg]);
    fgs.push([style.fg]);
    wts.push([style.bg ? 'bold' : 'normal']);
    als.push(['center']);
  }
  var range = sheet.getRange(startRow, statusCol, rowsData.length, 1);
  range.setBackgrounds(bgs);
  range.setFontColors(fgs);
  range.setFontWeights(wts);
  range.setHorizontalAlignments(als);
}

function applyStatusConditionalRules_(sheet, statusCol) {
  if (!sheet || statusCol < 1) return;
  try {
    var existing = sheet.getConditionalFormatRules() || [];
    var kept = [];
    for (var i = 0; i < existing.length; i++) {
      var ranges = existing[i].getRanges();
      var isManagedRule = false;
      for (var r = 0; r < ranges.length; r++) {
        var col = ranges[r].getColumn();
        if (ranges[r].getNumColumns() === 1 && (col === statusCol || col === 17)) {
          isManagedRule = true;
          break;
        }
      }
      if (!isManagedRule) kept.push(existing[i]);
    }
    var maxR = Math.max(sheet.getMaxRows(), 200);
    var statusRange = sheet.getRange(2, statusCol, maxR - 1, 1);
    var defs = [
      { text: 'En revisión', bg: '#fef08a', fg: '#854d0e' },
      { text: 'Aprobado', bg: '#dcfce7', fg: '#166534' },
      { text: 'Vendido', bg: '#bfdbfe', fg: '#1e40af' },
      { text: 'Programar visita', bg: '#e0e7ff', fg: '#3730a3' },
      { text: 'Visita programada', bg: '#ccfbf1', fg: '#115e59' },
      { text: 'Rechazada', bg: '#fecaca', fg: '#991b1b' },
      { text: 'Rechazado', bg: '#fecaca', fg: '#991b1b' }
    ];
    for (var d = 0; d < defs.length; d++) {
      kept.push(
        SpreadsheetApp.newConditionalFormatRule()
          .whenTextEqualTo(defs[d].text)
          .setBackground(defs[d].bg)
          .setFontColor(defs[d].fg)
          .setBold(true)
          .setRanges([statusRange])
          .build()
      );
    }
    sheet.setConditionalFormatRules(kept);
  } catch (e) {}
}

function ensureStatusColumnPosition_(sheet, statusCol) {
  var lastRow = sheet.getLastRow();
  var lc = Math.max(sheet.getLastColumn(), 1);
  var current = sheet.getRange(1, 1, 1, lc).getDisplayValues()[0].map(function(v) {
    return String(v || '').trim();
  });
  var estadoIdx = -1;
  var telIdx = -1;
  for (var i = 0; i < current.length; i++) {
    var low = current[i].toLowerCase();
    if (low === 'estado' && estadoIdx === -1) estadoIdx = i + 1;
    if ((low === 'teléfono' || low === 'telefono') && telIdx === -1) telIdx = i + 1;
  }
  var targetCol = telIdx > 0 ? telIdx : statusCol;
  if (estadoIdx === -1) {
    if (targetCol <= sheet.getLastColumn()) {
      sheet.insertColumnBefore(targetCol);
    }
    sheet.getRange(1, targetCol).setValue('Estado').setFontWeight('bold');
    return targetCol;
  }
  if (estadoIdx !== statusCol) {
    var colVals = sheet.getRange(1, estadoIdx, lastRow, 1).getValues();
    colVals[0][0] = 'Estado';
    if (estadoIdx > statusCol) {
      sheet.deleteColumn(estadoIdx);
      sheet.insertColumnBefore(statusCol);
    } else {
      sheet.insertColumnBefore(statusCol + 1);
      sheet.deleteColumn(estadoIdx);
    }
    sheet.getRange(1, statusCol, lastRow, 1).setValues(colVals);
    sheet.getRange(1, statusCol).setFontWeight('bold');
    if (lastRow > 1) {
      for (var r = 2; r <= lastRow; r++) {
        styleStatusCell_(sheet, r, statusCol, colVals[r - 1][0]);
      }
      if (estadoIdx <= sheet.getLastColumn() && estadoIdx !== statusCol) {
        sheet.getRange(2, estadoIdx, lastRow - 1, 1)
          .setBackground(null).setFontColor(null).setFontWeight('normal').setHorizontalAlignment('left');
      }
    }
    return statusCol;
  }
  return estadoIdx;
}

function ensureHeaders_(sheet, headers) {
  if (!sheet || !headers || !headers.length) return;
  var statusCol = getStatusColIndex_(headers);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    applyStatusConditionalRules_(sheet, statusCol);
    return;
  }
  ensureStatusColumnPosition_(sheet, statusCol);
  applyStatusConditionalRules_(sheet, statusCol);
}

function ensureArchiveHeaders_(sheet, archiveHeaders) {
  if (!sheet || !archiveHeaders || !archiveHeaders.length) return;
  var statusCol = getStatusColIndex_(archiveHeaders);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    sheet.getRange(1, 1, 1, archiveHeaders.length).setValues([archiveHeaders]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    applyStatusConditionalRules_(sheet, statusCol);
    return;
  }
  ensureStatusColumnPosition_(sheet, statusCol);
  var lc = Math.max(sheet.getLastColumn(), 1);
  var current = sheet.getRange(1, 1, 1, lc).getDisplayValues()[0].map(function(v) {
    return String(v || '').trim();
  });
  var hasPromo = current.some(function(h) {
    var low = h.toLowerCase();
    return low === 'promoción' || low === 'promocion';
  });
  if (!hasPromo) {
    var motivoIdx = -1;
    for (var j = 0; j < current.length; j++) {
      if (current[j].toLowerCase().indexOf('motivo') === 0) {
        motivoIdx = j + 1;
        break;
      }
    }
    if (motivoIdx > 1) {
      sheet.insertColumnBefore(motivoIdx);
      sheet.getRange(1, motivoIdx).setValue('Promoción').setFontWeight('bold');
    } else {
      sheet.getRange(1, archiveHeaders.indexOf('Promoción') + 1).setValue('Promoción').setFontWeight('bold');
    }
  }
  applyStatusConditionalRules_(sheet, statusCol);
}

function applyDefaultHeaderStyle_(sheet, headersLen) {
  if (!sheet || headersLen < 1) return;
  try {
    var hdr = sheet.getRange(1, 1, 1, headersLen);
    hdr.setFontWeight('bold');
    hdr.setHorizontalAlignment('center');
    hdr.setVerticalAlignment('middle');
    hdr.setBackground('#f0fdf4');
    hdr.setFontColor('#1e293b');
  } catch (e) {}
}

function clonePromoSheetStyle_(ss, targetSheet, headersLen, archiveName) {
  if (!ss || !targetSheet || headersLen < 1) return;
  var template = null;
  var promoSheets = getPromoSheets_(ss, archiveName || DEFAULT_ARCHIVE_SHEET);
  for (var i = 0; i < promoSheets.length; i++) {
    if (promoSheets[i].getSheetId() !== targetSheet.getSheetId() && promoSheets[i].getLastRow() >= 1) {
      template = promoSheets[i];
      break;
    }
  }
  if (template) {
    try {
      var copyCols = Math.min(headersLen, Math.max(template.getLastColumn(), 1));
      template.getRange(1, 1, 1, copyCols).copyTo(
        targetSheet.getRange(1, 1, 1, copyCols),
        SpreadsheetApp.CopyPasteType.PASTE_FORMAT,
        false
      );
      var rowH = template.getRowHeight(1);
      if (rowH && rowH > 0) targetSheet.setRowHeight(1, rowH);
      for (var c = 1; c <= copyCols; c++) {
        var w = template.getColumnWidth(c);
        if (w && w > 0) targetSheet.setColumnWidth(c, w);
      }
      return;
    } catch (e) {}
  }
  applyDefaultHeaderStyle_(targetSheet, headersLen);
}

function ensureHeaderFilter_(sheet, headersLen) {
  if (!sheet || headersLen < 1) return;
  try {
    var targetRows = Math.max(sheet.getLastRow(), 1);
    var existing = sheet.getFilter();
    if (existing) {
      var rng = existing.getRange();
      if (rng.getLastRow() >= targetRows && rng.getNumColumns() >= headersLen) return;
      var hasCriteria = false;
      var startC = rng.getColumn();
      var endC = rng.getLastColumn();
      for (var c = startC; c <= endC; c++) {
        if (existing.getColumnFilterCriteria(c)) {
          hasCriteria = true;
          break;
        }
      }
      if (hasCriteria) return;
      existing.remove();
    }
    sheet.getRange(1, 1, targetRows, headersLen).createFilter();
  } catch (e) {}
}

function getOrCreateSheet_(ss, name, headers, isArchive, archiveName) {
  var cleanName = sanitizeSheetName_(name);
  var s = findSheetByNameInsensitive_(ss, cleanName);
  var created = false;
  if (!s) {
    if (!isArchive) {
      var arch = findSheetByNameInsensitive_(ss, archiveName || DEFAULT_ARCHIVE_SHEET);
      if (arch) {
        s = ss.insertSheet(cleanName, Math.max(arch.getIndex() - 1, 0));
      } else {
        s = ss.insertSheet(cleanName);
      }
    } else {
      s = ss.insertSheet(cleanName);
    }
    created = true;
  }
  if (headers && headers.length) {
    if (isArchive) {
      ensureArchiveHeaders_(s, headers);
    } else {
      ensureHeaders_(s, headers);
      if (created) {
        clonePromoSheetStyle_(ss, s, headers.length, archiveName || DEFAULT_ARCHIVE_SHEET);
      }
      ensureHeaderFilter_(s, headers.length);
    }
  }
  return s;
}

// Mitigación reforzada contra Formula Injection (=, +, -, @, |, TAB, CR, LF y espacios Unicode iniciales)
function sanitizeCellValue_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val;
  var s = String(val).replace(/\\u0000/g, '').slice(0, 2000);
  if (/^[\\s\\u00A0\\u200B-\\u200D\\uFEFF]*[=+\\-@|\\t\\r\\n]/.test(s)) return "'" + s;
  return s;
}

function normalizeRow_(row, len) {
  var out = [];
  var src = row || [];
  for (var i = 0; i < len; i++) {
    out.push(i < src.length && src[i] !== null && src[i] !== undefined ? sanitizeCellValue_(src[i]) : '');
  }
  return out;
}

function findRowsById_(sheet, id) {
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var target = String(id || '').trim().toLowerCase();
  if (lastRow <= 1 || !target) return [];
  var vals = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
  var rows = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim().toLowerCase() === target) {
      rows.push(i + 2);
    }
  }
  return rows;
}

function deleteRowsById_(sheet, id) {
  if (!sheet || !id) return 0;
  var rows = findRowsById_(sheet, id);
  if (!rows.length) return 0;
  var frozen = sheet.getFrozenRows();
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    try {
      if (sheet.getMaxRows() - frozen <= 1) {
        sheet.insertRowAfter(sheet.getMaxRows());
      }
      sheet.deleteRow(r);
    } catch (delErr) {
      var cols = Math.max(sheet.getLastColumn(), 1);
      sheet.getRange(r, 1, 1, cols).clearContent().setBackground(null).setFontColor(null);
    }
  }
  return rows.length;
}

function deleteIdFromAllPromoSheets_(ss, archiveName, id) {
  var promoSheets = getPromoSheets_(ss, archiveName);
  var total = 0;
  var removedFrom = [];
  for (var i = 0; i < promoSheets.length; i++) {
    var count = deleteRowsById_(promoSheets[i], id);
    if (count > 0) {
      total += count;
      removedFrom.push(promoSheets[i].getName());
    }
  }
  return { total: total, sheets: removedFrom };
}

function upsertRow_(sheet, id, row, changedCols, headersLen, statusCol) {
  var rows = findRowsById_(sheet, id);
  if (rows.length > 0) {
    var targetRow = rows[0];
    if (changedCols && typeof changedCols === 'object') {
      var cols = Object.keys(changedCols);
      for (var c = 0; c < cols.length; c++) {
        var colNum = Number(cols[c]);
        if (colNum >= 1 && colNum <= headersLen) {
          var safeVal = sanitizeCellValue_(changedCols[cols[c]]);
          sheet.getRange(targetRow, colNum).setValue(safeVal);
          if (colNum === statusCol) {
            styleStatusCell_(sheet, targetRow, statusCol, safeVal);
          }
        }
      }
      if (statusCol && row && row.length >= statusCol && changedCols[String(statusCol)] === undefined) {
        var safeStVal = sanitizeCellValue_(row[statusCol - 1]);
        sheet.getRange(targetRow, statusCol).setValue(safeStVal);
        styleStatusCell_(sheet, targetRow, statusCol, safeStVal);
      }
    } else if (row && row.length) {
      var cleanRow = normalizeRow_(row, headersLen);
      sheet.getRange(targetRow, 1, 1, headersLen).setValues([cleanRow]);
      if (statusCol) styleStatusCell_(sheet, targetRow, statusCol, cleanRow[statusCol - 1]);
    }
    return { updated: 1, inserted: 0, rowNum: targetRow };
  }
  if (row && row.length) {
    var insertRow = normalizeRow_(row, headersLen);
    var newRowNum = sheet.getLastRow() + 1;
    sheet.getRange(newRowNum, 1, 1, headersLen).setValues([insertRow]);
    if (statusCol) styleStatusCell_(sheet, newRowNum, statusCol, insertRow[statusCol - 1]);
    return { updated: 0, inserted: 1, rowNum: newRowNum };
  }
  return { updated: 0, inserted: 0, rowNum: 0 };
}

function resolveTargetSheetNames_(ss, data, archiveName) {
  var out = [];
  var rawList = (data.sheetNames && data.sheetNames.length)
    ? data.sheetNames.slice(0, 10)
    : (data.sheetName ? [data.sheetName] : []);
  for (var i = 0; i < rawList.length; i++) {
    var clean = sanitizeSheetName_(rawList[i]);
    if (clean && !isProtectedSheetName_(clean, archiveName)) {
      if (out.indexOf(clean) === -1) out.push(clean);
    }
  }
  if (!out.length) {
    var promoSheets = getPromoSheets_(ss, archiveName);
    out.push(promoSheets.length ? promoSheets[0].getName() : 'Residencial Cadmia');
  }
  return out;
}

function escHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHttpsUrl_(u) {
  var s = String(u || '').trim();
  return /^https:\\/\\/[^\\s"'<>]+$/i.test(s) && s.length <= 500;
}

function getRemainingMailQuota_() {
  try {
    if (typeof MailApp === 'undefined' || !MailApp.getRemainingDailyQuota) return -1;
    return Number(MailApp.getRemainingDailyQuota());
  } catch (e) {
    return -1;
  }
}

function sendStatusEmail_(data, adminEmail) {
  if (!checkAdminMailRateLimit_(adminEmail)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'send_status_email', error: 'mail_rate_limited' };
  }
  var to = stripHeaderCrlf_(data.to).toLowerCase();
  if (!isValidEmail_(to)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'send_status_email', error: 'invalid_email' };
  }
  var rawSt = stripHeaderCrlf_(data.status || 'En revisión');
  var knownStates = { 'Aprobado': 1, 'Vendido': 1, 'Rechazada': 1, 'En revisión': 1, 'Programar visita': 1, 'Visita programada': 1, 'Visita realizada': 1 };
  var st = knownStates.hasOwnProperty(rawSt) ? rawSt : 'En revisión';
  var stLabels = { 'Aprobado': 'Preaprobado', 'Vendido': 'Alquilada' };
  var stLabel = stLabels[st] || st;
  var visitDays = Array.isArray(data.visitDays)
    ? data.visitDays.slice(0, 8).map(function(d) { return stripHeaderCrlf_(d).slice(0, 180); }).filter(Boolean)
    : [];
  var visitSlot = stripHeaderCrlf_(data.visitSlot || '').slice(0, 120);
  var visitAddress = stripHeaderCrlf_(data.visitAddress || '').slice(0, 140);
  var name = stripHeaderCrlf_(data.candidateName || 'Solicitante').slice(0, 120) || 'Solicitante';
  var solId = stripHeaderCrlf_(data.solId || '').slice(0, 40);
  var unitRef = stripHeaderCrlf_(data.unitRef || '').slice(0, 120);
  var unitInfo = stripHeaderCrlf_(data.unitInfo || '').slice(0, 140);
  var promoName = stripHeaderCrlf_(data.promoName || 'Deltacor Properties').slice(0, 120) || 'Deltacor Properties';
  var rentgerUrl = isSafeHttpsUrl_(data.rentgerUrl) ? String(data.rentgerUrl).trim() : '';
  var portalUrl = isSafeHttpsUrl_(data.portalUrl) ? String(data.portalUrl).trim() : '';
  var replyTo = stripHeaderCrlf_(data.replyTo || '').toLowerCase();
  if (!isValidEmail_(replyTo)) replyTo = '';

  var badgeBg = '#fef3c7', badgeTx = '#92400e', accent = '#f59e0b';
  var subject = 'Deltacor Properties · Tu solicitud ' + (solId ? solId + ' ' : '') + 'está En revisión';
  var headline = 'Tu solicitud está en revisión';
  var intro = 'Nuestro equipo de gestión patrimonial está estudiando tu candidatura' + (unitRef ? ' para ' + unitRef : '') + '. Te avisaremos por correo en cuanto haya novedades.';
  var ctaLabel = '';
  var ctaUrl = '';

  if (st === 'Aprobado') {
    badgeBg = '#dcfce7'; badgeTx = '#166534'; accent = '#4f7d17';
    subject = '¡Enhorabuena! Solicitud pre-aprobada · ' + (unitRef || promoName) + ' (Deltacor Properties)';
    headline = '¡Tu candidatura ha sido pre-aprobada!';
    intro = rentgerUrl
      ? 'Tu perfil cumple los requisitos para ' + (unitRef || 'la vivienda solicitada') + '. El siguiente paso es subir tu documentación de forma segura en Rentger usando el botón de abajo.'
      : 'Tu perfil ha sido pre-aprobado para ' + (unitRef || 'la vivienda solicitada') + '. En breve nuestro equipo se pondrá en contacto contigo con los pasos para formalizar la documentación.';
    if (rentgerUrl) {
      ctaLabel = 'Subir documentación en Rentger →';
      ctaUrl = rentgerUrl;
    }
  } else if (st === 'Vendido') {
    badgeBg = '#dcfce7'; badgeTx = '#166534'; accent = '#4f7d17';
    subject = 'Operación cerrada · ' + (unitRef || promoName) + ' (Deltacor Properties)';
    headline = 'Operación formalizada';
    intro = 'Te confirmamos que tu solicitud' + (unitRef ? ' para ' + unitRef : '') + ' figura ya como cerrada en nuestro sistema. ¡Gracias por confiar en Deltacor Properties!';
  } else if (st === 'Programar visita') {
    badgeBg = '#e0e7ff'; badgeTx = '#3730a3'; accent = '#4f7d17';
    subject = '¡Programa tu visita! · ' + (unitRef || promoName) + ' (Deltacor Properties)';
    headline = '¡Ya puedes programar tu visita!';
    intro = 'Tu candidatura' + (unitRef ? ' para ' + unitRef : '') + ' avanza a la fase de visita. Entra en tu Área de clientes con este mismo correo y elige el día y la hora que mejor te vengan.';
    ctaLabel = 'Elegir día y hora →';
    ctaUrl = portalUrl;
  } else if (st === 'Visita programada') {
    badgeBg = '#ccfbf1'; badgeTx = '#115e59'; accent = '#4f7d17';
    subject = 'Visita confirmada' + (visitSlot ? ' · ' + visitSlot : '') + ' (Deltacor Properties)';
    headline = 'Tu visita está confirmada';
    intro = 'Te esperamos ' + (visitSlot ? 'el ' + visitSlot : 'en la fecha acordada') + (visitAddress ? ' en ' + visitAddress : '') + '. Si necesitas cambiarla, puedes hacerlo desde tu Área de clientes hasta 24 horas antes.';
    ctaLabel = 'Ver o cambiar mi visita →';
    ctaUrl = portalUrl;
  } else if (st === 'Visita realizada') {
    badgeBg = '#dcfce7'; badgeTx = '#166534'; accent = '#4f7d17';
    subject = 'Gracias por tu visita · ' + (unitRef || promoName) + ' (Deltacor Properties)';
    headline = 'Gracias por visitarnos';
    intro = 'Ha sido un placer enseñarte ' + (unitRef || 'la vivienda') + '. Nuestro equipo te comunicará los siguientes pasos por correo; puedes seguir el estado de tu solicitud en tu Área de clientes.';
  } else if (st === 'Rechazada') {
    badgeBg = '#fee2e2'; badgeTx = '#991b1b'; accent = '#64748b';
    subject = 'Actualización de tu solicitud · ' + (solId || promoName) + ' (Deltacor Properties)';
    headline = 'Actualización sobre tu candidatura';
    intro = 'Gracias por tu interés en ' + promoName + '. En esta ocasión la candidatura' + (unitRef ? ' (' + unitRef + ')' : '') + ' no ha podido ser seleccionada para esta unidad. Puedes consultar otras viviendas disponibles en nuestra web cuando desees.';
  }

  var safeName = escHtml_(name);
  var safeSolId = escHtml_(solId);
  var safePromo = escHtml_(promoName);
  var safeUnit = escHtml_(unitRef);
  var safeInfo = escHtml_(unitInfo);
  var safeSt = escHtml_(stLabel);
  var visitDaysHtml = '';
  if (st === 'Programar visita' && visitDays.length) {
    visitDaysHtml = '<div style="margin:0 0 18px;padding:12px 14px;background:#f1f5f9;border-radius:6px">'
      + '<div style="font-size:13px;font-weight:700;color:#1e293b;margin-bottom:6px">Próximos días con horarios libres</div>'
      + '<ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.7;color:#334155">'
      + visitDays.map(function(d) { return '<li>' + escHtml_(d) + '</li>'; }).join('')
      + '</ul></div>';
  }
  var safeHeadline = escHtml_(headline);
  var safeIntro = escHtml_(intro);

  var rowsHtml = '';
  if (safeSolId) rowsHtml += '<tr><td style="padding:8px 0;color:#5c6876;font-size:13px;border-bottom:1px solid #e6ebf0">Referencia solicitud</td><td style="padding:8px 0;color:#1e293b;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #e6ebf0">' + safeSolId + '</td></tr>';
  rowsHtml += '<tr><td style="padding:8px 0;color:#5c6876;font-size:13px;border-bottom:1px solid #e6ebf0">Promoción</td><td style="padding:8px 0;color:#1e293b;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #e6ebf0">' + safePromo + '</td></tr>';
  if (safeUnit) rowsHtml += '<tr><td style="padding:8px 0;color:#5c6876;font-size:13px;border-bottom:1px solid #e6ebf0">Vivienda</td><td style="padding:8px 0;color:#1e293b;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #e6ebf0">' + safeUnit + (safeInfo ? ' · ' + safeInfo : '') + '</td></tr>';
  rowsHtml += '<tr><td style="padding:8px 0;color:#5c6876;font-size:13px">Estado actual</td><td style="padding:8px 0;text-align:right"><span style="display:inline-block;padding:4px 10px;border-radius:4px;font-size:12px;font-weight:700;background:' + badgeBg + ';color:' + badgeTx + '">' + safeSt + '</span></td></tr>';

  var btnsHtml = '';
  if (ctaUrl && ctaLabel) {
    btnsHtml += '<a href="' + escHtml_(ctaUrl) + '" style="display:inline-block;background:#4f7d17;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:6px;margin:0 8px 10px 0">' + escHtml_(ctaLabel) + '</a>';
  }
  if (portalUrl && portalUrl !== ctaUrl) {
    btnsHtml += '<a href="' + escHtml_(portalUrl) + '" style="display:inline-block;background:#2b3844;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:6px;margin:0 0 10px 0">Ver estado en Área de clientes</a>';
  }

  var htmlBody = ''
    + '<div style="margin:0;padding:24px 12px;background:#f4f6f9;font-family:Helvetica,Arial,sans-serif;color:#1e293b">'
    + '<div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0">'
    + '<div style="background:#2b3844;padding:20px 24px;border-bottom:4px solid ' + accent + '">'
    + '<div style="color:#ffffff;font-size:18px;font-weight:800;letter-spacing:.02em">DELTACOR <span style="color:#8cd136">PROPERTIES</span></div>'
    + '<div style="color:#cbd5e1;font-size:12px;margin-top:3px">Gestión directa de alquiler · Sin intermediarios</div>'
    + '</div>'
    + '<div style="padding:24px">'
    + '<p style="margin:0 0 12px;font-size:15px">Hola <b>' + safeName + '</b>,</p>'
    + '<h2 style="margin:0 0 10px;font-size:19px;color:#2b3844">' + safeHeadline + '</h2>'
    + '<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569">' + safeIntro + '</p>'
    + visitDaysHtml
    + '<table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;margin-bottom:20px"><tbody><tr><td style="padding:12px 16px"><table style="width:100%;border-collapse:collapse">' + rowsHtml + '</table></td></tr></tbody></table>'
    + (btnsHtml ? '<div style="margin:18px 0 8px">' + btnsHtml + '</div>' : '')
    + '<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#64748b">Puedes consultar en cualquier momento el seguimiento actualizado desde tu <b>Área de clientes</b>.' + (replyTo ? ' Si tienes alguna duda, responde directamente a este correo (' + escHtml_(replyTo) + ').' : '') + '</p>'
    + '</div>'
    + '<div style="background:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b">Deltacor Properties S.L. · Mensaje automático de seguimiento de candidatura.</div>'
    + '</div></div>';

  var textBody = 'Hola ' + name + ',\\n\\n'
    + headline + '\\n'
    + intro + '\\n\\n'
    + (solId ? 'Referencia: ' + solId + '\\n' : '')
    + 'Promoción: ' + promoName + '\\n'
    + (unitRef ? 'Vivienda: ' + unitRef + (unitInfo ? ' (' + unitInfo + ')' : '') + '\\n' : '')
    + 'Estado actual: ' + stLabel + '\\n\\n'
    + (visitDays.length ? 'Días con horarios libres:\\n- ' + visitDays.join('\\n- ') + '\\n\\n' : '')
    + (ctaUrl ? ctaLabel + ': ' + ctaUrl + '\\n' : '')
    + (portalUrl ? 'Ver estado en directo: ' + portalUrl + '\\n' : '')
    + '\\nDeltacor Properties S.L.';

  try {
    var quotaBefore = getRemainingMailQuota_();
    if (quotaBefore === 0 && !isBrevoConfigured_()) {
      return { ok: false, version: SCRIPT_VERSION, action: 'send_status_email', error: 'mail_quota_exceeded', remainingQuota: 0 };
    }
    var mailOpts = {
      to: to,
      subject: stripHeaderCrlf_(subject).slice(0, 180),
      body: textBody,
      htmlBody: htmlBody,
      name: 'Deltacor Properties',
      tag: 'estado-candidatura'
    };
    if (replyTo) mailOpts.replyTo = replyTo;
    var sentStatus = sendMail_(mailOpts);
    var quotaAfter = getRemainingMailQuota_();
    return { ok: true, version: SCRIPT_VERSION, action: 'send_status_email', sent: true, via: sentStatus.via, to: to, status: st, remainingQuota: quotaAfter };
  } catch (err) {
    var msg = String(err && err.message || err);
    var lower = msg.toLowerCase();
    var errCode = (lower.indexOf('permission') !== -1 || lower.indexOf('authorization') !== -1 || lower.indexOf('permiso') !== -1)
      ? 'mail_permission_required'
      : (lower.indexOf('limit') !== -1 || lower.indexOf('quota') !== -1 ? 'mail_quota_exceeded' : msg);
    return { ok: false, version: SCRIPT_VERSION, action: 'send_status_email', error: errCode };
  }
}

function subscribeAlert_(ss, data, isAdmin) {
  var email = stripHeaderCrlf_(data.email).toLowerCase();
  if (!isValidEmail_(email)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'subscribe_alert', error: 'invalid_email' };
  }
  if (!isAdmin) {
    var rl = checkPublicRateLimit_('subscribe_alert', email);
    if (!rl.allowed) {
      return { ok: false, version: SCRIPT_VERSION, action: 'subscribe_alert', error: 'rate_limited', reason: rl.reason };
    }
  }
  var nombre = stripHeaderCrlf_(data.nombre).slice(0, 140);
  if (nombre.length < 2) {
    return { ok: false, version: SCRIPT_VERSION, action: 'subscribe_alert', error: 'invalid_name' };
  }
  var id = String(data.id || '').trim();
  if (!/^SUB-[A-Z0-9]{4,20}$/.test(id)) {
    id = 'SUB-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
  }
  var fecha = stripHeaderCrlf_(data.fecha).slice(0, 40) || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Europe/Madrid', 'dd/MM/yyyy HH:mm');
  var telefono = stripHeaderCrlf_(data.telefono).slice(0, 24);
  if (telefono && !/^\\+?\\d{9,15}$/.test(telefono.replace(/[\\s().-]/g, ''))) {
    return { ok: false, version: SCRIPT_VERSION, action: 'subscribe_alert', error: 'invalid_phone' };
  }
  var habitaciones = stripHeaderCrlf_(data.habitaciones || 'Cualquiera').slice(0, 40);
  var presupuesto = stripHeaderCrlf_(data.presupuesto || 'Sin límite').slice(0, 40);
  var origen = stripHeaderCrlf_(data.origen || 'Web').slice(0, 60);
  var estado = 'Activo';

  var subHeaders = ['ID', 'Fecha', 'Nombre', 'Email', 'Teléfono', 'Habitaciones', 'Presupuesto', 'Origen', 'Estado'];
  var sh = findSheetByNameInsensitive_(ss, SUBSCRIBERS_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SUBSCRIBERS_SHEET_NAME);
    ensureHeaders_(sh, subHeaders);
    sh.getRange(1, 1, 1, subHeaders.length).setBackground('#3c4d5b').setFontColor('#ffffff').setFontWeight('bold');
  } else {
    ensureHeaders_(sh, subHeaders);
  }
  var lastRow = sh.getLastRow();
  var foundRow = 0;
  if (lastRow > 1) {
    var existingEmails = sh.getRange(2, 4, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < existingEmails.length; i++) {
      if (String(existingEmails[i][0] || '').trim().toLowerCase() === email) {
        foundRow = i + 2;
        break;
      }
    }
  }
  // Seguridad: las peticiones públicas NUNCA sobrescriben los datos de un suscriptor ya registrado
  if (foundRow && !isAdmin) {
    return {
      ok: true,
      version: SCRIPT_VERSION,
      action: 'subscribe_alert',
      sheet: sh.getName(),
      alreadySubscribed: true,
      updated: 0,
      inserted: 0
    };
  }
  var rowVals = [
    sanitizeCellValue_(id),
    sanitizeCellValue_(fecha),
    sanitizeCellValue_(nombre),
    sanitizeCellValue_(email),
    sanitizeCellValue_(telefono),
    sanitizeCellValue_(habitaciones),
    sanitizeCellValue_(presupuesto),
    sanitizeCellValue_(origen),
    estado
  ];
  if (foundRow) {
    sh.getRange(foundRow, 1, 1, subHeaders.length).setValues([rowVals]);
  } else {
    sh.getRange(lastRow + 1, 1, 1, subHeaders.length).setValues([rowVals]);
  }
  ensureHeaderFilter_(sh, subHeaders.length);
  SpreadsheetApp.flush();
  return { ok: true, version: SCRIPT_VERSION, action: 'subscribe_alert', sheet: sh.getName(), updated: foundRow ? 1 : 0, inserted: foundRow ? 0 : 1 };
}

function sendAlertEmail_(data, adminEmail) {
  if (!checkAdminMailRateLimit_(adminEmail)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'send_alert_email', error: 'mail_rate_limited' };
  }
  var to = stripHeaderCrlf_(data.to).toLowerCase();
  if (!isValidEmail_(to)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'send_alert_email', error: 'invalid_email' };
  }
  var nombre = stripHeaderCrlf_(data.nombre).slice(0, 120) || 'Hola';
  var subject = stripHeaderCrlf_(data.subject || 'Nuevas viviendas disponibles · Deltacor Properties').slice(0, 160);
  var message = String(data.message || '').replace(/\\u0000/g, '').trim().slice(0, 2000);
  if (!message) {
    return { ok: false, version: SCRIPT_VERSION, action: 'send_alert_email', error: 'empty_message' };
  }
  var ctaLabel = stripHeaderCrlf_(data.ctaLabel || 'Ver viviendas disponibles').slice(0, 60);
  var rawCtaUrl = String(data.ctaUrl || data.portalUrl || '').trim();
  var ctaUrl = isSafeHttpsUrl_(rawCtaUrl) ? rawCtaUrl : '';
  var replyTo = stripHeaderCrlf_(data.replyTo || '').toLowerCase();
  if (replyTo && !isValidEmail_(replyTo)) replyTo = '';

  var safeMsgHtml = escHtml_(message).replace(/\\r?\\n/g, '<br>');
  var htmlBody =
    '<!DOCTYPE html><html lang="es"><body style="margin:0;padding:0;background:#f4f5f3;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif;color:#2b3844;">' +
    '<div style="max-width:600px;margin:24px auto;background:#ffffff;border:1px solid #dce4d8;border-radius:10px;overflow:hidden;">' +
      '<div style="background:#3c4d5b;padding:22px 26px;color:#ffffff;border-bottom:4px solid #84bd38;">' +
        '<div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;opacity:0.85;font-weight:700;">DELTACOR PROPERTIES · AVISO PRIORITARIO</div>' +
        '<div style="font-size:20px;font-weight:700;margin-top:6px;">' + escHtml_(subject) + '</div>' +
      '</div>' +
      '<div style="padding:26px;">' +
        '<p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hola <b>' + escHtml_(nombre) + '</b>,</p>' +
        '<div style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#3c4d5b;">' + safeMsgHtml + '</div>' +
        (ctaUrl
          ? '<div style="margin:22px 0;text-align:center;"><a href="' + escHtml_(ctaUrl) + '" style="display:inline-block;background:#4f7d17;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:6px;">' + escHtml_(ctaLabel) + '</a></div>'
          : '') +
      '</div>' +
      '<div style="padding:16px 26px;background:#f7f9f5;border-top:1px solid #dce4d8;font-size:12px;color:#64748b;line-height:1.5;">' +
        '<b>Deltacor Properties S.L.</b> · Alquiler directo sin intermediarios.<br>' +
        'Recibes este aviso porque te suscribiste a alertas de nuevas viviendas. Responde a este correo si deseas darte de baja.' +
      '</div>' +
    '</div></body></html>';

  var textBody = 'Hola ' + nombre + ',\\n\\n' + message + (ctaUrl ? '\\n\\n' + ctaLabel + ': ' + ctaUrl : '') + '\\n\\nDeltacor Properties S.L.';
  try {
    var quotaBefore = getRemainingMailQuota_();
    var brevoCfg = getBrevoConfig_();
    if (quotaBefore === 0 && !brevoCfg) {
      return { ok: false, version: SCRIPT_VERSION, action: 'send_alert_email', error: 'mail_quota_exceeded', remainingQuota: 0 };
    }
    var mailOpts = { to: to, subject: subject, body: textBody, htmlBody: htmlBody, name: 'Deltacor Properties', tag: 'aviso-suscriptores' };
    if (replyTo) mailOpts.replyTo = replyTo;
    // Baja con un clic desde Gmail/Outlook (LSSI): correo al buzón que recibe las respuestas
    var unsubTo = replyTo || (brevoCfg ? brevoCfg.replyTo : '') || getNotifyEmail_();
    if (unsubTo) mailOpts.listUnsubscribe = '<mailto:' + unsubTo + '?subject=BAJA%20avisos%20Deltacor>';
    var sentAlert = sendMail_(mailOpts);
    return { ok: true, version: SCRIPT_VERSION, action: 'send_alert_email', sent: true, via: sentAlert.via, to: to, remainingQuota: getRemainingMailQuota_() };
  } catch (err) {
    var msg = String(err && err.message || err);
    var lower = msg.toLowerCase();
    var errCode = (lower.indexOf('permission') !== -1 || lower.indexOf('authorization') !== -1 || lower.indexOf('permiso') !== -1)
      ? 'mail_permission_required'
      : (lower.indexOf('limit') !== -1 || lower.indexOf('quota') !== -1 ? 'mail_quota_exceeded' : msg);
    return { ok: false, version: SCRIPT_VERSION, action: 'send_alert_email', error: errCode };
  }
}

// ---------------------------------------------------------------------------
// VISITAS (v5.0) · Confirmación de reserva/cambio/cancelación solicitada por el candidato.
// Seguridad: se verifica su ID Token con Google y se lee SU invitación en Firestore con su
// propio token (las reglas solo le permiten leer las suyas). Nada del cuerpo de la petición
// se usa para el contenido del correo salvo el enlace al Área de clientes (validado https).
// ---------------------------------------------------------------------------
function verifyUserToken_(idToken) {
  var token = String(idToken || '').trim();
  if (!token || token.length < 40 || token.length > 8192) return { ok: false, reason: 'missing_token' };
  try {
    var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return { ok: false, reason: 'lookup_' + res.getResponseCode() };
    var body = JSON.parse(res.getContentText() || '{}');
    var user = (body.users && body.users[0]) || null;
    if (!user || user.disabled || !user.email) return { ok: false, reason: 'invalid_user' };
    if (user.emailVerified !== true) return { ok: false, reason: 'email_not_verified' };
    return { ok: true, email: String(user.email).trim().toLowerCase(), uid: String(user.localId || ''), token: token };
  } catch (e) {
    return { ok: false, reason: 'verify_exception' };
  }
}

function fsFieldValue_(f) {
  if (!f) return '';
  if (f.hasOwnProperty('stringValue')) return f.stringValue;
  if (f.hasOwnProperty('timestampValue')) return f.timestampValue;
  if (f.hasOwnProperty('booleanValue')) return f.booleanValue;
  if (f.hasOwnProperty('integerValue')) return Number(f.integerValue);
  return '';
}

function visitNotify_(data) {
  var event = String(data.event || '').trim();
  if (['booked', 'changed', 'cancelled'].indexOf(event) === -1) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'invalid_event' };
  }
  var inviteId = String(data.inviteId || '').trim();
  if (!/^[A-Za-z0-9_-]{3,120}$/.test(inviteId)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'invalid_invite' };
  }
  var user = verifyUserToken_(data.idToken);
  if (!user.ok) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'auth_required', reason: user.reason };
  }
  var rl = checkPublicRateLimit_('visit_notify', user.email);
  if (!rl.allowed) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'rate_limited', reason: rl.reason };
  }
  var fsRes = UrlFetchApp.fetch(
    'https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID + '/databases/(default)/documents/visitInvites/' + encodeURIComponent(inviteId),
    { method: 'get', headers: { Authorization: 'Bearer ' + user.token }, muteHttpExceptions: true }
  );
  if (fsRes.getResponseCode() !== 200) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'invite_not_found' };
  }
  var fields = (JSON.parse(fsRes.getContentText() || '{}').fields) || {};
  var invEmail = String(fsFieldValue_(fields.email) || '').toLowerCase();
  if (invEmail !== user.email) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'forbidden' };
  }
  var status = String(fsFieldValue_(fields.status) || '');
  if ((event !== 'cancelled' && status !== 'booked') || (event === 'cancelled' && status !== 'pending')) {
    return { ok: false, version: SCRIPT_VERSION, action: 'visit_notify', error: 'state_mismatch' };
  }
  var nombre = stripHeaderCrlf_(fsFieldValue_(fields.nombre) || 'Hola').slice(0, 120);
  var ref = stripHeaderCrlf_(fsFieldValue_(fields.ref) || '').slice(0, 40);
  var unitLabel = stripHeaderCrlf_(fsFieldValue_(fields.unitLabel) || ref).slice(0, 160);
  var slotLabel = stripHeaderCrlf_(fsFieldValue_(fields.slotLabel) || '').slice(0, 120);
  var portalUrl = isSafeHttpsUrl_(data.portalUrl) ? String(data.portalUrl).trim() : '';

  var isCancel = event === 'cancelled';
  var title = isCancel ? 'Visita cancelada' : (event === 'changed' ? 'Visita cambiada' : 'Visita confirmada');
  var intro = isCancel
    ? 'Hemos cancelado tu visita a ' + unitLabel + '. Puedes elegir otro día cuando quieras desde tu Área de clientes.'
    : 'Te esperamos el ' + slotLabel + ' para visitar ' + unitLabel + '. Si necesitas cambiarla, puedes hacerlo desde tu Área de clientes hasta 24 horas antes.';
  var htmlBody = '<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;border:1px solid #dce4d8;border-radius:8px;overflow:hidden">'
    + '<div style="background:#2b3844;color:#fff;padding:16px 20px;border-bottom:4px solid #4f7d17"><b>DELTACOR</b> <span style="color:#8cd136;font-weight:700">PROPERTIES</span></div>'
    + '<div style="padding:20px"><h2 style="margin:0 0 10px;font-size:19px;color:#1e293b">' + escHtml_(title) + '</h2>'
    + '<p style="margin:0 0 6px;font-size:14px;color:#334155">Hola ' + escHtml_(nombre) + ',</p>'
    + '<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569">' + escHtml_(intro) + '</p>'
    + (portalUrl ? '<a href="' + escHtml_(portalUrl) + '" style="display:inline-block;background:#4f7d17;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:6px">' + (isCancel ? 'Elegir otro día →' : 'Ver mi visita →') + '</a>' : '')
    + '</div><div style="padding:12px 20px;background:#f7f9f5;font-size:12px;color:#64748b">Deltacor Properties S.L. · Mensaje automático de tu Área de clientes.</div></div>';
  var textBody = 'Hola ' + nombre + ',\\n\\n' + title + '\\n' + intro + (portalUrl ? '\\n\\n' + portalUrl : '') + '\\n\\nDeltacor Properties S.L.';
  var sent = false;
  try {
    sendMail_({ to: user.email, subject: title + ' · ' + (slotLabel || unitLabel) + ' (Deltacor Properties)', body: textBody, htmlBody: htmlBody, name: 'Deltacor Properties', tag: 'visita' });
    sent = true;
  } catch (mailErr) {}
  // Aviso interno al equipo
  var owner = getNotifyEmail_();
  if (owner) {
    try {
      var ownerTxt = title + ': ' + nombre + ' (' + user.email + ') · ' + unitLabel + (slotLabel && !isCancel ? ' · ' + slotLabel : '');
      sendMail_({ to: owner, replyTo: user.email, subject: '[Visitas] ' + ownerTxt.slice(0, 180), body: ownerTxt, htmlBody: '<p style="font-family:Arial,sans-serif;font-size:14px">' + escHtml_(ownerTxt) + '</p>', name: 'Web Deltacor Properties', tag: 'visita-aviso' });
    } catch (ownerErr) {}
  }
  return { ok: sent, version: SCRIPT_VERSION, action: 'visit_notify', sent: sent, event: event };
}

function getNotifyEmail_() {
  var configured = stripHeaderCrlf_(NOTIFY_EMAIL).toLowerCase();
  if (isValidEmail_(configured)) return configured;
  try {
    var owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
    if (isValidEmail_(owner)) return owner;
  } catch (e) {}
  return '';
}

// v4.9: consultas rápidas, chat, lista de espera y avisos de candidatura sin Web3Forms.
// Pública, con cuota anti-abuso por correo + global; guarda en la pestaña Consultas y avisa por email.
function contactMessage_(ss, data) {
  var tipo = String(data.tipo || 'consulta').trim().toLowerCase();
  if (!CONTACT_TYPES.hasOwnProperty(tipo)) tipo = 'consulta';
  var email = stripHeaderCrlf_(data.email).toLowerCase();
  if (!isValidEmail_(email)) {
    return { ok: false, version: SCRIPT_VERSION, action: 'contact_message', error: 'invalid_email' };
  }
  var nombre = stripHeaderCrlf_(data.nombre).slice(0, 140);
  if (nombre.length < 2) {
    return { ok: false, version: SCRIPT_VERSION, action: 'contact_message', error: 'invalid_name' };
  }
  var mensaje = String(data.mensaje || '').split(String.fromCharCode(0)).join('').trim().slice(0, 3000);
  if (mensaje.length < 2) {
    return { ok: false, version: SCRIPT_VERSION, action: 'contact_message', error: 'invalid_message' };
  }
  var telefono = stripHeaderCrlf_(data.telefono).slice(0, 24);
  var referencia = stripHeaderCrlf_(data.referencia).slice(0, 160);
  var origen = stripHeaderCrlf_(data.origen || CONTACT_TYPES[tipo]).slice(0, 80);

  var rl = checkPublicRateLimit_('contact_message', email);
  if (!rl.allowed) {
    return { ok: false, version: SCRIPT_VERSION, action: 'contact_message', error: 'rate_limited', reason: rl.reason };
  }

  var fecha = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Europe/Madrid', 'dd/MM/yyyy HH:mm');
  var id = 'MSG-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
  var saved = false;
  var sheetName = '';
  // Las candidaturas ya se guardan en su pestaña de promoción: aquí solo se envía el aviso
  if (tipo !== 'candidatura') {
    var contactHeaders = ['ID', 'Fecha', 'Tipo', 'Nombre', 'Email', 'Teléfono', 'Referencia', 'Mensaje', 'Origen', 'Estado'];
    var sh = findSheetByNameInsensitive_(ss, CONTACT_SHEET_NAME);
    if (!sh) {
      sh = ss.insertSheet(CONTACT_SHEET_NAME);
      ensureHeaders_(sh, contactHeaders);
      sh.getRange(1, 1, 1, contactHeaders.length).setBackground('#3c4d5b').setFontColor('#ffffff').setFontWeight('bold');
    } else {
      ensureHeaders_(sh, contactHeaders);
    }
    var rowVals = [
      sanitizeCellValue_(id),
      sanitizeCellValue_(fecha),
      sanitizeCellValue_(CONTACT_TYPES[tipo]),
      sanitizeCellValue_(nombre),
      sanitizeCellValue_(email),
      sanitizeCellValue_(telefono),
      sanitizeCellValue_(referencia),
      sanitizeCellValue_(mensaje),
      sanitizeCellValue_(origen),
      'Pendiente'
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, contactHeaders.length).setValues([rowVals]);
    ensureHeaderFilter_(sh, contactHeaders.length);
    SpreadsheetApp.flush();
    saved = true;
    sheetName = sh.getName();
  }

  var emailSent = false;
  var to = getNotifyEmail_();
  var quota = getRemainingMailQuota_();
  if (to && (isBrevoConfigured_() || quota > CONTACT_MAIL_RESERVE)) {
    var label = CONTACT_TYPES[tipo];
    var subject = ('[' + label + '] ' + nombre + (referencia ? ' · ' + referencia : '')).slice(0, 200);
    var rows = [['Nombre', nombre], ['Email', email], ['Teléfono', telefono || 'No indicado'], ['Referencia', referencia || '—'], ['Origen', origen], ['Fecha', fecha]];
    var htmlRows = rows.map(function(r) {
      return '<tr><td style="padding:6px 10px;color:#586875;white-space:nowrap">' + escHtml_(r[0]) + '</td><td style="padding:6px 10px;color:#2b3844"><b>' + escHtml_(r[1]) + '</b></td></tr>';
    }).join('');
    var htmlBody = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #dce4d8;border-radius:8px;overflow:hidden">' +
      '<div style="background:#3c4d5b;color:#fff;padding:14px 18px;font-size:15px"><b>' + escHtml_(label) + '</b> · Web Deltacor Properties</div>' +
      '<table style="width:100%;border-collapse:collapse;font-size:14px;margin:8px 0">' + htmlRows + '</table>' +
      '<div style="padding:12px 18px;border-top:1px solid #dce4d8;font-size:14px;color:#2b3844;white-space:pre-wrap">' + escHtml_(mensaje) + '</div>' +
      '<div style="padding:10px 18px;background:#f7f9f5;font-size:12px;color:#586875">Responde a este correo para contestar directamente a ' + escHtml_(nombre) + '.' + (saved ? ' Guardado en la pestaña «' + escHtml_(sheetName) + '».' : '') + '</div></div>';
    var textBody = label + ' · Web Deltacor Properties\\n\\n' + rows.map(function(r) { return r[0] + ': ' + r[1]; }).join('\\n') + '\\n\\n' + mensaje;
    try {
      sendMail_({ to: to, replyTo: email, name: 'Web Deltacor Properties', subject: subject, htmlBody: htmlBody, body: textBody, tag: 'consulta-web' });
      emailSent = true;
    } catch (mailErr) {
      emailSent = false;
    }
  }

  if (!saved && !emailSent) {
    return { ok: false, version: SCRIPT_VERSION, action: 'contact_message', error: 'not_delivered' };
  }
  return { ok: true, version: SCRIPT_VERSION, action: 'contact_message', id: id, saved: saved, sheet: sheetName, emailSent: emailSent };
}

function doGet() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var promoSheets = getPromoSheets_(ss, DEFAULT_ARCHIVE_SHEET).map(function(s) { return s.getName(); });
    var archSheet = findSheetByNameInsensitive_(ss, DEFAULT_ARCHIVE_SHEET);
    var subSheet = findSheetByNameInsensitive_(ss, SUBSCRIBERS_SHEET_NAME);
    var remQuota = getRemainingMailQuota_();
    return jsonOut_({
      ok: true,
      version: SCRIPT_VERSION,
      revision: '5.0',
      contactEnabled: true,
      visitsEnabled: true,
      mailProvider: isBrevoConfigured_() ? 'brevo' : 'gmail',
      authRequired: true,
      emailEnabled: true,
      subscribersEnabled: true,
      remainingEmailQuota: remQuota,
      mainSheet: promoSheets[0] || '',
      promoSheets: promoSheets,
      archiveSheet: archSheet ? archSheet.getName() : '',
      subscribersSheet: subSheet ? subSheet.getName() : '',
      status: 'DELTACOR Sheets sync, Emails, Suscriptores, Consultas & Visitas v5.0 endurecido activo'
    });
  } catch (err) {
    return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: 'busy' });
  }
  try {
    var raw = (e && e.postData && typeof e.postData.contents === 'string') ? e.postData.contents : '{}';
    if (raw.length > MAX_PAYLOAD_BYTES) {
      return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: 'payload_too_large' });
    }
    var data;
    try {
      data = JSON.parse(raw);
    } catch (parseErr) {
      return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: 'invalid_json' });
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: 'invalid_payload' });
    }

    var action = String(data.action || 'upsert').trim();
    var adminOnlyActions = {
      ensure_promo_sheet: true,
      delete_promo_sheet: true,
      'delete': true,
      archive: true,
      restore: true,
      sync_archive: true,
      sync_all: true,
      upsert_batch: true,
      send_status_email: true,
      send_alert_email: true
    };
    var publicActions = {
      upsert: true,
      subscribe_alert: true,
      contact_message: true,
      visit_notify: true
    };
    if (!adminOnlyActions[action] && !publicActions[action]) {
      return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: 'unknown_action:' + action.slice(0, 40) });
    }

    var auth = verifyAdminToken_(data.idToken);
    if (adminOnlyActions[action] && !auth.ok) {
      return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: action, error: auth.error || 'admin_auth_required', reason: auth.reason || '' });
    }

    // Seguridad v4.8+: nunca confiar en headers/archiveSheet suministrados por clientes no autenticados
    var archiveName = (auth.ok && typeof data.archiveSheet === 'string' && data.archiveSheet.trim())
      ? sanitizeSheetName_(data.archiveSheet)
      : DEFAULT_ARCHIVE_SHEET;
    var headers = (auth.ok && Array.isArray(data.headers) && data.headers.length >= 6 && data.headers.length <= 30)
      ? data.headers.map(function(h) { return sanitizeCellValue_(h); })
      : DEFAULT_HEADERS.slice();
    var archiveHeaders = (auth.ok && Array.isArray(data.archiveHeaders) && data.archiveHeaders.length >= 6 && data.archiveHeaders.length <= 35)
      ? data.archiveHeaders.map(function(h) { return sanitizeCellValue_(h); })
      : DEFAULT_ARCHIVE_HEADERS.slice();
    var statusCol = getStatusColIndex_(headers);
    var archStatusCol = getStatusColIndex_(archiveHeaders);

    // 00. Envío automático de email HTML corporativo al candidato (solo admin verificado)
    if (action === 'send_status_email') {
      return jsonOut_(sendStatusEmail_(data, auth.email));
    }

    // 00b. Envío de aviso de nueva vivienda/promoción a suscriptores (solo admin verificado)
    if (action === 'send_alert_email') {
      return jsonOut_(sendAlertEmail_(data, auth.email));
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 00c. Alta pública protegida en la pestaña Suscriptores ("Entérate antes que nadie")
    if (action === 'subscribe_alert') {
      return jsonOut_(subscribeAlert_(ss, data, auth.ok));
    }

    // 00e. Visitas (v5.0): confirmación / cancelación enviada por el propio candidato con su sesión
    if (action === 'visit_notify') {
      return jsonOut_(visitNotify_(data));
    }

    // 00d. Consultas, chat y lista de espera de la web (v4.9, sustituye a Web3Forms)
    if (action === 'contact_message') {
      return jsonOut_(contactMessage_(ss, data));
    }

    // 0. Crear o renombrar hoja de promoción inmediatamente desde la web
    if (action === 'ensure_promo_sheet') {
      var targetName = resolveTargetSheetNames_(ss, data, archiveName)[0];
      if (isProtectedSheetName_(targetName, archiveName)) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'ensure_promo_sheet', error: 'protected_sheet_name' });
      }
      var oldName = data.oldSheetName ? sanitizeSheetName_(data.oldSheetName) : '';
      var renamed = false;
      var created = false;
      var shPromo = findSheetByNameInsensitive_(ss, targetName);
      if (!shPromo && oldName && oldName.toLowerCase() !== targetName.toLowerCase() && !isProtectedSheetName_(oldName, archiveName)) {
        var oldSheet = findSheetByNameInsensitive_(ss, oldName);
        if (oldSheet) {
          oldSheet.setName(targetName);
          shPromo = oldSheet;
          renamed = true;
        }
      }
      if (!shPromo) {
        shPromo = getOrCreateSheet_(ss, targetName, headers, false, archiveName);
        created = true;
      } else {
        ensureHeaders_(shPromo, headers);
        ensureHeaderFilter_(shPromo, headers.length);
      }
      SpreadsheetApp.flush();
      return jsonOut_({
        ok: true,
        version: SCRIPT_VERSION,
        action: 'ensure_promo_sheet',
        sheetName: shPromo.getName(),
        created: created,
        renamed: renamed,
        promoSheets: getPromoSheets_(ss, archiveName).map(function(x) { return x.getName(); })
      });
    }

    // 0b. Eliminar hoja de promoción del Excel (protege Archivo y Suscriptores)
    if (action === 'delete_promo_sheet') {
      var delPromoName = data.sheetName ? sanitizeSheetName_(data.sheetName) : '';
      if (isProtectedSheetName_(delPromoName, archiveName)) {
        return jsonOut_({
          ok: true,
          version: SCRIPT_VERSION,
          action: 'delete_promo_sheet',
          sheetName: delPromoName,
          deleted: false,
          reason: 'protected_or_empty',
          promoSheets: getPromoSheets_(ss, archiveName).map(function(x) { return x.getName(); })
        });
      }
      var shToDelete = findSheetByNameInsensitive_(ss, delPromoName);
      if (!shToDelete) {
        return jsonOut_({
          ok: true,
          version: SCRIPT_VERSION,
          action: 'delete_promo_sheet',
          sheetName: delPromoName,
          deleted: false,
          notFound: true,
          promoSheets: getPromoSheets_(ss, archiveName).map(function(x) { return x.getName(); })
        });
      }
      if (ss.getSheets().length <= 1) {
        return jsonOut_({
          ok: true,
          version: SCRIPT_VERSION,
          action: 'delete_promo_sheet',
          sheetName: shToDelete.getName(),
          deleted: false,
          reason: 'last_sheet',
          promoSheets: getPromoSheets_(ss, archiveName).map(function(x) { return x.getName(); })
        });
      }
      var removedSheetName = shToDelete.getName();
      ss.deleteSheet(shToDelete);
      SpreadsheetApp.flush();
      return jsonOut_({
        ok: true,
        version: SCRIPT_VERSION,
        action: 'delete_promo_sheet',
        sheetName: removedSheetName,
        deleted: true,
        promoSheets: getPromoSheets_(ss, archiveName).map(function(x) { return x.getName(); })
      });
    }

    // 1. Eliminar candidatura de Archivo o de todas las hojas de promociones
    if (action === 'delete') {
      var deleted = 0;
      var sheetList = [];
      if (data.sheetName) {
        var delSheet = findSheetByNameInsensitive_(ss, data.sheetName);
        deleted = deleteRowsById_(delSheet, data.id);
        if (delSheet) sheetList.push(delSheet.getName());
      } else {
        var delAll = deleteIdFromAllPromoSheets_(ss, archiveName, data.id);
        deleted = delAll.total;
        sheetList = delAll.sheets;
      }
      SpreadsheetApp.flush();
      return jsonOut_({
        ok: true,
        version: SCRIPT_VERSION,
        action: 'delete',
        sheets: sheetList,
        deleted: deleted
      });
    }

    // 2. Mover a hoja "Archivo"
    if (action === 'archive') {
      var delRes = deleteIdFromAllPromoSheets_(ss, archiveName, data.id);
      var archSheet = getOrCreateSheet_(ss, archiveName, archiveHeaders, true, archiveName);
      var archRow = Array.isArray(data.archiveRow) ? data.archiveRow.slice() : [];
      var promoColIdx = archiveHeaders.indexOf('Promoción');
      if (promoColIdx === -1) promoColIdx = headers.length;
      if (!archRow[promoColIdx]) {
        archRow[promoColIdx] = data.promoName || (delRes.sheets.length ? delRes.sheets.join(' · ') : '');
      }
      var archRes = upsertRow_(archSheet, data.id || archRow[0], archRow, null, archiveHeaders.length, archStatusCol);
      SpreadsheetApp.flush();
      return jsonOut_({
        ok: true,
        version: SCRIPT_VERSION,
        action: 'archive',
        removedFrom: delRes.sheets,
        removed: delRes.total,
        archiveSheet: archSheet.getName(),
        updated: archRes.updated,
        inserted: archRes.inserted
      });
    }

    // 3. Restaurar desde "Archivo" a la hoja de su promoción
    if (action === 'restore') {
      var archSheet2 = findSheetByNameInsensitive_(ss, archiveName);
      var removedArch = deleteRowsById_(archSheet2, data.id);
      var restTargets = resolveTargetSheetNames_(ss, data, archiveName);
      var restUpd = 0, restIns = 0;
      for (var rt = 0; rt < restTargets.length; rt++) {
        var shRest = getOrCreateSheet_(ss, restTargets[rt], headers, false, archiveName);
        var rOut = upsertRow_(shRest, data.id || (data.row && data.row[0]), data.row || [], null, headers.length, statusCol);
        ensureHeaderFilter_(shRest, headers.length);
        restUpd += rOut.updated;
        restIns += rOut.inserted;
      }
      SpreadsheetApp.flush();
      return jsonOut_({
        ok: true,
        version: SCRIPT_VERSION,
        action: 'restore',
        sheets: restTargets,
        removedFromArchive: removedArch,
        updated: restUpd,
        inserted: restIns
      });
    }

    // 4. Sincronizar hoja "Archivo" completa
    if (action === 'sync_archive') {
      var rawArchRows = Array.isArray(data.rows) ? data.rows : [];
      if (rawArchRows.length > MAX_SYNC_ROWS) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'sync_archive', error: 'batch_too_large' });
      }
      var archSheet3 = getOrCreateSheet_(ss, archiveName, archiveHeaders, true, archiveName);
      var archRows = rawArchRows.map(function(r) { return normalizeRow_(r, archiveHeaders.length); });
      var archMatrix = [archiveHeaders].concat(archRows);
      var prevArchLast = archSheet3.getLastRow();
      var clearColsA = Math.max(archSheet3.getLastColumn(), archiveHeaders.length);
      archSheet3.getRange(1, 1, archMatrix.length, archiveHeaders.length).setValues(archMatrix);
      archSheet3.getRange(1, 1, 1, archiveHeaders.length).setFontWeight('bold');
      archSheet3.setFrozenRows(1);
      if (archRows.length) {
        archSheet3.getRange(2, 1, archRows.length, clearColsA)
          .setBackground(null).setFontColor(null).setFontWeight('normal');
        styleStatusColumn_(archSheet3, 2, archRows, archStatusCol);
      }
      if (prevArchLast > archMatrix.length) {
        archSheet3.getRange(archMatrix.length + 1, 1, prevArchLast - archMatrix.length, clearColsA)
          .clearContent().setBackground(null).setFontColor(null);
      }
      applyStatusConditionalRules_(archSheet3, archStatusCol);
      SpreadsheetApp.flush();
      return jsonOut_({ ok: true, version: SCRIPT_VERSION, action: 'sync_archive', archiveSheet: archSheet3.getName(), rows: archRows.length });
    }

    // 5. Reconstrucción completa de todas las hojas por promoción
    if (action === 'sync_all') {
      var sheetGroups = (Array.isArray(data.sheets) && data.sheets.length)
        ? data.sheets
        : [{ name: resolveTargetSheetNames_(ss, data, archiveName)[0], rows: Array.isArray(data.rows) ? data.rows : [] }];
      if (sheetGroups.length > MAX_SYNC_SHEETS) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'sync_all', error: 'too_many_sheets' });
      }
      var plannedRows = 0;
      for (var cIdx = 0; cIdx < sheetGroups.length; cIdx++) {
        plannedRows += (Array.isArray(sheetGroups[cIdx].rows) ? sheetGroups[cIdx].rows.length : 0);
      }
      if (plannedRows > MAX_SYNC_ROWS) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'sync_all', error: 'batch_too_large' });
      }
      var syncedNames = [];
      var totalRows = 0;
      for (var sg = 0; sg < sheetGroups.length; sg++) {
        var grp = sheetGroups[sg];
        var cleanGrpName = sanitizeSheetName_(grp.name);
        if (isProtectedSheetName_(cleanGrpName, archiveName)) continue;
        var sh = getOrCreateSheet_(ss, cleanGrpName, headers, false, archiveName);
        var grpRows = (Array.isArray(grp.rows) ? grp.rows : []).map(function(r) { return normalizeRow_(r, headers.length); });
        var matrix = [headers].concat(grpRows);
        var prevLastRow = sh.getLastRow();
        var clearColsP = Math.max(sh.getLastColumn(), headers.length);
        sh.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
        sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
        sh.setFrozenRows(1);
        if (grpRows.length) {
          sh.getRange(2, 1, grpRows.length, clearColsP)
            .setBackground(null).setFontColor(null).setFontWeight('normal');
          styleStatusColumn_(sh, 2, grpRows, statusCol);
        }
        if (prevLastRow > matrix.length) {
          sh.getRange(matrix.length + 1, 1, prevLastRow - matrix.length, clearColsP)
            .clearContent().setBackground(null).setFontColor(null);
        }
        applyStatusConditionalRules_(sh, statusCol);
        ensureHeaderFilter_(sh, headers.length);
        syncedNames.push(sh.getName());
        totalRows += grpRows.length;
      }
      SpreadsheetApp.flush();
      return jsonOut_({ ok: true, version: SCRIPT_VERSION, action: 'sync_all', promoSheets: syncedNames, rows: totalRows });
    }

    // 6. Sincronización incremental por lote agrupada por hoja de promoción
    if (action === 'upsert_batch') {
      var items = Array.isArray(data.items) ? data.items : [];
      if (items.length > MAX_BATCH_ITEMS) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert_batch', error: 'batch_too_large' });
      }
      var grouped = {};
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (!it || !Array.isArray(it.row) || !it.row.length) continue;
        var tNames = resolveTargetSheetNames_(ss, it, archiveName);
        for (var tn = 0; tn < tNames.length; tn++) {
          var sKey = tNames[tn];
          if (!grouped[sKey]) grouped[sKey] = [];
          grouped[sKey].push(it);
        }
      }
      var updatedCount = 0;
      var insertedCount = 0;
      var groupKeys = Object.keys(grouped);
      for (var gk = 0; gk < groupKeys.length; gk++) {
        var sheetName = groupKeys[gk];
        var sheet = getOrCreateSheet_(ss, sheetName, headers, false, archiveName);
        var lastRow = sheet.getLastRow();
        var idMap = {};
        if (lastRow > 1) {
          var existingIds = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
          for (var i = 0; i < existingIds.length; i++) {
            var key = String(existingIds[i][0] || '').trim().toLowerCase();
            if (key) idMap[key] = i + 2;
          }
        }
        var toInsert = [];
        var list = grouped[sheetName];
        for (var k = 0; k < list.length; k++) {
          var item = list[k];
          var itemId = String(item.id || item.row[0] || '').trim().toLowerCase();
          var cleanItemRow = normalizeRow_(item.row, headers.length);
          var rowNum = idMap[itemId];
          if (rowNum) {
            sheet.getRange(rowNum, 1, 1, headers.length).setValues([cleanItemRow]);
            styleStatusCell_(sheet, rowNum, statusCol, cleanItemRow[statusCol - 1]);
            updatedCount++;
          } else {
            toInsert.push(cleanItemRow);
          }
        }
        if (toInsert.length) {
          var insertStart = sheet.getLastRow() + 1;
          sheet.getRange(insertStart, 1, toInsert.length, headers.length).setValues(toInsert);
          styleStatusColumn_(sheet, insertStart, toInsert, statusCol);
          insertedCount += toInsert.length;
        }
        ensureHeaderFilter_(sheet, headers.length);
      }
      SpreadsheetApp.flush();
      return jsonOut_({ ok: true, version: SCRIPT_VERSION, action: 'upsert_batch', sheets: groupKeys, updated: updatedCount, inserted: insertedCount });
    }

    // 7. Inserción pública protegida o actualización de administrador sobre una candidatura
    var row = Array.isArray(data.row) ? data.row.slice() : [];
    var id = String(data.id || row[0] || '').trim();
    if (!auth.ok) {
      // Validación estricta de payload público (id, longitud, nombre y correo válidos)
      if (!/^SOL-[A-Z0-9]{4,20}$/.test(id) || row.length < 6 || row.length > 25) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'invalid_payload' });
      }
      var pubName = stripHeaderCrlf_(row[2]);
      var pubEmail = stripHeaderCrlf_(row[4]).toLowerCase();
      if (pubName.length < 2 || pubName.length > 140 || !isValidEmail_(pubEmail)) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'invalid_payload' });
      }
      // Cuota multicapa por correo + ventana global + techo diario
      var pubRl = checkPublicRateLimit_('upsert', pubEmail);
      if (!pubRl.allowed) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'rate_limited', reason: pubRl.reason });
      }
      var existingPromoSheets = getPromoSheets_(ss, DEFAULT_ARCHIVE_SHEET);
      if (!existingPromoSheets.length) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'no_promo_sheets' });
      }
      // Impide duplicados o sobrescritura tanto en hojas de promoción como en Archivo
      for (var ep = 0; ep < existingPromoSheets.length; ep++) {
        if (findRowsById_(existingPromoSheets[ep], id).length > 0) {
          return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'duplicate_solicitud' });
        }
      }
      var existingArchiveSh = findSheetByNameInsensitive_(ss, DEFAULT_ARCHIVE_SHEET);
      if (existingArchiveSh && findRowsById_(existingArchiveSh, id).length > 0) {
        return jsonOut_({ ok: false, version: SCRIPT_VERSION, action: 'upsert', error: 'duplicate_solicitud' });
      }
      // Solo escribe en hojas de promoción YA EXISTENTES (salvo la pestaña fija de independientes)
      var reqNames = resolveTargetSheetNames_(ss, data, DEFAULT_ARCHIVE_SHEET);
      var pubSheets = [];
      for (var rn = 0; rn < reqNames.length; rn++) {
        var foundSh = findSheetByNameInsensitive_(ss, reqNames[rn]);
        if (!foundSh && String(reqNames[rn] || '').toLowerCase() === 'viviendas independientes') {
          foundSh = getOrCreateSheet_(ss, 'Viviendas independientes', DEFAULT_HEADERS, false, DEFAULT_ARCHIVE_SHEET);
        }
        if (foundSh && !isProtectedSheetName_(foundSh.getName(), DEFAULT_ARCHIVE_SHEET)) {
          if (pubSheets.indexOf(foundSh) === -1) pubSheets.push(foundSh);
        }
      }
      if (!pubSheets.length) pubSheets.push(existingPromoSheets[0]);
      // Usa siempre esquema canónico de servidor y fuerza Estado = 'En revisión'
      var safePubRow = normalizeRow_(row, DEFAULT_HEADERS.length);
      safePubRow[0] = sanitizeCellValue_(id);
      safePubRow[4] = sanitizeCellValue_(pubEmail);
      safePubRow[getStatusColIndex_(DEFAULT_HEADERS) - 1] = 'En revisión';
      var pubInsertedNames = [];
      for (var ps = 0; ps < pubSheets.length; ps++) {
        var targetPubSh = pubSheets[ps];
        ensureHeaders_(targetPubSh, DEFAULT_HEADERS);
        var newPubRowNum = targetPubSh.getLastRow() + 1;
        targetPubSh.getRange(newPubRowNum, 1, 1, DEFAULT_HEADERS.length).setValues([safePubRow]);
        styleStatusCell_(targetPubSh, newPubRowNum, getStatusColIndex_(DEFAULT_HEADERS), 'En revisión');
        ensureHeaderFilter_(targetPubSh, DEFAULT_HEADERS.length);
        pubInsertedNames.push(targetPubSh.getName());
      }
      SpreadsheetApp.flush();
      return jsonOut_({ ok: true, version: SCRIPT_VERSION, action: 'upsert', mode: 'public_append', sheets: pubInsertedNames, updated: 0, inserted: pubInsertedNames.length });
    }

    var targets = resolveTargetSheetNames_(ss, data, archiveName);
    var upd = 0, ins = 0;
    for (var t = 0; t < targets.length; t++) {
      var targetSheet = getOrCreateSheet_(ss, targets[t], headers, false, archiveName);
      var resUpsert = upsertRow_(targetSheet, id, row, data.changedCols, headers.length, statusCol);
      ensureHeaderFilter_(targetSheet, headers.length);
      upd += resUpsert.updated;
      ins += resUpsert.inserted;
    }
    SpreadsheetApp.flush();
    return jsonOut_({ ok: true, version: SCRIPT_VERSION, action: 'upsert', sheets: targets, updated: upd, inserted: ins });
  } catch (err) {
    return jsonOut_({ ok: false, version: SCRIPT_VERSION, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}`;
