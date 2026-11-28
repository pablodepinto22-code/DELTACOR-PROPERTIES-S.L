import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

test('firestore.rules uses rules_version 2 and denies everything by default', () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match\s*\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
});

test('firestore.rules requires verified email, supports Custom Claims, and excludes legacy admin@invercor.es', () => {
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /function\s+hasAdminClaim\(\)/);
  assert.match(rules, /request\.auth\.token\.admin\s*==\s*true/);
  assert.match(rules, /function\s+isAdmin\(\)\s*\{\s*return\s+hasAdminClaim\(\)/);
  assert.match(rules, /'deltacor\.properties@gmail\.com'/);
  assert.match(rules, /'estrella\.deltacorproperties@gmail\.com'/);
  assert.equal(rules.toLowerCase().includes('admin@invercor.es'), false, 'Legacy admin@invercor.es must not exist in firestore.rules');
});

test('firestore.rules prevents non-admins from escalating or enumerating /admins', () => {
  const adminsBlock = rules.match(/match\s+\/admins\/\{adminEmail\}\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.ok(adminsBlock.length > 0, 'Missing /admins match block');
  assert.match(adminsBlock, /allow list:\s*if isAdmin\(\);/);
  assert.match(adminsBlock, /allow create, update, delete:\s*if isAdmin\(\);/);
  assert.match(adminsBlock, /allow get:\s*if isAdmin\(\)\s*\|\|\s*\(isSignedIn\(\)\s*&&\s*userEmail\(\)\s*==\s*adminEmail\.lower\(\)\);/);
});

test('firestore.rules enforces ownerUid, verified-email match, non-self-approval, and admin-only updates on /solicitudes', () => {
  const solBlock = rules.match(/match\s+\/solicitudes\/\{solId\}\s*\{[\s\S]*?allow update, delete:\s*if isAdmin\(\);\s*\}/)?.[0] || '';
  assert.ok(solBlock.length > 0, 'Missing /solicitudes match block');
  assert.match(solBlock, /allow get:/);
  assert.match(solBlock, /allow list:/);
  assert.match(solBlock, /resource\.data\.ownerUid\s*==\s*request\.auth\.uid/);
  assert.match(solBlock, /request\.resource\.data\.ownerUid\s*==\s*request\.auth\.uid/);
  assert.match(solBlock, /request\.resource\.data\.email\s*==\s*userEmail\(\)/);
  assert.match(solBlock, /!\('ownerUid' in request\.resource\.data\)/);
  assert.match(solBlock, /isValidEmailField\(request\.resource\.data\.email\)/);
  assert.match(solBlock, /allow update, delete:\s*if isAdmin\(\);/);
  // No self-approval states in validSelItem
  assert.match(rules, /item\.estado\s+in\s+\['En estudio',\s*'En revisión'\]/);
});

test('firestore.rules protects /suscriptores and /config/general', () => {
  const subBlock = rules.match(/match\s+\/suscriptores\/\{subId\}\s*\{[\s\S]*?request\.resource\.data\.estado\s*==\s*'Activo'[\s\S]*?\}/)?.[0] || '';
  assert.ok(subBlock.length > 0, 'Missing /suscriptores match block');
  assert.match(subBlock, /allow read, update, delete:\s*if isAdmin\(\);/);
  assert.match(subBlock, /isValidEmailField\(request\.resource\.data\.email\)/);

  const cfgBlock = rules.match(/match\s+\/config\/\{docId\}\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.match(cfgBlock, /allow read:\s*if docId == 'siteContent'\s*\|\|\s*isAdmin\(\);/);
  assert.match(cfgBlock, /allow write:\s*if isAdmin\(\);/);
});
