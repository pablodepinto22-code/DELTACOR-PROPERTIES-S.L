# Seguridad y Protección de Datos (RGPD) — Deltacor Properties S.L.

Este documento detalla los controles de seguridad implementados en la plataforma, las pautas de operación segura (incluyendo **Firebase Custom Claims** y una plantilla futura de **Firebase Storage Rules**) y los requisitos **RGPD / LOPDGDD** que deben ser validados por asesoría jurídica antes de la puesta en producción definitiva.

---

## 1. Modelo de autenticación y autorización (Firebase + Firestore)

### Flujo de autenticación real
- **Proveedores:** Google OAuth (`signInWithPopup`) y Correo/Contraseña (`signInWithEmailAndPassword` / `createUserWithEmailAndPassword`).
- **Verificación de correo:** Enlace de verificación enviado por Firebase Auth (`sendEmailVerification`). **No existe verificación por código OTP.**
- **Persistencia de sesión:** `indexedDBLocalPersistence` → `browserLocalPersistence` → `browserSessionPersistence`, inicializada al autenticar.
- **Recuperación de contraseña:** `sendPasswordResetEmail` con respuesta uniforme y *rate limit* local para impedir enumeración de correos registrados.
- **Protección contra enumeración y cuentas deshabilitadas:** Mensajes uniformes ante credenciales erróneas y manejo explícito de `auth/user-disabled`, `auth/network-request-failed` y `auth/popup-blocked`.

### Control de acceso en servidor (`firestore.rules`)
La autorización real **nunca depende únicamente del JavaScript del navegador**:

1. **Verificación obligatoria de correo (`isSignedIn()`):** Toda operación privilegiada o lectura de datos personales exige `request.auth != null && request.auth.token.email_verified == true`.
2. **Roles de administrador (`isAdmin()`):** Se conceden si se cumple cualquiera de estas condiciones verificadas en servidor:
   - **Firebase Custom Claims:** `request.auth.token.admin == true` o `request.auth.token.role == 'admin'`.
   - **Administradores iniciales (`isBootstrapAdmin()`):** Cuentas corporativas activas autorizadas en la regla (`deltacor.properties@gmail.com` y `estrella.deltacorproperties@gmail.com`; la cuenta heredada `admin@invercor.es` ya ha sido retirada).
   - **Colección `/admins/{email}`:** Documento existente con `role == 'admin'`. Los usuarios normales **no pueden listar, crear, modificar ni eliminar** documentos en `/admins`.
3. **Aislamiento de candidaturas (`/solicitudes/{solId}`):**
   - **`get`:** Solo administradores verificados o el propietario autenticado mediante `ownerUid == request.auth.uid` (y documentos históricos sin `ownerUid` que coincidan con `userEmail()`).
   - **`list`:** Solo administradores o consultas estrictamente filtradas por `ownerUid == request.auth.uid` o `email == userEmail()`.
   - **`create`:**
     - Usuarios autenticados no-admin: deben tener correo verificado, `email == userEmail()` y `ownerUid == request.auth.uid`.
     - Invitados anónimos (`request.auth == null`): no pueden incluir `ownerUid` (evita suplantación de propietarios).
     - En todos los casos no-admin: lista blanca estricta de campos, validación de email en minúsculas con regex y bloqueo de auto-aprobación (`estado` solo permite `En estudio` o `En revisión`).
   - **`update` y `delete`:** Exclusivamente administradores verificados (`isAdmin()`).
4. **Protección de suscriptores y configuración:** `/suscriptores` solo permite `create` público validado (estado fijo `'Activo'`) y restringe `read/update/delete` a `isAdmin()`; `/config/general` (que contiene el enlace privado a Google Sheets) solo es legible/editable por `isAdmin()`.
5. **Cierre por defecto:** `match /{document=**} { allow read, write: if false; }`.

### Cómo activar Firebase Custom Claims (recomendado para producción)
El frontend (`resolveUserRoleFast`), `firestore.rules` (`hasAdminClaim()`) y Google Apps Script v4.8 (`hasAdminCustomClaim_()`) **ya soportan Custom Claims** de forma 100 % compatible con el sistema actual.

Para asignar el claim `admin: true` desde un entorno seguro con Firebase Admin SDK (nunca desde el navegador ni subiendo la clave JSON al repositorio):

```js
// Ejecutar únicamente desde máquina de administración / Cloud Function segura
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

initializeApp({ credential: cert(serviceAccountJson) });
const user = await getAuth().getUserByEmail('admin@ejemplo.es');
await getAuth().setCustomUserClaims(user.uid, { admin: true, role: 'admin' });
// El usuario deberá refrescar su token (cerrar sesión y volver a iniciar) para aplicar el claim.
```

---

## 2. Seguridad de Google Apps Script v4.8 (`src/apps-script-template.js`)

El endpoint de Google Apps Script se ha endurecido en la versión **4.8** con los siguientes controles (verificados mediante pruebas automatizadas en `tests/apps-script-v48.test.mjs`):

| Amenaza | Control implementado en v4.8 |
|---|---|
| Ejecución de acciones admin manipulando el navegador | Todas las acciones administrativas (`ensure_promo_sheet`, `delete_promo_sheet`, `delete`, `archive`, `restore`, `sync_archive`, `sync_all`, `upsert_batch`, `send_status_email`, `send_alert_email`) exigen `idToken` válido verificado contra `identitytoolkit.googleapis.com` (`emailVerified === true`, `!disabled`) + Custom Claim / bootstrap hash / documento Firestore `/admins/{email}` con `role === 'admin'` explícito. |
| Manipulación de esquema en peticiones públicas | Si `!auth.ok`, se ignoran `data.headers`, `data.archiveHeaders`, `data.archiveSheet` y `data.changedCols`; se fuerza el esquema canónico del servidor y `Estado = 'En revisión'`. |
| Creación de hojas arbitrarias o borrado de hojas del sistema | El modo público solo escribe en hojas de promoción ya existentes. `delete_promo_sheet` y `ensure_promo_sheet` protegen explícitamente tanto `Archivo` como `Suscriptores`. |
| Sobrescritura de solicitudes o suscriptores existentes | `upsert` público rechaza IDs ya existentes en cualquier hoja de promoción **y en `Archivo`**. `subscribe_alert` público detecta correos ya suscritos y **no sobrescribe** el registro existente (`alreadySubscribed: true`). |
| Abuso del endpoint / spam / DoS | Límite multicapa (`checkPublicRateLimit_`): máx. 3 peticiones/10 min por correo/identidad, 25/10 min por acción y 300/día globales, **fail-closed** ante fallo de `CacheService`. Límite de 512 KB por payload, topes de lote (`MAX_BATCH_ITEMS = 500`, `MAX_SYNC_SHEETS = 30`, `MAX_SYNC_ROWS = 5000`) y `LockService` de 15 s para concurrencia. |
| Uso del endpoint para spam de correos a terceros | `send_status_email` y `send_alert_email` requieren admin verificado, neutralizan inyección CRLF (`\r\n`) en cabeceras/asuntos, bloquean URLs no HTTPS, escapan todo el HTML y aplican un tope de **60 correos/hora por administrador** además de la cuota diaria de `MailApp`. |
| Formula Injection en Google Sheets | `sanitizeCellValue_` elimina bytes NUL y prefija con apóstrofo `'` cualquier cadena con `=`, `+`, `-`, `@`, `|`, TAB, CR o LF (incluso precedida de espacios o caracteres Unicode invisibles como `\u200B`/`\uFEFF`). |

---

## 3. Seguridad de imágenes y archivos

### Situación actual
- La aplicación **no usa Firebase Storage** actualmente. Las fotografías se gestionan como:
  1. Activos estáticos verificados en `assets/demo/*.webp`.
  2. URLs externas validadas con `isSafeImageSrc()` (bloquea `javascript:`, `data:image/svg+xml`, comillas y `..`).
  3. Archivos locales subidos solo por administradores verificados en el navegador, validados y recodificados en `<canvas>` a WebP/JPEG ≤ 260 KB antes de guardarse en Firestore.
- **Endurecimiento aplicado en `compressImageFile()` + `src/security.js`:**
  - Lista blanca de MIME (`image/jpeg`, `image/png`, `image/webp`) y de extensiones (`isAllowedImageExtension`).
  - Límite de tamaño de entrada (1 B – 15 MB).
  - **Validación de cabecera binaria real (*magic bytes*)** con `verifyImageMagicBytes()` (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`) para rechazar archivos SVG/HTML/JS/PHP/EXE renombrados como `.jpg`.
  - **Protección contra *pixel bombs*** (`validateImageDimensions`: máx. 12.000 px por lado y 40 MP totales antes de reservar memoria en `<canvas>`).

### Plantilla recomendada si en el futuro se activa Firebase Storage (`storage.rules`)
Si la empresa decide migrar fotografías a Firebase Storage, **no dejar el bucket abierto**; aplicar unas reglas equivalentes a:

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    function isAdmin() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && (request.auth.token.admin == true || request.auth.token.role == 'admin');
    }

    // Imágenes públicas del catálogo: lectura pública, subida/borrado solo admin + MIME y tamaño estrictos
    match /public/catalog/{allPaths=**} {
      allow read: if true;
      allow write: if isAdmin()
        && request.resource != null
        && request.resource.size < 5 * 1024 * 1024
        && request.resource.contentType.matches('image/(jpeg|png|webp)');
      allow delete: if isAdmin();
    }

    // Documentos privados (si se habilitan en el futuro): denegados públicamente
    match /private/{uid}/{allPaths=**} {
      allow read, write: if isAdmin() || (
        request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.uid == uid
      );
    }

    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}
```

---

## 4. Seguridad del servidor HTTP (`server.js` y `_headers`)

- **CSP estricta sin `'unsafe-inline'` en `script-src`:** Se eliminó el único atributo HTML `onload="..."` de `index.html`. Tanto `server.js` como `scripts/build-static.mjs` (en `dist/_headers`) calculan automáticamente los hashes **SHA-256** de los dos bloques `<script>` inline legítimos.
  - *Nota técnica:* `scripts/build-static.mjs` sustituye también `'unsafe-inline'` por los hashes en el `<meta http-equiv="Content-Security-Policy">` de `dist/index.html`, para hostings que ignoran `_headers` (GitHub Pages). El `index.html` de la raíz lo conserva solo para desarrollo local.
  - *Nota técnica:* `style-src` mantiene `'unsafe-inline'` de forma temporal debido al bloque `<style>` integrado y los atributos `style="..."` de la SPA actual; su eliminación completa está prevista en la fase de extracción de `src/styles/main.css`.
- **Cabeceras de seguridad:** `Strict-Transport-Security` (en HTTPS), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `X-XSS-Protection: 0`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Cross-Origin-Resource-Policy`.
- **Control de métodos y rutas:** Solo `GET` y `HEAD` (`405 Method Not Allowed` para otros métodos); protección contra *directory traversal* (`..`, `%2e%2e`, `\`, `\0`, archivos ocultos `.*`); listas blancas explícitas (`PUBLIC_ROOT_FILES`, `PUBLIC_DEMO_ASSETS`, `PUBLIC_SRC_MODULES`).
- **Prevención de fugas de código interno:** Ni `server.js`, ni `src/server-security.js`, ni `firestore.rules`, ni `.env*`, ni `tests/` se exponen por HTTP ni se copian a `dist/`.
- **Rate limiting con memoria acotada:** `createRateLimiter` limita el número máximo de IPs almacenadas en memoria (`maxTrackedKeys: 10000`) para evitar agotamiento de RAM ante ataques con IPs rotatorias.
- **CORS y Host Header Injection:** `ALLOWED_HOSTS` y `CORS_ALLOWED_ORIGINS` configurables por entorno; sin reflexión ciega de `Origin` ni exposición de *stack traces* en errores 500.

---

## 5. Protección de datos (RGPD / LOPDGDD) — Checklist para validación jurídica

> **IMPORTANTE:** Esta auditoría técnica **NO certifica cumplimiento legal del RGPD** ni sustituye la revisión de un abogado o Delegado de Protección de Datos (DPD/DPO). Los puntos siguientes describen el inventario real observado en el código y las acciones jurídicas que **Deltacor Properties S.L.** debe validar antes de operar en producción.

### 5.1 Inventario de datos personales tratados en el código actual
| Colección / Canal | Datos tratados | Quién puede consultarlos | Cómo se eliminan actualmente |
|---|---|---|---|
| Firestore `solicitudes` + Google Sheets | Nombre, tipo y número de documento (DNI/NIE/Pasaporte), correo electrónico, teléfono, adultos/niños, mascotas, ingresos mensuales netos, tipo de aval, comentarios y `ownerUid`. | Administradores verificados y el propio candidato autenticado (solo en Firestore). | Borrado definitivo manual desde panel admin (`Archivo` → Purga definitiva) y eliminación de fila en Google Sheets. |
| Firestore `suscriptores` + Google Sheets (`Suscriptores`) | Nombre, correo electrónico, teléfono opcional, preferencias de habitaciones/presupuesto y estado (`Activo`/`Baja`). | Solo administradores verificados. | Cambio de estado a `Baja` o eliminación manual desde `#admin/suscriptores` (requiere borrar también en pestaña `Suscriptores` si se desea supresión completa). |
| Web3Forms (correo electrónico) | Datos enviados en `#contacto`, `#chatForm`, lista de espera y formulario de contacto rápido. | Destinatarios del buzón corporativo configurado en la cuenta de Web3Forms + servidores de Web3Forms. | Eliminación manual en buzón de correo corporativo y según política de retención de Web3Forms. |
| Firebase Auth | UID, correo electrónico, nombre visible y proveedor de acceso. | Firebase Console (propietario del proyecto) y el propio usuario. | Eliminación manual desde Firebase Console → Authentication (no existe aún botón de auto-eliminación de cuenta). |
| `localStorage` / `sessionStorage` | Preferencia de tema, consentimiento de cookies (`inv-ck`), resguardo temporal de candidatura en `sessionStorage` (se borra al cerrar pestaña o cerrar sesión). | Navegador del propio usuario. | Al cerrar sesión o cerrar pestaña del navegador. |

### 5.2 Aspectos legales que requieren validación por la empresa / asesoría jurídica
1. **Datos identificativos completos del Responsable del Tratamiento:** Completar en la Política de Privacidad (`#privacidad`) y Aviso Legal el **CIF**, **domicilio social completo**, **datos registrales** (Registro Mercantil) y **correo oficial de ejercicio de derechos** de Deltacor Properties S.L.
2. **Contratos de Encargado del Tratamiento (Art. 28 RGPD) y transferencias internacionales:**
   - Firmar / aceptar DPA con **Google Cloud / Firebase** y **Google Workspace (Google Sheets / Apps Script)**, verificando la región de almacenamiento de Firestore (`eur3` / UE recomendada).
   - Revisar términos, DPA y transferencias internacionales de **Web3Forms** (alternativamente, valorar envío directo desde servidor propio / SMTP europeo en OVH para datos de candidaturas).
   - Revisar acuerdo con **OVHcloud** cuando se migre al dominio definitivo.
   - Revisar si se facilita enlace externo a **Rentger** tras pre-aprobación y documentar el papel jurídico de Rentger (encargado o tercero independiente).
3. **Minimización de datos y plazos de conservación (Art. 5 RGPD):**
   - Evaluar con asesoría si solicitar **DNI/NIE completo** e **ingresos netos** en la fase inicial de candidatura (antes de la pre-aprobación) es proporcional o conviene diferirlo a la fase documental.
   - Definir e implementar **plazos máximos de retención y borrado periódico** tanto en Cloud Firestore como en las pestañas de Google Sheets (`Archivo` incluido) y en el correo corporativo.
4. **Base legal y consentimiento expreso:**
   - Añadir/validar **primera capa informativa RGPD** visible antes de enviar en *todos* los formularios (candidatura `#contacto`, lista de espera, alertas de viviendas y chat flotante `#chatForm` — en esta auditoría se añadió enlace a `#privacidad` en `#chatForm`, pero la redacción jurídica exacta y la obligatoriedad de casilla deben ser validadas por asesoría).
   - Verificar que el envío de alertas de nuevas viviendas (`suscriptores`) cuenta con **consentimiento expreso y acreditable** (timestamp, versión del texto aceptado y mecanismo sencillo de baja/revocación en cada correo conforme a la LSSI-CE).
5. **Política de Cookies (Guía AEPD):**
   - Comprobar que el banner actual permite **aceptar, rechazar y configurar** con la misma visibilidad y que **Google Analytics / Firebase Analytics** solo se activa tras aceptación expresa (técnicamente ya está condicionado a `inv-ck === 'all'`, pero el texto legal y la tabla detallada de cookies deben ser revisados).
   - Evaluar la carga de **Google Fonts** desde servidores externos de Google respecto a jurisprudencia europea de privacidad (o alojar las fuentes localmente en `assets/fonts/` en la fase OVH).
6. **Procedimiento de derechos ARSULIPO (Acceso, Rectificación, Supresión, Limitación, Portabilidad y Oposición):**
   - Establecer un protocolo interno (plazo legal máx. 1 mes) que asegure la supresión coordinada en **los 4 repositorios**: Firebase Auth, Cloud Firestore, Google Sheets (`Promociones`, `Archivo`, `Suscriptores`) y buzón de correo corporativo.
7. **Cuentas administradoras heredadas (completado en código):**
   - La cuenta heredada `admin@invercor.es` ya ha sido eliminada de `firestore.rules`, `src/config.js` (`BOOTSTRAP_ADMIN_HASHES`) y `src/apps-script-template.js`. Confirmar en Firebase Console (`Authentication` y colección `/admins`) que no queda ninguna cuenta heredada sin uso.
