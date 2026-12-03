# Visitas a viviendas · Manual de uso y puesta en marcha

Paso intermedio del proceso de aprobación: el candidato preaprobado elige día y hora para visitar la vivienda
entre los huecos que el administrador abre en cada promoción.

## Estados de una vivienda dentro de una candidatura

| Estado visible | Valor interno (Firestore / Sheets) | Qué significa |
| --- | --- | --- |
| En revisión | `En revisión` | Solicitud recibida, pendiente de estudio |
| Preaprobado | `Aprobado` | Pasa el filtro de solvencia (renta ≤ 40 % de los ingresos) |
| **Programar visita** | `Programar visita` | Se crea una invitación y el candidato recibe un correo con los días libres |
| **Visita programada** | `Visita programada` | El candidato (o el admin) ha reservado un hueco |
| Alquilada | `Vendido` | Vivienda adjudicada (pasa a Archivo) |
| Rechazada | `Rechazada` | Descartada |

Los valores internos «Aprobado» y «Vendido» se mantienen para no romper los datos ni las hojas de Google
Sheets que ya existen; la web los muestra como «Preaprobado» y «Alquilada».

## Flujo completo

1. **Admin → Visitas**: elige la promoción, pulsa un día del calendario y crea los huecos
   (desde/hasta, cada cuántos minutos, duración y, opcionalmente, repetir las mismas horas varias semanas).
2. **Admin → Candidaturas**: cambia la vivienda a **Programar visita**. Se crea la invitación y, si los correos
   automáticos están activos, el candidato recibe un correo con los próximos días disponibles y el enlace a
   **Área de clientes → Mis visitas**. Los correos salen por Brevo desde `info@deltacor.es`.
3. **Candidato → Mis visitas** (con sesión iniciada con el **mismo correo verificado** de la solicitud):
   elige día y hora. Recibe la confirmación por correo y el admin un aviso.
   Puede **cambiar o cancelar hasta 24 h antes**; después, solo contactando con Deltacor.
4. Al volver a abrir el panel, la candidatura pasa sola a **Visita programada** (o vuelve a
   «Programar visita» si el candidato cancela).
5. Tras la visita, en **Admin → Visitas** pulsa **Visita realizada** (envía un correo de agradecimiento) o
   **No se presentó**. La visita queda en el historial del candidato.
6. Si la vivienda se adjudica, cámbiala a **Alquilada**; si se rechaza o vuelve a revisión, la invitación se anula
   y el hueco queda libre automáticamente.

El admin también puede **asignar un hueco a mano** (al elegir «Visita programada» en Candidaturas o con el botón
«Asignar hueco» de la lista de pendientes), **anular una reserva** y **reenviar la invitación**.

## Puesta en marcha (una sola vez · ya hecha en producción)

Solo hay que repetirla si se cambian `firestore.rules` o el Apps Script.

1. **Publicar las reglas de Firestore** (imprescindible: sin ellas el candidato no puede reservar).
   Firebase Console → Firestore Database → Reglas → pega el contenido completo de [`firestore.rules`](./firestore.rules) → **Publicar**.
   Añaden las colecciones `visitSlots` (huecos) y `visitInvites` (invitaciones).
2. **Actualizar Google Apps Script a v5.0** (para los correos de visitas):
   Admin → Integraciones → **Copiar Apps Script v5.0** → Extensiones → Apps Script → sustituir y guardar →
   **Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar** →
   en la web, **Comprobar versión** debe indicar v5.0. Al pegar el código, vuelve a poner
   `var NOTIFY_EMAIL = 'info@deltacor.es';` (ver [CORREO.md](./CORREO.md)).
   Mientras siga la v4.9, todo funciona salvo los correos de visitas (la web avisa de ello).

## Seguridad (resumen)

- Los huecos solo contienen fecha y hora; las invitaciones (con nombre, correo y teléfono) solo las lee el
  admin y la persona con ese correo verificado.
- La reserva es una escritura conjunta «hueco ocupado + invitación apuntando al hueco»; las reglas comprueban
  que ambas partes cuadran, así que un hueco no puede reservarse dos veces, ni por alguien sin invitación,
  ni en el pasado, ni de otra promoción, ni con una hora falsificada.
- El correo de confirmación lo envía el Apps Script solo tras verificar el token del usuario y leer la invitación
  con sus propios permisos (acción `visit_notify`, con límite de envíos).

## Pruebas

```bash
npm test            # lógica de visitas (src/visits.js), estados y Apps Script v5.0
npm run test:rules  # reglas de Firestore contra el emulador oficial (requiere Java 11+)
```
