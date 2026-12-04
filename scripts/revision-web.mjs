#!/usr/bin/env node
/* ==========================================================================
   Revisión de la web en producción (solo lectura, no cambia nada)
   La usa el chat de mantenimiento (MANTENIMIENTO.md). Comprueba:
     1. Web: portada, www → deltacor.es, cabeceras de seguridad, sitemap, robots y páginas SEO
     2. Publicación: lo que hay en deltacor.es coincide con la rama main
     3. Datos públicos de Firestore: viviendas, promociones, archivos de R2 rotos, modelos 3D, textos
     4. Apps Script (versión y envío por Brevo) y registros DNS del correo
     5. (--navegador) Recorrido real con Chromium en escritorio y móvil: errores de JavaScript y recursos rotos
   Uso:
     node scripts/revision-web.mjs [--navegador] [--capturas=carpeta]
   Código de salida: 0 sin errores (puede haber avisos) · 1 hay algún ✖
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { FIREBASE_CONFIG, DEFAULT_INTEGRATIONS } from '../src/config.js';
import { PUBLIC_COLLECTIONS, restDocToEntry, collectFileRefs } from '../src/backup.js';
import { parseModel3dText, normalizeModel3dRef } from '../src/model3d.js';
import { APPS_SCRIPT_VERSION } from '../src/apps-script-template.js';
import { getLegalDoc } from '../src/security.js';
import { ensureProxyEnv, pagesDeployments, listR2Objects } from './cloudflare-api.mjs';

ensureProxyEnv();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://deltacor.es';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const args = process.argv.slice(2);
const WITH_BROWSER = args.includes('--navegador');
const SHOTS = (args.find(a => a.startsWith('--capturas=')) || '').slice('--capturas='.length);

const counts = { ok: 0, warn: 0, bad: 0 };
const ok = msg => { counts.ok++; console.log(`  ✔ ${msg}`); };
const warn = msg => { counts.warn++; console.log(`  ⚠ ${msg}`); };
const bad = msg => { counts.bad++; console.log(`  ✖ ${msg}`); };
const section = t => console.log(`\n== ${t} ==`);
const list = (arr, n = 8) => arr.slice(0, n).join(', ') + (arr.length > n ? ` y ${arr.length - n} más` : '');

async function get(url, opts = {}) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { redirect: opts.redirect || 'follow', method: opts.method || 'GET', signal: AbortSignal.timeout(opts.timeoutMs || 30000), headers: { 'user-agent': 'deltacor-revision/1', ...(opts.headers || {}) } });
      if (res.status >= 500 && i < 2) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 700 * 2 ** i)); }
  }
  throw last;
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}
const daysAgo = isoDay => Math.round((Date.now() - Date.parse(`${isoDay}T12:00:00Z`)) / 86400000);

async function checkWeb() {
  section('1. Web');
  const t0 = Date.now();
  const home = await get(`${SITE}/`);
  const html = await home.text();
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (home.ok && /Deltacor/i.test(html)) ok(`Portada responde (${home.status}, ${secs} s)`); else bad(`Portada: HTTP ${home.status}`);
  if (Number(secs) > 4) warn(`La portada tarda ${secs} s en responder`);
  const h = home.headers;
  const need = { 'content-security-policy': 'CSP', 'strict-transport-security': 'HSTS', 'x-content-type-options': 'nosniff', 'referrer-policy': 'Referrer-Policy', 'x-frame-options': 'X-Frame-Options' };
  const missing = Object.entries(need).filter(([k]) => !h.get(k)).map(([, v]) => v);
  if (missing.length) bad(`Faltan cabeceras de seguridad: ${missing.join(', ')} (revisa _headers)`); else ok('Cabeceras de seguridad presentes (CSP, HSTS, nosniff, Referrer-Policy, X-Frame-Options)');
  try {
    const www = await get('https://www.deltacor.es/', { redirect: 'manual' });
    const loc = www.headers.get('location') || '';
    if ([301, 308].includes(www.status) && loc.startsWith(SITE)) ok(`www.deltacor.es redirige a deltacor.es (${www.status})`); else warn(`www.deltacor.es: HTTP ${www.status} → ${loc || '(sin redirección)'}`);
  } catch (e) { warn(`www.deltacor.es no responde: ${e.message}`); }
  const robots = await get(`${SITE}/robots.txt`);
  const robotsTxt = await robots.text();
  if (robots.ok && /sitemap/i.test(robotsTxt)) ok('robots.txt con enlace al sitemap'); else warn(`robots.txt: HTTP ${robots.status}${/sitemap/i.test(robotsTxt) ? '' : ' (sin sitemap)'}`);
  const sm = await get(`${SITE}/sitemap.xml`);
  const xml = await sm.text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const lastmods = [...xml.matchAll(/<lastmod>(\d{4}-\d{2}-\d{2})/g)].map(m => m[1]).sort();
  const newest = lastmods[lastmods.length - 1] || '';
  if (!sm.ok || !locs.length) bad(`sitemap.xml: HTTP ${sm.status}, ${locs.length} direcciones`);
  else if (!newest || daysAgo(newest) > 2) warn(`sitemap.xml con ${locs.length} direcciones, pero la última actualización es ${newest || 'desconocida'}: la reconstrucción diaria puede estar fallando (revisa GitHub Actions y Cloudflare)`);
  else ok(`sitemap.xml: ${locs.length} direcciones, reconstruido el ${newest} (la reconstrucción diaria funciona)`);
  const pages = await mapLimit(locs, 4, async u => { try { const r = await get(u); return { u, s: r.status }; } catch (e) { return { u, s: e.message }; } });
  const broken = pages.filter(p => p.s !== 200);
  if (broken.length) bad(`Páginas del sitemap que no responden 200: ${list(broken.map(p => `${p.u.replace(SITE, '')} (${p.s})`))}`); else if (locs.length) ok(`Las ${locs.length} páginas del sitemap responden 200`);
  const nf = await get(`${SITE}/esta-pagina-no-existe-${Date.now()}`);
  if (nf.status === 404) ok('Una dirección inexistente devuelve 404'); else warn(`Una dirección inexistente devuelve ${nf.status} (debería ser 404)`);
}

async function checkDeploy() {
  section('2. Publicación');
  let ref = 'origin/main';
  try { execFileSync('git', ['-C', ROOT, 'fetch', '-q', 'origin', 'main'], { stdio: 'ignore', timeout: 60000 }); } catch { /* sin red a GitHub: se compara con lo que haya */ }
  const files = ['src/security.js', 'src/config.js', 'src/model3d.js', 'src/visits.js', 'assets/css/styles.css'];
  const diff = [];
  for (const f of files) {
    let local;
    try { local = execFileSync('git', ['-C', ROOT, 'show', `${ref}:${f}`], { encoding: 'utf8', maxBuffer: 20e6 }); } catch {
      try { ref = 'HEAD'; local = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    }
    const live = await (await get(`${SITE}/${f}?revision=${Date.now()}`)).text();
    if (live !== local) diff.push(f);
  }
  if (diff.length) warn(`Lo publicado no coincide con ${ref} en: ${diff.join(', ')}. Si se acaba de fusionar un PR, espera unos minutos; si no, revisa la última publicación en Cloudflare Pages`);
  else ok(`Lo publicado en deltacor.es coincide con ${ref}`);
  let deps = null;
  try { deps = await pagesDeployments(); } catch (e) { warn(`No se pudieron leer los despliegues de Cloudflare Pages (${e.message})`); return; }
  if (!deps) { warn('Sin acceso de lectura a Cloudflare: no se comprueban los despliegues (ver MANTENIMIENTO.md)'); return; }
  const prod = deps.filter(d => d.entorno === 'production');
  const last = prod[0];
  const failed = prod.filter(d => d.estado === 'failure');
  if (!last) warn('Cloudflare Pages no tiene despliegues de producción recientes');
  else if (last.estado === 'failure') bad(`El último despliegue de Cloudflare Pages (${last.fecha.slice(0, 16).replace('T', ' ')}) ha FALLADO en «${last.etapa}»: la web sigue con la versión anterior. Revisa el registro del build`);
  else ok(`Último despliegue de Cloudflare Pages: ${last.estado} (${last.fecha.slice(0, 16).replace('T', ' ')} UTC${last.mensaje ? ` · «${last.mensaje}»` : ''})`);
  if (failed.length && last?.estado !== 'failure') warn(`${failed.length} de los últimos ${prod.length} despliegues fallaron (el último fue bien): ${list(failed.map(d => d.fecha.slice(0, 10)), 4)}`);
}

async function listCollection(col) {
  const out = []; let token = '';
  do {
    const r = await get(`${FS_BASE}/${col}?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    (j.documents || []).forEach(d => out.push(restDocToEntry(d)));
    token = j.nextPageToken || '';
  } while (token);
  return out;
}

async function checkData() {
  section('3. Datos públicos (Firestore y R2)');
  const data = {};
  for (const c of PUBLIC_COLLECTIONS) {
    try { data[c] = await listCollection(c); } catch (e) { bad(`No se pudo leer ${c}: ${e.message}`); data[c] = []; }
  }
  let site = {};
  try { const r = await get(`${FS_BASE}/config/siteContent`); site = r.ok ? restDocToEntry(await r.json()).data : {}; } catch { site = {}; }
  const units = data.viviendas.map(e => e.data);
  const promos = data.promociones.map(e => ({ id: e.id, ...e.data }));
  const active = units.filter(u => u.active !== false);
  ok(`promociones ${promos.length} · viviendas ${units.length} (${active.length} activas) · consejos ${data.consejos.length}`);
  if (!active.length) warn('No hay ninguna vivienda activa: el catálogo público aparece vacío');
  const promoIds = new Set(promos.map(p => p.id));
  const orphans = units.filter(u => u.promoId && u.promoId !== 'sin-promocion' && !promoIds.has(u.promoId)).map(u => u.ref);
  if (orphans.length) warn(`Viviendas cuya promoción ya no existe: ${list(orphans)}`); else ok('Todas las viviendas apuntan a una promoción existente (o «sin promoción»)');
  const refs = units.map(u => String(u.ref || ''));
  const dup = refs.filter((r, i) => r && refs.indexOf(r) !== i);
  if (dup.length) bad(`Referencias de vivienda repetidas: ${list([...new Set(dup)])}`);
  const noPrice = active.filter(u => !(Number(u.r) > 0)).map(u => u.ref);
  if (noPrice.length) warn(`Viviendas activas sin renta: ${list(noPrice)}`);

  const files = collectFileRefs({ data, site });
  const res = await mapLimit(files, 6, async key => {
    // GET (no HEAD): las funciones de R2 solo atienden GET, igual que el navegador
    try { const r = await get(`${SITE}/${key}`); await r.arrayBuffer(); return { key, s: r.status }; } catch (e) { return { key, s: e.message }; }
  });
  const brokenFiles = res.filter(r => r.s !== 200);
  if (brokenFiles.length) bad(`Archivos de R2 que se usan pero no se pueden abrir: ${list(brokenFiles.map(r => `${r.key} (${r.s})`))}`);
  else ok(`Los ${files.length} archivos de R2 que se usan (fotos, planos, certificados, modelos 3D) se abren bien`);
  try {
    const r2 = await listR2Objects();
    if (r2) {
      const inData = new Set(files);
      const unused = r2.filter(o => !inData.has(o.key));
      const mb = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
      ok(`R2: ${r2.length} archivos (${mb(r2.reduce((n, o) => n + o.size, 0))}; la capa gratuita llega a 10 GB)${unused.length ? ` · ${unused.length} sin usar en ninguna vivienda (${mb(unused.reduce((n, o) => n + o.size, 0))}): no se borran sin permiso del propietario` : ''}`);
    }
  } catch (e) { warn(`No se pudo listar R2 (${e.message})`); }

  const modelKeys = [...new Set(units.map(u => normalizeModel3dRef(u.model3d)?.key).filter(Boolean))];
  const badModels = [];
  for (const key of modelKeys) {
    try {
      const r = await get(`${SITE}/${key}`);
      const v = parseModel3dText(await r.text());
      if (!r.ok || !v.ok) badModels.push(`${key} (${r.ok ? v.errors[0] : `HTTP ${r.status}`})`);
    } catch (e) { badModels.push(`${key} (${e.message})`); }
  }
  if (badModels.length) bad(`Modelos 3D asignados que no son válidos: ${list(badModels, 4)}`);
  else ok(`Modelos 3D asignados: ${modelKeys.length} válidos (${units.filter(u => u.model3d).length} viviendas con recorrido 3D)`);

  const legal = getLegalDoc(site);
  if (!legal.length) bad('El aviso legal está vacío');
  else ok(`Aviso legal: ${legal.length} títulos principales y ${legal.reduce((n, s) => n + s.items.filter(i => i.title).length, 0)} subtítulos`);
  const email = String(site.officeEmail || '');
  if (email && !/@deltacor\.es$/i.test(email)) warn(`El correo de contacto de la web es ${email} (se esperaba …@deltacor.es)`);
}

async function dns(name, type) {
  const r = await get(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`);
  const j = await r.json();
  return (j.Answer || []).map(a => String(a.data || '').replace(/^"|"$/g, '').replace(/" "/g, ''));
}

async function checkMailAndScript() {
  section('4. Apps Script y correo');
  try {
    const r = await get(DEFAULT_INTEGRATIONS.appsScriptUrl, { timeoutMs: 40000 });
    const j = await r.json();
    if (!j.ok) bad(`Apps Script responde con error: ${JSON.stringify(j).slice(0, 120)}`);
    else if (Number(j.version) < APPS_SCRIPT_VERSION) warn(`Apps Script publicado v${j.version}; la plantilla del repositorio es v${APPS_SCRIPT_VERSION}: hay que pegar la nueva versión (DEPLOYMENT.md)`);
    else if (j.mailProvider !== 'brevo') warn(`Apps Script v${j.version}, pero los correos salen por Gmail: revisa BREVO_API_KEY en las propiedades del script (CORREO.md)`);
    else ok(`Apps Script v${j.version} · correos vía Brevo desde el dominio`);
  } catch (e) {
    warn(`No se pudo comprobar Apps Script (${e.message}). Si en el panel hay otra URL guardada, compruébala desde Admin → Configuración → «Comprobar versión»`);
  }
  const checks = [
    ['MX', async () => { const mx = await dns('deltacor.es', 'MX'); return mx.some(x => /mx1\.mail\.ovh\.net/.test(x)) ? `MX de OVH (${mx.length})` : null; }],
    ['SPF', async () => {
      const spf = (await dns('deltacor.es', 'TXT')).filter(t => /^v=spf1/i.test(t));
      if (spf.length !== 1) return null;
      return /include:mx\.ovh\.com/.test(spf[0]) && /include:spf\.brevo\.com/.test(spf[0]) ? 'SPF único con OVH y Brevo' : null;
    }],
    ['DMARC', async () => ((await dns('_dmarc.deltacor.es', 'TXT')).some(t => /^v=DMARC1/i.test(t)) ? 'DMARC' : null)],
    ['DKIM Brevo', async () => ((await dns('brevo1._domainkey.deltacor.es', 'CNAME')).length && (await dns('brevo2._domainkey.deltacor.es', 'CNAME')).length ? 'DKIM de Brevo (2)' : null)],
    ['DKIM OVH', async () => ((await dns('ovhmo-selector-1._domainkey.deltacor.es', 'CNAME')).length && (await dns('ovhmo-selector-2._domainkey.deltacor.es', 'CNAME')).length ? 'DKIM de OVH (2)' : null)],
    ['brevo-code', async () => ((await dns('deltacor.es', 'TXT')).some(t => /^brevo-code:/.test(t)) ? 'verificación de Brevo' : null)],
    ['Search Console', async () => ((await dns('deltacor.es', 'TXT')).some(t => /^google-site-verification=/.test(t)) ? 'verificación de Google Search Console' : null)],
    ['SRV autodiscover', async () => ((await dns('_autodiscover._tcp.deltacor.es', 'SRV')).length ? 'SRV de autodiscover' : null)]
  ];
  const good = []; const missing = [];
  for (const [label, fn] of checks) {
    try { const r = await fn(); if (r) good.push(r); else missing.push(label); } catch { missing.push(`${label} (sin respuesta)`); }
  }
  if (good.length) ok(`DNS del correo: ${good.join(' · ')}`);
  if (missing.length) bad(`DNS: falta o ha cambiado ${missing.join(', ')}. Compara con CORREO.md. NO borres nada: avisa al propietario`);
}

async function checkBrowser() {
  section('5. Navegador (escritorio y móvil)');
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { warn('Playwright no está disponible: se omite el recorrido en navegador'); return; }
  const units = (await listCollection('viviendas').catch(() => [])).map(e => e.data).filter(u => u.active !== false);
  const ficha = units[0]?.ref ? `ficha/${encodeURIComponent(units[0].ref)}` : '';
  const routes = ['', 'viviendas', 'promociones', ficha, 'condiciones', 'quienes', 'consejos', 'contacto', 'privacidad', 'area-clientes'].filter((r, i) => i === 0 || r);
  const browser = await chromium.launch();
  try {
    for (const [name, vp] of [['escritorio', { width: 1366, height: 900 }], ['móvil', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, locale: 'es-ES' });
      await ctx.addInitScript(() => { try { localStorage.setItem('inv-ck', 'necessary'); } catch (e) { /* nada */ } });
      const page = await ctx.newPage();
      const problems = [];
      page.on('pageerror', e => problems.push(`error JS: ${String(e.message).slice(0, 140)}`));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_BLOCKED_BY_CLIENT|analytics|googletagmanager/i.test(m.text())) problems.push(`consola: ${m.text().slice(0, 140)}`); });
      page.on('response', r => { const u = r.url(); if (u.startsWith(SITE) && r.status() >= 400) problems.push(`${r.status()} ${u.replace(SITE, '')}`); });
      await page.goto(`${SITE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(4000);
      const visited = [];
      for (const r of routes) {
        await page.evaluate(h => { location.hash = h; }, r);
        await page.waitForTimeout(1300);
        const txt = await page.$eval('.view.on', e => e.innerText.trim().length).catch(() => 0);
        visited.push(`${r || 'inicio'}${txt ? '' : ' (vacía)'}`);
        if (!txt) problems.push(`la sección #${r || 'inicio'} sale vacía`);
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `${name === 'móvil' ? 'movil' : 'escritorio'}-${(r || 'inicio').replace(/[^a-z0-9-]+/gi, '_')}.png`) });
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
      if (overflow > 2) problems.push(`la página se desborda ${overflow}px en horizontal`);
      const uniq = [...new Set(problems)];
      if (uniq.length) bad(`${name}: ${list(uniq, 6)}`); else ok(`${name}: ${visited.length} secciones sin errores (${visited.join(', ')})`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(`Revisión de ${SITE} · ${new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}`);
for (const step of [checkWeb, checkDeploy, checkData, checkMailAndScript, ...(WITH_BROWSER ? [checkBrowser] : [])]) {
  try { await step(); } catch (e) { bad(`${step.name}: ${e.message || e}`); }
}
console.log(`\nResumen: ${counts.ok} ✔ · ${counts.warn} ⚠ · ${counts.bad} ✖`);
process.exit(counts.bad ? 1 : 0);
