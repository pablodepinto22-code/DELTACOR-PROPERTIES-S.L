// Cloudflare Pages Function · /api/upload
// GET    → estado (el panel lo usa para saber si la subida a R2 está disponible)
// POST   → subida de una foto, un documento PDF (certificado energético o plano técnico) o un modelo 3D (JSON) por un administrador verificado
//          (multipart: file, idToken, kind; kind = 'certificado' o 'plano_pdf' para PDF, 'modelo3d' para el JSON 3D)
// DELETE → borra un PDF sustituido o eliminado (certificados/ o planos/; JSON: key, idToken)
// Requiere en Cloudflare Pages: binding de R2 llamado PHOTOS (ver MANUAL-CLOUDFLARE.md).
import { handleUploadStatus, handleUpload, handleDelete } from '../../src/cloudflare/photo-upload.js';

export const onRequestGet = ({ env }) => handleUploadStatus(env);

export const onRequestPost = ({ request, env }) => handleUpload(request, env);

export const onRequestDelete = ({ request, env }) => handleDelete(request, env);
