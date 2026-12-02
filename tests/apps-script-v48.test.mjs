import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { APPS_SCRIPT_TEMPLATE, APPS_SCRIPT_VERSION } from '../src/apps-script-template.js';

/**
 * Crea un entorno sandboxed completo de Google Apps Script (sin tocar red ni Google Sheets reales)
 * para verificar positivamente y negativamente todas las acciones de APPS_SCRIPT_TEMPLATE v4.8.
 */
function createAppsScriptHarness({
  initialSheets = ['Residencial Cadmia', 'Archivo'],
  lockAcquired = true,
  cacheBroken = false,
  dailyMailQuota = 100,
  tokenUsers = {},
  firestoreAdminDocs = {},
  scriptProps = {},
  brevoResponseCode = 201,
  visitInviteDocs = {}
} = {}) {
  const sentEmails = [];
  const brevoRequests = [];
  const cacheStore = new Map();
  let nextSheetId = 1;

  function makeSheet(name) {
    const grid = [];
    let sheetName = name;
    let frozenRows = 0;
    let filterObj = null;
    const sheetId = nextSheetId++;

    const ensureCell = (r, c) => {
      while (grid.length < r) grid.push([]);
      while (grid[r - 1].length < c) grid[r - 1].push('');
    };

    const sheet = {
      getName: () => sheetName,
      setName: n => { sheetName = n; },
      getSheetId: () => sheetId,
      getIndex: () => sheets.indexOf(sheet) + 1,
      getLastRow: () => grid.length,
      getLastColumn: () => grid.reduce((m, row) => Math.max(m, row.length), 0),
      getMaxRows: () => Math.max(grid.length, 100),
      getFrozenRows: () => frozenRows,
      setFrozenRows: n => { frozenRows = n; },
      getConditionalFormatRules: () => [],
      setConditionalFormatRules: () => {},
      getFilter: () => filterObj,
      getRowHeight: () => 24,
      setRowHeight: () => {},
      getColumnWidth: () => 100,
      setColumnWidth: () => {},
      insertRowAfter: () => {},
      deleteRow: r => { grid.splice(r - 1, 1); },
      insertColumnBefore: c => {
        for (const row of grid) row.splice(c - 1, 0, '');
      },
      deleteColumn: c => {
        for (const row of grid) row.splice(c - 1, 1);
      },
      getRange(r, c, numRows = 1, numCols = 1) {
        const range = {
          getColumn: () => c,
          getLastColumn: () => c + numCols - 1,
          getNumColumns: () => numCols,
          getLastRow: () => r + numRows - 1,
          getValues() {
            const out = [];
            for (let i = 0; i < numRows; i++) {
              const row = [];
              for (let j = 0; j < numCols; j++) {
                row.push((grid[r - 1 + i] && grid[r - 1 + i][c - 1 + j] !== undefined) ? grid[r - 1 + i][c - 1 + j] : '');
              }
              out.push(row);
            }
            return out;
          },
          getDisplayValues() {
            return range.getValues().map(row => row.map(v => String(v ?? '')));
          },
          setValues(vals) {
            for (let i = 0; i < vals.length; i++) {
              for (let j = 0; j < vals[i].length; j++) {
                ensureCell(r + i, c + j);
                grid[r - 1 + i][c - 1 + j] = vals[i][j];
              }
            }
            return range;
          },
          setValue(val) {
            ensureCell(r, c);
            grid[r - 1][c - 1] = val;
            return range;
          },
          clearContent() {
            for (let i = 0; i < numRows; i++) {
              for (let j = 0; j < numCols; j++) {
                if (grid[r - 1 + i] && grid[r - 1 + i][c - 1 + j] !== undefined) {
                  grid[r - 1 + i][c - 1 + j] = '';
                }
              }
            }
            return range;
          },
          setFontWeight: () => range,
          setBackground: () => range,
          setBackgrounds: () => range,
          setFontColor: () => range,
          setFontColors: () => range,
          setFontWeights: () => range,
          setHorizontalAlignment: () => range,
          setHorizontalAlignments: () => range,
          setVerticalAlignment: () => range,
          copyTo: () => {},
          createFilter: () => {
            filterObj = {
              getRange: () => range,
              getColumnFilterCriteria: () => null,
              remove: () => { filterObj = null; }
            };
            return filterObj;
          }
        };
        return range;
      },
      _grid: grid
    };
    return sheet;
  }

  const sheets = initialSheets.map(makeSheet);
  const ss = {
    getName: () => 'Deltacor Mock Sheet',
    getSheets: () => sheets.slice(),
    getSheetByName: name => sheets.find(s => s.getName() === name) || null,
    insertSheet: (name, idx) => {
      const sh = makeSheet(name);
      if (typeof idx === 'number') sheets.splice(idx, 0, sh);
      else sheets.push(sh);
      return sh;
    },
    deleteSheet: sh => {
      const i = sheets.indexOf(sh);
      if (i !== -1) sheets.splice(i, 1);
    }
  };

  const sandbox = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      flush: () => {},
      CopyPasteType: { PASTE_FORMAT: 'PASTE_FORMAT' },
      newConditionalFormatRule: () => {
        const b = {
          whenTextEqualTo: () => b,
          setBackground: () => b,
          setFontColor: () => b,
          setBold: () => b,
          setRanges: () => b,
          build: () => ({ getRanges: () => [] })
        };
        return b;
      }
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => lockAcquired,
        releaseLock: () => {}
      })
    },
    CacheService: {
      getScriptCache: () => {
        if (cacheBroken) throw new Error('CacheService unavailable');
        return {
          get: k => (cacheStore.has(k) ? cacheStore.get(k) : null),
          put: (k, v) => { cacheStore.set(k, String(v)); }
        };
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: txt => ({
        _text: txt,
        setMimeType() { return this; },
        getContent() { return txt; }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()),
      getUuid: () => crypto.randomUUID(),
      formatDate: () => '27/11/2026 12:00'
    },
    Session: {
      getScriptTimeZone: () => 'Europe/Madrid',
      getEffectiveUser: () => ({ getEmail: () => 'deltacor.properties@gmail.com' })
    },
    Logger: { log: () => {} },
    MailApp: {
      getRemainingDailyQuota: () => Math.max(0, dailyMailQuota - sentEmails.length),
      sendEmail: opts => { sentEmails.push(opts); }
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: k => (Object.prototype.hasOwnProperty.call(scriptProps, k) ? scriptProps[k] : null) })
    },
    UrlFetchApp: {
      fetch(url, opts = {}) {
        if (url.startsWith('https://api.brevo.com/')) {
          brevoRequests.push({ url, opts, payload: opts.payload ? JSON.parse(opts.payload) : null });
          const key = scriptProps.BREVO_API_KEY;
          const code = url.endsWith('/account')
            ? (key === 'clave-valida-de-prueba-123456' ? 200 : key === 'clave-cuenta-sin-activar-123' ? 403 : 401)
            : brevoResponseCode;
          const body = code === 403 ? { code: 'permission_denied', message: 'Your account is not activated' } : {};
          return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) };
        }
        if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          const payload = JSON.parse(opts.payload || '{}');
          const user = tokenUsers[payload.idToken];
          if (!user) {
            return { getResponseCode: () => 400, getContentText: () => JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }) };
          }
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ users: [user] }) };
        }
        if (url.includes('/documents/visitInvites/')) {
          // Simula firestore.rules: solo el titular (mismo correo verificado) puede leer su invitación
          const id = decodeURIComponent(url.split('/visitInvites/')[1] || '');
          const docData = visitInviteDocs[id];
          const bearer = String((opts.headers || {}).Authorization || '').replace('Bearer ', '');
          const user = tokenUsers[bearer];
          if (!docData) return { getResponseCode: () => 404, getContentText: () => '{}' };
          if (!user || String(user.email).toLowerCase() !== docData.email) return { getResponseCode: () => 403, getContentText: () => '{}' };
          const fields = Object.fromEntries(Object.entries(docData).map(([k, v]) => [k, { stringValue: String(v) }]));
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ fields }) };
        }
        if (url.includes('firestore.googleapis.com/v1/projects/')) {
          const email = decodeURIComponent(url.split('/admins/')[1] || '').toLowerCase();
          const doc = firestoreAdminDocs[email];
          if (!doc) return { getResponseCode: () => 404, getContentText: () => '{}' };
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify(doc) };
        }
        return { getResponseCode: () => 404, getContentText: () => '{}' };
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(APPS_SCRIPT_TEMPLATE, sandbox);

  const callPost = (bodyObj) => {
    const raw = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
    const out = sandbox.doPost({ postData: { contents: raw } });
    return JSON.parse(out.getContent());
  };
  const callGet = () => JSON.parse(sandbox.doGet().getContent());

  return { ss, sheets, sentEmails, brevoRequests, cacheStore, callPost, callGet, sandbox };
}

const VALID_TOKEN_BOOTSTRAP = 'A'.repeat(64);
const VALID_TOKEN_CLAIM_ADMIN = 'B'.repeat(64);
const VALID_TOKEN_FS_ADMIN = 'C'.repeat(64);
const VALID_TOKEN_FS_EMPTY_ROLE = 'D'.repeat(64);
const VALID_TOKEN_NORMAL_USER = 'E'.repeat(64);
const VALID_TOKEN_UNVERIFIED = 'F'.repeat(64);
const VALID_TOKEN_DISABLED = 'G'.repeat(64);
const VALID_TOKEN_LEGACY_INVERCOR = 'H'.repeat(64);

const BASE_TOKENS = {
  [VALID_TOKEN_BOOTSTRAP]: { localId: 'u-boot', email: 'deltacor.properties@gmail.com', emailVerified: true },
  [VALID_TOKEN_CLAIM_ADMIN]: { localId: 'u-claim', email: 'ceo@deltacor.es', emailVerified: true, customAttributes: JSON.stringify({ admin: true }) },
  [VALID_TOKEN_FS_ADMIN]: { localId: 'u-fs', email: 'gestor@deltacor.es', emailVerified: true },
  [VALID_TOKEN_FS_EMPTY_ROLE]: { localId: 'u-empty', email: 'empty@deltacor.es', emailVerified: true },
  [VALID_TOKEN_NORMAL_USER]: { localId: 'u-norm', email: 'cliente@gmail.com', emailVerified: true },
  [VALID_TOKEN_UNVERIFIED]: { localId: 'u-unv', email: 'deltacor.properties@gmail.com', emailVerified: false },
  [VALID_TOKEN_DISABLED]: { localId: 'u-dis', email: 'deltacor.properties@gmail.com', emailVerified: true, disabled: true },
  [VALID_TOKEN_LEGACY_INVERCOR]: { localId: 'u-leg', email: 'admin@invercor.es', emailVerified: true },
};

const BASE_FS_ADMINS = {
  'gestor@deltacor.es': { fields: { role: { stringValue: 'admin' } } },
  'empty@deltacor.es': { fields: {} }
};

test('v4.8 doGet reports version 4.8 and excludes Archivo/Suscriptores from promoSheets', () => {
  const h = createAppsScriptHarness({ initialSheets: ['Residencial Cadmia', 'Archivo', 'Suscriptores'] });
  const res = h.callGet();
  assert.equal(res.ok, true);
  assert.equal(res.version, APPS_SCRIPT_VERSION);
  assert.equal(res.authRequired, true);
  assert.deepEqual(res.promoSheets, ['Residencial Cadmia']);
  assert.equal(
    APPS_SCRIPT_TEMPLATE.includes('ff24cda2a1a75869f12542f034abb412366b658baf866be8d46a0246101fd6ce'),
    false,
    'Legacy admin@invercor.es hash must be absent from APPS_SCRIPT_TEMPLATE'
  );
});

test('all 10 admin-only actions reject unauthenticated, unverified, disabled, legacy admin@invercor.es, and non-admin callers', () => {
  const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, firestoreAdminDocs: BASE_FS_ADMINS });
  const adminActions = [
    'ensure_promo_sheet', 'delete_promo_sheet', 'delete', 'archive', 'restore',
    'sync_archive', 'sync_all', 'upsert_batch', 'send_status_email', 'send_alert_email'
  ];

  for (const action of adminActions) {
    assert.equal(h.callPost({ action }).error, 'admin_auth_required', `No token must fail for ${action}`);
    assert.equal(h.callPost({ action, idToken: VALID_TOKEN_NORMAL_USER }).error, 'admin_auth_required', `Normal user must fail for ${action}`);
    assert.equal(h.callPost({ action, idToken: VALID_TOKEN_LEGACY_INVERCOR }).reason, 'not_admin', `Removed legacy admin@invercor.es must fail for ${action}`);
    assert.equal(h.callPost({ action, idToken: VALID_TOKEN_UNVERIFIED }).reason, 'email_not_verified', `Unverified user must fail for ${action}`);
    assert.equal(h.callPost({ action, idToken: VALID_TOKEN_DISABLED }).reason, 'invalid_user', `Disabled user must fail for ${action}`);
    assert.equal(h.callPost({ action, idToken: VALID_TOKEN_FS_EMPTY_ROLE }).reason, 'not_admin', `Firestore doc without explicit role='admin' must fail for ${action}`);
  }
  assert.equal(h.sentEmails.length, 0);
});

test('public upsert forces canonical headers, En revisión, sanitizes formulas, blocks sheet creation, duplicates (incl. Archivo) and rate limits per email', () => {
  const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, firestoreAdminDocs: BASE_FS_ADMINS });

  // Malformed JSON & oversized payload
  assert.equal(h.callPost('{not-json').error, 'invalid_json');
  assert.equal(h.callPost('x'.repeat(600000)).error, 'payload_too_large');
  assert.equal(h.callPost({ action: 'drop_database' }).error, 'unknown_action:drop_database');

  // Public upsert trying to tamper headers, archiveSheet, status=Aprobado, and inject formula + spam sheetName
  const res1 = h.callPost({
    action: 'upsert',
    id: 'SOL-ABCD12',
    sheetName: 'HojaSpamInyectada',
    archiveSheet: 'Residencial Cadmia',
    headers: ['HACK1', 'HACK2', 'HACK3', 'HACK4', 'HACK5', 'HACK6'],
    row: ['SOL-ABCD12', '27/11/2026', '=CMD|calc', 'DNI: 12345678Z', 'maria@ejemplo.es', 'Aprobado', '600111222']
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.mode, 'public_append');
  assert.deepEqual(res1.sheets, ['Residencial Cadmia']);
  assert.equal(h.ss.getSheetByName('HojaSpamInyectada'), null, 'Public caller must NEVER create arbitrary sheets');

  const cadmia = h.ss.getSheetByName('Residencial Cadmia');
  assert.equal(cadmia._grid[0][0], 'ID', 'Public caller must NOT overwrite canonical headers');
  assert.equal(cadmia._grid[1][2], "'=CMD|calc", 'Formula injection must be neutralized');
  assert.equal(cadmia._grid[1][5], 'En revisión', 'Server MUST force En revisión (no self-approval)');

  // Duplicate ID in promo sheet -> rejected
  const dup1 = h.callPost({
    action: 'upsert',
    id: 'SOL-ABCD12',
    row: ['SOL-ABCD12', '27/11/2026', 'Atacante', 'DNI: 99999999R', 'other@ejemplo.es', 'Aprobado', '600000000']
  });
  assert.equal(dup1.ok, false);
  assert.equal(dup1.error, 'duplicate_solicitud');

  // Archive SOL-ABCD12 as admin, then verify public caller STILL cannot re-insert SOL-ABCD12!
  const archRes = h.callPost({
    action: 'archive',
    idToken: VALID_TOKEN_BOOTSTRAP,
    id: 'SOL-ABCD12',
    archiveRow: ['SOL-ABCD12', '27/11/2026', 'María', 'DNI: 12345678Z', 'maria@ejemplo.es', 'Rechazada']
  });
  assert.equal(archRes.ok, true);

  const dupArch = h.callPost({
    action: 'upsert',
    id: 'SOL-ABCD12',
    row: ['SOL-ABCD12', '27/11/2026', 'Reinyectado', 'DNI: 12345678Z', 'other2@ejemplo.es', 'En revisión', '600111222']
  });
  assert.equal(dupArch.ok, false);
  assert.equal(dupArch.error, 'duplicate_solicitud');

  // Per-email rate limit: maria@ejemplo.es already used 1 -> 2 more allowed, 4th blocked!
  assert.equal(h.callPost({ action: 'upsert', id: 'SOL-ABCD13', row: ['SOL-ABCD13', '27/11/2026', 'María', 'DNI: 1', 'maria@ejemplo.es', 'En revisión'] }).ok, true);
  assert.equal(h.callPost({ action: 'upsert', id: 'SOL-ABCD14', row: ['SOL-ABCD14', '27/11/2026', 'María', 'DNI: 1', 'maria@ejemplo.es', 'En revisión'] }).ok, true);
  const rlBlocked = h.callPost({ action: 'upsert', id: 'SOL-ABCD15', row: ['SOL-ABCD15', '27/11/2026', 'María', 'DNI: 1', 'maria@ejemplo.es', 'En revisión'] });
  assert.equal(rlBlocked.ok, false);
  assert.equal(rlBlocked.error, 'rate_limited');
  assert.equal(rlBlocked.reason, 'identity_window_limit');

  // Public upsert for standalone unit auto-creates only the fixed "Viviendas independientes" sheet
  const standaloneRes = h.callPost({
    action: 'upsert',
    id: 'SOL-IND001',
    sheetName: 'Viviendas independientes',
    row: ['SOL-IND001', '02/12/2026', 'Carlos', 'DNI: 11111111H', 'carlos@ejemplo.es', 'En revisión', '600222333']
  });
  assert.equal(standaloneRes.ok, true);
  assert.deepEqual(standaloneRes.sheets, ['Viviendas independientes']);
  assert.ok(h.ss.getSheetByName('Viviendas independientes'), 'Standalone sheet must be auto-created for standalone candidacies');
  assert.equal(h.ss.getSheetByName('Viviendas independientes')._grid[1][0], 'SOL-IND001');
});

test('public subscribe_alert prevents overwriting existing subscribers and fails closed on cache error', () => {
  const h = createAppsScriptHarness();
  const s1 = h.callPost({
    action: 'subscribe_alert',
    nombre: 'Laura Real',
    email: 'laura@ejemplo.es',
    telefono: '+34600123456'
  });
  assert.equal(s1.ok, true);
  assert.equal(s1.inserted, 1);

  // Anonymous attacker tries to overwrite Laura's phone/name using her email
  const s2 = h.callPost({
    action: 'subscribe_alert',
    nombre: 'Atacante Sobrescritura',
    email: 'laura@ejemplo.es',
    telefono: '+34699999999'
  });
  assert.equal(s2.ok, true);
  assert.equal(s2.alreadySubscribed, true);
  assert.equal(s2.updated, 0);

  const subSh = h.ss.getSheetByName('Suscriptores');
  assert.equal(subSh._grid[1][2], 'Laura Real', 'Existing subscriber name must NOT be overwritten publicly');
  assert.equal(subSh._grid[1][4], "'+34600123456", 'Existing subscriber phone must stay intact and formula-safe');

  // Fail-closed when CacheService throws
  const broken = createAppsScriptHarness({ cacheBroken: true });
  const failClosed = broken.callPost({
    action: 'subscribe_alert',
    nombre: 'Test',
    email: 'test@ejemplo.es'
  });
  assert.equal(failClosed.ok, false);
  assert.equal(failClosed.error, 'rate_limited');
});

test('admin Custom Claims, protected sheets (Archivo & Suscriptores), batch caps, and email CRLF + rate guards', () => {
  const h = createAppsScriptHarness({
    initialSheets: ['Residencial Cadmia', 'Promo Temporal', 'Archivo', 'Suscriptores'],
    tokenUsers: BASE_TOKENS,
    firestoreAdminDocs: BASE_FS_ADMINS
  });

  // Custom Claims admin authorized for delete_promo_sheet, yet Archivo and Suscriptores remain protected!
  const delSub = h.callPost({ action: 'delete_promo_sheet', idToken: VALID_TOKEN_CLAIM_ADMIN, sheetName: 'Suscriptores' });
  assert.equal(delSub.deleted, false);
  assert.equal(delSub.reason, 'protected_or_empty');

  const delArch = h.callPost({ action: 'delete_promo_sheet', idToken: VALID_TOKEN_CLAIM_ADMIN, sheetName: 'Archivo' });
  assert.equal(delArch.deleted, false);
  assert.equal(delArch.reason, 'protected_or_empty');

  const delReal = h.callPost({ action: 'delete_promo_sheet', idToken: VALID_TOKEN_CLAIM_ADMIN, sheetName: 'Promo Temporal' });
  assert.equal(delReal.deleted, true);

  // Firestore role='admin' authorized + batch cap enforced
  const bigBatch = h.callPost({
    action: 'upsert_batch',
    idToken: VALID_TOKEN_FS_ADMIN,
    items: Array.from({ length: 501 }, (_, i) => ({ id: `SOL-${i}`, row: [`SOL-${i}`] }))
  });
  assert.equal(bigBatch.ok, false);
  assert.equal(bigBatch.error, 'batch_too_large');

  // Email CRLF injection neutralization & non-HTTPS URL stripping
  const mailRes = h.callPost({
    action: 'send_status_email',
    idToken: VALID_TOKEN_CLAIM_ADMIN,
    to: 'cand@ejemplo.es',
    status: 'Aprobado',
    candidateName: '<script>alert(1)</script>\r\nBcc: evil@evil.com',
    promoName: 'Cadmia\r\nCc: spy@evil.com',
    rentgerUrl: 'javascript:alert(1)',
    portalUrl: 'https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/#area-clientes'
  });
  assert.equal(mailRes.ok, true);
  assert.equal(h.sentEmails.length, 1);
  assert.equal(/[\r\n]/.test(h.sentEmails[0].subject), false, 'Subject must never contain CR/LF');
  assert.equal(h.sentEmails[0].htmlBody.includes('<script>'), false, 'HTML body must escape scripts');
  assert.equal(h.sentEmails[0].htmlBody.includes('javascript:'), false, 'Non-HTTPS CTA URL must be stripped');

  // Admin hourly email cap (60/hour)
  for (let i = 1; i < 60; i++) {
    const okSend = h.callPost({
      action: 'send_alert_email',
      idToken: VALID_TOKEN_CLAIM_ADMIN,
      to: `u${i}@ejemplo.es`,
      message: 'Nueva promoción disponible'
    });
    assert.equal(okSend.ok, true);
  }
  const capped = h.callPost({
    action: 'send_alert_email',
    idToken: VALID_TOKEN_CLAIM_ADMIN,
    to: 'u61@ejemplo.es',
    message: 'Debe bloquearse por cuota horaria'
  });
  assert.equal(capped.ok, false);
  assert.equal(capped.error, 'mail_rate_limited');
});

test('concurrency lock contention returns busy cleanly', () => {
  const h = createAppsScriptHarness({ lockAcquired: false });
  const res = h.callPost({ action: 'upsert', id: 'SOL-LOCK01', row: ['SOL-LOCK01'] });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'busy');
});

test('v4.9 contact_message: guarda en Consultas, avisa por email con replyTo y escapa HTML/fórmulas', () => {
  const h = createAppsScriptHarness({ initialSheets: ['Residencial Cadmia', 'Archivo'] });
  const res = h.callPost({
    action: 'contact_message',
    tipo: 'consulta',
    nombre: 'Ana <b>López</b>',
    email: 'Ana@Correo.es',
    telefono: '+34 600 000 000',
    referencia: 'REF-05',
    mensaje: '=HYPERLINK("http://evil")\n<script>alert(1)</script>'
  });
  assert.equal(res.ok, true);
  assert.equal(res.version, APPS_SCRIPT_VERSION);
  assert.equal(res.saved, true);
  assert.equal(res.emailSent, true);
  assert.match(res.id, /^MSG-[A-Z0-9]{10}$/);

  const sh = h.ss.getSheetByName('Consultas');
  assert.ok(sh, 'Crea la pestaña Consultas');
  const row = sh.getRange(2, 1, 1, 10).getValues()[0];
  assert.equal(row[2], 'Consulta rápida');
  assert.equal(row[4], 'ana@correo.es');
  assert.equal(String(row[7]).startsWith("'="), true, 'Neutraliza fórmulas en Sheets');
  assert.equal(row[9], 'Pendiente');

  assert.equal(h.sentEmails.length, 1);
  const mail = h.sentEmails[0];
  assert.equal(mail.to, 'deltacor.properties@gmail.com');
  assert.equal(mail.replyTo, 'ana@correo.es');
  assert.equal(mail.htmlBody.includes('<script>'), false, 'El HTML del aviso va escapado');
  assert.equal(mail.htmlBody.includes('&lt;script&gt;'), true);
  assert.equal(/[\r\n]/.test(mail.subject), false);

  // Consultas no es una hoja de promoción: nunca recibe candidaturas ni aparece en promoSheets
  assert.deepEqual(h.callGet().promoSheets, ['Residencial Cadmia']);
  assert.equal(h.callGet().contactEnabled, true);
});

test('v4.9 contact_message: valida datos, limita abusos y reserva cuota de correo para candidatos', () => {
  const h = createAppsScriptHarness();
  const base = { action: 'contact_message', nombre: 'Luis', email: 'luis@correo.es', mensaje: 'Hola, me interesa' };
  assert.equal(h.callPost({ ...base, email: 'no-es-email' }).error, 'invalid_email');
  assert.equal(h.callPost({ ...base, nombre: 'L' }).error, 'invalid_name');
  assert.equal(h.callPost({ ...base, mensaje: ' ' }).error, 'invalid_message');
  assert.equal(h.callPost({ ...base, tipo: 'loquesea' }).ok, true, 'Tipo desconocido se trata como consulta');
  assert.equal(h.callPost(base).ok, true);
  assert.equal(h.callPost(base).ok, true);
  const limited = h.callPost(base);
  assert.equal(limited.ok, false);
  assert.equal(limited.error, 'rate_limited', 'Máximo 3 mensajes por correo cada 10 minutos');

  // Candidatura: solo aviso por email (ya se guarda en su pestaña de promoción)
  const h2 = createAppsScriptHarness();
  const cand = h2.callPost({ ...base, tipo: 'candidatura', referencia: 'SOL-ABC123' });
  assert.equal(cand.ok, true);
  assert.equal(cand.saved, false);
  assert.equal(cand.emailSent, true);
  assert.equal(h2.ss.getSheetByName('Consultas'), null);

  // Con poca cuota de correo: la consulta se guarda pero no se envía aviso (reserva para candidatos)
  const h3 = createAppsScriptHarness({ dailyMailQuota: 15 });
  const lowQuota = h3.callPost({ ...base, tipo: 'chat' });
  assert.equal(lowQuota.ok, true);
  assert.equal(lowQuota.saved, true);
  assert.equal(lowQuota.emailSent, false);
  assert.equal(h3.sentEmails.length, 0);
  // Y si además es una candidatura (no se guarda en Consultas), se informa de que no se entregó
  assert.equal(h3.callPost({ ...base, email: 'otra@correo.es', tipo: 'candidatura' }).error, 'not_delivered');

  // Caché caída: falla cerrado (no se puede evadir la cuota)
  const h4 = createAppsScriptHarness({ cacheBroken: true });
  assert.equal(h4.callPost(base).error, 'rate_limited');
});

const BREVO_PROPS = {
  BREVO_API_KEY: 'clave-valida-de-prueba-123456',
  BREVO_SENDER_EMAIL: 'candidaturas@deltacor.es',
  BREVO_REPLY_TO: 'info@deltacor.es'
};

test('Brevo: con clave y remitente, los correos de estado salen por Brevo desde el dominio (y nunca por Gmail)', () => {
  const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, scriptProps: BREVO_PROPS });
  const res = h.callPost({
    action: 'send_status_email', idToken: VALID_TOKEN_BOOTSTRAP,
    to: 'candidato@gmail.com', status: 'Aprobado', candidateName: 'Ana', solId: 'SOL-ABC123', unitRef: 'REF-05'
  });
  assert.equal(res.ok, true);
  assert.equal(res.via, 'brevo');
  assert.equal(h.sentEmails.length, 0, 'Gmail no se usa');
  const req = h.brevoRequests.find(r => r.url === 'https://api.brevo.com/v3/smtp/email');
  assert.ok(req);
  assert.equal(req.opts.headers['api-key'], BREVO_PROPS.BREVO_API_KEY);
  assert.deepEqual(req.payload.sender, { email: 'candidaturas@deltacor.es', name: 'Deltacor Properties' });
  assert.deepEqual(req.payload.to, [{ email: 'candidato@gmail.com' }]);
  assert.deepEqual(req.payload.replyTo, { email: 'info@deltacor.es' }, 'Las respuestas llegan al buzón de OVH');
  assert.match(req.payload.subject, /pre-aprobada/);
  assert.ok(req.payload.htmlContent.length > 100 && req.payload.textContent.length > 20);
  // La clave nunca aparece en respuestas públicas
  assert.equal(JSON.stringify(res).includes(BREVO_PROPS.BREVO_API_KEY), false);
  const info = h.callGet();
  assert.equal(info.mailProvider, 'brevo');
  assert.equal(JSON.stringify(info).includes(BREVO_PROPS.BREVO_API_KEY), false);
});

test('Brevo: si falla (401/500) el correo sale por Gmail; sin configurar se usa Gmail como siempre', () => {
  for (const code of [401, 500]) {
    const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, scriptProps: BREVO_PROPS, brevoResponseCode: code });
    const res = h.callPost({ action: 'send_status_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'candidato@gmail.com', status: 'En revisión' });
    assert.equal(res.ok, true);
    assert.equal(res.via, 'gmail', `Respaldo tras HTTP ${code}`);
    assert.equal(h.sentEmails.length, 1);
    assert.equal(h.sentEmails[0].replyTo, 'info@deltacor.es', 'El respaldo mantiene la respuesta al buzón del dominio');
  }
  // Sin remitente (dominio aún no verificado) → Gmail, aunque haya clave
  const noSender = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, scriptProps: { BREVO_API_KEY: BREVO_PROPS.BREVO_API_KEY } });
  const r2 = noSender.callPost({ action: 'send_status_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'candidato@gmail.com', status: 'En revisión' });
  assert.equal(r2.via, 'gmail');
  assert.equal(noSender.brevoRequests.length, 0);
  assert.equal(noSender.callGet().mailProvider, 'gmail');
  // Sin nada configurado
  const plain = createAppsScriptHarness({ tokenUsers: BASE_TOKENS });
  assert.equal(plain.callPost({ action: 'send_status_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'candidato@gmail.com', status: 'Rechazada' }).via, 'gmail');
});

test('Brevo: avisos a suscriptores con baja (List-Unsubscribe) y consultas sin depender de la cuota de Gmail', () => {
  const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, scriptProps: BREVO_PROPS, dailyMailQuota: 0 });
  const alert = h.callPost({ action: 'send_alert_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'sub@gmail.com', nombre: 'Luis', message: 'Nueva promoción disponible' });
  assert.equal(alert.ok, true, 'Con Brevo no bloquea la cuota agotada de Gmail');
  assert.equal(alert.via, 'brevo');
  const req = h.brevoRequests.find(r => r.payload && r.payload.to[0].email === 'sub@gmail.com');
  assert.match(req.payload.headers['List-Unsubscribe'], /^<mailto:info@deltacor\.es\?subject=BAJA/);
  assert.match(req.payload.htmlContent, /darte de baja/);

  const contact = h.callPost({ action: 'contact_message', nombre: 'Marta', email: 'marta@correo.es', mensaje: 'Hola' });
  assert.equal(contact.emailSent, true, 'La reserva de cuota de Gmail no aplica con Brevo');
  const creq = h.brevoRequests.find(r => r.payload && r.payload.replyTo && r.payload.replyTo.email === 'marta@correo.es');
  assert.ok(creq, 'El aviso interno de consulta responde directamente al cliente');
  assert.equal(creq.payload.to[0].email, 'deltacor.properties@gmail.com');

  // Sin Brevo y con la cuota de Gmail agotada se mantiene el comportamiento anterior
  const g = createAppsScriptHarness({ tokenUsers: BASE_TOKENS, dailyMailQuota: 0 });
  assert.equal(g.callPost({ action: 'send_alert_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'sub@gmail.com', message: 'x' }).error, 'mail_quota_exceeded');
});

test('autorizarPermisos comprueba la clave de Brevo sin mostrarla', () => {
  const ok = createAppsScriptHarness({ scriptProps: BREVO_PROPS });
  const r1 = ok.sandbox.autorizarPermisos();
  assert.match(r1.brevo, /clave OK · remitente candidaturas@deltacor\.es/);
  assert.equal(JSON.stringify(r1).includes(BREVO_PROPS.BREVO_API_KEY), false);
  const bad = createAppsScriptHarness({ scriptProps: { BREVO_API_KEY: 'otra-clave-incorrecta-000000' } });
  assert.match(bad.sandbox.autorizarPermisos().brevo, /401/);
  const none = createAppsScriptHarness();
  assert.match(none.sandbox.autorizarPermisos().brevo, /sin configurar/);
  const inactive = createAppsScriptHarness({ scriptProps: { BREVO_API_KEY: 'clave-cuenta-sin-activar-123' } });
  const r403 = inactive.sandbox.autorizarPermisos().brevo;
  assert.match(r403, /403/);
  assert.match(r403, /motivo de Brevo: «permission_denied: Your account is not activated»/);
  assert.equal(r403.includes('clave-cuenta-sin-activar-123'), false);
  const noSender = createAppsScriptHarness({ scriptProps: { BREVO_API_KEY: BREVO_PROPS.BREVO_API_KEY } });
  assert.match(noSender.sandbox.autorizarPermisos().brevo, /FALTA BREVO_SENDER_EMAIL/);
});

test('v5.0 correos de visitas: invitación con días libres, confirmación y gracias; etiquetas Preaprobado/Alquilada', () => {
  const h = createAppsScriptHarness({ tokenUsers: BASE_TOKENS });
  const base = { action: 'send_status_email', idToken: VALID_TOKEN_BOOTSTRAP, to: 'ana@correo.es', candidateName: 'Ana', unitRef: 'SER-01', promoName: 'Residencial SERENCOR', portalUrl: 'https://www.deltacor.es/#area-clientes/visitas' };
  const inv = h.callPost({ ...base, status: 'Programar visita', visitDays: ['Jueves, 10 de diciembre: 10:00, 10:30', '<script>x</script>'] });
  assert.equal(inv.ok, true);
  let mail = h.sentEmails.at(-1);
  assert.match(mail.subject, /Programa tu visita/);
  assert.match(mail.htmlBody, /Jueves, 10 de diciembre: 10:00, 10:30/);
  assert.equal(mail.htmlBody.includes('<script>'), false, 'Los días van escapados');
  assert.match(mail.htmlBody, /Elegir día y hora/);
  assert.match(mail.body, /Días con horarios libres/);

  h.callPost({ ...base, status: 'Visita programada', visitSlot: 'Jueves, 10 de diciembre · 10:30', visitAddress: 'Calle Mayor 1, Móstoles' });
  mail = h.sentEmails.at(-1);
  assert.match(mail.subject, /Visita confirmada · Jueves, 10 de diciembre · 10:30/);
  assert.match(mail.htmlBody, /Calle Mayor 1, Móstoles/);

  h.callPost({ ...base, status: 'Visita realizada' });
  assert.match(h.sentEmails.at(-1).subject, /Gracias por tu visita/);

  h.callPost({ ...base, status: 'Aprobado' });
  assert.match(h.sentEmails.at(-1).htmlBody, />Preaprobado</);
  h.callPost({ ...base, status: 'Vendido' });
  assert.match(h.sentEmails.at(-1).htmlBody, />Alquilada</);
  assert.equal(h.callGet().visitsEnabled, true);
});

test('v5.0 visit_notify: confirma la reserva al candidato y avisa al equipo, solo con su propia invitación', () => {
  const ANA_TOKEN = 'T'.repeat(64);
  const tokenUsers = { ...BASE_TOKENS, [ANA_TOKEN]: { localId: 'u-ana', email: 'ana@correo.es', emailVerified: true } };
  const docs = {
    'SOL-1_SER-01': { email: 'ana@correo.es', status: 'booked', nombre: 'Ana', ref: 'SER-01', unitLabel: 'SER-01 · Residencial SERENCOR', slotLabel: 'Jueves, 10 de diciembre · 10:30' },
    'SOL-2_SER-02': { email: 'luis@correo.es', status: 'booked', nombre: 'Luis', ref: 'SER-02', unitLabel: 'SER-02', slotLabel: 'x' },
    'SOL-3_SER-03': { email: 'ana@correo.es', status: 'pending', nombre: 'Ana', ref: 'SER-03', unitLabel: 'SER-03', slotLabel: '' }
  };
  const h = createAppsScriptHarness({ tokenUsers, visitInviteDocs: docs });
  const ok = h.callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-1_SER-01', event: 'booked', portalUrl: 'https://www.deltacor.es/#area-clientes/visitas' });
  assert.equal(ok.ok, true);
  assert.equal(h.sentEmails.length, 2, 'Confirmación al candidato + aviso al equipo');
  assert.equal(h.sentEmails[0].to, 'ana@correo.es');
  assert.match(h.sentEmails[0].subject, /Visita confirmada · Jueves, 10 de diciembre · 10:30/);
  assert.equal(h.sentEmails[1].to, 'deltacor.properties@gmail.com');
  assert.equal(h.sentEmails[1].replyTo, 'ana@correo.es');

  // Cancelación coherente con el estado (pendiente tras cancelar)
  assert.equal(h.callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-3_SER-03', event: 'cancelled' }).ok, true);
  // Intentos de abuso (cada uno con un entorno nuevo: hay un límite de 3 avisos por persona cada 10 min)
  const fresh = () => createAppsScriptHarness({ tokenUsers, visitInviteDocs: docs });
  assert.equal(fresh().callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-2_SER-02', event: 'booked' }).error, 'invite_not_found', 'Invitación de otra persona: Firestore la deniega');
  assert.equal(fresh().callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-3_SER-03', event: 'booked' }).error, 'state_mismatch');
  assert.equal(fresh().callPost({ action: 'visit_notify', idToken: 'falso-' + 'x'.repeat(60), inviteId: 'SOL-1_SER-01', event: 'booked' }).error, 'auth_required');
  assert.equal(fresh().callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: '../../admins', event: 'booked' }).error, 'invalid_invite');
  assert.equal(fresh().callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-1_SER-01', event: 'hack' }).error, 'invalid_event');
  // Límite anti-abuso: a partir del 4.º aviso en 10 minutos se bloquea
  const rl = fresh();
  for (let i = 0; i < 3; i++) rl.callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-1_SER-01', event: 'booked' });
  assert.equal(rl.callPost({ action: 'visit_notify', idToken: ANA_TOKEN, inviteId: 'SOL-1_SER-01', event: 'booked' }).error, 'rate_limited');
});
