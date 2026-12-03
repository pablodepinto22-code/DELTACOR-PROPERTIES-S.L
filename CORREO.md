# Correo de la empresa · info@deltacor.es

El correo de la empresa es **info@deltacor.es**, en **OVH Zimbra Starter** (1 cuenta). El dominio se compró en OVH,
pero su DNS está en **Cloudflare**: los registros de correo se cambian en Cloudflare, nunca en la zona DNS de OVH.

> **No borres** en Cloudflare ninguno de los registros de esta página, ni el TXT de Google Search Console.
> No pongas contraseñas ni claves en este repositorio.

---

## Registros DNS en Cloudflare (estado actual)

| Tipo | Nombre | Valor | Para qué |
|---|---|---|---|
| MX | `@` | `mx1.mail.ovh.net` (1), `mx2.mail.ovh.net` (5), `mx3.mail.ovh.net` (100) | Recibir correo |
| TXT | `@` | `v=spf1 include:mx.ovh.com include:spf.brevo.com ~all` | SPF: autoriza a OVH y a Brevo |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com` | DMARC |
| CNAME | `ovh-zimbra-y08gf66e` | `ovh.com` | Verificación del dominio en Zimbra |
| CNAME | `ovhmo-selector-1._domainkey` | `ovhmo-selector-1._domainkey.5210799.mu.dkim.mail.ovh.net` | DKIM de OVH |
| CNAME | `ovhmo-selector-2._domainkey` | `ovhmo-selector-2._domainkey.5210800.mu.dkim.mail.ovh.net` | DKIM de OVH |
| CNAME | `brevo1._domainkey`, `brevo2._domainkey` | `b1/b2.deltacor-es.dkim.brevo.com` | DKIM de Brevo |
| TXT | `@` | `brevo-code:…` | Verificación del dominio en Brevo |
| SRV | `_autodiscover._tcp` | `0 0 443 autodiscover.mail.ovh.net` | Configuración automática en Outlook y móviles |

Todos los CNAME van con la **nube gris** («Solo DNS»).

**Avisos del panel de OVH que se pueden ignorar:**
- **SPF «Error de configuración»** en Zimbra: OVH espera `v=spf1 include:mx.ovh.com ~all` exacto. El nuestro ya lo
  incluye y añade Brevo. **Solo puede haber un registro SPF**: no lo sustituyas, porque dejarían de estar autorizados
  los correos de la web.
- **DMARC «No configurado»**: OVH mira su propia zona DNS, que no se usa. El DMARC está en Cloudflare.
- **DKIM del «MX Plan · redirect»**: es el plan gratuito de redirecciones que viene con el dominio. No se usa para el
  correo y su DKIM no se activa; el que cuenta es el de Zimbra.
- Botones **«Añadir a la zona DNS»** o **«Configurar la zona DNS para Zimbra»**: escriben en la zona de OVH, que no se
  usa. No hacen daño, pero tampoco sirven.

---

## Correos automáticos de la web

El Apps Script (v5.0) envía los correos por **Brevo** con remitente `info@deltacor.es`. Si Brevo falla, los envía por
Gmail desde la cuenta propietaria del script.

| Dónde | Valor |
|---|---|
| Propiedades del script → `BREVO_API_KEY` | La clave de Brevo (solo ahí, nunca en el código ni en el chat) |
| Propiedades del script → `BREVO_SENDER_EMAIL` | `info@deltacor.es` |
| Propiedades del script → `BREVO_REPLY_TO` | `info@deltacor.es` |
| Código del script → `var NOTIFY_EMAIL` | `'info@deltacor.es'`: buzón que recibe los avisos de consultas y solicitudes nuevas |
| Panel admin → Web / Textos → «5. Oficina, contacto y mapa» | `info@deltacor.es`: correo visible en la web y respuesta de los correos del panel |

> Al pegar una versión nueva del Apps Script, **vuelve a poner** `var NOTIFY_EMAIL = 'info@deltacor.es';`.
> La plantilla del repositorio la trae vacía y, vacía, los avisos llegan a la cuenta de Gmail propietaria del script.

Comprobación: en el editor del Apps Script, ejecuta `autorizarPermisos`. El registro debe decir
`Brevo: clave OK · remitente info@deltacor.es`.

---

## Usar el correo

- **Navegador:** webmail de Zimbra (OVH → Zimbra → Deltacor → Visión general → Webmail).
- **Outlook de escritorio, Outlook o Gmail del móvil:** cuenta **IMAP** (no Exchange) con estos datos:

| | Servidor | Puerto | Cifrado |
|---|---|---|---|
| Entrada (IMAP) | `ssl0.ovh.net` | 993 | SSL/TLS |
| Salida (SMTP) | `ssl0.ovh.net` | 465 | SSL/TLS |

- Usuario: `info@deltacor.es` completo, en entrada y en salida.
- La versión web de Outlook (outlook.com) no permite añadir cuentas IMAP.
- Con Zimbra Starter solo se sincroniza el correo; el calendario y los contactos no.
- Si en Outlook los avisos van a «Otros», es la Bandeja prioritaria, no spam: «Mover siempre a Prioritarios».
