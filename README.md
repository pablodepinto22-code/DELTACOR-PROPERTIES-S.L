# Deltacor Properties S.L. — Plataforma Web de Promociones y Gestión de Candidaturas

Plataforma web empresarial de **Deltacor Properties S.L.** para la comercialización directa de promociones residenciales de obra nueva, gestión de viviendas y naves, Área de clientes (*Mis solicitudes* e *Historial*), panel de administración y sincronización con Google Sheets y avisos por correo.

> **Estado del dominio definitivo:** El dominio final en OVH (por ejemplo, `deltacor.es`) **aún no está operativo**. La aplicación funciona de forma agnóstica al dominio actual (compatible con desarrollo local, GitHub Pages, Cloudflare Pages o servidor Node.js) y deja preparada la configuración para activar el dominio definitivo siguiendo [MANUAL-OVH.md](./MANUAL-OVH.md).

---

## Características principales

- **Catálogo público:** Promociones (obra nueva, activas, usadas, próximas), viviendas y naves con filtros, galería fotográfica, planos y alzado interactivo del edificio.
- **Candidatura única y Área de clientes:** Envío de candidaturas multi-vivienda (`#contacto`), seguimiento autenticado en `#area-clientes` (*Mis solicitudes* en curso) e `#area-clientes/historial` (solicitudes pasadas/cerradas/archivadas), manteniendo compatibilidad con `#mi-solicitud`.
- **Visitas (`#admin/visitas` y `#area-clientes/visitas`):** El admin abre huecos por promoción en un calendario; el candidato preaprobado elige día y hora desde *Mis visitas*, puede cambiarla o cancelarla hasta 24 h antes y recibe la confirmación por correo. Estados: En revisión → Preaprobado → Programar visita → Visita programada → Alquilada (ver [VISITAS.md](./VISITAS.md)).
- **Viviendas independientes (sin promoción):** en el editor de viviendas, «— Sin promoción —» con ubicación propia; aparecen en el catálogo (filtro «Viviendas independientes»), la solicitud, las páginas SEO y tienen su propio calendario de visitas. Al eliminar una promoción, sus viviendas pueden quedar como independientes.
- **Certificados de eficiencia energética:** certificado **global de la promoción** (puede ser provisional) que heredan automáticamente sus viviendas, o **individual** por vivienda (tiene prioridad). Calificación de consumo y emisiones y PDF en Cloudflare R2 (en Firestore solo los metadatos). Campo **Ascensor** (Sí / No / sin indicar) en cada vivienda.
- **Panel de administración (`#admin`):** Gestión de promociones, inventario de viviendas/naves, candidaturas, visitas, archivo histórico, suscriptores a alertas, generación de códigos QR, gestión de administradores, editor de contenidos y sincronización con Google Sheets.
- **Asistente flotante:** Calculadora de solvencia (la renta no puede superar el 40 % de los ingresos netos) y formulario de consulta directa con enlace a política de privacidad.
- **Seguridad endurecida:** Reglas estrictas de Firestore (`firestore.rules`), Google Apps Script **v5.0** endurecido, validación binaria (*magic bytes*) en subida de imágenes y CSP estricta con hashes SHA-256 (sin `'unsafe-inline'` en `script-src`) en `server.js`, `dist/_headers` y el `<meta>` de `dist/index.html`. El `index.html` de la raíz del repositorio conserva `'unsafe-inline'` para desarrollo local; publica siempre `dist/` (`npm run build`) para obtener la CSP estricta.

---

## Stack tecnológico

| Capa | Tecnología | Uso real |
|---|---|---|
| Frontend | HTML5, CSS3, ES Modules nativos (`index.html` + `src/*.js`) | SPA ligera sin framework pesado ni paso de transpilación |
| Autenticación y BBDD | Firebase Web SDK 13.4.0 (Auth + Cloud Firestore + Analytics condicionado a consentimiento) | Cuentas de usuario/admin, catálogo, candidaturas y suscriptores |
| Sincronización y Emails admin | Google Apps Script v5.0 (`src/apps-script-template.js`) + Google Sheets | Hojas por promoción, `Archivo`, `Suscriptores` y correos automáticos HTML |
| Formularios públicos de contacto | Google Apps Script v4.9 (`contact_message`) + Web3Forms como respaldo | Consultas, chat, lista de espera y aviso de candidatura; se guardan en la pestaña «Consultas» |
| Hosting definitivo (preparado) | Cloudflare Pages + Pages Functions + R2 (`functions/`, `src/cloudflare/`) | Publicación automática desde GitHub y subida de fotos del panel a R2 (ver [MANUAL-CLOUDFLARE.md](./MANUAL-CLOUDFLARE.md)) |
| Servidor opcional | Node.js 22+ / Express 4 (`server.js`) | Hosting propio / VPS / OVH Node con CSP SHA-256, Brotli/Gzip, ETag y rate limiting |

> **Nota sobre verificación de correo:** El registro con correo y contraseña utiliza **verificación por enlace de Firebase Auth (`sendEmailVerification`)**, no código OTP numérico.
>
> **Nota sobre fotografías:** Las imágenes NO utilizan actualmente Firebase Storage; se almacenan como activos estáticos (`assets/demo/*.webp`), URLs HTTPS externas o imágenes WebP/JPEG comprimidas en cliente (Data URL ≤ 260 KB) con verificación de cabecera binaria (*magic bytes*) y límites de dimensiones.

---

## Estructura del proyecto

```text
.
├── index.html                  # Entrada principal de la SPA (sin manejadores HTML inline)
├── src/
│   ├── config.js               # Configuración centralizada y rutas (compatible con override por entorno)
│   ├── security.js             # Escapado XSS, validación URL/DNI/email, formula injection y magic bytes
│   ├── solicitations.js        # Ciclo de vida, estados y particionado de solicitudes
│   ├── units.js                # Referencias de viviendas y edición conjunta del inventario
│   ├── visits.js               # Huecos, reservas y regla de 24 h de las visitas
│   ├── apps-script-template.js # Plantilla Google Apps Script v5.0 (carga diferida solo para admins)
│   └── server-security.js      # CSP SHA-256, traversal guard, CORS y rate limiting (solo servidor)
├── server.js                   # Servidor HTTP Express endurecido (opcional para VPS/Node/OVH)
├── scripts/
│   └── build-static.mjs        # Generador de dist/ por allowlist + compilación de hashes CSP en _headers
├── firestore.rules             # Reglas de seguridad Cloud Firestore v2 (despliegue manual en Firebase)
├── _headers                    # Plantilla de cabeceras de seguridad para hosting estático
├── tests/                      # Suite de pruebas automatizadas (node:test)
├── assets/demo/                # Imágenes demostrativas en formato WebP
├── .env.example                # Plantilla de variables de entorno para server.js
└── docs (*.md)                 # ARCHITECTURE, SECURITY, DEPLOYMENT, ENVIRONMENT, MANUAL-OVH
```

---

## Comandos rápidos

Requisitos: **Node.js 20+** (probado en Node.js 22).

```bash
# 1. Comprobar sintaxis de todos los módulos y servidor
npm run lint

# 2. Construir carpeta limpia dist/ para hosting estático (compila hashes CSP SHA-256)
npm run build

# 2b. Construir dist/ para el dominio definitivo de OVH (genera también .htaccess, sitemap.xml y robots.txt)
npm run build -- --site-url=https://www.tu-dominio.es

# 3. Ejecutar suite de pruebas unitarias y de seguridad (sin tocar Firebase ni Sheets reales)
npm test

# 3b. (Opcional) Probar firestore.rules contra el emulador oficial de Firebase (requiere Java 11+)
npm run test:rules

# 4. (Opcional) Ejecutar servidor Express local tras instalar dependencias
npm install
npm run dev
```

---

## Documentación técnica

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Arquitectura actual, servicios externos y hoja de ruta de modularización.
- [SECURITY.md](./SECURITY.md) — Modelo de seguridad (Firebase, Custom Claims, Apps Script, imágenes, Express) y checklist RGPD pendiente de validación jurídica.
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Despliegue seguro en hosting estático, servidor Node.js, Firebase Firestore y Google Apps Script.
- [ENVIRONMENT.md](./ENVIRONMENT.md) — Variables de entorno, configuración cliente y separación entre desarrollo, staging y producción.
- [MANUAL-CLOUDFLARE.md](./MANUAL-CLOUDFLARE.md) — **Configuración elegida:** dominio y correo en OVH, DNS + web + fotos en Cloudflare (paso a paso y checklist final).
- [SEO.md](./SEO.md) — Páginas indexables por promoción y vivienda, datos estructurados, sitemap y pasos en Google (Search Console, Perfil de Empresa).
- [VISITAS.md](./VISITAS.md) — Sistema de visitas: estados, flujo, puesta en marcha (reglas + Apps Script v5.0) y pruebas.
- [MANUAL-OVH.md](./MANUAL-OVH.md) — Alternativa: publicar en el hosting web de OVH (Apache/FTP o Node.js).
