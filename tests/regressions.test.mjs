import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEsDateMs } from '../src/security.js';
import { appSourceFiles, readAppSource } from './app-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'assets/css/styles.css'), 'utf8');
const appJs = readAppSource(ROOT);
const adminJs = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
const jsAll = `${appJs}\n${adminJs}`;

test('parseEsDateMs entiende el formato corto de suscriptores (año de 2 cifras)', () => {
  const short = new Date(2026, 10, 29, 16, 1).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  assert.equal(new Date(parseEsDateMs(short)).getUTCFullYear(), 2026);
  assert.equal(parseEsDateMs('29/11/26, 16:01'), Date.UTC(2026, 10, 29, 16, 1));
  assert.equal(parseEsDateMs('29/11/2026, 16:01:52'), Date.UTC(2026, 10, 29, 16, 1, 52));
  assert.ok(parseEsDateMs('01/12/26, 09:00') > parseEsDateMs('30/11/26, 23:59'));
  assert.equal(parseEsDateMs('basura'), 0);
});

test('Google: no hay await entre el clic y signInWithPopup (Safari/Firefox bloquean el popup)', () => {
  const fn = appJs
    .slice(appJs.indexOf('async function signInWithGoogle('), appJs.indexOf('const res = await signInWithPopup(fbAuth, provider)'))
    .replace(/\/\/.*$/gm, '');
  assert.ok(fn.length > 0 && fn.length < 600, 'No se encontró signInWithGoogle');
  assert.equal(/\bawait\b/.test(fn), false, 'No debe haber ningún await antes de abrir el popup de Google');
  assert.match(appJs, /const AUTH_PERSISTENCE_READY = configurePersistentAuth\(\);/);
});

test('promoName de la candidatura respeta el límite de 200 caracteres de firestore.rules', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.match(rules, /promoName\.size\(\) <= 200/);
  assert.match(appJs, /payload\.promoName = String\(getSolPromoLabel\(payload\) \|\| ''\)\.slice\(0, 200\);/);
});

test('formularios de contacto: Apps Script v4.9 primero y Web3Forms solo como respaldo', () => {
  const calls = (appJs.match(/\bsendContactMessage\(\{/g) || []).length;
  assert.equal(calls, 4, 'Consulta rápida, chat, lista de espera y aviso de candidatura usan sendContactMessage');
  // sendWeb3Forms solo se llama desde el respaldo de sendContactMessage y del alta de suscriptores
  const direct = (jsAll.match(/\bsendWeb3Forms\(/g) || []).length - 1; // menos la definición
  assert.equal(direct, 2);
  assert.match(appJs, /action: 'contact_message'/);
  // El aviso de candidatura por Apps Script no incluye el número de documento
  assert.match(appJs, /Documento: \$\{payload\.tipoDoc\} \(número completo en la hoja de candidaturas\)/);
});

test('fotos del panel: todas pasan por prepareImageForUpload (R2 si existe, si no el sistema actual)', () => {
  assert.equal((adminJs.match(/await prepareImageForUpload\(f,/g) || []).length, 5);
  assert.equal((jsAll.match(/\bcompressImageFile\(/g) || []).length, 2, 'Solo la definición y el respaldo dentro de prepareImageForUpload');
  assert.match(adminJs, /const PHOTO_UPLOAD_ENDPOINT = '\.\/api\/upload';/);
  assert.match(adminJs, /data\.service === 'deltacor-photo-upload'/);
});

test('ninguna clave de Brevo en el repositorio (solo en Propiedades del script)', () => {
  const files = ['index.html', ...appSourceFiles(ROOT), 'assets/js/admin.js', 'src/apps-script-template.js', 'src/config.js', 'MANUAL-CLOUDFLARE.md', 'ENVIRONMENT.md'];
  for (const f of files) {
    const txt = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(/xkeysib-[0-9a-f]{20,}/i.test(txt), false, `Clave de Brevo encontrada en ${f}`);
  }
  const gas = fs.readFileSync(path.join(ROOT, 'src/apps-script-template.js'), 'utf8');
  assert.match(gas, /getProperty\('BREVO_API_KEY'\)/);
});

test('solvencia: la renta no puede superar el 40 % de los ingresos netos', async () => {
  const { SOLVENCY_MAX_RENT_PCT, maxRentForIncome, minIncomeForRent, meetsSolvency, SHEET_HEADERS } = await import('../src/config.js');
  assert.equal(SOLVENCY_MAX_RENT_PCT, 40);
  assert.equal(maxRentForIncome(2500), 1000);
  assert.equal(maxRentForIncome(3333), 1333);
  assert.equal(maxRentForIncome(0), 0);
  assert.equal(minIncomeForRent(1000), 2500);
  assert.equal(minIncomeForRent(1153), 2883, 'Ingresos mínimos redondeados hacia arriba');
  assert.equal(meetsSolvency(2500, 1000), true, 'Exactamente el 40 % cumple');
  assert.equal(meetsSolvency(2475, 1000), false, '40,4 % no cumple aunque redondeado parezca 40 %');
  assert.equal(meetsSolvency(3000, 1050), true, '35 % cumple (con la regla antigua del ×3 no cumplía)');
  assert.equal(meetsSolvency(0, 900), false);
  assert.equal(SHEET_HEADERS.includes('Renta máx. 40% (€)'), true);
});

test('solvencia: ningún cálculo de la web usa ya el antiguo ×3 (la entrada de 3 mensualidades sí se mantiene)', () => {
  const webAll = `${html}\n${jsAll}`;
  // Patrones de solvencia antigua: ingresos / 3, ingresos >= renta * 3, textos «ratio 3x/3×»
  assert.equal(/ingresos[^\n;]{0,30}\/ 3\b/i.test(webAll), false);
  assert.equal(/>= (?:Number\(prop\.r \|\| 0\)|prop\.r|v\.r) \* 3/.test(webAll), false);
  assert.equal(/Math\.floor\((?:inc|monthlyRounded|safeIngresos|mathVal) \/ 3\)/.test(webAll), false);
  // (se excluye el mapa LEGACY_SOLVENCY_TEXTS, que contiene el texto antiguo para poder reconocerlo)
  const webSinLegacy = webAll.replace(/const LEGACY_SOLVENCY_TEXTS = new Map\(\[[\s\S]*?\]\);/, '');
  assert.equal(/ratio 3[x×]|solvencia 3[x×]|\(3[x×]\)|3 veces la renta/i.test(webSinLegacy), false);
  assert.match(appJs, /Total estimado a la firma/, 'La entrada (1.er mes + fianza + garantía) sigue existiendo');
  // Los textos antiguos guardados en Firestore se migran solo si coinciden exactamente
  assert.match(appJs, /const LEGACY_SOLVENCY_TEXTS = new Map/);
  assert.match(appJs, /migrateLegacySolvencyText\(incoming\?\.title/);
  const gas = fs.readFileSync(path.join(ROOT, 'src/apps-script-template.js'), 'utf8');
  assert.equal(gas.includes('Renta máx. 3x'), false);
  assert.equal(gas.includes("'Renta máx. 40% (€)'"), true);
});

test('viviendas: la referencia es editable y al renombrar se migra todo sin perder enlaces', () => {
  const field = (adminJs.match(/<input id="ueRef"[^>]*>/) || [])[0] || '';
  assert.ok(field, 'Existe el campo de referencia');
  assert.equal(/readonly/i.test(field), false, 'La referencia ya no es de solo lectura al editar');
  // Renombrado: guarda primero la nueva, retira la antigua, actualiza candidaturas y conserva alias
  assert.match(adminJs, /const renaming = !isNew && Boolean\(currentRef\) && ref !== currentRef;/);
  assert.match(adminJs, /const savedNew = await cloudSaveUnit\(updatedUnit\);[\s\S]{0,900}await cloudDeleteUnit\(oldRef/);
  assert.match(adminJs, /updatedUnit\.refAliases = /);
  assert.match(adminJs, /if \(!sol\.archived\) enqueueSheetOp\('upsert', sol\);/);
  // Enlaces/QR antiguos redirigen a la referencia actual
  assert.match(appJs, /const aliasUnit = V\.find\(x => !x\.deleted && Array\.isArray\(x\.refAliases\)/);
});

test('auto-reparación de Cadmia: no recrea ni recoloca REF-01…45 cuando hay datos reales en Firestore', () => {
  assert.match(appJs, /const allowSeedRepair = forceRepair45 \|\| FB_VIVIENDAS_EMPTY \|\| !FB_DB_ONLINE;/);
  assert.equal((appJs.match(/if \(allowSeedRepair && \(getAllPromoUnits\(cadmiaId\)\.length < 45 \|\| forceRepair45\)\)/g) || []).length, 2);
  assert.match(appJs, /refAliases : \[\]\)\.forEach\(a => existingRefs\.add/);
});

test('inventario: modo «Editar varias» con guardado conjunto en un único lote', () => {
  assert.match(adminJs, /id="bulkEditToggleBtn"/);
  assert.match(adminJs, /id="bulkSaveBtn"/);
  assert.match(adminJs, /const plan = planBulkUnitEdit\(\{ units: S\.V, edits, promoIds: new Set\(\[\.\.\.S\.PROMOS\.map\(p => p\.id\), SIN_PROMO_ID\]\) \}\);/, 'Acepta las promociones y «sin promoción»');
  // Las referencias antiguas se borran en el mismo lote en que se guardan las nuevas
  assert.match(adminJs, /\.\.\.plan\.deleteRefs\.map\(r => \(\{ type: 'delete', ref: doc\(fbDb, 'viviendas', String\(r\)\) \}\)\)/);
  assert.match(adminJs, /const solsUpdated = propagateUnitRefRenames\(plan\.renames\);/);
});

test('interfaz: botón «Contacto» único, precios con miles, lista prioritaria móvil y % de solvencia', () => {
  // Un único botón flotante con menú (Instagram/WhatsApp integrados en el menú)
  assert.match(html, /<button class="chat-fab" id="chatFab"[^>]*aria-haspopup="menu"/);
  assert.match(html, /<div class="fab-menu" id="fabMenu" role="menu"/);
  assert.match(html, /<link rel="stylesheet" href="assets\/css\/styles\.css">/);
  assert.match(css, /\.ig-fab,\.wa-fab\{display:none!important\}/);
  for (const act of ['calc', 'mail']) assert.match(html, new RegExp(`data-fab-act="${act}"`));
  // Precios: siempre con punto de miles
  assert.match(appJs, /const eur = n => fmtNum\(n\) \+ ' €';/);
  assert.equal((1192).toLocaleString('de-DE'), '1.192');
  // Lista prioritaria: arriba si no hay viviendas disponibles
  assert.match(appJs, /const slot = dispNow\.length \? \$\('homeAlertBottomSlot'\) : \$\('homeAlertTopSlot'\);/);
  // Inventario: cabecera y referencia fijas en «Editar varias»
  assert.match(css, /\.bulk-tbl thead th\{position:sticky;top:0/);
  assert.match(css, /\.bulk-tbl tbody td:first-child\{position:sticky;left:0/);
  // Candidaturas: % de la renta sobre ingresos
  assert.match(adminJs, /fmtPct\(solvencyPct\(prop\.r, safeIngresos\)\)} de sus ingresos/);
});

test('stripUndefinedDeep conserva los Timestamp de Firestore (si no, las reglas de visitas rechazan la reserva)', () => {
  const src = appJs.match(/function stripUndefinedDeep\(val\) \{[\s\S]*?\n\}/)[0];
  const stripUndefinedDeep = new Function(`${src}; return stripUndefinedDeep;`)();
  class FakeTimestamp { constructor(s) { this.seconds = s; this.nanoseconds = 0; } toMillis() { return this.seconds * 1000; } }
  const ts = new FakeTimestamp(1796292000);
  const out = stripUndefinedDeep({ a: undefined, startsAt: ts, nested: { b: undefined, when: ts }, list: [ts, undefined] });
  assert.equal(out.startsAt, ts, 'El Timestamp debe pasar intacto, no como mapa {seconds, nanoseconds}');
  assert.equal(out.nested.when, ts);
  assert.equal(out.list[0], ts);
  assert.equal(out.list.length, 1);
  assert.equal('a' in out, false);
  assert.equal('b' in out.nested, false);
});

test('visitas: una sola carga a la vez, en paralelo y sin reintentos en bucle si Firestore la rechaza', () => {
  assert.match(appJs, /VISITS_ADMIN_INFLIGHT = fetchVisitsForAdmin\(\)/, 'La pestaña reutiliza la carga en curso');
  assert.match(appJs, /const visitsReady = loadVisitsForAdmin\(\{ reconcile: false \}\);/, 'Se carga en paralelo con las candidaturas');
  assert.match(adminJs, /if \(S\.VISITS_LOAD_ERROR\) \{\s*body\.innerHTML = visitsLoadErrorHtml\(true\);/, 'Si falla, explica el motivo en vez de reintentar sin fin');
  assert.match(appJs, /falta <b>publicar las reglas nuevas<\/b>/);
});

test('visitas (admin): se redibuja con datos actuales y las operaciones delicadas usan transacción', () => {
  const tab = adminJs.slice(adminJs.indexOf("if (S.adminTab === 'visitas') {"), adminJs.indexOf("if (S.adminTab === 'suscriptores') {"));
  // Bug: «promoSlots» se calculaba una vez y al borrar seguía viéndose el hueco hasta recargar
  assert.match(tab, /const drawVisits = \(\) => \{[\s\S]{0,200}const promoSlots = S\.VISIT_SLOTS\.filter/, 'promoSlots se recalcula en cada dibujo');
  assert.doesNotMatch(tab.slice(0, tab.indexOf('const drawVisits')), /const promoSlots/, 'Sin copia congelada fuera de drawVisits');
  assert.match(tab, /data-vis-refresh/, 'Botón Actualizar');
  assert.match(tab, /data-vis-del-day/, 'Borrar los huecos libres del día');
  assert.match(tab, /visitGenPrefs = \{ start: \$\('visGenStart'\)\.value/, 'El generador recuerda el último horario');
  assert.match(tab, /where\('promoId', '==', visitAdminPromo\)/, 'Antes de crear, se consultan los huecos reales del servidor');
  for (const fn of ['async function bookVisitSlot', 'async function cancelVisitBooking', 'async function closeVisitInvite']) {
    const body = appJs.slice(appJs.indexOf(fn), appJs.indexOf(fn) + 1500);
    assert.match(body, /runTransaction\(fbDb/, `${fn} usa transacción`);
  }
  assert.match(tab, /if \(sn\.data\(\)\.booked\) \{ busy\.push/, 'Nunca borra un hueco que se acaba de reservar');
});

test('visitas (admin): borrar quita el hueco de la pantalla al instante, antes de esperar al servidor', () => {
  const tab = adminJs.slice(adminJs.indexOf("if (S.adminTab === 'visitas') {"), adminJs.indexOf("if (S.adminTab === 'suscriptores') {"));
  const del = tab.slice(tab.indexOf('if (t.dataset.visDel || t.dataset.visDelDay) {'));
  const optimistic = del.indexOf('S.VISIT_SLOTS = S.VISIT_SLOTS.filter(x => !ids.includes(x.id));');
  const server = del.indexOf('await runTransaction(fbDb');
  assert.ok(optimistic > 0 && optimistic < server, 'Primero se quita de la pantalla, después se confirma con el servidor');
  assert.match(del, /S\.VISIT_SLOTS = \[\.\.\.S\.VISIT_SLOTS, \.\.\.back\]/, 'Si falla, el hueco vuelve a aparecer');
});

test('historial del cliente independiente del Excel y del Archivo (copia mínima sin datos sensibles)', () => {
  assert.match(appJs, /id="caTabHist"/, 'La pestaña Historial existe');
  const fn = appJs.slice(appJs.indexOf('const buildClientHistoryRecord'), appJs.indexOf('async function cloudDeleteSol'));
  assert.match(fn, /clientHistoryOnly: true/);
  for (const sensitive of ['dni', 'telefono', 'ingresos', 'comentario', 'tipoDoc']) {
    assert.doesNotMatch(fn, new RegExp(`\\b${sensitive}\\s*:`), `La copia no guarda ${sensitive}`);
  }
  assert.match(adminJs, /trackBgOp\(cloudKeepClientHistory\(sol, 'Rechazada'\)\)/, 'Rechazar sin Archivo conserva el historial del cliente');
  assert.match(adminJs, /trackBgOp\(cloudKeepClientHistory\(sol, sol\.archiveReason \|\| 'Archivada'\)\)/, 'Eliminar del Archivo conserva el historial del cliente');
  assert.match(appJs, /\.filter\(s => s && !s\.deleted && !s\.clientHistoryOnly\)/, 'El panel admin no carga esas copias');
  assert.match(appJs, /return SOLS\.filter\(s => Boolean\(s\.archived\) && !s\.deleted && !s\.clientHistoryOnly\);/);
});

test('SEO: títulos orientados a búsquedas, enlace estático al listado y datos de empresa', () => {
  assert.match(html, /<title>Pisos, casas y naves en alquiler en Madrid · Deltacor Properties<\/title>/);
  assert.match(html, /<a href="\.\/promociones\/">Promociones y viviendas en alquiler<\/a>/, 'Enlace sin JavaScript para que Google descubra las páginas');
  // La web general no se presenta solo como obra nueva en Móstoles (la obra nueva sigue en su promoción)
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(desc.length <= 160 && /pisos, casas y naves/i.test(desc) && /Comunidad de Madrid/.test(desc), desc);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/)[1]);
  assert.equal(ld['@type'], 'RealEstateAgent');
  assert.deepEqual(ld.areaServed, { '@type': 'AdministrativeArea', name: 'Comunidad de Madrid' });
  assert.ok(ld.sameAs.some(u => u.includes('instagram.com')));
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-pages.yml'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['build:cloudflare'], /SEO_PAGES=1/, 'La publicación en Cloudflare genera las páginas SEO');
  assert.match(wf, /schedule:\s*\n\s*- cron:/, 'Y se republica a diario');
  assert.match(wf, /secrets\.CF_PAGES_DEPLOY_HOOK/, 'mediante el deploy hook de Cloudflare Pages');
  assert.match(wf, /path: dist-redirect/, 'GitHub Pages solo publica la redirección al dominio (sin copia duplicada)');
});

test('ficha: la descripción se muestra como resumen + apartados plegables (no un bloque de texto)', () => {
  assert.match(appJs, /\$\{renderUnitDescriptionHtml\(v\.desc, 'fichaDesc'\)\}/);
  assert.doesNotMatch(jsAll, /<p class="m" style="margin-top:10px">\$\{esc\(v\.desc\)\}<\/p>/);
  assert.match(appJs, /const descBtn = e\.target\.closest\('\[data-desc-toggle\]'\);/, 'Botón plegar/desplegar sin manejadores inline (CSP)');
  assert.match(appJs, /aria-expanded="false" aria-controls="\$\{idBase\}More"/, 'Accesible');
});

test('ascensor y certificados: sin datos inventados y conectados de extremo a extremo', () => {
  assert.doesNotMatch(jsAll, /Consumo &lt; 28 kWh/, 'Ya no se muestra un consumo inventado');
  assert.doesNotMatch(jsAll, /\$\{floorFullLabel\(v\.pl\)\} · Sí`/, 'El ascensor ya no es un «Sí» fijo');
  assert.doesNotMatch(jsAll, /esc\(v\.cee \|\| 'A'\)/, 'La letra CEE ya no se da por hecha («A» por defecto)');
  assert.match(appJs, /\.\.\.\(normalizeEnergyCert\(p\.energyCert, 'promo'\) \? \{ energyCert:/, 'normalizePromo conserva el certificado global al recargar');
  assert.match(adminJs, /if \(ascChoice === undefined\) delete updatedUnit\.asc; else updatedUnit\.asc = ascChoice;/);
  assert.match(adminJs, /UNIT_OPTIONAL_KEYS\.forEach\(k => \{ if \(!\(k in updatedUnit\)\) delete S\.V\[existingIdx\]\[k\]; \}\);/, 'Quitar un dato lo borra también en memoria');
  assert.match(adminJs, /promoCertEd\.commit\(\);/);
  assert.match(adminJs, /unitCertEd\.commit\(\{ keepPdf: ceeMode === 'own' \}\);/);
  assert.match(adminJs, /dlg\.addEventListener\('close', \(\) => \{ if \(!unitCertCommitted\) unitCertEd\.rollback\(\); \}, \{ once: true \}\);/, 'Cerrar sin guardar no deja PDF huérfanos');
});

test('textos del administrador: se guardan y muestran tal cual (sin sustituir «Invercor» ni rellenar vacíos)', () => {
  assert.doesNotMatch(jsAll, /migrateLegacyPromoText/, 'Sin reescritura de marca en ningún texto');
  assert.doesNotMatch(jsAll, /replace\(\/\\bINVERCOR\\b\/g/, 'Nada sustituye «INVERCOR»');
  const save = adminJs.slice(adminJs.indexOf('const nextContent = mergeSiteContent({'), adminJs.indexOf('S.SITE_CONTENT = nextContent;'));
  assert.ok(save.length > 100);
  assert.doesNotMatch(save.replace('DEFAULT_SITE_CONTENT.calidades[i].icon', '').replace('mapUrl || DEFAULT_SITE_CONTENT.mapUrl', ''), /DEFAULT_SITE_CONTENT/, 'Al guardar no se cuela el texto de fábrica');
  assert.match(adminJs, /no puede quedar vacío/, 'Los obligatorios avisan en vez de rellenarse solos');
  assert.match(appJs, /\$\('quienesP2'\)\.hidden = !String\(sc\.aboutP2 \|\| ''\)\.trim\(\);/, 'Un párrafo opcional vacío no se muestra');
  assert.doesNotMatch(jsAll, /'Obra nueva · CEE A'\)\)\.trim\(\)/, 'La promoción no se rellena con «CEE A» inventado');
  assert.match(appJs, /portalsLabel: p\.portalsLabel !== undefined && p\.portalsLabel !== null \? String\(p\.portalsLabel\)\.trim\(\)/);
  assert.match(adminJs, /id="ueOpenPromoCert"/, 'Desde la vivienda se llega al certificado global y su PDF');
});

test('panel de admin: navegación agrupada y accesible sin perder secciones ni identificadores', () => {
  for (const key of ['promociones', 'inventario', 'candidatos', 'visitas', 'archivo', 'suscriptores', 'qrs', 'blog', 'web', 'usuarios', 'config']) {
    assert.match(adminJs, new RegExp(`\\{ key: '${key}', id: 'admTab`), `Sección ${key} presente`);
  }
  for (const id of ['admTabPromos', 'admTabInv', 'admTabCand', 'admTabVisits', 'admTabArch', 'admTabSubs', 'admStatPromos', 'admStatInv', 'admStatActive', 'admStatArch']) {
    assert.ok(adminJs.includes(id), `Se conserva #${id}`);
  }
  assert.match(adminJs, /<nav class="tabs adm-nav" id="admTabs" aria-label="Secciones del panel de administración">/);
  assert.match(adminJs, /aria-current="page"/);
  assert.match(adminJs, /<h2 class="adm-title" id="admTitle" tabindex="-1">\$\{esc\(curSection\.title\)\}<\/h2>/, 'El título cambia según la sección');
  assert.match(adminJs, /<section id="admBody" aria-labelledby="admTitle" tabindex="-1"><\/section>/);
  assert.match(adminJs, /data-adm-skip>Saltar al contenido/);
  assert.doesNotMatch(adminJs, /<h2>Gestión de Promociones · Deltacor Properties<\/h2>/);
});

test('separación de módulos: admin.js se carga solo bajo demanda y mantiene paridad exacta del puente', () => {
  assert.match(html, /<script type="module" src="assets\/js\/app\.js"><\/script>/);
  assert.equal(html.includes('admin.js'), false, 'index.html nunca debe descargar admin.js en la carga inicial');
  assert.equal(/^\s*import\b[^;(]*admin\.js/m.test(appJs), false, 'la web no puede importar admin.js de forma estática');
  assert.match(appJs, /import\('\.\.\/admin\.js'\)/, 'la web (assets/js/app/panel.js) carga admin.js dinámicamente bajo demanda');

  const appStateKeys = [...appJs.matchAll(/get ([A-Za-z0-9_$]+)\(\) \{ return \1; \}, set \1\(v\) \{ (?:\1 = v|set[A-Za-z0-9]+\(v\)); \}/g)].map(m => m[1]).sort();
  assert.ok(appStateKeys.length >= 25, 'Puente de estado vivo completo');
  const bridgeRefsInApp = appJs.match(/const ADMIN_BRIDGE = \{\s*state: \{[\s\S]*?\n  \},\s*([\s\S]*?)\n\};/)[1]
    .split(',').map(s => s.trim()).filter(Boolean).sort();
  const bridgeRefsInAdmin = adminJs.match(/export function initAdminBridge\(ctx\) \{\s*S = ctx\.state;\s*\(\{([\s\S]*?)\}\s*=\s*ctx\);/)[1]
    .split(',').map(s => s.trim()).filter(Boolean).sort();
  assert.deepEqual(bridgeRefsInAdmin, bridgeRefsInApp, 'ADMIN_BRIDGE e initAdminBridge deben compartir exactamente las mismas claves');
});

test('viviendas independientes (sin promoción): editor, filtros, visitas y reparación automática', () => {
  assert.match(adminJs, /<option value="\$\{SIN_PROMO_ID\}" \$\{curPromoId === SIN_PROMO_ID \? 'selected' : ''\}>— Sin promoción \(vivienda independiente\) —<\/option>/);
  assert.match(adminJs, /id="ueUbicacion"/);
  assert.match(appJs, /if \(pid === SIN_PROMO_ID\) return STANDALONE_PROMO;/, 'getPromoById ya no la mete en la primera promoción');
  assert.match(appJs, /const promoIdSet = new Set\(\[\.\.\.PROMOS\.map\(p => p\.id\), SIN_PROMO_ID\]\);/, 'La reparación automática no las recoloca en Cadmia');
  assert.match(appJs, /promoId: prop \? visitGroupIdFor\(prop\) : 'cadmia',/, 'Cada independiente tiene su propio calendario de visitas');
  assert.match(appJs, /data-cat-promo="\$\{SIN_PROMO_ID\}"/, 'Filtro en el catálogo público');
});

test('Instagram: sin parámetros de compartición personal (?knvt=, ?igsh=, ?igshid=) en el código ni al guardar', () => {
  const configJs = fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8');
  for (const [name, txt] of [['index.html', html], ['src/config.js', configJs], ['assets/js/app.js', appJs], ['assets/js/admin.js', adminJs]]) {
    assert.equal(/instagram\.com\/[^"'\s]*[?&](?:knvt|igsh|igshid)=/i.test(txt), false, `Parámetro personal de Instagram encontrado en ${name}`);
  }
  assert.match(appJs, /const igHref = cleanInstagramUrl\(rawIg\);/, 'Limpia incluso enlaces antiguos guardados en Firestore o localStorage');
  assert.match(adminJs, /instagramUrl: cleanInstagramUrl\(\$\('scInstagramUrl'\)\.value\.trim\(\)\)/, 'Limpia al guardar desde el panel admin');
});

test('CSP: Cloudflare Web Analytics permitido igual en index.html, _headers y el build (sin errores de consola)', async () => {
  const { buildCspHeader } = await import('../src/server-security.js');
  const headers = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  const metaCsp = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)[1];
  const headerCsp = headers.match(/Content-Security-Policy:\s*(.+)/)[1];
  for (const [name, csp] of [['index.html', metaCsp], ['_headers', headerCsp], ['build', buildCspHeader({ isHttps: true, scriptHashes: ["'sha256-x'"] })]]) {
    const dir = d => (csp.split(';').map(s => s.trim()).find(s => s.startsWith(d + ' ')) || '');
    assert.match(dir('script-src'), /https:\/\/static\.cloudflareinsights\.com/, `${name}: script del beacon`);
    assert.match(dir('connect-src'), /https:\/\/cloudflareinsights\.com/, `${name}: envío de métricas`);
  }
});

test('mensajes al administrador: la versión de Apps Script que se pide es la que ofrece Integraciones (v5.0)', async () => {
  const { APPS_SCRIPT_VERSION } = await import('../src/apps-script-template.js');
  const code = jsAll.split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /Apps Script (?:a )?v4\.\d/, 'Ningún texto visible pide una versión antigua');
  assert.match(appJs, /badge\.textContent = `Apps Script v\$\{Number\(info\.version\)\.toFixed\(1\)\} listo`;/, 'La insignia muestra la versión instalada');
  assert.ok(code.includes(`Apps Script a v${APPS_SCRIPT_VERSION.toFixed(1)}`));
});

test('GitHub Pages declara deltacor.es como dirección oficial (sin contenido duplicado en Google)', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-pages.yml'), 'utf8');
  const uses = wf.match(/SITE_URL: \$\{\{[^}]*\}\}/g) || [];
  assert.ok(uses.length >= 2);
  for (const u of uses) assert.equal(u, "SITE_URL: ${{ vars.SITE_URL || 'https://deltacor.es' }}");
});

test('solicitud enviada: el aviso al usuario no muestra errores técnicos (p. ej. «Failed to fetch»)', () => {
  assert.doesNotMatch(appJs, /aviso email: \$\{mailRes\.message/);
  assert.doesNotMatch(appJs, /sin sincronización en nube/);
  assert.match(appJs, /`Candidatura \$\{payload\.id\} registrada correctamente\. Puedes seguirla en tu área de clientes\.`/);
});

test('accesibilidad: contraste WCAG AA (≥ 4,5:1) del verde de marca en modo claro y oscuro', () => {
  const lum = hex => {
    const c = hex.replace('#', '').match(/../g).map(x => parseInt(x, 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const expand = h => (h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h);
  const vars = block => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9a-fA-F]{3,6})\b/g)].map(m => [m[1], expand(m[2])]));
  const light = vars(css.slice(0, css.indexOf(':root[data-theme="dark"]')));
  const dark = { ...light, ...vars(css.slice(css.indexOf(':root[data-theme="dark"]'), css.indexOf('}', css.indexOf(':root[data-theme="dark"]')))) };
  // Fondo de .tag / estados seleccionados: --b1-soft (verde al 12–15 %) sobre la tarjeta
  const mix = (fg, bg, a) => '#' + [0, 2, 4].map(i => Math.round(parseInt(fg.slice(1 + i, 3 + i), 16) * a + parseInt(bg.slice(1 + i, 3 + i), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
  for (const [name, t, soft] of [['claro', light, mix('#84bd38', light.bg, 0.12)], ['oscuro', dark, mix('#88c23b', dark.bg, 0.15)]]) {
    assert.ok(ratio(t['on-b1'], t.b1) >= 4.5, `${name}: texto de botones sobre el verde (${ratio(t['on-b1'], t.b1).toFixed(2)})`);
    assert.ok(ratio(t.b1, t.bg) >= 4.5, `${name}: verde como texto sobre el fondo (${ratio(t.b1, t.bg).toFixed(2)})`);
    assert.ok(ratio(t['tag-tx'], soft) >= 4.5, `${name}: etiquetas verdes (${ratio(t['tag-tx'], soft).toFixed(2)})`);
    assert.ok(ratio(t['tag-tx'], t.card2) >= 4.5, `${name}: botón blanco al pasar el ratón (${ratio(t['tag-tx'], t.card2).toFixed(2)})`);
    assert.ok(ratio(t['on-b1'], t.b3) >= 4.5, `${name}: botón al pasar el ratón (${ratio(t['on-b1'], t.b3).toFixed(2)})`);
  }
  // Botones de aprobar / borrar: texto blanco propio (no heredan el oscuro del modo oscuro)
  assert.match(css, /\.btn\.ok\{background:#4a7f15;border-color:#4a7f15;color:#fff\}/);
  assert.match(css, /\.btn\.bad\{background:#b91c1c;border-color:#b91c1c;color:#fff\}/);
  assert.ok(ratio('#ffffff', '#4a7f15') >= 4.5 && ratio('#ffffff', '#b91c1c') >= 4.5);
  assert.doesNotMatch(css + html, /#6da625/i, 'Sin restos del verde anterior');
});

test('modo oscuro forzado del navegador (Xiaomi, Samsung…): la web declara su propio esquema de color', async () => {
  // Web principal: solo claro / solo oscuro según el tema elegido (CSS + meta sincronizada)
  assert.match(css, /:root\{color-scheme:only light\}\n:root\[data-theme="dark"\]\{color-scheme:only dark\}/);
  assert.match(html, /<meta name="color-scheme" content="only light">/);
  assert.match(html, /document\.documentElement\.setAttribute\('data-theme',t\);var csm=document\.querySelector\('meta\[name="color-scheme"\]'\);if\(csm\)csm\.setAttribute\('content','only '\+t\);/);
  assert.match(appJs, /document\.querySelector\('meta\[name="color-scheme"\]'\)\?\.setAttribute\('content', `only \$\{safeT\}`\);/, 'Al cambiar de tema con el botón');
  // Página 404 y páginas SEO (siguen el tema del sistema)
  const notFound = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  const { writeSeoPages } = await import('../scripts/seo-pages.mjs');
  const os = await import('node:os');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'));
  writeSeoPages({ outDir: out, siteUrl: 'https://deltacor.es/', catalog: { promos: [], units: [] } });
  const hub = fs.readFileSync(path.join(out, 'promociones/index.html'), 'utf8');
  for (const [name, page] of [['404', notFound], ['SEO', hub]]) {
    assert.match(page, /<meta name="color-scheme" content="only light">/, name);
    assert.match(page, /:root\{color-scheme:only light\}/, name);
    assert.match(page, /@media \(prefers-color-scheme:dark\)\{:root\{color-scheme:only dark;/, name);
  }
});

test('navegadores que imponen fondo oscuro a html/body (Xiaomi): el contenido pinta su propio fondo', async () => {
  // Web: <main> con fondo propio a todo el ancho (border-image con outset; no altera la maqueta)
  assert.match(css, /main\{[^}]*background:var\(--bg\);border-image:conic-gradient\(var\(--bg\) 0 0\) fill 0\/\/0 100vmax\}/);
  // 404: contenido dentro de .wrap con fondo; botón con texto legible en oscuro
  const notFound = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  assert.match(notFound, /\.wrap\{min-height:100vh;[^}]*background:var\(--bg\)\}/);
  assert.match(notFound, /<body>\n<div class="wrap">\n<main>[\s\S]*<\/main>\n<\/div>\n<\/body>/);
  assert.match(notFound, /a\{display:inline-block;background:var\(--b1\);color:var\(--on-b1\);/);
  // Páginas SEO: todo dentro de .page con fondo
  const { writeSeoPages } = await import('../scripts/seo-pages.mjs');
  const os = await import('node:os');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-'));
  writeSeoPages({ outDir: out, siteUrl: 'https://deltacor.es/', catalog: { promos: [], units: [] } });
  const hub = fs.readFileSync(path.join(out, 'promociones/index.html'), 'utf8');
  assert.match(hub, /\.page\{background:var\(--bg\);min-height:100vh;overflow-x:clip\}/);
  assert.match(hub, /<body>\n<div class="page">\n<header>[\s\S]*<\/footer>\n<\/div>\n<\/body>/);
  assert.match(hub, /\.btn\{display:inline-block;background:var\(--b1\);color:var\(--on-b1\);/);
});

test('estado «construccion»: se muestra «En preparación» (también en textos antiguos guardados)', async () => {
  const { modernizePromoTexts, PREP_STATUS_LABEL } = await import('../src/config.js');
  assert.equal(PREP_STATUS_LABEL, 'En preparación');
  const p = modernizePromoTexts({ id: 'x', badge: 'EN CONSTRUCCIÓN', delivery: 'Próximamente · En construcción', summary: 'Sin cambios en construcción' });
  assert.equal(p.badge, 'EN PREPARACIÓN');
  assert.equal(p.delivery, 'Próximamente · En preparación');
  assert.equal(p.summary, 'Sin cambios en construcción', 'Solo etiqueta y entrega');
  assert.equal(modernizePromoTexts(null), null);
  // Web, panel, portada pre-generada y páginas SEO usan el texto nuevo
  const prerender = fs.readFileSync(path.join(ROOT, 'scripts/prerender-home.mjs'), 'utf8');
  const seo = fs.readFileSync(path.join(ROOT, 'scripts/seo-pages.mjs'), 'utf8');
  for (const [name, code] of [['app.js', appJs], ['admin.js', adminJs], ['prerender', prerender], ['seo-pages', seo]]) {
    const visible = code.split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l) && !/replace\(\/|en proyecto o en construcción/.test(l)).join('\n');
    assert.doesNotMatch(visible, /En construcción|EN CONSTRUCCIÓN|· En obra/, `${name} no muestra «En construcción»`);
  }
  assert.match(appJs, /const p = modernizePromoTexts\(rawPromo\);/, 'Las promociones cargadas de Firestore pasan por la migración');
  assert.match(prerender, /\.map\(modernizePromoTexts\)/);
  assert.match(seo, /\.map\(modernizePromoTexts\)/);
});

test('imagen al compartir: versión nueva (solo logo) en todas las referencias', () => {
  assert.doesNotMatch(html, /og-deltacor(-square)?\.jpg\?v=[0-6]\b/);
  assert.equal((html.match(/og-deltacor(-square)?\.jpg\?v=7/g) || []).length, 9);
  assert.doesNotMatch(html, /og:image:alt" content="[^"]*(Cadmia|Obra)/i);
  const seo = fs.readFileSync(path.join(ROOT, 'scripts/seo-pages.mjs'), 'utf8');
  assert.match(seo, /og-deltacor\.jpg\?v=7/);
  // Dimensiones correctas (JPEG: marcador SOF)
  const dims = file => {
    const b = fs.readFileSync(path.join(ROOT, file));
    for (let i = 2; i < b.length;) { const m = b[i + 1]; const len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + len; }
    return null;
  };
  assert.deepEqual(dims('og-deltacor.jpg'), [1200, 630]);
  assert.deepEqual(dims('og-deltacor-square.jpg'), [600, 600]);
});

test('estado de vivienda «Próximamente» (P): web, panel, alzado y páginas SEO', async () => {
  const { UNIT_STATES } = await import('../src/units.js');
  assert.ok(UNIT_STATES.includes('P'));
  assert.match(appJs, /const normalizeUnitSt = st => \['D', 'R', 'A', 'C', 'P'\]\.includes\(st\)/);
  assert.match(appJs, /C: 'En preparación', P: 'Próximamente' \}\[s\]/);
  assert.match(appJs, /const waitlistLabel = st => \(st === 'P' \? 'Avísame cuando esté disponible' : 'Avísame si queda libre'\);/);
  assert.match(appJs, /<option value="P" \$\{alzadoFilters\.st === 'P' \? 'selected' : ''\}>Próximamente<\/option>/);
  // Panel: editor, alta masiva, inventario, edición masiva y filtro
  assert.equal((adminJs.match(/>Próximamente<\/option>/g) || []).length, 5);
  assert.match(adminJs, />Estado: Próximamente<\/option>/);
  assert.match(adminJs, /if \(S\.adminInvVis === 'ST_P' && v\.st !== 'P'\) return false;/);
  assert.match(adminJs, /\['D', 'R', 'A', 'C', 'P'\]\.includes\(val\)/);
  // Estilos propios
  assert.match(css, /\.st\.P\{background:#e0f2fe;color:#075985\}/);
  assert.match(css, /\.alz-unit\.m-st-P\{/);
  // Páginas SEO: estado y disponibilidad
  const { writeSeoPages } = await import('../scripts/seo-pages.mjs');
  const os = await import('node:os');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'p-'));
  writeSeoPages({ outDir: out, siteUrl: 'https://deltacor.es/', catalog: { promos: [{ id: 'x', name: 'X', location: 'Móstoles', status: 'activa', visible: true }], units: [
    { ref: 'X-01', promoId: 'x', active: true, st: 'P', tipoInmueble: 'piso', h: 2, b: 1, m2: 70, r: 900 }
  ] } });
  const page = fs.readFileSync(path.join(out, 'viviendas/x-01/index.html'), 'utf8');
  assert.match(page, /<li><b>Próximamente<\/b><span>Estado<\/span><\/li>/);
  assert.match(page, /"availability":"https:\/\/schema\.org\/PreOrder"/);
});

test('«Deltacor Properties» no se parte en dos líneas en el texto de promociones', () => {
  const prerender = fs.readFileSync(path.join(ROOT, 'scripts/prerender-home.mjs'), 'utf8');
  for (const code of [appJs, prerender]) assert.match(code, /gestionados directamente por <span class="nowrap">Deltacor Properties<\/span>\./);
  assert.match(css, /\.nowrap\{white-space:nowrap\}/);
});

test('auditoría web: galería R2 en #admin/web, Nave sin NaN, blog delete, Alzado seg-p, CORP y ADMIN_BRIDGE', () => {
  // 1. #admin/web preserva URLs https:// de R2 al guardar (no solo data:)
  assert.match(adminJs, /isSafeImageSrc\(promoDraft\[i\]\.src\)/);
  assert.doesNotMatch(adminJs, /String\(promoDraft\[i\]\.src \|\| ''\)\.startsWith\('data:'\)/);

  // 2. Checkbox "Nave" en formulario de candidatura no convierte 'nave' con Number() -> NaN
  assert.match(appJs, /c\.value === 'nave' \? 'Nave' : String\(Number\(c\.value\)\)/);

  // 3. Modal de borrado de blog lee post.title (no post.t)
  assert.match(adminJs, /Se eliminará definitivamente <b>\$\{esc\(post\.title \|\| 'este artículo'\)\}<\/b>/);
  assert.doesNotMatch(adminJs, /post\.t \|\|/);

  // 4. Alzado: segmento seg-p para Próximamente y estado vacío amigable para visitantes
  assert.match(css, /\.alz-occ-bar \.seg-p\{background:#0e7490/);
  assert.match(appJs, /<div class="seg-p" style="width:\$\{pctP\}%"><\/div>/);
  assert.match(appJs, /Todavía no hay viviendas publicadas en <b>\$\{esc\(curPromo\.name\)\}<\/b>/);

  // 5. Formulario de candidatura con 0 viviendas disponibles muestra aviso accionable
  assert.match(appJs, /SIN VIVIENDAS DISPONIBLES AHORA/);

  // 6. Área de clientes sin sesión: CTA honesto RGPD sin consulta Firestore muerta
  assert.match(appJs, /id="pageCreateAccountBtn"/);
  assert.match(appJs, /id="sessionReceiptBox"/);
  assert.doesNotMatch(appJs, /if \(fbAuth\.currentUser && fbAuth\.currentUser\.emailVerified === true\)[\s\S]{0,300}collection\(fbDb, 'solicitudes'\)/);

  // 7. Base URL de correo detecta github.io y pages.dev y añade barra final
  assert.match(appJs, /\(github\\\.io\|pages\\\.dev\)/);
  assert.match(appJs, /function normalizeBaseUrl\(/);

  // 8. Renombrado de referencias migra visitInvites/visitSlots con merge: true (sin type: 'update')
  assert.match(adminJs, /async function migrateRenamedVisitInvites\(renames\)/);
  assert.match(adminJs, /trackBgOp\(migrateRenamedVisitInvites\(renames\)\)/);
  assert.doesNotMatch(adminJs, /type:\s*'update'/);

  // 9. Borrado de promoción y unidad limpia PDFs CEE en R2
  assert.match(adminJs, /orphanCertKeys[\s\S]{0,120}deleteCertPdfObject/);
  assert.match(adminJs, /deleteCertPdfObject\(unit\.energyCert\.pdf\.key\)/);

  // 10. Difusión a suscriptores distingue cuota/permisos/rate-limit
  assert.match(adminJs, /mail_quota_exceeded/);
  assert.match(adminJs, /mail_permission_required/);

  // 11. _headers permite cross-origin para imágenes y OG
  const headersFile = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  for (const pathRule of ['/*.png', '/*.jpg', '/*.webp', '/assets/demo/*']) {
    const idx = headersFile.indexOf(pathRule);
    assert.ok(idx !== -1, `_headers debe definir ${pathRule}`);
    const block = headersFile.slice(idx, idx + 220);
    assert.match(block, /Cross-Origin-Resource-Policy: cross-origin/, `${pathRule} debe llevar CORP cross-origin`);
  }

  // 12. package.json lint verifica functions/fotos/[[path]].js
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.lint, /functions\/fotos\/\[\[path\]\]\.js/);

  // 13. Paridad exacta de ADMIN_BRIDGE entre app.js y admin.js
  const appBridgeMatch = appJs.match(/const ADMIN_BRIDGE = \{[\s\S]*?\},\s*([\s\S]*?)\n\};/);
  const adminBridgeMatch = adminJs.match(/export function initAdminBridge\(ctx\)\s*\{\s*S = ctx\.state;\s*\(\{\s*([\s\S]*?)\s*\} = ctx\);/);
  assert.ok(appBridgeMatch && adminBridgeMatch, 'ADMIN_BRIDGE e initAdminBridge deben existir');
  const exported = new Set(appBridgeMatch[1].split(',').map(s => s.trim()).filter(Boolean));
  const consumed = adminBridgeMatch[1].split(',').map(s => s.trim()).filter(Boolean);
  const missing = consumed.filter(k => !exported.has(k));
  assert.deepEqual(missing, [], `ADMIN_BRIDGE en app.js debe exportar todo lo que consume admin.js: faltan ${missing.join(', ')}`);
});


test('favicon apto para Google: /favicon.ico y PNG de tamaño múltiplo de 48, sin data: URI', () => {
  const icons = [...html.matchAll(/<link rel="icon"[^>]*>/g)].map(m => m[0]);
  assert.ok(icons.some(l => /href="[^"]*\/favicon\.ico"/.test(l) && /sizes="48x48"/.test(l)), 'favicon.ico 48x48 enlazado');
  assert.ok(icons.some(l => /favicon-192\.png/.test(l) && /sizes="192x192"/.test(l)), 'PNG 192x192 (múltiplo de 48)');
  assert.ok(icons.every(l => !/href="data:/.test(l)), 'Google no lee iconos en data: URI');
  for (const f of ['favicon.ico', 'favicon.svg', 'favicon-192.png']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  const png = fs.readFileSync(path.join(ROOT, 'favicon-192.png'));
  assert.equal(png.readUInt32BE(16), 192); assert.equal(png.readUInt32BE(20), 192);
  const build = fs.readFileSync(path.join(ROOT, 'scripts/build-static.mjs'), 'utf8');
  for (const f of ['favicon.ico', 'favicon.svg', 'favicon-192.png']) assert.ok(build.includes(`'${f}'`), `${f} se copia a dist`);
});

test('Google muestra «DELTACOR PROPERTIES S.L.» como nombre del sitio (WebSite + og:site_name)', () => {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map(m => JSON.parse(m[1]));
  const site = blocks.find(b => b['@type'] === 'WebSite');
  assert.ok(site, 'Falta el WebSite en JSON-LD');
  assert.equal(site.name, 'DELTACOR PROPERTIES S.L.');
  assert.ok(site.alternateName.includes('deltacor.es'));
  const org = blocks.find(b => b['@type'] === 'RealEstateAgent');
  assert.equal(site.url, org.url, 'La URL del sitio es la portada del dominio');
  assert.equal(site.publisher['@id'], org['@id']);
  assert.match(html, /<meta property="og:site_name" content="DELTACOR PROPERTIES S\.L\.">/);
});

test('botones «Explorar viviendas» y «Ver viviendas» sin número entre paréntesis', () => {
  const app = appJs;
  const pre = fs.readFileSync(path.join(ROOT, 'scripts/prerender-home.mjs'), 'utf8');
  for (const src of [app, pre]) {
    assert.match(src, /if \(n > 1\) return 'Explorar viviendas';/);
    assert.doesNotMatch(src, /Explorar las \$\{n\} viviendas/);
  }
  assert.match(app, /data-open-promo-cat="\$\{esc\(p\.id\)\}">Ver viviendas<\/button>/, 'La tarjeta de promoción abre sus viviendas igual, sin el número');
  assert.doesNotMatch(app, /Ver viviendas \(\$\{/);
});

test('móvil: ningún campo baja de 16 px (el iPhone amplía la página al tocarlo) y la cabecera no tapa los destinos', () => {
  const mobile = css.slice(css.indexOf('/* Uso en el móvil:'));
  assert.ok(mobile.length > 100, 'Falta el bloque de uso en el móvil');
  assert.match(mobile, /@media\(max-width:768px\)\{[\s\S]*?input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="range"\]\):not\(\[type="file"\]\),select,textarea\{font-size:16px!important\}/);
  assert.match(mobile, /html\{scroll-padding-top:70px;scroll-padding-bottom:76px;/);
  assert.match(mobile, /@media\(hover:none\)\{[\s\S]*?\.card:hover[^{]*\{transform:none\}/, 'El efecto hover no se queda pegado al tocar');
  assert.doesNotMatch(css, /\.alz-inspector\{scroll-margin-top/, 'El margen lo da scroll-padding-top (si no, se sumarían)');
});

test('móvil: teclado en mayúsculas y sin autocorrector en DNI, códigos y referencias', () => {
  for (const id of ['dni', 'quickLookupCode', 'pick', 'q']) {
    const tag = appJs.match(new RegExp(`<input id="${id}"[^>]*>`));
    assert.ok(tag, `Falta el campo ${id}`);
    assert.match(tag[0], /autocapitalize="characters"/, `${id}: teclado en mayúsculas`);
    assert.match(tag[0], /autocorrect="off"/, `${id}: sin autocorrector`);
    assert.match(tag[0], /spellcheck="false"/, `${id}: sin corrector ortográfico`);
  }
});

test('el saludo del chat cuenta las viviendas reales al llegar los datos, no las de ejemplo', () => {
  const refresh = appJs.slice(appJs.indexOf('function refreshAllPropertyViews()'), appJs.indexOf('const DEFAULT_SITE_CONTENT'));
  assert.match(refresh, /if \(window\.__refreshChatWelcome\) window\.__refreshChatWelcome\(\);/);
  assert.match(appJs, /window\.__refreshChatWelcome = \(\) => \{[\s\S]{0,160}welcome\.textContent = chatWelcomeText\(\);/);
  assert.match(appJs, /welcome\.className = 'chat-msg bot chat-welcome';\n\s*welcome\.textContent = chatWelcomeText\(\);/);
});
