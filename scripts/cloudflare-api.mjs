/* ==========================================================================
   Acceso de SOLO LECTURA a la API de Cloudflare para los chats de mantenimiento y copias.
   El token no está en el código: lo inyecta el proxy del entorno de Claude Code
   (secreto de red «Cloudflare API token (solo lectura)» para api.cloudflare.com),
   o se toma de la variable CLOUDFLARE_API_TOKEN si existe. Sin token, las funciones
   devuelven null y los scripts siguen sin estos datos.
   Nunca se usa para cambiar nada en Cloudflare.
   ========================================================================== */
import { spawnSync } from 'node:child_process';

const CF = 'https://api.cloudflare.com/client/v4';

/**
 * El fetch de Node 22 no usa HTTPS_PROXY salvo con NODE_USE_ENV_PROXY=1. En el entorno de Claude Code
 * la red (y el token de Cloudflare) pasan por ese proxy, así que el script se relanza con la variable.
 * Llamar al principio de cada script, antes de cualquier fetch.
 */
export function ensureProxyEnv() {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxy || process.env.NODE_USE_ENV_PROXY === '1') return;
  const r = spawnSync(process.execPath, ['--disable-warning=UNDICI-EHPA', ...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' }
  });
  process.exit(r.status ?? 1);
}

export const R2_BUCKET = 'deltacor-fotos';
export const PAGES_PROJECT = 'deltacor-properties-sl';

// Con el secreto de red, el proxy sustituye este valor por el token real
const token = () => process.env.CLOUDFLARE_API_TOKEN || 'proxy-inyecta-el-token';

async function cf(pathAndQuery, { raw = false } = {}) {
  const res = await fetch(`${CF}${pathAndQuery}`, { headers: { Authorization: `Bearer ${token()}` }, signal: AbortSignal.timeout(30000) });
  if (raw) return res;
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error(`Cloudflare ${res.status}: ${(j.errors || []).map(e => e.message).join('; ') || 'sin acceso'}`);
  return j;
}

let accountPromise = null;
/** Id de la cuenta de Cloudflare, o null si no hay token válido. */
export function cfAccountId() {
  if (!accountPromise) {
    accountPromise = cf('/accounts?per_page=5')
      .then(j => (j.result && j.result[0] && j.result[0].id) || null)
      .catch(() => null);
  }
  return accountPromise;
}

/** Lista todos los objetos del bucket R2: [{ key, size, uploaded }] o null sin acceso. */
export async function listR2Objects(bucket = R2_BUCKET) {
  const acc = await cfAccountId();
  if (!acc) return null;
  const out = [];
  let cursor = '';
  for (let i = 0; i < 100; i++) {
    const j = await cf(`/accounts/${acc}/r2/buckets/${encodeURIComponent(bucket)}/objects?per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    (j.result || []).forEach(o => out.push({ key: o.key, size: o.size || 0, uploaded: o.last_modified || o.uploaded || '' }));
    cursor = j.result_info?.cursor || '';
    if (!j.result_info?.is_truncated || !cursor) break;
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/** Descarga un objeto de R2 por la API (para rutas que la web no sirve). */
export async function getR2Object(key, bucket = R2_BUCKET) {
  const acc = await cfAccountId();
  if (!acc) throw new Error('sin acceso a Cloudflare');
  const res = await cf(`/accounts/${acc}/r2/buckets/${encodeURIComponent(bucket)}/objects/${key.split('/').map(encodeURIComponent).join('/')}`, { raw: true });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Últimos despliegues de Cloudflare Pages: [{ fecha, entorno, estado, etapa, commit, mensaje }] o null. */
export async function pagesDeployments(project = PAGES_PROJECT, n = 10) {
  const acc = await cfAccountId();
  if (!acc) return null;
  const j = await cf(`/accounts/${acc}/pages/projects/${encodeURIComponent(project)}/deployments?per_page=${n}`);
  return (j.result || []).map(d => ({
    fecha: d.created_on || '',
    entorno: d.environment || '',
    estado: d.latest_stage?.status || '',
    etapa: d.latest_stage?.name || '',
    commit: d.deployment_trigger?.metadata?.commit_hash || '',
    mensaje: String(d.deployment_trigger?.metadata?.commit_message || '').split('\n')[0].slice(0, 80)
  }));
}
