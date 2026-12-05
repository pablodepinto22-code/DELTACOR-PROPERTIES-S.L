import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_TABS, BLOCKED_RE, ADMIN_HOOKS, SESSION_MODULE, simulateAdmin } from '../scripts/revision-panel.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('revisión del panel: la sesión simulada encaja con el módulo de sesión (isVerifiedAdmin y setSession)', () => {
  const app = read(SESSION_MODULE);
  for (const [from] of ADMIN_HOOKS) assert.equal(app.split(from).length, 2, `«${from}» debe aparecer una vez en ${SESSION_MODULE}`);
  const out = simulateAdmin(app);
  assert.ok(out.includes('function isVerifiedAdmin() { return true;'));
  assert.match(out, /function setSession\(user, opts = \{\}\) \{ user = \{[^}]*role: 'admin', emailVerified: true \};/);
  assert.throws(() => simulateAdmin('function isVerifiedAdmin() {}'), /setSession/);
});

test('revisión del panel: recorre todas las pestañas de #admin', () => {
  const m = read('assets/js/admin.js').match(/const ALLOWED_ADMIN_TABS = new Set\(\[([^\]]+)\]\)/);
  assert.ok(m, 'ALLOWED_ADMIN_TABS en admin.js');
  const tabs = [...m[1].matchAll(/'([a-z]+)'/g)].map(x => x[1]);
  assert.deepEqual([...ADMIN_TABS].sort(), tabs.sort());
});

test('revisión del panel: bloquea Firebase, Apps Script y Web3Forms (sin datos reales ni correos)', () => {
  for (const host of ['firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com', 'deltacor-properties.firebaseapp.com',
    'x.firebaseio.com', 'script.google.com', 'api.web3forms.com']) assert.ok(BLOCKED_RE.test(host), host);
  for (const host of ['www.gstatic.com', 'panel.deltacor.test']) assert.ok(!BLOCKED_RE.test(host), host);
  assert.ok(read('package.json').includes('node --check scripts/revision-panel.mjs'), 'lint del script');
});
