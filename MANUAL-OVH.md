# Manual de Publicación en OVH — Deltacor Properties S.L.

Guía práctica paso a paso para migrar y publicar la plataforma en el dominio definitivo contratado en **OVHcloud** cuando esté listo para entrar en servicio.

> **Estado actual:** El dominio definitivo (`deltacor.es` u otro dominio final de OVH) **aún no está operativo**. No actives redirecciones ni elimines el entorno actual hasta completar y validar los pasos 1 a 8.

---

## 1. Requisitos previos antes de comenzar

- Acceso al **Área de Cliente de OVHcloud** (zona DNS + hosting Web o VPS/Node).
- Acceso de propietario a **Firebase Console** (`invencor-a1477`) y **Google Cloud Console**.
- Acceso de editor a la hoja de **Google Sheets** y a **Google Apps Script**.
- Acceso a la cuenta de **Web3Forms** (si se actualiza correo destinatario corporativo).
- Validación jurídica de los textos legales y RGPD (ver sección 5 de [`SECURITY.md`](./SECURITY.md)).

---

## 2. Configuración DNS en OVH

En **OVHcloud → Web Cloud → Dominios → [tu dominio] → Zona DNS**:

### Si usas Hosting Web compartido OVH (estático con Apache)
1. Confirma los registros `A` (y `AAAA` si aplica) apuntando a la IP del hosting Web de OVH para el dominio raíz (`@`) y para `www` (o `CNAME www -> tu-dominio.es.`).
2. Mantén intactos los registros `MX`, `SPF`, `DKIM` y `DMARC` del correo corporativo para no interrumpir el email de la empresa.

### Si usas VPS / Node.js o Cloudflare delante de OVH
1. Apunta `A` (`@`) y `A` o `CNAME` (`www`) a la IP del VPS/proxy inverso.
2. Verifica propagación DNS antes de emitir el certificado SSL (`dig +short tu-dominio.es`).

---

## 3. Activación de certificado SSL / HTTPS

1. En **OVHcloud → Alojamiento → Multisite** (hosting compartido):
   - Activa **SSL (Let's Encrypt)** tanto para el dominio raíz (`tu-dominio.es`) como para `www.tu-dominio.es`.
   - Espera a que el estado del certificado aparezca como **Activo** antes de forzar redirección HTTPS.
2. En **VPS con Nginx/Caddy**:
   - Emite certificado con Certbot/Let's Encrypt (`certbot --nginx -d tu-dominio.es -d www.tu-dominio.es`) y verifica renovación automática (`certbot renew --dry-run`).

---

## 4. Preparar la compilación para el dominio definitivo

1. Actualiza las etiquetas SEO/Open Graph en `index.html` (`canonical`, `og:url`, `og:image`, `twitter:image` y `JSON-LD`) **solo cuando el dominio definitivo ya responda por HTTPS**, o deja que `server.js` las reescriba dinámicamente mediante `APP_URL` y `ALLOWED_HOSTS`.
2. Ejecuta en local la verificación y compilación limpia:
   ```bash
   npm run lint
   npm run build
   npm test
   ```
3. Verifica el contenido de `dist/` (debe incluir `index.html`, `src/*.js`, `assets/demo/*.webp`, `manifest.webmanifest`, `robots.txt`, logos y `_headers`; nunca `server.js` ni `firestore.rules`).

---

## 5. Despliegue en OVH (elige la modalidad contratada)

### Modalidad A — Hosting Web compartido OVH (Apache + FTP/SFTP)
1. Sube el contenido completo de **`dist/`** dentro de la carpeta raíz pública de tu multisite (normalmente `/www/`).
2. Crea un archivo `.htaccess` en `/www/.htaccess` con redirección HTTPS, cabeceras de seguridad, compresión y caché (sustituye los hashes SHA-256 por los que genera `npm run build` en `dist/_headers`):

```apache
# Forzar HTTPS
RewriteEngine On
RewriteCond %{HTTPS} !=on
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]

# Bloquear acceso a archivos ocultos
RewriteRule "(^|/)\." - [F]

# Cabeceras de seguridad (copiar la línea Content-Security-Policy exacta de dist/_headers)
<IfModule mod_headers.c>
  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set X-XSS-Protection "0"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
  Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"
  Header always set Cross-Origin-Resource-Policy "same-origin"
  # Pegar aquí el valor exacto generado por `npm run build` en dist/_headers:
  # Header always set Content-Security-Policy "default-src 'self'; script-src 'self' 'sha256-...' ..."
</IfModule>

# Tipos MIME y caché
AddType application/javascript .js .mjs
AddType application/manifest+json .webmanifest
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType application/javascript "access plus 1 hour"
  ExpiresByType image/webp "access plus 7 days"
  ExpiresByType image/jpeg "access plus 1 day"
  ExpiresByType image/png "access plus 1 day"
</IfModule>
```

> **Importante:** Cada vez que modifiques `index.html` y recompiles con `npm run build`, actualiza la línea `Content-Security-Policy` de `.htaccess` con los nuevos hashes SHA-256 generados en `dist/_headers`.

### Modalidad B — VPS / Servidor Node.js en OVH (`server.js`)
1. Clona el repositorio en el VPS y ejecuta `npm ci --omit=dev`.
2. Crea `.env` a partir de `.env.example`:
   ```env
   NODE_ENV=production
   PORT=3000
   HOST=127.0.0.1
   TRUST_PROXY=1
   FORCE_HTTPS=true
   APP_URL=https://www.tu-dominio.es
   ALLOWED_HOSTS=tu-dominio.es,www.tu-dominio.es
   CORS_ALLOWED_ORIGINS=
   RATE_LIMIT_WINDOW_MS=60000
   RATE_LIMIT_MAX=240
   ```
3. Configura Nginx como proxy inverso hacia `http://127.0.0.1:3000` pasando `Host`, `X-Real-IP`, `X-Forwarded-For` y `X-Forwarded-Proto $scheme`.
4. Inicia el proceso con `systemd` o `pm2` (`pm2 start server.js --name deltacor`). En esta modalidad `server.js` calcula automáticamente los hashes CSP SHA-256 sin editar cabeceras manualmente.

---

## 6. Ajustes obligatorios en Firebase, Google Cloud y Apps Script

1. **Firebase Auth — Dominios autorizados:**
   - Entra en **Firebase Console → Authentication → Settings → Authorized domains**.
   - Añade el dominio definitivo (`tu-dominio.es` y `www.tu-dominio.es`). **Sin esto, el inicio de sesión con Google fallará con `auth/unauthorized-domain`.**
2. **Firebase Auth — Plantillas de correo (enlaces de verificación y recuperación):**
   - Revisa en **Authentication → Templates** el remitente y el enlace de acción para coherencia con la marca Deltacor Properties.
3. **Cloud Firestore — Publicar reglas endurecidas:**
   - Publica [`firestore.rules`](./firestore.rules) desde Firebase Console → Firestore Database → Reglas.
   - La cuenta heredada `admin@invercor.es` ya ha sido retirada de `firestore.rules`, `src/config.js` y Apps Script v4.8; verifica que tampoco permanezca en `/admins` ni en Firebase Auth si ya no se utiliza.
4. **Google Cloud Console — Restricción de API Key (recomendado):**
   - En **APIs & Services → Credentials**, restringe la Browser API Key de Firebase por **HTTP Referrers** a tus dominios activos + `https://invencor-a1477.firebaseapp.com/*` y limita las APIs permitidas a Firebase Auth / Firestore / Installations / Analytics. *(Nota: Google Apps Script consulta `accounts:lookup` desde servidores de Google sin referrer HTTP; si restringes la Browser API Key por referrer, crea una segunda clave restringida por API para `FIREBASE_API_KEY` en Apps Script).*
5. **Google Apps Script v4.8:**
   - Sigue los pasos de la sección 5 de [`DEPLOYMENT.md`](./DEPLOYMENT.md) para publicar la versión **4.8** endurecida.
6. **Panel Admin (`#admin/config`):**
   - Inicia sesión como admin en el nuevo dominio HTTPS y actualiza el campo **Dominio web para Códigos QR** con la URL definitiva (`https://www.tu-dominio.es/`).

---

## 7. Configuración de correos corporativos y SPF/DKIM/DMARC

- Asegúrate de que la zona DNS de OVH incluye registros **SPF**, **DKIM** y **DMARC** válidos para los correos corporativos (`@tu-dominio.es`) si se van a usar como `replyTo` o destinatarios de Web3Forms / Google Workspace.
- Recuerda que `MailApp.sendEmail` de Google Apps Script envía desde la cuenta propietaria del script (cuota gratuita de Gmail ~100 correos/día; Google Workspace ~1.500 correos/día).

---

## 8. Checklist final de validación antes de abrir tráfico

- [ ] `https://tu-dominio.es` y `https://www.tu-dominio.es` cargan con candado SSL válido y redirección `301` desde `http://`.
- [ ] Consola del navegador sin errores JS ni violaciones de **Content-Security-Policy**.
- [ ] Cabeceras HTTP verificadas (`curl -I https://tu-dominio.es` muestra HSTS, `nosniff`, `X-Frame-Options` y CSP sin `'unsafe-inline'` en `script-src`).
- [ ] Rutas privadas protegidas: `https://tu-dominio.es/server.js`, `/firestore.rules`, `/.env`, `/src/server-security.js` devuelven **404** o **403**.
- [ ] Inicio de sesión con Google y con correo/contraseña funcionando en el dominio nuevo.
- [ ] Verificación de correo por enlace y recuperación de contraseña probadas con cuenta de prueba.
- [ ] Envío de candidatura de prueba: visible en `#area-clientes`, bloqueada para otros usuarios, y sincronizada en Google Sheets con estado inicial `En revisión`.
- [ ] `#admin/config` confirma **Apps Script v4.8 endurecido** conectado.
- [ ] Textos legales, CIF, domicilio social, política de cookies y contratos de encargados validados por asesoría jurídica.
- [ ] Copia de seguridad previa conservada (rama `backup/pre-audit-2026-11-27` en Git + copia de seguridad de Google Sheets).
