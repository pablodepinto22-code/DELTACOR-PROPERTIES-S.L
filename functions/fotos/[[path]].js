// Cloudflare Pages Function · /fotos/AAAA/MM/<uuid>.<ext>
// Sirve las fotos guardadas en R2 cuando el bucket no tiene un dominio propio (PHOTOS_PUBLIC_BASE).
// Usa la caché de Cloudflare para no leer R2 en cada visita.
import { handlePhotoGet } from '../../src/cloudflare/photo-upload.js';

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  const key = `fotos/${parts.join('/')}`;

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache && !request.headers.get('If-None-Match')) {
    const cached = await cache.match(request);
    if (cached) return cached;
  }
  const res = await handlePhotoGet(request, env, key);
  if (cache && res.status === 200 && typeof context.waitUntil === 'function') {
    context.waitUntil(cache.put(request, res.clone()));
  }
  return res;
}
