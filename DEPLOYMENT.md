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

# 3. Ejecutar suite de tests automatizados (seguridad, Apps Script v4.8, reglas, servidor)
npm test
```

La carpeta `dist/` generada contiene **únicamente** activos públicos seguros:
- `index.html`, `manifest.webmanifest`, `robots.txt`, `_headers` (con hashes SHA-256 compilados)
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
   - **GitHub Pages:** no procesa `_headers`; la aplicación sigue protegida por el `<meta http-equiv="Content-Security-Policy">` de `index.html` y se recomienda activar *Enforce HTTPS*.

---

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
6. Pulsa **Publicar**.

---

## 5. Actualización manual de Google Apps Script a v4.8

Los cambios en [`src/apps-script-template.js`](./src/apps-script-template.js) deben publicarse manualmente en el libro de Google Sheets:

1. Accede al panel de administración de la web (`#admin/config`) como administrador verificado y pulsa **Copiar Apps Script v4.8** (o copia el contenido de `APPS_SCRIPT_TEMPLATE` en `src/apps-script-template.js`).
2. Abre tu hoja de Google Sheets → **Extensiones → Apps Script**.
3. Sustituye el código actual por el nuevo código **v4.8** y guarda (`Ctrl+S`).
4. Selecciona la función `autorizarPermisos` en la barra superior y pulsa **▶ Ejecutar** una vez (confirma permisos de Sheets, UrlFetch y MailApp).
5. Pulsa **Implementar → Administrar implementaciones → Editar (icono lápiz)** → en *Versión* selecciona **Nueva versión** → **Implementar**.
6. Vuelve a `#admin/config` en la web y pulsa **Comprobar versión**; debe confirmar `v4.8 endurecido`.

> **Precaución:** No ejecutes pruebas destructivas sobre la hoja real de producción. Usa una copia de prueba de la hoja de cálculo si deseas validar cambios manualmente antes de actualizar la hoja principal.
