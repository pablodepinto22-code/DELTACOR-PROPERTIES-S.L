# Configuración de Entornos y Variables — Deltacor Properties S.L.

Variables y ajustes de cada pieza: **Cloudflare Pages** (producción, `https://deltacor.es`), el build, el **Apps Script**,
la configuración del navegador (`src/config.js`) y el servidor opcional `server.js`.

---

## 1. Variables de entorno del servidor opcional (`server.js`)

No se usa en producción. Usa [`.env.example`](./.env.example) como plantilla. **Nunca subas un archivo `.env` real con credenciales al repositorio Git.**

| Variable | Por defecto | Obligatoria en prod | Descripción |
|---|---|---|---|
| `NODE_ENV` | `development` | Sí (`production`) | Modo de ejecución mostrado en el arranque sin volcar información sensible. |
| `PORT` | `3000` | Recomendada | Puerto TCP donde escucha Express. |
| `HOST` | `0.0.0.0` | No | Interfaz de red de escucha (`127.0.0.1` si corre detrás de Nginx local). |
| `TRUST_PROXY` | `1` | Sí (detrás de proxy) | Número de saltos de proxy inverso confiables para resolver `req.ip` y `X-Forwarded-Proto`. |
| `FORCE_HTTPS` | `false` | Sí (`true` con SSL) | Si es `true`, redirige `301` de HTTP a HTTPS detrás de proxy inverso validando `ALLOWED_HOSTS`. |
| `APP_URL` | *(vacía)* | Recomendada | URL pública canónica usada como respaldo para Open Graph / `<link rel="canonical">` cuando `Host` es local o no está permitido. |
| `ALLOWED_HOSTS` | *(vacía)* | Sí en producción | Lista separada por comas de hosts válidos en la cabecera `Host` (protección contra *Host Header Injection*). |
| `CORS_ALLOWED_ORIGINS` | *(vacía)* | Solo si se requiere cross-origin | Lista separada por comas de orígenes autorizados (`https://...`) para emitir `Access-Control-Allow-Origin` en activos raíz. Vacío = política `same-origin`. |
| `RATE_LIMIT_WINDOW_MS` | `60000` | No | Ventana de rate limiting por IP en milisegundos (mín. 1000 ms). |
| `RATE_LIMIT_MAX` | `240` | No | Número máximo de peticiones `GET`/`HEAD` por IP dentro de la ventana (mín. 10). |

### Variable del build estático (`scripts/build-static.mjs`)

| Variable / argumento | Por defecto | Descripción |
|---|---|---|
| `SITE_URL` o `--site-url=` | *(vacía = URL de GitHub Pages)* | Dominio público con `https://`. En producción, `https://deltacor.es`. El build sustituye la URL de GitHub Pages en `dist/index.html`, recalcula los hashes CSP y genera `dist/.htaccess` (con redirección al dominio canónico), `dist/sitemap.xml` y `dist/robots.txt`. Una URL no HTTPS o mal formada detiene el build. En GitHub Actions se lee de la variable de repositorio `SITE_URL` (workflow de Pages) o del formulario del workflow «Paquete para OVH». |
| `SEO_PAGES=1` | *(vacía)* | Genera las páginas SEO (`promociones/`, `viviendas/`) y la portada pre-generada con datos de Firestore. `npm run build:cloudflare` lo activa. |

### Cloudflare Pages (producción, ver `MANUAL-CLOUDFLARE.md`)

| Nombre | Tipo | Valor actual · descripción |
|---|---|---|
| `SITE_URL` | Variable de entorno (Production) | `https://deltacor.es`. La usa el build (`npm run build:cloudflare`). |
| `PHOTOS` | Binding de R2 (Settings → Functions) | Bucket `deltacor-fotos`. Guarda fotos, planos, certificados y modelos 3D. Sin él, `GET /api/upload` responde `configured:false` y el panel guarda las fotos comprimidas en Firestore. |
| `PHOTOS_PUBLIC_BASE` | Variable de entorno (opcional) | Dominio propio del bucket (p. ej. `https://fotos.deltacor.es`). Vacía = archivos servidos por las funciones en `/fotos/...`. |

### GitHub Actions (Settings → Secrets and variables → Actions)

| Nombre | Tipo | Descripción |
|---|---|---|
| `CF_PAGES_DEPLOY_HOOK` | Secreto | *Deploy hook* de Cloudflare Pages para la reconstrucción diaria (páginas SEO). Lo pega el propietario en GitHub; nunca en el código ni en el chat. |
| `SITE_URL` | Variable (opcional) | Destino de la redirección de `github.io`. Por defecto `https://deltacor.es`. |

### Google Apps Script · Propiedades del script (privadas, nunca en el repositorio)

| Propiedad | Obligatoria | Descripción |
|---|---|---|
| `BREVO_API_KEY` | Para usar Brevo | Clave API de Brevo. Solo se guarda en ⚙️ Configuración del proyecto → Propiedades del script. |
| `BREVO_SENDER_EMAIL` | Para usar Brevo | Remitente verificado en Brevo. Actual: `info@deltacor.es`. Sin él se usa Gmail. |
| `BREVO_REPLY_TO` | Recomendada | Buzón que recibe las respuestas y las bajas. Actual: `info@deltacor.es`. |
| `BREVO_SENDER_NAME` | No | Nombre visible del remitente (por defecto «Deltacor Properties»). |

Sin `BREVO_API_KEY` + `BREVO_SENDER_EMAIL`, o si Brevo responde con error, todos los correos automáticos salen por Gmail (MailApp). `doGet` solo informa de `mailProvider: 'brevo' | 'gmail'`, nunca de la clave.

Además, en el **código** del script, `var NOTIFY_EMAIL = 'info@deltacor.es';` indica a qué buzón llegan los avisos de
consultas y solicitudes nuevas (vacío = la cuenta propietaria del script). Ver [CORREO.md](./CORREO.md).

---

## 2. Configuración del cliente (`src/config.js`)

La configuración pública del navegador está centralizada en [`src/config.js`](./src/config.js):

- **`FIREBASE_CONFIG`:** Identificadores públicos del proyecto Firebase (`apiKey`, `authDomain`, `projectId`, etc.). *Recordatorio: la `apiKey` de Firebase Web es un identificador de proyecto público, no un secreto de autorización; la seguridad real reside en `firestore.rules`, Firebase Auth y las restricciones de dominio/API Key en Google Cloud Console.*
- **`DEFAULT_INTEGRATIONS`:**
  - `googleSheetUrl`: **siempre vacía (`''`) en código público** por privacidad RGPD; solo se lee desde Firestore `/config/general` cuando el usuario es un administrador verificado.
  - `appsScriptUrl`: endpoint `/exec` público del Web App de Google Apps Script.
  - `web3formsKey`: clave pública de recepción de formularios Web3Forms.
- **`getRuntimeBaseUrl()`:** Calcula dinámicamente la URL base a partir de `location.href` (sin hardcodear un dominio definitivo que aún no esté activo).

### Sobrescritura por entorno sin modificar código (`__DELTACOR_CONFIG__`)
Si en un futuro deseas desplegar un entorno **staging** con un proyecto Firebase o Web App distinto sin tocar `src/config.js`, puedes inyectar un script externo propio antes del módulo principal definiendo `window.__DELTACOR_CONFIG__`:

```js
window.__DELTACOR_CONFIG__ = {
  baseUrl: 'https://staging.tu-dominio.es/',
  firebase: { projectId: 'tu-proyecto-staging' },
  integrations: {
    appsScriptUrl: 'https://script.google.com/macros/s/TU_SCRIPT_STAGING/exec'
  }
};
```

---

## 3. Configuración por entorno

| Parámetro | Desarrollo local | Vistas previas (PR) | Producción |
|---|---|---|---|
| **Dirección** | `http://127.0.0.1:3000` (`npm run dev`) | `*.deltacor-properties-sl.pages.dev` (Cloudflare, `noindex`) | `https://deltacor.es` |
| **Firebase Auth · dominios autorizados** | `localhost`, `127.0.0.1` | Solo si se autoriza ese subdominio (si no, el login con Google falla) | `deltacor.es`, `www.deltacor.es` |
| **Google Cloud · API Key por referrer** | Localhost | El de `pages.dev` | Restringida a los dominios anteriores |
| **Base de datos / Sheets** | Emulador o copia de pruebas (nunca la hoja real) | Producción (cuidado al probar) | Proyecto `invencor-a1477` + hoja oficial |

---

## 4. Higiene de secretos

- No guardar nunca claves privadas de servicio (`serviceAccountKey.json`), tokens de acceso ni enlaces privados de Google Sheets en el repositorio, en `.env.example` ni en la documentación.
- Verificar antes de cualquier commit que `.gitignore` excluye `.env`, `.env.*` (excepto `.env.example`), `dist/` y cualquier archivo de credenciales.
