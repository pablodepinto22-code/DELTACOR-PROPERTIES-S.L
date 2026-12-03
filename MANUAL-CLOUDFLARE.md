# Manual de publicación: OVH (dominio + correo) + Cloudflare (hosting + fotos)

Esta es la configuración **en producción** de Deltacor Properties:

| Servicio | Proveedor | Para qué |
|---|---|---|
| Dominio `.es` | **OVH** | Cloudflare no vende dominios `.es` |
| Correo `@tudominio.es` | **OVH** (Zimbra Starter, sin hosting) | Buzón del equipo y remitente de la web |
| DNS | **Cloudflare** (plan gratuito) | Necesario para publicar la web en el dominio sin `www` |
| Web | **Cloudflare Pages** | Publicación automática desde GitHub, servidores en todo el mundo (también Madrid) |
| Fotos, planos, certificados y modelos 3D | **Cloudflare R2** | Archivos en alta calidad sin el límite de ~750 KB por vivienda |
| Correos automáticos | **Brevo** (desde el Apps Script) | Remitente del dominio, con Gmail como respaldo |
| Base de datos, cuentas y hoja | Firebase + Google Sheets/Apps Script | Sin cambios |

## Estado actual (todo hecho)

| Pieza | Valor |
|---|---|
| Dominio principal | **`https://deltacor.es`** (sin `www`); `www.deltacor.es` redirige con 301 |
| Cloudflare Pages | Proyecto `deltacor-properties-sl`, rama `main`, build `npm run build:cloudflare`, salida `dist` |
| Variables de producción | `SITE_URL=https://deltacor.es` |
| R2 | Bucket `deltacor-fotos`, binding `PHOTOS`: `fotos/`, `planos/`, `certificados/`, `modelos3d/` |
| `*.pages.dev` | Redirige a `deltacor.es` (Bulk Redirect) y nunca se indexa (`X-Robots-Tag: noindex`) |
| github.io | Solo redirección a `deltacor.es` (GitHub Actions) |
| Reconstrucción diaria | GitHub Actions 04:37 UTC con el secreto `CF_PAGES_DEPLOY_HOOK` |
| Correo | `info@deltacor.es` en OVH Zimbra Starter; MX, SPF, DKIM, DMARC y SRV en Cloudflare (ver [CORREO.md](./CORREO.md)) |
| Brevo | Dominio verificado; remitente y respuesta `info@deltacor.es` |
| Google Search Console | Dominio verificado (registro TXT en Cloudflare) |

> En Cloudflare DNS **no borres** el TXT de Google Search Console ni los registros de correo (MX, SPF, DKIM, DMARC,
> SRV, `brevo-code`, `ovh-zimbra-…`).

Los pasos siguientes explican cómo se montó, por si hay que repetir algo. En los ejemplos, `tudominio.es` es
`deltacor.es`. Se eligió como dirección principal el dominio **sin `www`**.

---

## Paso 1 · OVH: comprar el dominio y el correo

1. En OVH, compra el dominio `tudominio.es`. **No hace falta contratar hosting.**
2. Contrata una oferta de **correo para el dominio** (se usa **Zimbra Starter**, 1 cuenta). Al asociar el dominio, OVH pide un CNAME de verificación (`ovh-zimbra-xxxx` → `ovh.com`): créalo en Cloudflare y pulsa «Solicitar la verificación» una sola vez. Después crea el buzón, por ejemplo `info@tudominio.es`.
3. En el área de cliente de OVH, en el apartado de correo, anota los **registros DNS de correo** que OVH indica para tu dominio:
   - registros **MX**,
   - registro **SPF** (TXT, normalmente con `include:mx.ovh.com`),
   - **DKIM** (actívalo en OVH y anota los registros que muestre),
   - y, si los muestra, registros de autoconfiguración (`autodiscover`, `autoconfig`).

   Los necesitarás en el paso 3. **Sin ellos, el correo deja de funcionar al pasar el DNS a Cloudflare.**

---

## Paso 2 · Cloudflare: añadir el dominio

1. Crea una cuenta en Cloudflare y pulsa **Add a domain** → escribe `tudominio.es` → plan **Free**.
2. Cloudflare te dará **dos servidores de nombres** (por ejemplo `xxx.ns.cloudflare.com`).
3. En OVH: **Dominios → tudominio.es → Servidores DNS → Modificar los servidores DNS** → sustituye los de OVH por los dos de Cloudflare.
4. Espera a que Cloudflare marque el dominio como **Active** (de minutos a unas horas).

---

## Paso 3 · Cloudflare DNS: que el correo siga funcionando

En **Cloudflare → tudominio.es → DNS → Records**, comprueba que están (Cloudflare suele copiar algunos al añadir el dominio, pero **no siempre todos**) y añade los que falten, con los valores exactos del paso 1:

| Tipo | Nombre | Valor | Proxy |
|---|---|---|---|
| MX | `@` | los servidores MX de OVH (con su prioridad) | — (los MX nunca van por proxy) |
| TXT | `@` | SPF de OVH, p. ej. `v=spf1 include:mx.ovh.com ~all` | — |
| CNAME/TXT | (los que indique OVH) | DKIM de OVH | **DNS only** (nube gris) |
| TXT | `_dmarc` | p. ej. `v=DMARC1; p=none; rua=mailto:info@tudominio.es` | — |
| CNAME | `ovh-zimbra-xxxx` | `ovh.com` (verificación de Zimbra) | **DNS only** (nube gris) |
| SRV | `_autodiscover._tcp` | `0 0 443 autodiscover.mail.ovh.net` (configuración automática de Outlook) | — |

Después, envía y recibe un correo de prueba desde `info@tudominio.es`.

> Los botones de OVH «Añadir a la zona DNS» escriben en la zona de OVH, que no se usa: copia siempre los registros a
> Cloudflare a mano. Los avisos del panel de OVH que se pueden ignorar están en [CORREO.md](./CORREO.md).

> ⚠️ **Solo puede haber UN registro SPF** (el TXT que empieza por `v=spf1`). Si más adelante Brevo te pide añadir su SPF en el dominio principal, **no crees un segundo registro: añade su `include` al existente**, por ejemplo `v=spf1 include:mx.ovh.com include:spf.brevo.com ~all`. Con dos registros SPF el correo empieza a fallar.

---

## Paso 4 · Cloudflare R2: almacenamiento de fotos

1. **Cloudflare → R2 Object Storage** → activa R2 (puede pedir un método de pago aunque uses solo la capa gratuita; consulta sus límites actuales).
2. **Create bucket** → nombre `deltacor-fotos` → ubicación automática o Europa.
3. *(Opcional, no hecho)* En el bucket → **Settings → Custom Domains → Connect Domain** → `fotos.tudominio.es`. Así las fotos se sirven directamente desde la caché de Cloudflare, sin pasar por las funciones. Sin esto, la web las sirve igualmente desde `https://tudominio.es/fotos/...`.

---

> **Certificados, planos y modelos 3D:** usan el **mismo bucket y el mismo binding `PHOTOS`**; no hay que configurar nada más.
> - Certificados energéticos: `certificados/AAAA/MM/<uuid>.pdf` (máx. 15 MB), servidos en `/certificados/...`.
> - Planos en PDF: `planos/AAAA/MM/<uuid>.pdf` (máx. 15 MB), servidos en `/planos/...`. Los planos en imagen van con las fotos (`fotos/`).
> - Modelos 3D (`.json`, máx. 1 MB): `modelos3d/AAAA/MM/<uuid>.json`, servidos en `/modelos3d/...`.
>
> Solo los administradores suben o borran. Al sustituir o eliminar un PDF o un modelo 3D desde el panel, el archivo antiguo se borra del bucket.

## Paso 5 · Cloudflare Pages: publicar la web desde GitHub

1. **Cloudflare → Workers & Pages → Create → Pages → Connect to Git** → autoriza GitHub → elige el repositorio `DELTACOR-PROPERTIES-S.L`.
2. Configuración del build:

   | Campo | Valor |
   |---|---|
   | Production branch | `main` |
   | Framework preset | `None` |
   | Build command | `npm run build:cloudflare` |
   | Build output directory | `dist` |
   | Root directory | *(vacío)* |

   `npm run build:cloudflare` comprueba la sintaxis, pasa todos los tests y genera `dist/`. **Si algo falla, Cloudflare no publica** y la web sigue con la versión anterior. La versión de Node.js (22) se toma del archivo `.node-version`.
3. **Environment variables → Production**:

   | Variable | Valor | Para qué |
   |---|---|---|
   | `SITE_URL` | `https://tudominio.es` | Canonical, Open Graph, sitemap y CSP del dominio definitivo |
   | `PHOTOS_PUBLIC_BASE` | `https://fotos.tudominio.es` | *(Solo si hiciste el paso 4.3)* dirección pública de las fotos |

4. Pulsa **Save and Deploy**. Al terminar tendrás una dirección de prueba tipo `https://deltacor-properties-sl.pages.dev`.
5. **Conectar R2 a la web:** proyecto de Pages → **Settings → Functions → R2 bucket bindings → Production → Add binding**:
   - Variable name: **`PHOTOS`** (exactamente así)
   - R2 bucket: `deltacor-fotos`

   Después, **Deployments → (último) → Retry deployment** para que se aplique.
6. Comprueba que funciona abriendo `https://deltacor-properties-sl.pages.dev/api/upload`. Debe mostrar `"ok":true` y `"configured":true`.

> Cada fusión en `main` publica automáticamente en Cloudflare. GitHub Pages solo publica la redirección de `github.io`.

---

## Paso 6 · Conectar el dominio a la web

1. Proyecto de Pages → **Custom domains → Set up a custom domain** → `tudominio.es` → Cloudflare crea el registro DNS solo.
2. Repite con `www.tudominio.es`.
3. **Redirección al dominio principal:** Cloudflare → tudominio.es → **Rules → Redirect Rules → Create rule → plantilla «Redirect from WWW to root»**, con código **301**.
4. **SSL/TLS → Edge Certificates**: activa **Always Use HTTPS**.

---

## Paso 7 · Firebase, Google Cloud y panel de administración

1. **Firebase Console → Authentication → Settings → Authorized domains** → añade:
   - `tudominio.es` y `www.tudominio.es`;
   - `deltacor-properties-sl.pages.dev` (para poder probar el inicio de sesión en la dirección de prueba).

   **Sin esto, el inicio de sesión con Google falla** (`auth/unauthorized-domain`).
2. *(Recomendado)* **Google Cloud Console → APIs & Services → Credentials** → si restringes la API Key de Firebase por dominio (HTTP referrers), añade `https://tudominio.es/*`, `https://www.tudominio.es/*` y `https://deltacor-properties-sl.pages.dev/*`. La función de subida de fotos envía el dominio de la web como *Referer*, así que funciona con la clave restringida. El Apps Script no envía *Referer*: si restringes la clave, sigue la nota de la sección 6.4 de [`MANUAL-OVH.md`](./MANUAL-OVH.md).
3. **Panel admin → Configuración** → **Dominio web para Códigos QR** → `https://tudominio.es/`. Si se te olvida, la web usa igualmente el dominio nuevo para QR y correos (red de seguridad), pero conviene dejarlo guardado.

---

## Paso 8 · Apps Script v4.9 o posterior (actual: v5.0): formularios sin Web3Forms

Puedes hacerlo **en cualquier momento**, antes o después de migrar:

1. **Panel admin → Configuración → Copiar Apps Script v5.0** (incluye todo lo de la v4.9 y los correos de visitas).
2. En la hoja de Google: **Extensiones → Apps Script** → sustituye todo el código → Guardar.
3. Arriba del script, en `var NOTIFY_EMAIL = '';`, escribe el correo que debe recibir las consultas: **`info@deltacor.es`**. Vacío = la cuenta propietaria del script (Gmail). Hay que volver a ponerlo cada vez que se pega una versión nueva.
4. Selecciona **autorizarPermisos** → ▶ Ejecutar (solo si Google lo pide).
5. **Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar**.

Qué cambia:
- Consultas rápidas, chat y lista de espera se guardan en una pestaña nueva **«Consultas»** y te llegan por correo (respondiendo al correo contestas directamente al cliente).
- El aviso de candidatura nueva llega por correo sin el número de documento (está completo en la hoja).
- Web3Forms queda solo como respaldo automático si el script no responde.
- Para no agotar los ~100 correos diarios de Gmail, si quedan menos de 20 las consultas se guardan en la hoja sin enviar aviso: esos correos se reservan para los avisos de estado a candidatos. (Con Brevo configurado esta reserva no hace falta.)

---

## Paso 8b · Brevo: correos automáticos desde tu dominio

Los correos automáticos (cambio de estado de candidatura, avisos a suscriptores y avisos internos de consultas) salen por **Brevo** con remitente de tu dominio en cuanto configures dos ajustes privados del script. Mientras no estén, o si Brevo falla, siguen saliendo por **Gmail** como ahora: nunca se pierde un correo.

> 🔒 **La clave de Brevo nunca se pone en el código ni en la web** (el repositorio es público). Solo va en las *Propiedades del script*, que únicamente ve tu cuenta de Google. Si alguna vez la compartes por error (chat, correo, captura), créala de nuevo en Brevo y borra la anterior.

1. **Verifica tu dominio en Brevo** (cuando ya lo tengas en Cloudflare): Brevo → *Remitentes, dominios e IPs* → *Dominios* → *Añadir dominio* → `tudominio.es`. Brevo te mostrará unos registros (código de verificación, **DKIM** y, a veces, **DMARC**/SPF): añádelos en **Cloudflare → DNS** como *DNS only* (nube gris) y pulsa *Verificar*. Recuerda la advertencia del paso 3 sobre el SPF único.
2. **Crea el remitente** en Brevo: `info@tudominio.es` (nombre «Deltacor Properties»). Es el que se usa.
3. **Guarda la configuración en el Apps Script:** abre el Apps Script → ⚙️ **Configuración del proyecto** → **Propiedades del script** → *Añadir propiedad de script*:

   | Propiedad | Valor | |
   |---|---|---|
   | `BREVO_API_KEY` | tu clave de Brevo (empieza por `xkeysib-`) | obligatoria |
   | `BREVO_SENDER_EMAIL` | `info@tudominio.es` | obligatoria (debe estar verificado en Brevo) |
   | `BREVO_REPLY_TO` | `info@tudominio.es` | recomendado: las respuestas de los candidatos llegan a vuestro buzón de OVH |
   | `BREVO_SENDER_NAME` | `Deltacor Properties` | opcional |

   Puedes guardar `BREVO_API_KEY` ya mismo, antes de tener dominio: sin `BREVO_SENDER_EMAIL` el script sigue usando Gmail.
4. Selecciona **autorizarPermisos** → ▶ **Ejecutar** y acepta los permisos nuevos. En el registro de ejecución verás el estado de Brevo **sin que se muestre la clave**:
   - `clave OK · remitente info@tudominio.es` → listo;
   - `clave OK · FALTA BREVO_SENDER_EMAIL` → falta el remitente (se usa Gmail);
   - `clave rechazada (401)` → clave incorrecta o Brevo bloquea la IP: Brevo → *Seguridad* → *IPs autorizadas* → desactiva el bloqueo (Google Apps Script envía desde IPs variables).
5. **Panel admin → Configuración → Comprobar versión**: debe decir «correos automáticos vía Brevo (tu dominio)».

Detalles:
- Los avisos a suscriptores incluyen el enlace/cabecera de **baja** (exigido por la LSSI para comunicaciones comerciales); las peticiones de baja llegan a `BREVO_REPLY_TO`.
- Comprueba en Brevo los **límites diarios de tu plan**: si un día se superan, el script usa Gmail automáticamente.

---

## Paso 9 · Comprobación final

- [ ] `https://www.tudominio.es` redirige a `https://tudominio.es` con candado válido.
- [ ] La web carga sin errores en la consola del navegador.
- [ ] `https://tudominio.es/api/upload` muestra `"ok":true`.
- [ ] Desde el panel admin, subir una foto a una vivienda: la dirección guardada empieza por `https://tudominio.es/fotos/` (o `https://fotos.tudominio.es/`).
- [ ] Inicio de sesión con Google (probar también desde un iPhone) y con correo/contraseña.
- [ ] Enviar una consulta rápida de prueba: aparece en la pestaña «Consultas» y llega el correo.
- [ ] Cambiar el estado de una candidatura de prueba: el candidato recibe el correo desde `info@tudominio.es` (en Gmail, «Mostrar original» → SPF, DKIM y DMARC en **PASS**).
- [ ] Enviar una candidatura de prueba: aparece en el Área de clientes y en la hoja.
- [ ] Recibir y enviar correo con `info@tudominio.es`.
- [ ] `https://tudominio.es/server.js` y `/firestore.rules` devuelven **404**.

---

## Paso 10 · Después de migrar

- **GitHub Pages:** ya no publica la web, solo una redirección de cualquier dirección antigua de `github.io` al dominio (variable opcional `SITE_URL`; por defecto `https://deltacor.es`). No la desactives: así siguen funcionando los enlaces y QR antiguos.
- **Solo el dominio propio:** la web ya redirige `deltacor-properties-sl.pages.dev` a deltacor.es desde el navegador y todas las direcciones `*.pages.dev` llevan `X-Robots-Tag: noindex` (`_headers`). Además hay una redirección 301 de servidor con una *Bulk Redirect* (Cloudflare → *Rules* → *Bulk Redirects*: origen `deltacor-properties-sl.pages.dev`, destino `https://deltacor.es`, 301, conservando ruta y parámetros, **sin** incluir subdominios). Se pueden limitar las vistas previas de los PR con *Settings → General → Preview deployments → Enable access policy*.
- **SEO:** dominio dado de alta en **Google Search Console** (sitemap `https://deltacor.es/sitemap.xml`); la publicación diaria de las páginas SEO usa un *Deploy hook* (ver [SEO.md](./SEO.md)).
- **Fotos antiguas:** las fotos subidas antes de R2 siguen funcionando tal cual (dentro de Firestore). Las nuevas van a R2.
- **Fotos borradas:** al quitar una foto de una vivienda, el archivo permanece en R2 (no se borra automáticamente). Ocupa poco; si algún día quieres limpiar, se hace desde el bucket en Cloudflare. Los PDF y los modelos 3D sí se borran al sustituirlos o eliminarlos.

## Dónde está cada cosa en el proyecto

| Archivo | Qué hace |
|---|---|
| `functions/api/upload.js` | Función de Cloudflare: recibe o borra un archivo, comprueba que eres admin y lo guarda en R2 |
| `functions/fotos/`, `planos/`, `certificados/`, `modelos3d/` | Funciones de Cloudflare que sirven cada tipo de archivo desde R2 |
| `src/cloudflare/photo-upload.js` | Lógica y seguridad de subida, borrado y lectura (tests en `tests/cloudflare-photo-upload.test.mjs`) |
| `.node-version` | Versión de Node.js para el build de Cloudflare |
| `dist/_headers` | Cabeceras de seguridad y CSP estricta que aplica Cloudflare Pages (se genera en el build) |
| `src/apps-script-template.js` | Apps Script v5.0 (consultas, visitas y correos por Brevo) |

> El hosting web de OVH sigue siendo una alternativa (no usada): [`MANUAL-OVH.md`](./MANUAL-OVH.md) (con `.htaccess` y paquete por FTP). En esa opción la subida de fotos a R2 no está disponible y se usa el sistema actual.
