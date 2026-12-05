# Deltacor Properties S.L. — Web de alquiler y gestión de candidaturas

Web de **Deltacor Properties S.L.** para alquilar pisos, casas y naves directamente con la propiedad, sin intermediarios.
Incluye catálogo público, recorridos 3D, solicitud única para varias viviendas, Área de clientes con visitas,
panel de administración y sincronización con Google Sheets y correos automáticos.

> **En producción:** **https://deltacor.es** (Cloudflare Pages). `www.deltacor.es`, la antigua dirección de GitHub Pages
> (`github.io`) y `*.pages.dev` redirigen a la misma página del dominio. Correo de la empresa: **info@deltacor.es** (OVH).

---

## Qué hace la web

**Para el visitante**
- **Catálogo:** promociones (obra nueva, activas, próximas), viviendas independientes, casas y naves. Filtros por
  dormitorios, terraza, garaje, trastero, planta y presupuesto; galería de fotos, plano (imagen o PDF con zoom) y alzado del edificio
  para elegir portal, planta y orientación.
- **Recorrido 3D por tipología:** botón «Ver en 3D» en la ficha y distintivo «3D» en las tarjetas. Maqueta que se
  gira y paseo por dentro, también desde el móvil.
- **Favoritas y comparador** de hasta 3 viviendas.
- **Solicitud única** para varias viviendas (`#contacto`) y **Área de clientes** (`#area-clientes`):
  *Mis solicitudes*, *Historial* y *Mis visitas* (reservar, cambiar o cancelar hasta 24 h antes).
- **Lista prioritaria / alertas** de nuevas viviendas, **botón «Contacto»** (consulta, WhatsApp, Instagram) y
  calculadora de solvencia (la renta no puede superar el 40 % de los ingresos netos).
- **Certificado energético** (global de la promoción o individual) y campo **Ascensor** en cada vivienda.

**Para el administrador (`#admin`)**
- Promociones, inventario de viviendas y naves (edición conjunta, viviendas sin promoción), candidaturas con % de
  solvencia, **visitas** (calendario de huecos), archivo, suscriptores, códigos QR, administradores y textos de la web
  (aviso legal por apartados).
- **Copia de seguridad completa** en un clic (*Configuración → Descargar copia completa*). Ver [COPIAS-DE-SEGURIDAD.md](./COPIAS-DE-SEGURIDAD.md).
- Subida de fotos, planos, certificados PDF y **modelos 3D** (`.json`) a Cloudflare R2. Un modelo 3D se asigna desde
  *Editar vivienda → Modelo 3D* o, a varias viviendas a la vez, desde *Inventario → Recorridos 3D*.
- Sincronización con Google Sheets y correos automáticos con Google Apps Script **v5.0** (vía Brevo, remitente
  `info@deltacor.es`; Gmail como respaldo).

**Para Google**
- Páginas HTML reales por promoción y por vivienda, `sitemap.xml`, datos schema.org y portada pre-generada
  (ver [SEO.md](./SEO.md)). Se regeneran cada día.

---

## Tecnología

| Capa | Tecnología | Uso |
|---|---|---|
| Frontend | HTML + CSS + JavaScript (ES Modules), sin framework ni transpilación | `index.html` (portada pre-generada), `assets/js/app.js` + `assets/js/app/*.js` (web pública, dividida por temas), `assets/js/admin.js` (panel, se carga bajo demanda), `assets/js/viewer3d.js` (visor 3D con three.js 0.170) |
| Cuentas y base de datos | Firebase Auth + Cloud Firestore (SDK 13.4.0) | Usuarios, catálogo, candidaturas, visitas y suscriptores. Analytics solo si se aceptan las cookies |
| Hosting | **Cloudflare Pages** + Pages Functions | Publicación automática desde `main` con `npm run build:cloudflare` (lint + tests + build) |
| Archivos | **Cloudflare R2** (bucket `deltacor-fotos`, binding `PHOTOS`) | `fotos/`, `planos/`, `certificados/` y `modelos3d/`; solo administradores pueden subir o borrar |
| Hoja y correos | Google Apps Script v5.0 + Google Sheets + **Brevo** | Hojas por promoción, `Archivo`, `Suscriptores`, `Consultas`; correos de estado, visitas y avisos |
| Formularios públicos | Apps Script (`contact_message`); Web3Forms solo como respaldo | Consultas, chat, lista prioritaria y aviso de solicitud nueva |
| Dominio y correo | **OVH** (dominio `deltacor.es` y Zimbra Starter) con DNS en Cloudflare | `info@deltacor.es` (ver [CORREO.md](./CORREO.md)) |
| Servidor opcional | Node.js 22 + Express 4 (`server.js`) | Solo para un hosting propio (VPS). No se usa en producción |

> **Verificación de correo:** por enlace de Firebase Auth (`sendEmailVerification`), no por código.
>
> **Fotos:** las nuevas van a R2. Las antiguas guardadas dentro de Firestore (imágenes comprimidas) siguen
> funcionando; si R2 no estuviera disponible, el panel vuelve a ese sistema automáticamente.

---

## Estructura del proyecto

```text
.
├── index.html                  # Entrada de la web (portada pre-generada en cada build)
├── 404.html, manifest.webmanifest, logos, favicons, imágenes para compartir
├── assets/
│   ├── js/app.js               # Arranque de la web pública
│   ├── js/app/*.js             # Web pública por temas: catálogo, ficha, formulario, Área de clientes, chat…
│   ├── js/admin.js             # Panel de administración (carga diferida)
│   ├── js/viewer3d.js          # Visor 3D: maqueta y paseo
│   ├── css/styles.css          # Estilos
│   ├── vendor/three-*.js       # three.js 0.170 (MIT)
│   ├── modelos/                # Modelo 3D de ejemplo
│   └── demo/*.webp             # Imágenes de respaldo
├── src/
│   ├── config.js               # Configuración pública (Firebase, Apps Script, solvencia, hojas)
│   ├── security.js             # Escapado XSS, validaciones, formula injection, magic bytes
│   ├── solicitations.js        # Estados y ciclo de vida de las solicitudes
│   ├── units.js                # Referencias de viviendas y edición conjunta
│   ├── visits.js               # Huecos, reservas y regla de 24 h
│   ├── model3d.js              # Formato y validación de los modelos 3D
│   ├── backup.js               # Formato de las copias de seguridad (panel y chat)
│   ├── apps-script-template.js # Google Apps Script v5.0 (se copia desde el panel)
│   ├── cloudflare/photo-upload.js # Subida, borrado y lectura de archivos en R2
│   └── server-security.js      # CSP con hashes, rutas y rate limiting (solo servidor)
├── functions/                  # Cloudflare Pages Functions
│   ├── api/upload.js           # POST/DELETE de archivos (solo admin con token de Firebase)
│   └── fotos/, planos/, certificados/, modelos3d/  # Sirven los archivos de R2
├── scripts/
│   ├── build-static.mjs        # Genera dist/ (lista blanca + CSP con hashes + .htaccess, sitemap, robots)
│   ├── seo-pages.mjs           # Páginas SEO por promoción y vivienda
│   ├── prerender-home.mjs      # Portada pre-generada con datos reales
│   ├── build-redirect.mjs      # Redirección de github.io a deltacor.es
│   ├── check-model3d.mjs       # Valida un modelo 3D (.json)
│   ├── preview-model3d.cjs     # Capturas de un modelo 3D (maqueta y estancias)
│   ├── revision-web.mjs        # Revisión de la web en producción (mantenimiento)
│   ├── revision-panel.mjs      # Recorrido del panel de administración sobre dist/ (mantenimiento)
│   ├── copia-seguridad.mjs     # Copia pública: catálogo, archivos de R2 y código
│   └── cloudflare-api.mjs      # Lectura de Cloudflare (despliegues y R2) para los dos anteriores
├── firestore.rules             # Reglas de Firestore (se publican a mano en Firebase)
├── tests/                      # Pruebas (node:test) y tests/rules/ contra el emulador
├── .github/workflows/          # Tests + redirección de github.io + reconstrucción diaria; paquete OVH
└── server.js                   # Servidor Express opcional
```

---

## Comandos

Requisitos: **Node.js 20+** (Cloudflare usa Node 22, archivo `.node-version`).

```bash
npm run lint              # sintaxis de todos los módulos, funciones y scripts
npm test                  # build de dist/ + todas las pruebas (sin tocar Firebase ni Sheets reales)
npm run build:cloudflare  # lo que ejecuta Cloudflare: lint + tests + dist/ con páginas SEO
npm run test:rules        # (opcional) firestore.rules contra el emulador oficial (requiere Java 11+)
npm install && npm run dev  # (opcional) servidor Express local en http://127.0.0.1:3000

node scripts/check-model3d.mjs modelo.json                     # validar un modelo 3D
node scripts/preview-model3d.cjs modelo.json carpeta-capturas  # capturas del modelo

node scripts/revision-web.mjs --navegador        # revisar deltacor.es (solo lectura)
node scripts/revision-panel.mjs                  # recorrer el panel en local, sin datos reales
node scripts/copia-seguridad.mjs carpeta-salida  # copia pública en .zip
```

Cada fusión en `main` se publica sola en Cloudflare. Si el build o un test falla, Cloudflare no publica y la web
sigue con la versión anterior.

---

## Documentación

| Documento | Para qué |
|---|---|
| [MANTENIMIENTO.md](./MANTENIMIENTO.md) | Revisión mensual y corrección de fallos con un chat de Claude: prompt, qué revisa y registro |
| [COPIAS-DE-SEGURIDAD.md](./COPIAS-DE-SEGURIDAD.md) | Copia mensual: chat (catálogo, archivos y código) + panel (datos completos). Dónde guardarla y cómo restaurar |
| [MANUAL-CLOUDFLARE.md](./MANUAL-CLOUDFLARE.md) | Configuración en producción: OVH (dominio y correo) + Cloudflare (DNS, web y R2) + Brevo. Estado actual y pasos |
| [CORREO.md](./CORREO.md) | Correo `info@deltacor.es`: registros DNS, Brevo, avisos de la web y configuración en Outlook |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Publicar cambios: web, `firestore.rules` y Apps Script |
| [ENVIRONMENT.md](./ENVIRONMENT.md) | Variables de Cloudflare, del build, de `server.js` y propiedades del Apps Script |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Cómo encajan las piezas y qué servicio hace cada cosa |
| [SECURITY.md](./SECURITY.md) | Modelo de seguridad y lista RGPD pendiente de validación jurídica |
| [VISITAS.md](./VISITAS.md) | Sistema de visitas: estados, flujo y puesta en marcha |
| [SEO.md](./SEO.md) | Páginas para Google, sitemap y tareas fuera de la web |
| [TRASLADO-GITHUB.md](./TRASLADO-GITHUB.md) | Pasar el repositorio a la organización de la empresa y hacerlo privado |
| [CLAUDE.md](./CLAUDE.md) | Notas para Claude, incluido cómo pasar un plano a modelo 3D |
| [MANUAL-OVH.md](./MANUAL-OVH.md) | Alternativa no usada: alojar la web en el hosting de OVH |
