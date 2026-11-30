# Manual de Publicación en OVH — Deltacor Properties S.L.

Guía práctica paso a paso para migrar y publicar la plataforma en el dominio definitivo contratado en **OVHcloud** cuando esté listo para entrar en servicio.

> **Configuración elegida: OVH (dominio + correo) + Cloudflare (DNS, hosting y fotos).** Sigue [`MANUAL-CLOUDFLARE.md`](./MANUAL-CLOUDFLARE.md). Este manual describe la **alternativa** de alojar la web en el hosting de OVH (Apache/FTP o Node.js) y se mantiene como plan B; sus secciones 6 (Firebase/Google Cloud) y 7 (correo SPF/DKIM/DMARC) también aplican a la opción elegida.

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

El dominio se configura en **un solo sitio**: el build sustituye automáticamente la URL de GitHub Pages (`canonical`, `og:url`, `og:image`, `twitter:image`, iconos y `JSON-LD`) por el dominio definitivo, recalcula los hashes CSP y genera `.htaccess`, `sitemap.xml` y `robots.txt`. **No hay que editar `index.html` ni copiar hashes a mano.**

### Opción 1 (recomendada, sin instalar nada): paquete desde GitHub
1. En GitHub, pestaña **Actions → «Paquete para OVH» → Run workflow**.
2. Escribe el dominio con `https://` (por ejemplo `https://www.deltacor.es`) y pulsa **Run workflow**.
3. Cuando termine en verde, abre la ejecución y descarga **`deltacor-ovh-www`** en *Artifacts*. Es un `.zip` con el contenido listo para `/www/` (incluye el `.htaccess`).

### Opción 2: en tu ordenador (Node.js 20+)
```bash
npm run lint
npm test
npm run build -- --site-url=https://www.tu-dominio.es
```
El resultado queda en `dist/`. Sin `--site-url` se compila para la URL actual de GitHub Pages.

> El dominio que indiques es el **canónico**: el `.htaccess` redirige con `301` cualquier otra variante (con/sin `www`) a ese dominio exacto. Decide antes si quieres `www.tu-dominio.es` o `tu-dominio.es`.

Contenido esperado del paquete: `index.html`, `.htaccess`, `sitemap.xml`, `robots.txt`, `_headers`, `manifest.webmanifest`, logos, imágenes Open Graph, `src/*.js` (5 módulos públicos) y `assets/demo/*.webp`. **Nunca** `server.js`, `firestore.rules`, `package.json`, `tests/` ni `scripts/`.

---

## 5. Despliegue en OVH (elige la modalidad contratada)

### Modalidad A — Hosting Web compartido OVH (Apache + FTP/SFTP)
1. Descomprime el paquete del paso 4 y sube **su contenido** (no la carpeta) a la raíz pública de tu multisite, normalmente `/www/`, con FileZilla u otro cliente FTP/SFTP. Activa en el cliente FTP la opción de **mostrar archivos ocultos** para comprobar que `.htaccess` se ha subido.
2. No hace falta crear ni editar el `.htaccess`: viene generado con:
   - redirección `301` a HTTPS (compatible con el proxy/CDN de OVH) y al dominio canónico;
   - cabeceras de seguridad (HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) y la **CSP estricta con los hashes SHA-256 exactos** de esa versión de `index.html`;
   - bloqueo de archivos ocultos y, como defensa extra, de `server.js`, `package.json`, `firestore.rules`, `*.md`, `tests/`, `scripts/`… por si por error se sube el proyecto entero;
   - tipos MIME correctos para los módulos ES, compresión y caché.
3. **Cada vez que cambies la web**, genera un paquete nuevo (paso 4) y vuelve a subir *todos* los archivos: el `.htaccess` y el `index.html` deben ser siempre de la misma compilación, porque los hashes CSP dependen del contenido exacto de `index.html`.

> Validado con Apache 2.4: sintaxis correcta (`apache2 -t`), redirecciones `http://dominio.es → https://dominio.es → https://www.dominio.es`, cabeceras y CSP estricta en el navegador sin errores, y `403` para archivos internos.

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
5. `server.js` reescribe por sí solo las etiquetas SEO/Open Graph con el dominio de `APP_URL`/`ALLOWED_HOSTS` y sirve `robots.txt` y `sitemap.xml` generados con ese dominio.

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
   - *Red de seguridad:* si el campo sigue con la URL antigua de GitHub Pages, la web usa automáticamente el dominio nuevo para los QR y para el enlace al Área de clientes de los correos. Aun así, actualízalo para que quede guardado.
7. **GitHub Pages (copia antigua):** si la mantienes publicada, crea en GitHub **Settings → Secrets and variables → Actions → Variables** la variable `SITE_URL` con el dominio definitivo. La copia de GitHub Pages pasará a declarar el dominio de OVH como canónico y Google no la tratará como contenido duplicado.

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
