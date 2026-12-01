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

test('formularios de contacto: Apps Script v4.9 primero y Web3Forms solo como respaldo', () => {
  const calls = (html.match(/\bsendContactMessage\(\{/g) || []).length;
  assert.equal(calls, 4, 'Consulta rápida, chat, lista de espera y aviso de candidatura usan sendContactMessage');
  // sendWeb3Forms solo se llama desde el respaldo de sendContactMessage y del alta de suscriptores
  const direct = (html.match(/\bsendWeb3Forms\(/g) || []).length - 1; // menos la definición
  assert.equal(direct, 2);
  assert.match(html, /action: 'contact_message'/);
  // El aviso de candidatura por Apps Script no incluye el número de documento
  assert.match(html, /Documento: \$\{payload\.tipoDoc\} \(número completo en la hoja de candidaturas\)/);
});

test('fotos del panel: todas pasan por prepareImageForUpload (R2 si existe, si no el sistema actual)', () => {
  assert.equal((html.match(/await prepareImageForUpload\(f,/g) || []).length, 5);
  assert.equal((html.match(/\bcompressImageFile\(/g) || []).length, 2, 'Solo la definición y el respaldo dentro de prepareImageForUpload');
  assert.match(html, /const PHOTO_UPLOAD_ENDPOINT = '\.\/api\/upload';/);
  assert.match(html, /data\.service === 'deltacor-photo-upload'/);
});

test('ninguna clave de Brevo en el repositorio (solo en Propiedades del script)', () => {
  const files = ['index.html', 'src/apps-script-template.js', 'src/config.js', 'MANUAL-CLOUDFLARE.md', 'ENVIRONMENT.md'];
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
  // Patrones de solvencia antigua: ingresos / 3, ingresos >= renta * 3, textos «ratio 3x/3×»
  assert.equal(/ingresos[^\n;]{0,30}\/ 3\b/i.test(html), false);
  assert.equal(/>= (?:Number\(prop\.r \|\| 0\)|prop\.r|v\.r) \* 3/.test(html), false);
  assert.equal(/Math\.floor\((?:inc|monthlyRounded|safeIngresos|mathVal) \/ 3\)/.test(html), false);
  // (se excluye el mapa LEGACY_SOLVENCY_TEXTS, que contiene el texto antiguo para poder reconocerlo)
  const htmlSinLegacy = html.replace(/const LEGACY_SOLVENCY_TEXTS = new Map\(\[[\s\S]*?\]\);/, '');
  assert.equal(/ratio 3[x×]|solvencia 3[x×]|\(3[x×]\)|3 veces la renta/i.test(htmlSinLegacy), false);
  assert.match(html, /Total estimado a la firma/, 'La entrada (1.er mes + fianza + garantía) sigue existiendo');
  // Los textos antiguos guardados en Firestore se migran solo si coinciden exactamente
  assert.match(html, /const LEGACY_SOLVENCY_TEXTS = new Map/);
  assert.match(html, /migrateLegacySolvencyText\(incoming\?\.title/);
  const gas = fs.readFileSync(path.join(ROOT, 'src/apps-script-template.js'), 'utf8');
  assert.equal(gas.includes('Renta máx. 3x'), false);
  assert.equal(gas.includes("'Renta máx. 40% (€)'"), true);
});

test('viviendas: la referencia es editable y al renombrar se migra todo sin perder enlaces', () => {
  const field = (html.match(/<input id="ueRef"[^>]*>/) || [])[0] || '';
  assert.ok(field, 'Existe el campo de referencia');
  assert.equal(/readonly/i.test(field), false, 'La referencia ya no es de solo lectura al editar');
  // Renombrado: guarda primero la nueva, retira la antigua, actualiza candidaturas y conserva alias
  assert.match(html, /const renaming = !isNew && Boolean\(currentRef\) && ref !== currentRef;/);
  assert.match(html, /const savedNew = await cloudSaveUnit\(updatedUnit\);[\s\S]{0,900}await cloudDeleteUnit\(oldRef/);
  assert.match(html, /updatedUnit\.refAliases = /);
  assert.match(html, /if \(!sol\.archived\) enqueueSheetOp\('upsert', sol\);/);
  // Enlaces/QR antiguos redirigen a la referencia actual
  assert.match(html, /const aliasUnit = V\.find\(x => !x\.deleted && Array\.isArray\(x\.refAliases\)/);
});

test('auto-reparación de Cadmia: no recrea ni recoloca REF-01…45 cuando hay datos reales en Firestore', () => {
  assert.match(html, /const allowSeedRepair = forceRepair45 \|\| FB_VIVIENDAS_EMPTY \|\| !FB_DB_ONLINE;/);
  assert.equal((html.match(/if \(allowSeedRepair && \(getAllPromoUnits\(cadmiaId\)\.length < 45 \|\| forceRepair45\)\)/g) || []).length, 2);
  assert.match(html, /refAliases : \[\]\)\.forEach\(a => existingRefs\.add/);
});

test('inventario: modo «Editar varias» con guardado conjunto en un único lote', () => {
  assert.match(html, /id="bulkEditToggleBtn"/);
  assert.match(html, /id="bulkSaveBtn"/);
  assert.match(html, /const plan = planBulkUnitEdit\(\{ units: V, edits, promoIds: new Set\(\[\.\.\.PROMOS\.map\(p => p\.id\), SIN_PROMO_ID\]\) \}\);/, 'Acepta las promociones y «sin promoción»');
  // Las referencias antiguas se borran en el mismo lote en que se guardan las nuevas
  assert.match(html, /\.\.\.plan\.deleteRefs\.map\(r => \(\{ type: 'delete', ref: doc\(fbDb, 'viviendas', String\(r\)\) \}\)\)/);
  assert.match(html, /const solsUpdated = propagateUnitRefRenames\(plan\.renames\);/);
});

test('interfaz: botón «Contacto» único, precios con miles, lista prioritaria móvil y % de solvencia', () => {
  // Un único botón flotante con menú (Instagram/WhatsApp integrados en el menú)
  assert.match(html, /<button class="chat-fab" id="chatFab"[^>]*aria-haspopup="menu"/);
  assert.match(html, /<div class="fab-menu" id="fabMenu" role="menu"/);
  assert.match(html, /\.ig-fab,\.wa-fab\{display:none!important\}/);
  for (const act of ['calc', 'mail']) assert.match(html, new RegExp(`data-fab-act="${act}"`));
  // Precios: siempre con punto de miles
  assert.match(html, /const eur = n => fmtNum\(n\) \+ ' €';/);
  assert.equal((1192).toLocaleString('de-DE'), '1.192');
  // Lista prioritaria: arriba si no hay viviendas disponibles
  assert.match(html, /const slot = dispNow\.length \? \$\('homeAlertBottomSlot'\) : \$\('homeAlertTopSlot'\);/);
  // Inventario: cabecera y referencia fijas en «Editar varias»
  assert.match(html, /\.bulk-tbl thead th\{position:sticky;top:0/);
  assert.match(html, /\.bulk-tbl tbody td:first-child\{position:sticky;left:0/);
  // Candidaturas: % de la renta sobre ingresos
  assert.match(html, /fmtPct\(solvencyPct\(prop\.r, safeIngresos\)\)} de sus ingresos/);
});

test('stripUndefinedDeep conserva los Timestamp de Firestore (si no, las reglas de visitas rechazan la reserva)', () => {
  const src = html.match(/function stripUndefinedDeep\(val\) \{[\s\S]*?\n\}/)[0];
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
  assert.match(html, /VISITS_ADMIN_INFLIGHT = fetchVisitsForAdmin\(\)/, 'La pestaña reutiliza la carga en curso');
  assert.match(html, /const visitsReady = loadVisitsForAdmin\(\{ reconcile: false \}\);/, 'Se carga en paralelo con las candidaturas');
  assert.match(html, /if \(VISITS_LOAD_ERROR\) \{\s*body\.innerHTML = visitsLoadErrorHtml\(true\);/, 'Si falla, explica el motivo en vez de reintentar sin fin');
  assert.match(html, /falta <b>publicar las reglas nuevas<\/b>/);
});

test('visitas (admin): se redibuja con datos actuales y las operaciones delicadas usan transacción', () => {
  const tab = html.slice(html.indexOf("if (adminTab === 'visitas') {"), html.indexOf("if (adminTab === 'suscriptores') {"));
  // Bug: «promoSlots» se calculaba una vez y al borrar seguía viéndose el hueco hasta recargar
  assert.match(tab, /const drawVisits = \(\) => \{[\s\S]{0,200}const promoSlots = VISIT_SLOTS\.filter/, 'promoSlots se recalcula en cada dibujo');
  assert.doesNotMatch(tab.slice(0, tab.indexOf('const drawVisits')), /const promoSlots/, 'Sin copia congelada fuera de drawVisits');
  assert.match(tab, /data-vis-refresh/, 'Botón Actualizar');
  assert.match(tab, /data-vis-del-day/, 'Borrar los huecos libres del día');
  assert.match(tab, /visitGenPrefs = \{ start: \$\('visGenStart'\)\.value/, 'El generador recuerda el último horario');
  assert.match(tab, /where\('promoId', '==', visitAdminPromo\)/, 'Antes de crear, se consultan los huecos reales del servidor');
  for (const fn of ['async function bookVisitSlot', 'async function cancelVisitBooking', 'async function closeVisitInvite']) {
    const body = html.slice(html.indexOf(fn), html.indexOf(fn) + 1500);
    assert.match(body, /runTransaction\(fbDb/, `${fn} usa transacción`);
  }
  assert.match(tab, /if \(sn\.data\(\)\.booked\) \{ busy\.push/, 'Nunca borra un hueco que se acaba de reservar');
});

test('visitas (admin): borrar quita el hueco de la pantalla al instante, antes de esperar al servidor', () => {
  const tab = html.slice(html.indexOf("if (adminTab === 'visitas') {"), html.indexOf("if (adminTab === 'suscriptores') {"));
  const del = tab.slice(tab.indexOf('if (t.dataset.visDel || t.dataset.visDelDay) {'));
  const optimistic = del.indexOf('VISIT_SLOTS = VISIT_SLOTS.filter(x => !ids.includes(x.id));');
  const server = del.indexOf('await runTransaction(fbDb');
  assert.ok(optimistic > 0 && optimistic < server, 'Primero se quita de la pantalla, después se confirma con el servidor');
  assert.match(del, /VISIT_SLOTS = \[\.\.\.VISIT_SLOTS, \.\.\.back\]/, 'Si falla, el hueco vuelve a aparecer');
});

test('historial del cliente independiente del Excel y del Archivo (copia mínima sin datos sensibles)', () => {
  assert.match(html, /id="caTabHist"/, 'La pestaña Historial existe');
  const fn = html.slice(html.indexOf('const buildClientHistoryRecord'), html.indexOf('async function cloudDeleteSol'));
  assert.match(fn, /clientHistoryOnly: true/);
  for (const sensitive of ['dni', 'telefono', 'ingresos', 'comentario', 'tipoDoc']) {
    assert.doesNotMatch(fn, new RegExp(`\\b${sensitive}\\s*:`), `La copia no guarda ${sensitive}`);
  }
  assert.match(html, /trackBgOp\(cloudKeepClientHistory\(sol, 'Rechazada'\)\)/, 'Rechazar sin Archivo conserva el historial del cliente');
  assert.match(html, /trackBgOp\(cloudKeepClientHistory\(sol, sol\.archiveReason \|\| 'Archivada'\)\)/, 'Eliminar del Archivo conserva el historial del cliente');
  assert.match(html, /\.filter\(s => s && !s\.deleted && !s\.clientHistoryOnly\)/, 'El panel admin no carga esas copias');
  assert.match(html, /return SOLS\.filter\(s => Boolean\(s\.archived\) && !s\.deleted && !s\.clientHistoryOnly\);/);
});

test('SEO: títulos orientados a búsquedas, enlace estático al listado y datos de empresa', () => {
  assert.match(html, /<title>Pisos de obra nueva en alquiler en Móstoles \(Madrid\) · Deltacor Properties<\/title>/);
  assert.match(html, /<a href="\.\/promociones\/">Promociones de obra nueva en Móstoles<\/a>/, 'Enlace sin JavaScript para que Google descubra las páginas');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/)[1]);
  assert.equal(ld['@type'], 'RealEstateAgent');
  assert.ok(ld.sameAs.some(u => u.includes('instagram.com')));
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-pages.yml'), 'utf8');
  assert.match(wf, /SEO_PAGES: '1'/, 'La publicación genera las páginas SEO');
  assert.match(wf, /schedule:\s*\n\s*- cron:/, 'Y se republica a diario');
});

test('ficha: la descripción se muestra como resumen + apartados plegables (no un bloque de texto)', () => {
  assert.match(html, /\$\{renderUnitDescriptionHtml\(v\.desc, 'fichaDesc'\)\}/);
  assert.doesNotMatch(html, /<p class="m" style="margin-top:10px">\$\{esc\(v\.desc\)\}<\/p>/);
  assert.match(html, /const descBtn = e\.target\.closest\('\[data-desc-toggle\]'\);/, 'Botón plegar/desplegar sin manejadores inline (CSP)');
  assert.match(html, /aria-expanded="false" aria-controls="\$\{idBase\}More"/, 'Accesible');
});

test('ascensor y certificados: sin datos inventados y conectados de extremo a extremo', () => {
  assert.doesNotMatch(html, /Consumo &lt; 28 kWh/, 'Ya no se muestra un consumo inventado');
  assert.doesNotMatch(html, /\$\{floorFullLabel\(v\.pl\)\} · Sí`/, 'El ascensor ya no es un «Sí» fijo');
  assert.doesNotMatch(html, /esc\(v\.cee \|\| 'A'\)/, 'La letra CEE ya no se da por hecha («A» por defecto)');
  assert.match(html, /\.\.\.\(normalizeEnergyCert\(p\.energyCert, 'promo'\) \? \{ energyCert:/, 'normalizePromo conserva el certificado global al recargar');
  assert.match(html, /if \(ascChoice === undefined\) delete updatedUnit\.asc; else updatedUnit\.asc = ascChoice;/);
  assert.match(html, /UNIT_OPTIONAL_KEYS\.forEach\(k => \{ if \(!\(k in updatedUnit\)\) delete V\[existingIdx\]\[k\]; \}\);/, 'Quitar un dato lo borra también en memoria');
  assert.match(html, /promoCertEd\.commit\(\);/);
  assert.match(html, /unitCertEd\.commit\(\{ keepPdf: ceeMode === 'own' \}\);/);
  assert.match(html, /dlg\.addEventListener\('close', \(\) => \{ if \(!unitCertCommitted\) unitCertEd\.rollback\(\); \}, \{ once: true \}\);/, 'Cerrar sin guardar no deja PDF huérfanos');
});

test('textos del administrador: se guardan y muestran tal cual (sin sustituir «Invercor» ni rellenar vacíos)', () => {
  assert.doesNotMatch(html, /migrateLegacyPromoText/, 'Sin reescritura de marca en ningún texto');
  assert.doesNotMatch(html, /replace\(\/\\bINVERCOR\\b\/g/, 'Nada sustituye «INVERCOR»');
  const save = html.slice(html.indexOf('const nextContent = mergeSiteContent({'), html.indexOf('SITE_CONTENT = nextContent;'));
  assert.ok(save.length > 100);
  assert.doesNotMatch(save.replace('DEFAULT_SITE_CONTENT.calidades[i].icon', '').replace('mapUrl || DEFAULT_SITE_CONTENT.mapUrl', ''), /DEFAULT_SITE_CONTENT/, 'Al guardar no se cuela el texto de fábrica');
  assert.match(html, /no puede quedar vacío/, 'Los obligatorios avisan en vez de rellenarse solos');
  assert.match(html, /\$\('quienesP2'\)\.hidden = !sc\.aboutP2;/, 'Un párrafo opcional vacío no se muestra');
  assert.doesNotMatch(html, /'Obra nueva · CEE A'\)\)\.trim\(\)/, 'La promoción no se rellena con «CEE A» inventado');
  assert.match(html, /portalsLabel: p\.portalsLabel !== undefined && p\.portalsLabel !== null \? String\(p\.portalsLabel\)\.trim\(\)/);
  assert.match(html, /id="ueOpenPromoCert"/, 'Desde la vivienda se llega al certificado global y su PDF');
});

test('panel de admin: navegación agrupada y accesible sin perder secciones ni identificadores', () => {
  for (const key of ['promociones', 'inventario', 'candidatos', 'visitas', 'archivo', 'suscriptores', 'qrs', 'blog', 'web', 'usuarios', 'config']) {
    assert.match(html, new RegExp(`\\{ key: '${key}', id: 'admTab`), `Sección ${key} presente`);
  }
  for (const id of ['admTabPromos', 'admTabInv', 'admTabCand', 'admTabVisits', 'admTabArch', 'admTabSubs', 'admStatPromos', 'admStatInv', 'admStatActive', 'admStatArch']) {
    assert.ok(html.includes(id), `Se conserva #${id}`);
  }
  assert.match(html, /<nav class="tabs adm-nav" id="admTabs" aria-label="Secciones del panel de administración">/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /<h2 class="adm-title" id="admTitle" tabindex="-1">\$\{esc\(curSection\.title\)\}<\/h2>/, 'El título cambia según la sección');
  assert.match(html, /<section id="admBody" aria-labelledby="admTitle" tabindex="-1"><\/section>/);
  assert.match(html, /data-adm-skip>Saltar al contenido/);
  assert.doesNotMatch(html, /<h2>Gestión de Promociones · Deltacor Properties<\/h2>/);
});

test('viviendas independientes (sin promoción): editor, filtros, visitas y reparación automática', () => {
  assert.match(html, /<option value="\$\{SIN_PROMO_ID\}" \$\{curPromoId === SIN_PROMO_ID \? 'selected' : ''\}>— Sin promoción \(vivienda independiente\) —<\/option>/);
  assert.match(html, /id="ueUbicacion"/);
  assert.match(html, /if \(pid === SIN_PROMO_ID\) return STANDALONE_PROMO;/, 'getPromoById ya no la mete en la primera promoción');
  assert.match(html, /const promoIdSet = new Set\(\[\.\.\.PROMOS\.map\(p => p\.id\), SIN_PROMO_ID\]\);/, 'La reparación automática no las recoloca en Cadmia');
  assert.match(html, /promoId: prop \? visitGroupIdFor\(prop\) : 'cadmia',/, 'Cada independiente tiene su propio calendario de visitas');
  assert.match(html, /data-cat-promo="\$\{SIN_PROMO_ID\}"/, 'Filtro en el catálogo público');
});
