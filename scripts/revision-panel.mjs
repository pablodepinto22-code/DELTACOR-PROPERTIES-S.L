#!/usr/bin/env node
/* ==========================================================================
   Recorrido del panel de administración en local (no toca datos reales)
   La usa el chat de mantenimiento (MANTENIMIENTO.md, paso 6). Sirve dist/ con Playwright
   (context.route), simula una sesión de administrador y abre las pestañas de #admin en
   escritorio y móvil buscando errores de JavaScript, pestañas vacías y desbordes.
   - Bloquea Firebase (googleapis.com, firebaseio, firebaseapp), Apps Script y Web3Forms:
     el panel trabaja con los datos de ejemplo y no se envía ningún correo.
   - Necesita dist/ (lo genera `npm test` o `node scripts/build-static.mjs`).
   Uso:
     node scripts/revision-panel.mjs [--capturas=carpeta]
   Código de salida: 0 sin errores · 1 hay algún ✖
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://panel.deltacor.test';

// Mismas pestañas que ALLOWED_ADMIN_TABS en assets/js/admin.js (lo comprueba tests/revision-panel.test.mjs)
export const ADMIN_TABS = Object.freeze([
  'promociones', 'inventario', 'candidatos', 'visitas', 'archivo', 'suscriptores', 'qrs', 'blog', 'web', 'usuarios', 'config'
]);

// Nada de Firestore, Auth, Apps Script ni Web3Forms (las fuentes de Google también caen: no importa)
export const BLOCKED_RE = /googleapis\.com|firebaseio|firebaseapp|script\.google|web3forms/i;

// Sesión de administrador simulada. Hacen falta los dos cambios: si solo se toca isVerifiedAdmin,
// Firebase Auth llama a setSession(null) al arrancar y el panel falla al leer el correo del usuario.
export const ADMIN_HOOKS = Object.freeze([
  ['function isVerifiedAdmin() {', 'function isVerifiedAdmin() { return true;'],
  ['function setSession(user, opts = {}) {', "function setSession(user, opts = {}) { user = { uid: 'prueba-panel', email: 'admin@prueba.test', name: 'Admin Prueba', role: 'admin', emailVerified: true };"]
]);

// Módulo de la web con isVerifiedAdmin y setSession
export const SESSION_MODULE = 'assets/js/app/sesion.js';

export function simulateAdmin(sessionJs) {
  let out = String(sessionJs);
  for (const [from, to] of ADMIN_HOOKS) {
    if (out.split(from).length !== 2) throw new Error(`No se encuentra una sola vez «${from}» en ${SESSION_MODULE}: actualiza ADMIN_HOOKS`);
    out = out.replace(from, to);
  }
  return out;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain', '.pdf': 'application/pdf'
};

async function main() {
  const args = process.argv.slice(2);
  const SHOTS = (args.find(a => a.startsWith('--capturas=')) || '').slice('--capturas='.length);
  const DIST = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(DIST, 'assets/js/app.js'))) {
    console.log('✖ Falta dist/: ejecuta antes `npm test` o `node scripts/build-static.mjs`');
    process.exit(1);
  }
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
    console.log('✖ Playwright no está disponible');
    process.exit(1);
  }
  const sessionJs = simulateAdmin(fs.readFileSync(path.join(DIST, SESSION_MODULE), 'utf8'));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  let bad = 0;
  const browser = await chromium.launch();
  try {
    for (const [name, vp] of [['escritorio', { width: 1366, height: 900 }], ['móvil', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, locale: 'es-ES' });
      await ctx.addInitScript(() => { try { localStorage.setItem('inv-ck', 'necessary'); } catch (e) { /* nada */ } });
      await ctx.route('**/*', route => {
        const url = new URL(route.request().url());
        if (BLOCKED_RE.test(url.hostname)) return route.abort();
        if (url.origin !== ORIGIN) return route.continue();
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        const file = path.join(DIST, rel);
        if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: 'Not Found' });
        const body = rel === `/${SESSION_MODULE}` ? sessionJs : fs.readFileSync(file);
        return route.fulfill({ status: 200, body, headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
      });
      const page = await ctx.newPage();
      let problems = [];
      page.on('pageerror', e => problems.push(`error JS: ${String(e.message).slice(0, 140)}`));
      page.on('console', m => {
        // Los fallos de red de lo bloqueado (Firestore, Auth, Apps Script, fuentes) son esperables
        if (m.type() === 'error' && !/ERR_FAILED|net::|Failed to load resource|firestore|firebase|identitytoolkit|auth\//i.test(m.text())) problems.push(`consola: ${m.text().slice(0, 140)}`);
      });
      page.on('response', r => { if (r.url().startsWith(ORIGIN) && r.status() >= 400) problems.push(`${r.status()} ${r.url().replace(ORIGIN, '')}`); });
      await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(2500);
      for (const tab of ADMIN_TABS) {
        problems = [];
        await page.evaluate(t => { location.hash = `#admin/${t}`; }, tab);
        await page.waitForTimeout(1200);
        const state = await page.evaluate(() => {
          const view = document.querySelector('.view.on');
          return {
            admin: view?.id === 'v-admin',
            empty: !(view?.innerText || '').trim(),
            overflow: document.documentElement.scrollWidth - window.innerWidth
          };
        }).catch(() => ({ admin: false, empty: true, overflow: 0 }));
        if (!state.admin) problems.push('no se abre el panel (¿ha cambiado la sesión simulada?)');
        else if (state.empty) problems.push('la pestaña sale vacía');
        if (state.overflow > 2) problems.push(`se desborda ${state.overflow}px en horizontal`);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-${name === 'móvil' ? 'movil' : 'escritorio'}-${tab}.png`) });
        const uniq = [...new Set(problems)];
        if (uniq.length) { bad++; console.log(`  ✖ ${name} · ${tab}: ${uniq.slice(0, 4).join(' | ')}`); } else console.log(`  ✔ ${name} · ${tab}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`\nPanel: ${ADMIN_TABS.length * 2 - bad} ✔ · ${bad} ✖`);
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => { console.log(`✖ ${e.message || e}`); process.exit(1); });
}
