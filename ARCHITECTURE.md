# Arquitectura técnica — Deltacor Properties S.L.

Cómo encajan las piezas de la web en producción (`https://deltacor.es`) y qué servicio hace cada cosa.

---

## 1. Visión general

La web es una **SPA sin framework** (ES Modules nativos, sin transpilación) publicada en **Cloudflare Pages**.
Los datos viven en **Firebase** (Auth + Firestore), los archivos pesados en **Cloudflare R2** y la hoja de
seguimiento y los correos en **Google Apps Script + Google Sheets**, que envía por **Brevo** desde `info@deltacor.es`.

```mermaid
flowchart LR
  Browser["Navegador (index.html + assets/js/*.js)"]
  Pages["Cloudflare Pages (dist/ + _headers)"]
  Fn["Pages Functions (functions/)"]
  R2["Cloudflare R2 · deltacor-fotos<br/>fotos/ planos/ certificados/ modelos3d/"]
  Auth["Firebase Auth (Google + correo)"]
  FS["Cloud Firestore (firestore.rules)"]
  GAS["Google Apps Script v5.0"]
  Sheets["Google Sheets (promociones, Archivo, Suscriptores, Consultas)"]
  Brevo["Brevo (remitente info@deltacor.es)"]
  Gmail["Gmail / MailApp (respaldo)"]
  W3F["Web3Forms (respaldo)"]
  GH["GitHub Actions"]

  Browser -->|HTML, JS, CSS| Pages
  Browser -->|Login / ID Token| Auth
  Browser -->|Catálogo, solicitudes, visitas, admin| FS
  Browser -->|Subir / borrar archivos (admin + ID Token)| Fn
  Browser -->|Ver fotos, planos, PDF, modelos 3D| Fn
  Fn -->|Verifica token y /admins| Auth
  Fn --> R2
  Browser -->|POST + ID Token / consultas públicas| GAS
  GAS -->|Verifica token y /admins| Auth
  GAS --> Sheets
  GAS --> Brevo
  GAS -.->|si Brevo falla| Gmail
  Browser -.->|si Apps Script no responde| W3F
  GH -->|Cada día: deploy hook| Pages
```

**Cómo se publica:** cada fusión en `main` hace que Cloudflare ejecute `npm run build:cloudflare` (lint + tests +
`dist/`). En el build se leen los datos públicos de Firestore para generar la portada pre-generada, las páginas SEO y
el `sitemap.xml`. GitHub Actions lanza además una reconstrucción diaria (04:37 UTC) y publica en GitHub Pages solo una
redirección de `github.io` a `deltacor.es`.

---

## 2. Servicios externos

| Servicio | Dónde se integra | Para qué |
|---|---|---|
| **Cloudflare Pages** | `dist/`, `_headers`, `404.html` | Hosting de `deltacor.es`, cabeceras de seguridad y CSP con hashes |
| **Pages Functions + R2** | `functions/`, `src/cloudflare/photo-upload.js` | `POST/DELETE /api/upload` (solo admin con token de Firebase verificado) y lectura en `/fotos/`, `/planos/`, `/certificados/` y `/modelos3d/`. Bucket `deltacor-fotos`, binding `PHOTOS` |
| **Firebase Auth** (SDK 13.4.0) | `assets/js/app/firebase.js`, `assets/js/app/sesion.js`, `src/config.js` | Inicio de sesión con Google o correo, verificación por enlace, recuperación de contraseña, Custom Claims |
| **Cloud Firestore** | `assets/js/*.js`, `firestore.rules` | `promociones`, `viviendas`, `consejos`, `config/siteContent`, `config/general` (solo admin), `admins`, `solicitudes`, `suscriptores`, `visitSlots`, `visitInvites` |
| **Firebase Analytics** | `assets/js/app/firebase.js` | Solo si el usuario acepta las cookies analíticas |
| **Google Apps Script v5.0 + Sheets** | `src/apps-script-template.js` | Hoja por promoción, `Archivo`, `Suscriptores`, `Consultas`; correos de estado, visitas, alertas y consultas |
| **Brevo** | Propiedades del Apps Script | Envío de los correos automáticos desde `info@deltacor.es`. Si falla, Gmail |
| **Web3Forms** | `src/config.js` | Solo respaldo de los formularios públicos si Apps Script no responde |
| **OVH** | Fuera del código | Dominio `deltacor.es` y correo `info@deltacor.es` (Zimbra Starter). DNS en Cloudflare |
| **OpenStreetMap / Google Maps** | `src/security.js` (`isSafeMapUrl`) | Mapa de ubicación (solo HTTPS y hosts permitidos) |
| **three.js 0.170** | `assets/vendor/`, `assets/js/viewer3d.js` | Visor de recorridos 3D (se carga solo al abrirlo) |
| **Rentger** | Enlace por vivienda | Fase documental tras la preaprobación (solo enlace, sin integración por API) |
| **Express (`server.js`)** | `server.js`, `src/server-security.js` | Opcional, para un hosting propio. No se usa en producción |

---

## 3. Código del navegador

| Archivo | Qué contiene | Cuándo se carga |
|---|---|---|
| `index.html` | Estructura, metadatos y portada pre-generada (contenido real sin JavaScript) | Siempre |
| `assets/js/app.js` | Arranque de la web pública | Siempre |
| `assets/js/app/*.js` | Web pública dividida por temas (20 módulos): Firebase, integraciones, sesión, catálogo, datos en la nube, visitas, QR, cabecera, navegación, planos, formulario, vistas, Área de clientes, ficha, panel, enrutador, chat… La lista con qué hace cada uno está al principio de `app.js` | Siempre |
| `assets/js/admin.js` | Panel de administración completo | Solo al entrar en `#admin` |
| `assets/js/viewer3d.js` + three.js | Visor 3D (maqueta y paseo) | Solo al pulsar «Ver en 3D» |
| `assets/css/styles.css` | Estilos (modo claro y oscuro, protegido contra el modo oscuro forzado) | Siempre |
| `src/*.js` | Lógica pura compartida y probada: configuración, seguridad, solicitudes, viviendas, visitas, modelos 3D | Según se necesite |
| `src/apps-script-template.js` | Código del Apps Script, para copiarlo desde el panel | Solo cuando el admin lo copia |

La lógica sensible (validaciones, estados, visitas, formato 3D, subida a R2) vive en módulos puros de `src/` con
pruebas en `tests/`. Al añadir un archivo público hay que incluirlo en `PUBLIC_FILES` (`scripts/build-static.mjs`);
lo que no está en esa lista no se publica. Los módulos de `assets/js/app/` se publican todos solos.

**Módulos de `assets/js/app/`.** Cada uno importa primero el módulo anterior de la lista de `app.js`. Así se
ejecutan en el mismo orden que cuando todo estaba en un solo archivo. Un módulo solo puede leer las variables de
otro; para cambiarlas usa su función `set…()` (por ejemplo `setV()` o `setCurrentUser()`). En la publicación todos
llevan la misma versión (`?v=`) y se precargan desde `index.html`. Las pruebas leen el código completo con
`tests/app-source.mjs`.

---

## 4. Datos reales y de ejemplo

- **Reales:** autenticación, CRUD de promociones, viviendas, consejos, administradores y textos; solicitudes,
  Área de clientes, visitas, archivo y exportación CSV; sincronización con Sheets y correos; archivos en R2.
- **De ejemplo / respaldo:** viviendas semilla de «Residencial Cadmia» e imágenes `assets/demo/*.webp`, que se usan
  solo si Firestore aún no tiene datos o no responde, y el modelo 3D de ejemplo
  `assets/modelos/demo-piso-2-dormitorios.json`, que se puede asignar desde el panel pero no borrar.
- **Fotos antiguas:** las subidas antes de activar R2 están dentro de Firestore como imágenes comprimidas y siguen
  funcionando. En las páginas SEO se convierten en archivos de imagen reales.

---

## 5. Posibles mejoras (sin urgencia)

- Dividir también `admin.js` (~310 KB) en módulos, como ya está `assets/js/app/`. Y, dentro de la web pública,
  repartir en funciones más pequeñas las dos más largas: `renderApp()` en `vistas.js` (~2.100 líneas) e
  `initFloatingChat()` en `chat.js` (~1.000).
- Quitar `'unsafe-inline'` de `style-src` moviendo los atributos `style="…"` a clases de `styles.css`.
- Alojar las fuentes en el propio dominio en vez de Google Fonts (ver [SECURITY.md](./SECURITY.md)).
