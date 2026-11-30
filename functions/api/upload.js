// Cloudflare Pages Function · /api/upload
// GET  → estado (el panel lo usa para saber si la subida a R2 está disponible)
// POST → subida de una foto por un administrador verificado (multipart: file, idToken, kind)
// Requiere en Cloudflare Pages: binding de R2 llamado PHOTOS (ver MANUAL-CLOUDFLARE.md).
import { handleUploadStatus, handleUpload } from '../../src/cloudflare/photo-upload.js';

export const onRequestGet = ({ env }) => handleUploadStatus(env);

export const onRequestPost = ({ request, env }) => handleUpload(request, env);
