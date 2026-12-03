# Traslado del repositorio a la organización de la empresa (y hacerlo privado)

Guía para hacerla **paso a paso con Claude** en un chat nuevo. Claude dice qué pulsar y espera a que el
usuario confirme cada paso. Las partes de código las hace Claude con un PR.

## Situación de partida

| Qué | Dónde está ahora |
|---|---|
| Repositorio | `pablodepinto22-code/DELTACOR-PROPERTIES-S.L` (cuenta personal, **público**) |
| Organización de la empresa | Ya creada en GitHub, con una errata en el nombre («Delcator…») |
| Web | Cloudflare Pages (cuenta `deltacor.firebase@gmail.com`), proyecto `deltacor-properties-sl`, dominios `deltacor.es` y `www.deltacor.es` |
| Fotos y PDF | Cloudflare R2, bucket `deltacor-fotos`, binding `PHOTOS` |
| Redirección `*.pages.dev` | Cloudflare → Rules → **Bulk Redirects** (origen `deltacor-properties-sl.pages.dev` → `https://deltacor.es`) |
| Publicación diaria (páginas SEO) | GitHub Actions → secreto `CF_PAGES_DEPLOY_HOOK` (*deploy hook* de Cloudflare Pages) |
| GitHub Pages | Solo publica una redirección de `github.io` a `deltacor.es` (`scripts/build-redirect.mjs`) |

**Objetivo:**
- El repositorio pasa a ser de la organización y queda **privado**.
- La web sigue funcionando igual en `deltacor.es`.
- R2 no se toca: va con la cuenta de Cloudflare, no con GitHub. No hace falta volver a poner la tarjeta.

**Reglas durante todo el traslado:**
- **Nunca** pedir que se peguen claves, tokens ni el *deploy hook* en el chat. El usuario los pega directamente en
  GitHub o Cloudflare. Si Claude necesita un token de Cloudflare, se pide con el formulario seguro de credenciales.
- En Cloudflare DNS **no borrar nada**, y menos estos registros:
  - el TXT de verificación de Google Search Console;
  - los de correo: MX, SPF, DKIM y DMARC de OVH y Brevo, y `brevo-code`.
- Pedir confirmación antes de cualquier paso que borre algo: dominios, proyectos o registros.
- El correo `info@deltacor.es` (OVH Zimbra + Brevo) ya está configurado y no depende de GitHub (ver
  [CORREO.md](./CORREO.md)). El traslado no lo toca.

---

## Paso 1 · Arreglar la organización (lo hace el usuario)

1. GitHub → foto de perfil → **Your organizations** → la organización → **Settings**.
2. **Organization name** → `Deltacor-Properties-S-L` (sin errata). **Display name** → `Deltacor Properties S.L.`
3. **People**: el usuario debe aparecer como **Owner**.
4. Plan **Free**: es suficiente.

## Paso 2 · PR: quitar GitHub Pages (lo hace Claude)

Con el plan gratuito, un repositorio **privado no puede usar GitHub Pages**. Todavía no se han impreso QR ni se ha
promocionado la dirección de `github.io`, así que se puede retirar sin perder nada.

Cambios del PR:
- `.github/workflows/deploy-pages.yml`:
  - quitar los pasos `build-redirect`, `configure-pages` y `upload-pages-artifact`, y el job `deploy`;
  - quitar los permisos `pages` e `id-token` y la `concurrency` de pages;
  - **mantener** lint + tests y el job `refresh-cloudflare` (el *deploy hook* diario).
  - Cambiar el nombre y el comentario del flujo.
- Borrar `scripts/build-redirect.mjs` y la parte de github.io de `tests/github-redirect.test.mjs`.
  - **Conservar** el test de `pages.dev`, que comprueba el script del `<head>` y `X-Robots-Tag` en `_headers`.
    Moverlo a otro archivo de tests.
  - Quitar de `tests/regressions.test.mjs` las comprobaciones de `dist-redirect`.
  - Quitar `node --check scripts/build-redirect.mjs` del `lint` de `package.json`.
- Actualizar la documentación: `DEPLOYMENT.md` (sección GitHub Pages), `MANUAL-CLOUDFLARE.md` (paso 10) y `SEO.md` si lo menciona.
- **No tocar** `LEGACY_PUBLIC_ORIGIN` ni las URLs de `github.io` de `index.html`. Son solo un marcador que el build
  sustituye por `SITE_URL` (`https://deltacor.es`). Cambiarlo obliga a tocar muchos tests y no aporta nada.
- `npm test` en verde, push y PR. El usuario lo fusiona.

Después de fusionar, el usuario desactiva Pages: repositorio → **Settings → Pages → Unpublish site**
(o pone *Source* en «None»).

## Paso 3 · Transferir el repositorio (lo hace el usuario)

1. Repositorio → **Settings → General → Danger Zone → Transfer ownership**.
2. Nuevo propietario: `Deltacor-Properties-S-L`. Escribir el nombre del repositorio para confirmar.
3. GitHub redirige sola la URL antigua del repositorio. Los *issues*, PR, secretos y Actions se mantienen.
4. Comprobar en **Settings → Secrets and variables → Actions** que sigue el secreto `CF_PAGES_DEPLOY_HOOK`.

## Paso 4 · Instalar las apps en la organización (lo hace el usuario)

- **Cloudflare Workers and Pages**: https://github.com/apps/cloudflare-workers-and-pages
  → *Configure* → la organización → acceso al repositorio `DELTACOR-PROPERTIES-S.L`.
- **Claude**: https://github.com/apps/claude/installations/select_target → la organización → el repositorio,
  para que los chats de Claude Code puedan seguir trabajando en él.
  En un chat ya abierto, Claude añade el repositorio nuevo con `add_repo` usando el propietario `Deltacor-Properties-S-L`.

## Paso 5 · Comprobar Cloudflare Pages

1. Cloudflare → **Workers & Pages → deltacor-properties-sl → Settings → Builds**. Mirar a qué repositorio está conectado.
2. Lanzar una publicación: un cambio mínimo fusionado en `main` (Claude puede preparar un PR pequeño) o
   **Deployments → Retry deployment**.
3. **Si publica bien desde el repositorio de la organización** → pasar al paso 6.
4. **Si no**, Cloudflare Pages no deja cambiar el repositorio de un proyecto existente. En ese caso hay que crear
   un proyecto nuevo (plan B):
   1. **Create → Pages → Connect to Git** → `Deltacor-Properties-S-L/DELTACOR-PROPERTIES-S.L`.
      - Rama `main`, preset `None`.
      - Build command `npm run build:cloudflare`, output `dist`.
      - Nombre del proyecto: por ejemplo `deltacor-web`. Será su dirección `*.pages.dev`.
   2. **Settings → Variables**: `SITE_URL` = `https://deltacor.es`.
   3. **Settings → Functions → R2 bucket bindings → Production**: `PHOTOS` → `deltacor-fotos`. Después, **Retry deployment**.
   4. Comprobar que `https://<proyecto-nuevo>.pages.dev/api/upload` devuelve `"ok":true`.
   5. **Mover los dominios** (pedir confirmación antes):
      - proyecto antiguo → **Custom domains** → quitar `deltacor.es` y `www.deltacor.es`;
      - proyecto nuevo → **Custom domains** → añadir los dos.
      - Cloudflare actualiza solo los CNAME. No borrar registros DNS a mano.
   6. **Bulk Redirects**: cambiar el origen a `<proyecto-nuevo>.pages.dev`.
      El script del `<head>` y `_headers` ya sirven para cualquier `*.pages.dev`, así que no hay que tocar código.
   7. **Deploy hook nuevo**: proyecto nuevo → **Settings → Builds → Deploy hooks** → crear (`main`).
      El usuario copia la URL y la pega en GitHub → **Settings → Secrets → Actions** → `CF_PAGES_DEPLOY_HOOK`
      (reemplazar). **No pegarla en el chat.**
   8. Opcional: **Preview deployments → Enable access policy**.
   9. Borrar el proyecto antiguo **solo después de unos días** funcionando bien, y con confirmación.
      R2 no se ve afectado.

## Paso 6 · Hacer el repositorio privado (lo hace el usuario)

1. **Settings → General → Danger Zone → Change visibility → Private**.
2. Volver a publicar (cambio mínimo o *Retry deployment*) y comprobar que Cloudflare sigue construyendo.
   La app de Cloudflare tiene acceso a repositorios privados de la organización.
3. GitHub Actions en privado: el plan Free incluye 2.000 min/mes. Este flujo gasta unos pocos minutos al día.

## Paso 7 · Comprobaciones finales

- [ ] `https://deltacor.es` y `https://www.deltacor.es` cargan (portada, listado, ficha, «Ver en 3D»).
- [ ] Panel admin: iniciar sesión y subir una foto (`/api/upload` → `"ok":true`).
- [ ] Las fotos y los PDF antiguos se ven (R2).
- [ ] Formulario de contacto y solicitud (Apps Script + Brevo).
- [ ] `https://<proyecto>.pages.dev` redirige a `deltacor.es`.
- [ ] GitHub → **Actions**: el último flujo en verde.
- [ ] **Al día siguiente**: el job `refresh-cloudflare` del flujo nocturno (04:37 UTC) se ejecutó, y en Cloudflare
      aparece una publicación lanzada por el *deploy hook*.
- [ ] Google Search Console sigue verificado (el TXT del DNS sigue ahí).

## Paso 8 · Cuando el usuario deje de dar soporte (más adelante)

1. Añadir como **Owner** de la organización a la cuenta de la empresa. Hay que hacerlo **antes** de salir, porque
   una organización necesita al menos un Owner.
2. Quitar a `pablodepinto22-code` de la organización.
3. Cloudflare → **My Profile → API Tokens**: revocar el token que se creó para Claude.
4. Las apps de Cloudflare y Claude pueden quedarse instaladas o desinstalarse desde la organización.
