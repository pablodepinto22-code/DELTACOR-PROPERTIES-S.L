# SEO · Posicionamiento en Google

## Qué hace la web automáticamente

La web principal funciona con rutas `#…` (`#viviendas`, `#ficha/REF`), que Google trata como **una sola página**.
Por eso, en cada publicación se generan además **páginas HTML reales** a partir de los datos públicos de Firestore:

| Página | Dirección | Contenido |
| --- | --- | --- |
| Listado de promociones | `/promociones/` | Todas las promociones visibles |
| Una por promoción | `/promociones/<id>/` | Foto, ubicación, estado, entrega y viviendas publicadas |
| Una por vivienda | `/viviendas/<ref>/` | Precio, habitaciones, baños, m², planta, fotos y botón a la ficha |

Cada página lleva título y descripción propios, `canonical`, datos estructurados **schema.org**
(`RealEstateAgent`, `ApartmentComplex`, `RealEstateListing` con precio mensual, `BreadcrumbList`) y entra en
`sitemap.xml`. No llevan JavaScript: cargan al instante y cumplen la CSP estricta.

- Se publican las promociones **visibles** y las viviendas **activas, con datos completos y no alquiladas**.
  Al activar una vivienda en el panel, su página aparece en la siguiente publicación.
- **Publicación diaria automática** en Cloudflare Pages (GitHub Actions, 04:37 UTC, mediante el *deploy hook*
  guardado en el secreto `CF_PAGES_DEPLOY_HOOK`), además de cada cambio de código. También se puede lanzar a
  mano: GitHub → Actions → «Tests y redirección github.io → deltacor.es» → *Run workflow*.
- Si Firestore no respondiera durante la publicación, la web se publica igualmente sin esas páginas.
- **Portada pre-generada** (`scripts/prerender-home.mjs`): con los mismos datos, `index.html` lleva ya el contenido real
  de la portada (titular, foto de la promoción destacada, promociones con enlace a su página, quiénes somos y contacto).
  Quien lee la web sin ejecutar JavaScript (resúmenes de IA, ChatGPT, Bing, vistas previas) ve eso en vez de «Cargando…».
  Al arrancar, la web reutiliza ese contenido (sin parpadeos) y lo actualiza al llegar los datos de Firestore.
- Las fotos guardadas dentro de Firestore se convierten en archivos de imagen reales (Google Imágenes las indexa).

Código: `scripts/seo-pages.mjs` · pruebas: `tests/seo-pages.test.mjs` · local: `SEO_PAGES=1 node scripts/build-static.mjs`.

## Con el dominio propio (Cloudflare Pages)

- El comando de build `npm run build:cloudflare` ya genera estas páginas.
- Para la publicación diaria en Cloudflare: **Workers & Pages → tu proyecto → Settings → Builds → Deploy hooks**
  → crea uno (rama `main`), copia la URL y guárdala en GitHub → *Settings → Secrets and variables → Actions →
  New repository secret* con el nombre `CF_PAGES_DEPLOY_HOOK`. El workflow la llama cada día.

## Lo que hay que hacer fuera de la web (gratis)

1. **Google Search Console** (search.google.com/search-console): añade el dominio, verifícalo y envía
   `https://www.tudominio.es/sitemap.xml`. Ahí verás por qué búsquedas apareces y si hay errores.
2. **Perfil de Empresa de Google** (google.com/business): gratuito. Dirección o zona de servicio, teléfono,
   horario, fotos y enlace a la web. Pide **reseñas** a inquilinos satisfechos.
3. **Enlaces externos**: anuncios en Idealista/Fotocasa con enlace a la web, enlace en la bio de Instagram,
   menciones en prensa local o en la web de la constructora.
4. **Blog («Consejos»)**: 1–2 artículos al mes sobre lo que busca la gente (requisitos para alquilar,
   solvencia, vivir en Móstoles, obra nueva vs segunda mano).
