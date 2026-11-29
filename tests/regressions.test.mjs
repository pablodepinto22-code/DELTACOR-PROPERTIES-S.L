import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEsDateMs } from '../src/security.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('parseEsDateMs entiende el formato corto de suscriptores (año de 2 cifras)', () => {
  const short = new Date(2026, 10, 29, 16, 1).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  assert.equal(new Date(parseEsDateMs(short)).getUTCFullYear(), 2026);
  assert.equal(parseEsDateMs('29/11/26, 16:01'), Date.UTC(2026, 10, 29, 16, 1));
  assert.equal(parseEsDateMs('29/11/2026, 16:01:52'), Date.UTC(2026, 10, 29, 16, 1, 52));
  assert.ok(parseEsDateMs('01/12/26, 09:00') > parseEsDateMs('30/11/26, 23:59'));
  assert.equal(parseEsDateMs('basura'), 0);
});

test('Google: no hay await entre el clic y signInWithPopup (Safari/Firefox bloquean el popup)', () => {
  const fn = html
    .slice(html.indexOf('async function signInWithGoogle('), html.indexOf('const res = await signInWithPopup(fbAuth, provider)'))
    .replace(/\/\/.*$/gm, '');
  assert.ok(fn.length > 0 && fn.length < 600, 'No se encontró signInWithGoogle');
  assert.equal(/\bawait\b/.test(fn), false, 'No debe haber ningún await antes de abrir el popup de Google');
  assert.match(html, /const AUTH_PERSISTENCE_READY = configurePersistentAuth\(\);/);
});

test('promoName de la candidatura respeta el límite de 200 caracteres de firestore.rules', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.match(rules, /promoName\.size\(\) <= 200/);
  assert.match(html, /payload\.promoName = String\(getSolPromoLabel\(payload\) \|\| ''\)\.slice\(0, 200\);/);
});
