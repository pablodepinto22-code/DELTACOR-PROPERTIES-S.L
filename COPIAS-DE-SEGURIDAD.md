# Copias de seguridad · deltacor.es

Una vez al mes se guarda una copia de todo lo que hace funcionar la web, en dos partes:

1. **Copia pública** (la hace un chat de Claude): catálogo, textos, todos los archivos de R2 y el código.
2. **Copia completa de datos** (la descargas tú desde el panel): incluye candidaturas, suscriptores, visitas y
   administradores, que tienen datos personales y que un chat no puede ni debe leer.

Las dos se guardan en el **Google Drive de la cuenta de la empresa**.

| | |
|---|---|
| **Cada cuánto** | Una vez al mes, las dos partes el mismo día. También antes de cambios grandes (traslado del repositorio, edición masiva de viviendas) |
| **Cuánto tarda** | 5-10 minutos en total |
| **Dónde se guarda** | Google Drive → carpeta **«Copias web Deltacor»** → una subcarpeta por mes (`2026-12`, `2027-01`…) |
| **Cuánto se guarda** | Los últimos 12 meses. Las más antiguas las borras tú desde Drive |

---

## 1. Qué se copia y dónde está

| Qué | Dónde vive | Cómo se copia |
|---|---|---|
| Promociones, viviendas, consejos y textos de la web | Firestore | Chat (`datos-publicos.json`) y panel |
| Candidaturas, suscriptores, visitas, administradores y configuración | Firestore (solo administradores) | **Solo panel** (copia completa) |
| Fotos, planos, certificados PDF y modelos 3D | Cloudflare R2 (`deltacor-fotos`) | Chat (`archivos/`, todos los del bucket) |
| Código de la web | GitHub | GitHub ya es la copia. El chat añade `codigo.bundle` por si se pierde el acceso |
| Hoja de seguimiento (Sheets) | Google Drive | Ya está en Drive, con historial de versiones. Opcional: descargarla en Excel |
| Apps Script | Código en el repositorio (`src/apps-script-template.js`) | Ya está en GitHub. Las claves (Brevo) no se copian: ver [CORREO.md](./CORREO.md) |
| Registros DNS del correo | Cloudflare | Documentados en [CORREO.md](./CORREO.md) |

---

## 2. Paso 1 · Copia pública con el chat

1. Entra en **claude.ai/code** (o en la app de Claude → **Code**) y pulsa **Nueva sesión**.
2. Elige el repositorio **DELTACOR-PROPERTIES-S.L**, la rama **main** y el entorno **Default**.
   Con ese entorno se copian **todos** los archivos de R2; sin él, solo los que usan las viviendas.
3. Pega este prompt y envíalo:

```text
Copia de seguridad mensual de deltacor.es. Sigue COPIAS-DE-SEGURIDAD.md («Instrucciones para Claude»):
ejecuta scripts/copia-seguridad.mjs, comprueba el resultado y envíame el .zip. No subas nada al repositorio.
Al acabar, dime en español qué contiene, si algo ha fallado y recuérdame descargar la copia completa desde el panel.
```

4. Descarga el `.zip` que te envía (`deltacor-copia-publica-AAAA-MM-DD.zip`).
5. Súbelo a Drive → «Copias web Deltacor» → carpeta del mes.

**Opcional, para que compare con el mes anterior:** abre el `.zip` del mes pasado, saca el archivo `manifest.json`
y adjúntalo al chat junto con el prompt. Ese archivo no tiene datos personales, y así te avisa si han desaparecido
viviendas o archivos.

---

## 3. Paso 2 · Copia completa desde el panel

1. Entra en **deltacor.es/#admin** con tu cuenta de administrador.
2. Ve a **Configuración** → apartado **«Copia de seguridad»** → **«Descargar copia completa»**.
3. Se descarga `deltacor-copia-completa-AAAA-MM-DD_HHMM.json`. Debajo del botón se ve cuántos elementos tiene de
   cada tipo.
4. Súbelo a la misma carpeta del mes en Drive y **bórralo de la carpeta Descargas** del ordenador.

> **Contiene datos personales** (DNI, teléfonos, ingresos): solo va al Drive de la empresa. No lo envíes por
> correo, no lo subas a ningún chat y no lo guardes en el repositorio. Sobre cuánto tiempo guardarlo, consulta con
> la abogada (RGPD).

---

## 4. Restaurar

No hace falta salvo desastre: borrado accidental de viviendas o archivos, o pérdida de la cuenta. En ese caso,
abre un chat de mantenimiento ([MANTENIMIENTO.md](./MANTENIMIENTO.md)) y explica qué se ha perdido.

| Qué se ha perdido | Cómo se recupera |
|---|---|
| Código | Desde GitHub. Si no hay acceso: `git clone codigo.bundle deltacor && cd deltacor && git switch -c main` y se sube a un repositorio nuevo |
| Fotos, planos o modelos 3D | Se vuelven a subir a R2 con **la misma ruta** que tienen en `archivos/` (Cloudflare → R2 → `deltacor-fotos` → Upload). Las viviendas los vuelven a mostrar solas |
| Una vivienda o un texto concreto | Se busca en `datos-publicos.json` o en la copia completa y se vuelve a escribir desde el panel |
| Muchos datos a la vez | El panel aún no tiene botón de importar. El chat puede añadirlo: el formato está en `src/backup.js` y las dos copias usan el mismo |

---

## 5. Instrucciones para Claude

Responde al propietario en español, con mensajes cortos.

### Reglas

- **No subas copias al repositorio** (ni JSON ni ZIP), ni a GitHub Actions ni a ningún servicio externo.
  Solo al propietario, con el envío de archivos del chat.
- **No pidas la copia completa** del panel. Si el propietario la adjunta, no copies su contenido en el chat ni en
  archivos del repositorio.
- No pidas ni aceptes claves en el chat. El token de Cloudflare de solo lectura lo pone el entorno; no hace falta otro.
- No borres nada de R2, Firestore ni Drive. Los archivos «sin usar» solo se mencionan.

### Pasos

1. Asegúrate de estar en `main` actualizado (`git fetch origin main && git checkout --detach origin/main`), para que
   `codigo.bundle` sea la versión publicada.
2. Ejecuta (con el `manifest.json` anterior si lo han adjuntado):
   ```bash
   node scripts/copia-seguridad.mjs <scratchpad>/copias [--anterior=<ruta>/manifest.json]
   ```
   Códigos de salida:
   - **0**: todo bien.
   - **2**: copia hecha, pero algún archivo no se pudo descargar. Dilo y lista cuáles.
   - **1**: error. Investiga la causa; si es del código, corrígelo con un PR siguiendo MANTENIMIENTO.md.
3. Comprueba:
   - `unzip -t` del zip;
   - que los recuentos son razonables (en diciembre de 2026: 5 promociones, 68 viviendas, 3 consejos y 27 archivos en R2);
   - con `--anterior`, que no ha bajado nada sin explicación.
4. Envía el `.zip` al propietario como archivo adjunto. Si pasa de 100 MB, divídelo con `zip -s 100m` y envía
   todas las partes.
5. Resumen en 4-6 líneas:
   - qué contiene (recuentos y tamaño);
   - fallos o archivos rotos;
   - archivos sin usar en R2;
   - el recordatorio del **Paso 2** (copia completa desde el panel);
   - dónde guardarlo (Drive → «Copias web Deltacor» → carpeta del mes).
