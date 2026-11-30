# Arquitectura Técnica — Deltacor Properties S.L.

Este documento describe la arquitectura actual de la plataforma, los flujos de datos entre servicios externos y el plan progresivo de modularización sobre el código existente.

---

## 1. Visión general

La aplicación es una **Single Page Application (SPA)** orientada a arquitectura *zero-build* (ES Modules nativos del navegador) respaldada por servicios gestionados (Firebase Auth, Cloud Firestore, Google Apps Script/Sheets y Web3Forms) y un servidor Node.js/Express opcional (`server.js`) para despliegues con control total de cabeceras HTTP.

```mermaid
flowchart LR
  Browser["Navegador cliente (index.html + src/*.js)"]
  Static["Hosting estático (GitHub Pages → Cloudflare Pages) / server.js"]
  R2["Cloudflare R2 (fotos) vía Pages Functions"]
  Auth["Firebase Auth (Google + Email/Link)"]
  FS["Cloud Firestore (firestore.rules)"]
  GAS["Google Apps Script v4.9 (Web App)"]
  Sheets["Google Sheets (Promos + Archivo + Suscriptores + Consultas)"]
  W3F["Web3Forms API (respaldo)"]

  Browser -->|HTML / ES Modules / Assets| Static
  Browser -->|Login / ID Token / Claims| Auth
  Browser -->|Lectura catálogo / Solicitudes / Admin CRUD| FS
  Browser -->|POST + Firebase ID Token| GAS
  GAS -->|Verifica ID Token + Claims /admins| Auth
  GAS -->|Valida /admins en Firestore| FS
  GAS -->|Lectura/Escritura + MailApp| Sheets
  Browser -->|Consultas, chat y lista de espera (contact_message)| GAS
  Browser -->|Respaldo si Apps Script no responde| W3F
  Browser -->|Subida de fotos (admin + ID Token)| R2
  R2 -->|Verifica ID Token + /admins| Auth
```

---

## 2. Mapa de dependencias y servicios externos

| Servicio | Archivo(s) donde se integra | Funcionalidades que dependen del servicio | Estado actual |
|---|---|---|---|
| **Firebase Auth** (SDK 13.4.0) | `index.html`, `src/config.js` | Inicio de sesión Google y Email/Contraseña, verificación de correo por enlace, recuperación de contraseña, emisión de ID Tokens y lectura de Custom Claims (`getIdTokenResult`). | Operativo (verificación por enlace, no OTP). |
| **Cloud Firestore** | `index.html`, `firestore.rules` | Persistencia en nube de `promociones`, `viviendas`, `consejos`, `config/siteContent`, `config/general` (solo admin), `admins`, `solicitudes` y `suscriptores` con caché local multipestaña. | Operativo; requiere publicar `firestore.rules` actualizado en Firebase Console. |
| **Firebase Analytics** | `index.html` | Métricas de uso cargadas de forma diferida **solo** si el usuario acepta cookies analíticas (`inv-ck === 'all'`). | Operativo y condicionado a consentimiento. |
| **Google Apps Script v4.8 + Google Sheets** | `index.html`, `src/apps-script-template.js` | Sincronización de candidaturas por pestaña de promoción, pestaña `Archivo`, pestaña `Suscriptores` y envío de correos HTML de cambio de estado / alertas. | Código v4.8 listo en repo; requiere actualización manual en Google Apps Script. |
| **Web3Forms** | `index.html`, `src/config.js` | Respaldo de correo para consulta rápida, chat, lista de espera y aviso de candidatura cuando Apps Script v4.9 (`contact_message`) no está desplegado o no responde; respaldo del alta de suscriptores. | Operativo como respaldo (clave pública de envío de formulario). |
| **Cloudflare Pages + R2** | `functions/`, `src/cloudflare/photo-upload.js` | Hosting definitivo y subida de fotos del panel a R2 (solo administradores verificados con ID Token de Firebase). El panel detecta `GET /api/upload` y, si no existe, usa Data URLs en Firestore. | Preparado; se activa al publicar en Cloudflare Pages con el binding `PHOTOS` (ver `MANUAL-CLOUDFLARE.md`). |
| **OpenStreetMap / Google Maps** | `index.html`, `src/security.js` | Embebido `<iframe>` de ubicación de promociones validado mediante `isSafeMapUrl` (solo HTTPS y hosts permitidos). | Operativo. |
| **Express (`server.js`)** | `server.js`, `src/server-security.js` | Servidor HTTP opcional con CSP SHA-256, compresión Brotli/Gzip, ETag, redirección HTTPS y rate limiting. | Opcional (en despliegues estáticos se usa `dist/` generado por `scripts/build-static.mjs`). |
| **Firebase Storage** | *No utilizado* | Sustituido por Cloudflare R2. Sin R2, las fotos se almacenan como assets estáticos, URLs HTTPS o Data URLs WebP/JPEG comprimidas en cliente (≤ 260 KB). | No integrado. |

---

## 3. Funcionalidades reales vs. simulaciones o partes incompletas

Durante la auditoría técnica se verificó qué partes son reales y cuáles dependen de terceros o datos iniciales:

1. **Reales y operativas:**
   - Autenticación Firebase (Google y correo/contraseña), persistencia de sesión, verificación por enlace y recuperación de contraseña.
   - CRUD completo de promociones, viviendas/naves, blog/consejos, administradores y contenidos web en Cloud Firestore.
   - Flujo completo de candidaturas, Área de clientes (*Mis solicitudes* e *Historial*), archivo/restauración y exportación CSV.
   - Sincronización bidireccional de estado hacia Google Sheets y correos HTML mediante Google Apps Script.
   - Compresión, validación binaria (*magic bytes*) y vista previa de fotografías en el navegador.
2. **Datos semilla / demostración (`seedViviendas`):**
   - Existen 45 viviendas semilla de `Residencial Cadmia` y 6 imágenes estáticas en `assets/demo/*.webp` que actúan como respaldo inicial cuando Firestore no tiene aún catálogo propio o está sin conexión.
   - Las URLs por defecto de Rentger (`https://app.rentger.com/candidatura/deltacor-cadmia-ref-XX`) son plantillas editables por cada vivienda en el panel admin (no existe integración API directa con Rentger).
3. **Verificación de correo:**
   - Se emplea **enlace de verificación de Firebase Auth**, NO verificación mediante código numérico OTP.

---

## 4. Modularización ejecutada y hoja de ruta progresiva

Para reducir el acoplamiento de `index.html` sin arriesgar las funcionalidades activas ni romper la compatibilidad *zero-build*, se inició una extracción gradual y reversible bajo `src/`:

### Fase 1 — Completada en esta auditoría

| Módulo | Responsabilidad | Beneficio directo |
|---|---|---|
| [`src/config.js`](./src/config.js) | Configuración Firebase, integraciones, rutas permitidas, títulos y cabeceras de Sheets con soporte de override por entorno (`__DELTACOR_CONFIG__`). | Punto único de configuración preparado para dev, staging y futuro dominio OVH. |
| [`src/security.js`](./src/security.js) | `sha256Hex`, `esc`, validación de URLs/mapas/imágenes, sanitización contra *formula injection*, DNI/NIE/Pasaporte, teléfono/email y validación binaria *magic bytes* + dimensiones. | Lógica crítica 100 % pura y verificada mediante tests unitarios. |
| [`src/solicitations.js`](./src/solicitations.js) | Normalización de estados, estado global, ciclo de vida (`getSolLifecycle`) y particionado activo/histórico. | Elimina duplicidades y regresiones entre Área de clientes, Admin y Sheets. |
| [`src/apps-script-template.js`](./src/apps-script-template.js) | Plantilla Google Apps Script v4.8 cargada mediante `import()` diferido solo cuando un administrador copia el script. | Reduce **~76 KB** de descarga/parseo inicial de `index.html` a todos los visitantes públicos (de 728 KB a 652 KB). |
| [`src/server-security.js`](./src/server-security.js) | Cálculo automático de hashes SHA-256 para CSP, sanitización de rutas, validación de `Host`/CORS y rate limiter con memoria acotada. | Compartido entre `server.js`, `scripts/build-static.mjs` y `tests/server-security.test.mjs`. |

### Fases 2 y 3 — Recomendadas para iteraciones futuras (sin riesgo de ruptura)

```text
src/
├── firebase/
│   ├── client.js          # Inicialización Firebase App/Auth/Firestore/Analytics
│   ├── auth-service.js    # Login, registro, verificación, Custom Claims y manejo de errores
│   └── repository.js      # Operaciones CRUD sobre colecciones Firestore
├── integrations/
│   ├── sheets-service.js  # Cliente postToAppsScript, cola incremental y comprobación de versión
│   └── mail-service.js    # Relé Web3Forms y plantillas de notificación
├── domain/
│   ├── promos.js          # Normalización y gestión de promociones
│   ├── units.js           # Inventario de viviendas/naves y cálculo de disponibilidad
│   └── media.js           # Compresión de imágenes y validación de ficheros
├── ui/
│   ├── router.js          # Enrutador SPA y navegación accesible
│   ├── client-area.js     # Vistas de Mis solicitudes e Historial
│   ├── admin-panel.js     # Sub-vistas del panel de administración
│   └── floating-chat.js   # Calculadora de solvencia (renta ≤ 40 %) y consulta por correo
└── styles/
    └── main.css           # Extracción progresiva del bloque <style> para endurecer style-src CSP
```

Cada extracción debe seguir el mismo patrón verificado en Fase 1: crear el módulo ES puro, incluirlo en `PUBLIC_FILES` (`scripts/build-static.mjs`) y `PUBLIC_SRC_MODULES` (`src/server-security.js`), añadir pruebas en `tests/`, compilar `dist/` y validar la suite E2E completa.
