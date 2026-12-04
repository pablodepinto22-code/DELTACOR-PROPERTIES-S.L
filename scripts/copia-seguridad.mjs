#!/usr/bin/env node
/* ==========================================================================
   Copia de seguridad pública (la hace un chat de Claude, sin pedir claves)
   Guarda lo que se puede leer sin iniciar sesión:
     - Firestore: promociones, viviendas, consejos y config/siteContent (textos de la web)
     - Archivos de R2: fotos/, planos/, certificados/, modelos3d/. Con el token de solo lectura de
       Cloudflare del entorno, TODOS los del bucket; sin él, los que aparecen en los datos.
     - El código del repositorio (git bundle)
   NO guarda solicitudes, suscriptores, visitas ni administradores (datos personales):
   esos se descargan desde el panel → Configuración → «Descargar copia completa».
   Ver COPIAS-DE-SEGURIDAD.md.

   Uso:
     node scripts/copia-seguridad.mjs <carpeta-salida> [--sin-archivos] [--sin-codigo] [--anterior=manifest.json]
   Resultado: <carpeta-salida>/deltacor-copia-publica-AAAA-MM-DD.zip (+ la carpeta sin comprimir)
   Código de salida: 0 todo bien · 2 copia hecha pero con archivos que no se pudieron descargar · 1 error
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FIREBASE_CONFIG } from '../src/config.js';
import {
  PUBLIC_COLLECTIONS, PUBLIC_CONFIG_DOCS, buildBackup, validateBackup, restDocToEntry, backupSummary
} from '../src/backup.js';
import { listR2Objects, getR2Object, ensureProxyEnv } from './cloudflare-api.mjs';

ensureProxyEnv();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://deltacor.es';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const opt = name => (args.find(a => a.startsWith(`${name}=`)) || '').slice(name.length + 1);
const outArg = args.find(a => !a.startsWith('--'));
if (!outArg) {
  console.error('Uso: node scripts/copia-seguridad.mjs <carpeta-salida> [--sin-archivos] [--sin-codigo] [--anterior=manifest.json]');
  process.exit(1);
}

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const name = `deltacor-copia-publica-${day}`;
const outRoot = path.resolve(outArg);
const dir = path.join(outRoot, name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

async function fetchRetry(url, { tries = 3, timeoutMs = 30000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'deltacor-copia/1' } });
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      last = e;
      await new Promise(r => setTimeout(r, 800 * 2 ** i));
    }
  }
  throw last;
}

async function listCollection(col) {
  const out = [];
  let token = '';
  do {
    const url = `${FS_BASE}/${col}?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = await fetchRetry(url);
    if (!res.ok) throw new Error(`Firestore ${col}: HTTP ${res.status}`);
    const j = await res.json();
    (j.documents || []).forEach(d => out.push(restDocToEntry(d)));
    token = j.nextPageToken || '';
  } while (token);
  return out;
}

async function getDocEntry(pathRel) {
  const res = await fetchRetry(`${FS_BASE}/${pathRel}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore ${pathRel}: HTTP ${res.status}`);
  return restDocToEntry(await res.json());
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i], i); }
  }));
  return results;
}

const fmtBytes = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;

try {
  console.log(`Copia pública de ${SITE} · proyecto ${FIREBASE_CONFIG.projectId}`);
  // 1) Datos de Firestore
  const colecciones = {};
  for (const c of PUBLIC_COLLECTIONS) {
    colecciones[c] = await listCollection(c);
    console.log(`  ✔ ${c}: ${colecciones[c].length} documentos`);
  }
  const config = [];
  for (const id of PUBLIC_CONFIG_DOCS) {
    const e = await getDocEntry(`config/${id}`);
    if (e) config.push(e);
    console.log(`  ${e ? '✔' : '⚠'} config/${id}${e ? '' : ' no existe'}`);
  }
  const backup = buildBackup({ alcance: 'publica', proyecto: FIREBASE_CONFIG.projectId, fecha: now, colecciones, config });
  const problems = validateBackup(backup);
  if (problems.length) throw new Error(`La copia no es válida: ${problems.join('; ')}`);
  fs.writeFileSync(path.join(dir, 'datos-publicos.json'), JSON.stringify(backup, null, 2));

  // 2) Archivos de R2: todos los del bucket (si hay acceso de lectura a Cloudflare) + los que aparecen en los datos
  const archivos = [];
  const fallos = [];
  let r2 = null;
  let sinUsar = [];
  let rotos = [];
  if (!flag('--sin-archivos')) {
    try { r2 = await listR2Objects(); } catch (e) { console.log(`  ⚠ No se pudo listar R2 (${e.message}): se copian solo los archivos que aparecen en los datos`); }
    const inData = new Set(backup.archivos);
    const inR2 = new Set((r2 || []).map(o => o.key));
    if (r2) {
      sinUsar = [...inR2].filter(k => !inData.has(k)).sort();
      rotos = [...inData].filter(k => !inR2.has(k)).sort();
      console.log(`  ✔ R2 (${r2.length} archivos en el bucket): ${sinUsar.length} sin usar en ninguna vivienda o promoción${rotos.length ? ` · ✖ ${rotos.length} usados en los datos pero que no están en R2` : ''}`);
    } else {
      console.log('  ⚠ Sin acceso de lectura a Cloudflare: se copian solo los archivos que aparecen en los datos');
    }
    const keys = [...new Set([...inData, ...inR2])].sort();
    console.log(`  Descargando ${keys.length} archivos…`);
    await mapLimit(keys, 4, async key => {
      try {
        let buf;
        const res = await fetchRetry(`${SITE}/${key.split('/').map(encodeURIComponent).join('/')}`, { timeoutMs: 60000 });
        if (res.ok) buf = Buffer.from(await res.arrayBuffer());
        else if (inR2.has(key)) buf = await getR2Object(key); // ruta que la web no sirve: se lee de R2 directamente
        else { fallos.push({ key, error: `HTTP ${res.status}` }); return; }
        const dest = path.join(dir, 'archivos', ...key.split('/'));
        if (!dest.startsWith(path.join(dir, 'archivos') + path.sep)) throw new Error('ruta no válida');
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        archivos.push({ key, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), usado: inData.has(key) });
      } catch (e) {
        fallos.push({ key, error: String(e.message || e) });
      }
    });
    archivos.sort((a, b) => a.key.localeCompare(b.key));
    fallos.sort((a, b) => a.key.localeCompare(b.key));
    console.log(`  ✔ archivos: ${archivos.length} (${fmtBytes(archivos.reduce((n, a) => n + a.bytes, 0))})${fallos.length ? ` · ✖ ${fallos.length} sin descargar` : ''}`);
  }

  // 3) Código del repositorio
  let commit = '';
  if (!flag('--sin-codigo')) {
    try {
      commit = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const bundle = path.join(dir, 'codigo.bundle');
      execFileSync('git', ['-C', ROOT, 'bundle', 'create', bundle, 'HEAD'], { stdio: 'ignore' });
      execFileSync('git', ['-C', ROOT, 'bundle', 'verify', bundle], { stdio: 'ignore' }); // se puede clonar
      console.log(`  ✔ código: commit ${commit.slice(0, 7)} (codigo.bundle, verificado)`);
    } catch (e) {
      console.log(`  ⚠ código: no se pudo crear el bundle (${String(e.message || e).split('\n')[0]})`);
    }
  }

  // 4) Manifiesto y comparación con la copia anterior
  const manifest = {
    formato: 'deltacor-copia-manifiesto', version: 1, fecha: backup.fecha, proyecto: backup.proyecto, web: SITE,
    commit, recuento: backup.recuento, r2Listado: !!r2, archivos, fallos, sinUsar, rotos,
    totalBytesArchivos: archivos.reduce((n, a) => n + a.bytes, 0)
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const prevPath = opt('--anterior');
  if (prevPath) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
      console.log(`  Comparación con la copia del ${String(prev.fecha || '').slice(0, 10)}:`);
      for (const k of new Set([...Object.keys(prev.recuento || {}), ...Object.keys(manifest.recuento)])) {
        const a = prev.recuento?.[k] ?? 0, b = manifest.recuento[k] ?? 0;
        const warn = b < a ? '  ⚠ ha bajado' : '';
        console.log(`    ${k}: ${a} → ${b}${warn}`);
      }
      if (!flag('--sin-archivos')) {
        const before = new Set((prev.archivos || []).map(a => a.key));
        const after = new Set(archivos.map(a => a.key));
        const gone = [...before].filter(k => !after.has(k));
        console.log(`    archivos: ${before.size} → ${after.size}${gone.length ? ` · ${gone.length} ya no están (cambiados o borrados)` : ''}`);
      }
    } catch (e) {
      console.log(`  ⚠ No se pudo leer la copia anterior: ${e.message}`);
    }
  }
  fs.writeFileSync(path.join(dir, 'LEEME.txt'), [
    `Copia de seguridad pública de ${SITE} · ${backup.fecha}`,
    '',
    'datos-publicos.json  Promociones, viviendas, consejos y textos de la web (Firestore).',
    'archivos/            Fotos, planos, certificados y modelos 3D (Cloudflare R2), con la misma ruta que en la web.',
    '                     En manifest.json, «usado: false» = archivo que está en R2 pero no lo usa ninguna vivienda.',
    'codigo.bundle        El código de la web (git). Se recupera con: git clone codigo.bundle deltacor && cd deltacor && git switch -c main',
    'manifest.json        Recuentos, lista de archivos con su huella SHA-256 y archivos que no se pudieron descargar.',
    '',
    'No incluye solicitudes, suscriptores, visitas ni administradores: esa copia se descarga desde',
    'el panel de administración → Configuración → «Descargar copia completa».',
    'Cómo restaurar: ver COPIAS-DE-SEGURIDAD.md en el repositorio.',
    ''
  ].join('\n'));

  // 5) Comprimir
  let zipPath = path.join(outRoot, `${name}.zip`);
  fs.rmSync(zipPath, { force: true });
  try {
    execFileSync('zip', ['-qr', zipPath, name], { cwd: outRoot, stdio: 'ignore' });
  } catch {
    zipPath = path.join(outRoot, `${name}.tar.gz`);
    execFileSync('tar', ['-czf', zipPath, name], { cwd: outRoot });
  }
  console.log(`\nResumen: ${backupSummary(backup)} · archivos ${archivos.length}${fallos.length ? ` (${fallos.length} con fallo)` : ''}`);
  console.log(`Copia: ${zipPath} (${fmtBytes(fs.statSync(zipPath).size)})`);
  if (fallos.length) {
    console.log('\nArchivos que aparecen en los datos pero no se pudieron descargar:');
    fallos.forEach(f => console.log(`  ✖ ${f.key} · ${f.error}`));
    process.exit(2);
  }
} catch (e) {
  console.error(`✖ Error: ${e.message || e}`);
  process.exit(1);
}
