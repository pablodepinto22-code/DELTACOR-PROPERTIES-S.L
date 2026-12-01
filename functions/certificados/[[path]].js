// Cloudflare Pages Function · /certificados/AAAA/MM/<uuid>.pdf
// Sirve los certificados de eficiencia energética guardados en R2 (mismo bucket que las fotos).
import { handleCertGet } from '../../src/cloudflare/photo-upload.js';

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  const key = `certificados/${parts.join('/')}`;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache && !request.headers.get('If-None-Match')) {
    const cached = await cache.match(request);
    if (cached) return cached;
  }
  const res = await handleCertGet(request, env, key);
  if (cache && res.status === 200 && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(request, res.clone()));
  }
  return res;
}
