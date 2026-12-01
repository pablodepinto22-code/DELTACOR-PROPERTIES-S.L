# Guía de Despliegue — Deltacor Properties S.L.

Este documento explica cómo compilar, validar y desplegar la aplicación de forma reproducible en **hosting estático**, **servidor Node.js/Express**, **Firebase Firestore** y **Google Apps Script**, sin romper el entorno actual.

> **Aviso importante:** Antes de desplegar cualquier cambio en servicios externos (Firebase Console, Google Apps Script o servidor de producción), ejecuta siempre `npm run lint && npm run build && npm test`.

---

## 1. Preparación y verificación local (obligatorio antes de desplegar)

```bash
# 1. Validar sintaxis de servidor, build y módulos src/
npm run lint

# 2. Generar carpeta pública limpia dist/ (solo archivos públicos + hashes CSP SHA-256)
npm run build

# 3. Ejecutar suite de tests automatizados (seguridad, Apps Script v5.0, visitas, servidor)
npm test
```

La carpeta `dist/` generada contiene **únicamente** activos públicos seguros:
- `index.html`, `manifest.webmanifest`, `_headers` (con hashes SHA-256 compilados)
- Generados en cada build: `.htaccess` (OVH/Apache, con la misma CSP SHA-256), `sitemap.xml` y `robots.txt` para el dominio indicado en `SITE_URL` / `--site-url` (por defecto, GitHub Pages)
- `logo-deltacor.png`, `logo-deltacor-icon.png`, `og-deltacor.jpg`, `og-deltacor-square.jpg`
- `src/config.js`, `src/security.js`, `src/solicitations.js`, `src/units.js`, `src/apps-script-template.js`
- `assets/demo/*.webp`

**Nunca se copian a `dist/`:** `server.js`, `src/server-security.js`, `firestore.rules`, `package.json`, `.env*`, `scripts/`, `tests/` ni ficheros ocultos.

---

## 2. Opción A — Despliegue en hosting estático (actual / Cloudflare Pages / GitHub Pages / OVH Web)

1. Ejecuta `npm run build`.
2. Publica el contenido íntegro de la carpeta **`dist/`** (asegurándote de subir también `dist/src/*.js` y `dist/assets/demo/*.webp`).
3. **Cabeceras de seguridad:**
   - **Cloudflare Pages / Netlify:** reconocen automáticamente `dist/_headers` (con CSP estricta por hashes SHA-256).
   - **OVH Web Hosting (Apache):** añade las cabeceras y reglas de caché/HTTPS en un archivo `.htaccess` (ver plantilla exacta en [MANUAL-OVH.md](./MANUAL-OVH.md)).
   - **GitHub Pages:** no procesa `_headers`, pero `npm run build` endurece también el `<meta http-equiv="Content-Security-Policy">` de `dist/index.html` (hashes SHA-256, sin `'unsafe-inline'`). La publicación es automática con el workflow `.github/workflows/deploy-pages.yml` (ver abajo). Se recomienda activar *Enforce HTTPS*.

### GitHub Pages: solo redirección a deltacor.es (`.github/workflows/deploy-pages.yml`)

La web real se publica en **Cloudflare Pages** (`https://deltacor.es`). Cada `push` a `main` ejecuta `npm run lint` y `npm test`
y publica en GitHub Pages **únicamente una redirección** (`scripts/build-redirect.mjs` → `dist-redirect/`): cualquier enlace o QR
antiguo de `github.io` (incluidas rutas como `/promociones/x/` y anclas como `#ficha/INV-09`) lleva a la misma página del dominio.
No queda ninguna segunda copia de la web. El destino es la variable `SITE_URL` (por defecto `https://deltacor.es`).

Cada día (04:37 UTC) el mismo flujo llama al *deploy hook* de Cloudflare Pages (secreto `CF_PAGES_DEPLOY_HOOK`) para regenerar
las páginas SEO y el sitemap con los datos del día.

Configuración única: **Settings → Pages → Build and deployment → Source: «GitHub Actions»**. Con el origen antiguo («Deploy from a branch») GitHub publicaría el `index.html` de la raíz, que conserva `'unsafe-inline'` para desarrollo local.

---

## 2b. Opción recomendada — Cloudflare Pages + R2 (dominio y correo en OVH)

Configuración elegida para el dominio definitivo. Paso a paso completo en [MANUAL-CLOUDFLARE.md](./MANUAL-CLOUDFLARE.md). Resumen:

- **Build command:** `npm run build:cloudflare` (lint + tests + `dist/`; si falla, no se publica) · **Output:** `dist` · Node.js 22 (`.node-version`).
- **Variables de producción:** `SITE_URL` (dominio definitivo) y, opcionalmente, `PHOTOS_PUBLIC_BASE` (dominio propio del bucket R2).
- **Binding de R2:** `PHOTOS` → bucket de fotos. Activa `functions/api/upload.js` (subida de fotos por administradores verificados) y `functions/fotos/[[path]].js` (servir fotos).
- Cloudflare Pages aplica `dist/_headers` (CSP estricta con hashes) y `dist/404.html`.

## 3. Opción B — Despliegue con servidor Node.js (`server.js`)

Recomendado si utilizas VPS, Cloud Web o servidor Node.js gestionado (en OVH u otro proveedor) para disponer de compresión Brotli/Gzip en memoria, ETag, redirección HTTPS, rate limiting y CSP SHA-256 calculada dinámicamente:

```bash
# En el servidor (Node.js 20+ recomendado)
npm ci --omit=dev
cp .env.example .env
# Editar .env con valores del entorno (ver ENVIRONMENT.md)
NODE_ENV=production node server.js
```

Se recomienda ejecutar `server.js` detrás de un proxy inverso con TLS (Nginx / Caddy / balanceador OVH) y gestor de procesos (`systemd` o `pm2`) con `FORCE_HTTPS=true`, `TRUST_PROXY=1` y `ALLOWED_HOSTS` configurado con los dominios autorizados.

---

## 4. Publicación manual de `firestore.rules` en Firebase Console

Los cambios en [`firestore.rules`](./firestore.rules) **no se aplican solos** al hacer push a Git:

1. Abre **Firebase Console** → proyecto `invencor-a1477` → **Firestore Database** → pestaña **Reglas**.
2. Guarda una copia de las reglas actuales por seguridad.
3. Comprueba que `isBootstrapAdmin()` contiene únicamente las cuentas corporativas activas (`deltacor.properties@gmail.com` y `estrella.deltacorproperties@gmail.com`; `admin@invercor.es` ya ha sido retirada).
4. Pega el contenido completo de [`firestore.rules`](./firestore.rules).
5. Usa el **Simulador de reglas** de Firebase Console para comprobar:
   - Usuario normal autenticado leyendo su propia solicitud (`ownerUid == uid`) → **Permitido**.
   - Usuario normal leyendo una solicitud de otro usuario → **Denegado**.
   - Usuario normal intentando `update` en `/solicitudes/{id}` o `write` en `/admins/{email}` → **Denegado**.
   - Usuario normal intentando `create` en `/visitSlots/{id}` → **Denegado** (solo el admin crea huecos de visita).
6. Pulsa **Publicar**.

> Las reglas de visitas (`visitSlots`, `visitInvites`) se prueban de forma automática contra el emulador oficial
> con `npm run test:rules` (requiere Java 11+). Ver [VISITAS.md](./VISITAS.md).

---

## 5. Actualización manual de Google Apps Script a v5.0

Los cambios en [`src/apps-script-template.js`](./src/apps-script-template.js) deben publicarse manualmente en el libro de Google Sheets:

1. Accede al panel de administración de la web (`#admin/config`) como administrador verificado y pulsa **Copiar Apps Script v5.0** (o copia el contenido de `APPS_SCRIPT_TEMPLATE` en `src/apps-script-template.js`).
2. Abre tu hoja de Google Sheets → **Extensiones → Apps Script**.
3. Sustituye el código actual por el nuevo código **v5.0** y guarda (`Ctrl+S`).
4. Selecciona la función `autorizarPermisos` en la barra superior y pulsa **▶ Ejecutar** una vez (confirma permisos de Sheets, UrlFetch y MailApp).
5. Pulsa **Implementar → Administrar implementaciones → Editar (icono lápiz)** → en *Versión* selecciona **Nueva versión** → **Implementar**.
6. Vuelve a `#admin/config` en la web y pulsa **Comprobar versión**; debe confirmar la **v5.0** (correos de visitas activos).

> **Precaución:** No ejecutes pruebas destructivas sobre la hoja real de producción. Usa una copia de prueba de la hoja de cálculo si deseas validar cambios manualmente antes de actualizar la hoja principal.
