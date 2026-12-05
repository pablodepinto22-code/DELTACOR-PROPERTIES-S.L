# Guía de Despliegue — Deltacor Properties S.L.

Cómo publicar cambios en la web (**Cloudflare Pages**, `https://deltacor.es`), en **Firebase Firestore** (reglas) y en
**Google Apps Script**. Las opciones de servidor Node.js y hosting de OVH se mantienen como alternativas.

> **Resumen:** el código se publica solo al fusionar en `main` (Cloudflare ejecuta lint + tests + build y, si algo
> falla, no publica). Las reglas de Firestore y el Apps Script **no** se publican solos: se copian a mano (secciones 4 y 5).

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

La carpeta `dist/` contiene **solo** los archivos de la lista blanca `PUBLIC_FILES` (`scripts/build-static.mjs`):
- `index.html` (con la portada pre-generada), `404.html`, `manifest.webmanifest`, `_headers` (CSP con hashes SHA-256)
- logos, favicons e imágenes para compartir
- `assets/js/app.js` y sus módulos `assets/js/app/*.js`, `admin.js`, `viewer3d.js`, `assets/css/styles.css`, `assets/vendor/three-*.js`,
  `assets/modelos/*.json`, `assets/demo/*.webp`
- los módulos públicos de `src/` (`config`, `security`, `solicitations`, `units`, `visits`, `model3d`, `apps-script-template`)
- generados en cada build: `.htaccess`, `sitemap.xml`, `robots.txt` y, con `SEO_PAGES=1`, `promociones/` y `viviendas/`
  (ver [SEO.md](./SEO.md)). El dominio sale de `SITE_URL` / `--site-url` (en Cloudflare, `https://deltacor.es`).

**Nunca se copian a `dist/`:** `server.js`, `src/server-security.js`, `src/cloudflare/`, `functions/` (Cloudflare las
toma de la raíz del repositorio), `firestore.rules`, `package.json`, `.env*`, `scripts/`, `tests/` ni archivos ocultos.

---

## 2. Hosting estático en general (Cloudflare Pages, OVH Web)

1. Ejecuta `npm run build`.
2. Publica el contenido íntegro de la carpeta **`dist/`** (asegurándote de subir también `dist/src/*.js` y `dist/assets/demo/*.webp`).
3. **Cabeceras de seguridad:**
   - **Cloudflare Pages:** aplica automáticamente `dist/_headers` (CSP estricta por hashes SHA-256).
   - **OVH Web Hosting (Apache):** añade las cabeceras y reglas de caché/HTTPS en un archivo `.htaccess` (ver plantilla exacta en [MANUAL-OVH.md](./MANUAL-OVH.md)).
   - Para hostings que ignoran `_headers`, `npm run build` endurece también el `<meta http-equiv="Content-Security-Policy">` de `dist/index.html` (hashes SHA-256, sin `'unsafe-inline'` en `script-src`).

### GitHub Pages: solo redirección a deltacor.es (`.github/workflows/deploy-pages.yml`)

La web real se publica en **Cloudflare Pages** (`https://deltacor.es`). Cada `push` a `main` ejecuta `npm run lint` y `npm test`
y publica en GitHub Pages **únicamente una redirección** (`scripts/build-redirect.mjs` → `dist-redirect/`): cualquier enlace o QR
antiguo de `github.io` (incluidas rutas como `/promociones/x/` y anclas como `#ficha/INV-09`) lleva a la misma página del dominio.
No queda ninguna segunda copia de la web. El destino es la variable `SITE_URL` (por defecto `https://deltacor.es`).

Cada día (04:37 UTC) el mismo flujo llama al *deploy hook* de Cloudflare Pages (secreto `CF_PAGES_DEPLOY_HOOK`) para regenerar
las páginas SEO y el sitemap con los datos del día.

Configuración única: **Settings → Pages → Build and deployment → Source: «GitHub Actions»**. Con el origen antiguo («Deploy from a branch») GitHub publicaría el `index.html` de la raíz en vez de la redirección.

> Si el repositorio pasa a privado en una organización sin plan de pago, GitHub Pages deja de estar disponible.
> Ver [TRASLADO-GITHUB.md](./TRASLADO-GITHUB.md).

---

## 2b. Producción — Cloudflare Pages + R2 (configuración actual)

Paso a paso completo y estado actual en [MANUAL-CLOUDFLARE.md](./MANUAL-CLOUDFLARE.md). Resumen:

- **Proyecto:** `deltacor-properties-sl`, rama `main`, dominios `deltacor.es` y `www.deltacor.es` (redirige al primero).
- **Build command:** `npm run build:cloudflare` (lint + tests + `dist/` con páginas SEO; si falla, no se publica) · **Output:** `dist` · Node.js 22 (`.node-version`).
- **Variables de producción:** `SITE_URL=https://deltacor.es` y, opcionalmente, `PHOTOS_PUBLIC_BASE`.
- **Binding de R2:** `PHOTOS` → bucket `deltacor-fotos`. Activa `functions/api/upload.js` (subir y borrar, solo admin) y las funciones que sirven `/fotos/`, `/planos/`, `/certificados/` y `/modelos3d/`.
- Cloudflare Pages aplica `dist/_headers` y `dist/404.html`.

## 3. Alternativa — Servidor Node.js (`server.js`)

No se usa en producción. Sirve si algún día se usa un VPS, Cloud Web o servidor Node.js gestionado (en OVH u otro proveedor) para disponer de compresión Brotli/Gzip en memoria, ETag, redirección HTTPS, rate limiting y CSP SHA-256 calculada dinámicamente:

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

Los cambios en [`src/apps-script-template.js`](./src/apps-script-template.js) deben publicarse manualmente en el libro de Google Sheets. La versión en producción es la **v5.0**:

1. Accede al panel de administración de la web (`#admin/config`) como administrador verificado y pulsa **Copiar Apps Script v5.0** (o copia el contenido de `APPS_SCRIPT_TEMPLATE` en `src/apps-script-template.js`).
2. Abre tu hoja de Google Sheets → **Extensiones → Apps Script**.
3. Sustituye el código actual por el nuevo código **v5.0** y guarda (`Ctrl+S`).
4. Selecciona la función `autorizarPermisos` en la barra superior y pulsa **▶ Ejecutar** una vez (confirma permisos de Sheets, UrlFetch y MailApp).
5. Pulsa **Implementar → Administrar implementaciones → Editar (icono lápiz)** → en *Versión* selecciona **Nueva versión** → **Implementar**.
6. Vuelve a `#admin/config` en la web y pulsa **Comprobar versión**; debe confirmar la **v5.0** (correos de visitas activos).

> Al sustituir el código, vuelve a poner `var NOTIFY_EMAIL = 'info@deltacor.es';` (la plantilla la trae vacía).
> Las claves de Brevo están en *Propiedades del script* y no se pierden al pegar código nuevo. Ver [CORREO.md](./CORREO.md).

> **Precaución:** No ejecutes pruebas destructivas sobre la hoja real de producción. Usa una copia de prueba de la hoja de cálculo si deseas validar cambios manualmente antes de actualizar la hoja principal.
