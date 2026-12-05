# Mantenimiento de la web · deltacor.es

Una vez al mes, un chat de Claude Code revisa la web en producción y el código, corrige los fallos y te deja un PR
para que lo fusiones. También sirve para cualquier fallo que alguien detecte entre medias.

| | |
|---|---|
| **Cada cuánto** | Una vez al mes (por ejemplo, la primera semana) y cuando alguien avise de un fallo |
| **Cuánto tarda** | 15-40 minutos de chat. Tú solo pegas el prompt, lees el resumen y fusionas el PR |
| **Qué cambia** | Nada en producción hasta que tú fusionas el PR. Cloudflare publica solo después |

---

## 1. Abrir el chat

1. Entra en **claude.ai/code** (o en la app de Claude → **Code**) y pulsa **Nueva sesión**.
2. Elige el repositorio **DELTACOR-PROPERTIES-S.L**, la rama **main** y el entorno **Default**.
   Ese entorno tiene acceso de **solo lectura** a Cloudflare, para ver las publicaciones y los archivos de R2.
3. Pega uno de los prompts de abajo y envíalo.

> Si el repositorio se traslada a la organización (ver [TRASLADO-GITHUB.md](./TRASLADO-GITHUB.md)), elige el nuevo.
> Los prompts siguen valiendo igual.

### Prompt del mantenimiento mensual

```text
Mantenimiento mensual de deltacor.es. Sigue MANTENIMIENTO.md («Instrucciones para Claude») de principio a fin:
pruebas, revisión de la web en vivo con scripts/revision-web.mjs --navegador, GitHub Actions y Cloudflare,
y revisión del código cambiado desde el último mantenimiento. Corrige lo que esté mal, con pruebas, y abre un PR
con el registro actualizado. No borres nada ni cambies el diseño o los textos sin preguntarme.
Al acabar, dame un resumen corto en español: qué está bien, qué has corregido y qué tengo que hacer yo.
```

### Prompt para un fallo concreto

```text
Mantenimiento: corrige este fallo siguiendo MANTENIMIENTO.md.
Qué pasa: …
Dónde: … (página o sección del panel; móvil u ordenador; navegador si lo sabes)
Desde cuándo: …
```

Adjunta una captura si la tienes. **No pegues nunca contraseñas, claves ni datos personales de clientes**: si el
fallo es con una solicitud, di su referencia (por ejemplo «SOL-1234»), no el DNI ni el teléfono.

---

## 2. Qué tienes que hacer tú

1. Lee el resumen del chat.
2. Si ha abierto un PR, revísalo en GitHub y pulsa **Merge**. En unos minutos se publica en deltacor.es.
3. Si te pide algo fuera del código (Cloudflare, OVH, Brevo, Apps Script o datos del panel), sigue sus pasos.
4. Si el resumen dice que todo está bien, no hay nada más que hacer.

---

## 3. Qué revisa

| Bloque | Qué comprueba |
|---|---|
| Código | `npm test`: lint, build y todas las pruebas. Revisión de lo que ha cambiado desde el último mantenimiento |
| Web en vivo | Portada, `www` → `deltacor.es`, cabeceras de seguridad, `sitemap.xml` (que se reconstruya cada día), `robots.txt`, páginas SEO y 404 |
| Publicación | Que lo publicado coincide con `main` y que el último despliegue de Cloudflare Pages fue bien |
| Datos | Viviendas activas, viviendas sin promoción, referencias repetidas, rentas vacías, fotos, planos y modelos 3D rotos, aviso legal |
| R2 | Espacio usado (gratis hasta 10 GB) y archivos sin usar. **Solo los lista, no los borra** |
| Correo | Apps Script publicado (versión y envío por Brevo) y registros DNS: MX, SPF, DKIM, DMARC, SRV, Brevo y Search Console |
| Navegador | Recorrido real por 10 secciones en ordenador y móvil: errores de JavaScript, recursos rotos y desbordes |
| Panel | Las 11 pestañas del panel de administración en ordenador y móvil, en local y sin datos reales (`scripts/revision-panel.mjs`) |
| GitHub | Que la reconstrucción diaria y las pruebas de GitHub Actions no fallen |

---

## 4. Instrucciones para Claude

Sigue estos pasos en orden. Responde al propietario en español, con mensajes cortos y pasos concretos.

### Reglas

- **No pidas ni aceptes** contraseñas, claves, tokens ni *deploy hooks* en el chat. Si hace falta una clave, di
  dónde la pone el propietario (GitHub, Cloudflare o propiedades del Apps Script).
- **No borres nada**: registros DNS (ver [CORREO.md](./CORREO.md)), datos de Firestore, archivos de R2 ni ramas.
  Si algo sobra, lístalo y pregunta.
- No escribas en Firestore ni en R2 de producción. El token de Cloudflare es de solo lectura y no hay que pedir otro.
- No cambies el diseño, los textos de la web ni el comportamiento visible sin preguntar. Arreglar un fallo sí.
- No actualices versiones mayores (Firebase, three.js) sin preguntar. Avisa si hay versiones nuevas.
- Trabaja en la rama de la sesión y abre un PR. Nunca hagas push a `main`.
- Sin PR, la web no cambia. Si no hay nada que corregir, abre igualmente un PR solo con la línea del registro.

### Pasos

1. **Contexto.** Lee [CLAUDE.md](./CLAUDE.md), [README.md](./README.md) y el **registro** del final de este archivo.
   La fecha de la última fila es el «desde» de la revisión de código.
2. **Pruebas.** `npm test`. Si algo falla, es lo primero que se arregla.
3. **Web en vivo.** Ejecuta:
   ```bash
   node scripts/revision-web.mjs --navegador --capturas=<scratchpad>/revision
   ```
   - Investiga cada ✖ y ⚠. Si es del código, corrígelo.
   - Si está fuera del código (Cloudflare, OVH, Brevo, Apps Script o datos del panel), explica al propietario qué
     pulsar, paso a paso.
   - Mira algunas capturas: portada, una ficha y el aviso legal, en móvil y en escritorio.
4. **GitHub Actions.** Revisa las ejecuciones del último mes:
   ```bash
   gh api "repos/{owner}/{repo}/actions/runs?per_page=30"
   ```
   - Si hay fallos, lee el registro del job y corrige la causa.
   - Si falta el secreto `CF_PAGES_DEPLOY_HOOK`, la reconstrucción diaria solo deja un aviso. No es un fallo del código.
5. **Revisión del código.**
   - Lee `git log --since=<fecha del registro>` y los diffs de `assets/js/`, `src/`, `functions/`, `scripts/`
     y `firestore.rules`.
   - Busca fallos reales: errores de lógica, casos sin cubrir, textos sin escapar (XSS), permisos y fugas de
     datos personales.
   - Si es la primera revisión o hace más de 3 meses, revisa también los flujos principales: solicitud, Área de
     clientes, visitas, editar vivienda y subida de archivos.
6. **Panel de administración y reproducir antes de corregir.**
   - Recorre el panel en local (después de `npm test`, que genera `dist/`):
     ```bash
     node scripts/revision-panel.mjs --capturas=<scratchpad>/panel
     ```
     Abre las 11 pestañas de `#admin` en ordenador y móvil y avisa de errores de JavaScript, pestañas vacías y desbordes.
   - Para reproducir un fallo del panel, usa lo mismo que el script: Playwright sobre `dist/`, sirviendo los archivos
     con `context.route`.
   - Simula el administrador con **los dos** cambios de `ADMIN_HOOKS` en el `assets/js/app/sesion.js` servido:
     `function isVerifiedAdmin() {` → `function isVerifiedAdmin() { return true;` y, en `function setSession(user, opts = {}) {`,
     un usuario administrador fijo. Solo con el primero, el panel falla al leer el correo del usuario.
   - **Bloquea** `googleapis.com`, `firebaseio`, `firebaseapp`, `script.google` y `web3forms`, para no tocar datos
     reales ni enviar correos.
7. **Corregir.**
   - Cambios pequeños y centrados, con una prueba en `tests/` que falle antes y pase después.
   - `npm test` en verde.
   - Si el cambio afecta a cómo se ve algo, haz capturas antes y después.
8. **Registro.** Añade una fila al registro de abajo:
   - fecha;
   - resultado de la revisión (✔ ⚠ ✖);
   - qué se corrigió;
   - qué queda pendiente del propietario.
9. **PR.**
   - Haz commit, push y abre el PR con `gh api repos/{owner}/{repo}/pulls` (REST).
   - Título: «Mantenimiento AAAA-MM: …».
   - Cuerpo: el resumen de la revisión y la lista de cambios.
10. **Resumen al propietario.** Cinco líneas como máximo:
    - estado general;
    - qué has corregido (enlace al PR);
    - qué tiene que hacer él (pasos);
    - qué conviene vigilar.

> Antes de la revisión, conviene hacer la copia de seguridad del mes: ver [COPIAS-DE-SEGURIDAD.md](./COPIAS-DE-SEGURIDAD.md).

---

## 5. Registro de mantenimiento

| Fecha | Revisión | Cambios | Pendiente del propietario |
|---|---|---|---|
| 2026-12-04 | 17 ✔ · 0 ⚠ · 0 ✖ (web, publicación, datos, R2, correo y navegador) | Se crean este manual, [COPIAS-DE-SEGURIDAD.md](./COPIAS-DE-SEGURIDAD.md), `scripts/revision-web.mjs`, `scripts/copia-seguridad.mjs` y el botón «Descargar copia completa» del panel | Revisar si deben activarse más viviendas (hay 3 activas de 68) |
| 2026-12-04 | Web 19 ✔ · 0 ⚠ · 0 ✖ · panel 22 ✔ · 176 pruebas ✔ · GitHub Actions ✔ · revisión de reglas, subida a R2 y escapado (XSS) sin fallos | El paso 6 de este manual no funcionaba (la sesión simulada fallaba con «Cannot read properties of null»): se corrige y se añade `scripts/revision-panel.mjs` para recorrer el panel en local | En el aviso legal, quitar los corchetes de «[3 meses]» o poner el plazo real (Admin → Contenido de la web → apartado II, Conservación) · Seguir valorando activar más viviendas (3 activas de 68) |
