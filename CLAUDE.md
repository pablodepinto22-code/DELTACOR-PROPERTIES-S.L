# DELTACOR PROPERTIES S.L. · Notas para Claude

Web de alquiler de pisos, casas y naves (deltacor.es). SPA sin framework: `index.html`, `assets/js/app.js`
(arranque) con la web pública dividida en `assets/js/app/*.js` (lista y orden al principio de `app.js`),
`assets/js/admin.js` (panel, se carga bajo demanda) y lógica pura en `src/`. Firebase Auth + Firestore,
Cloudflare Pages + Functions + R2 (`functions/`, `src/cloudflare/photo-upload.js`).
Tests: `npm test`. Build: `npm run build:cloudflare`. Resumen y lista de documentos: [`README.md`](./README.md).
Correo `info@deltacor.es` (OVH Zimbra, DNS en Cloudflare, Brevo): [`CORREO.md`](./CORREO.md).

El propietario escribe en español: responde en español, con mensajes cortos y pasos concretos.

**Nunca** pidas que se peguen claves, tokens, contraseñas ni *deploy hooks* en el chat. En Cloudflare DNS **no borres**
el TXT de Google Search Console ni los registros de correo (MX, SPF, DKIM, DMARC, SRV, `brevo-code`, `ovh-zimbra-…`).
Pide confirmación antes de borrar nada.

## Mantenimiento y copias de seguridad

- Si el usuario pide el **mantenimiento** o que corrijas un fallo, sigue **[`MANTENIMIENTO.md`](./MANTENIMIENTO.md)**
  («Instrucciones para Claude»): `npm test`, `node scripts/revision-web.mjs --navegador`, `node scripts/revision-panel.mjs`, corregir con pruebas, añadir
  una fila al registro y abrir un PR.
- Si pide la **copia de seguridad**, sigue **[`COPIAS-DE-SEGURIDAD.md`](./COPIAS-DE-SEGURIDAD.md)**: ejecuta
  `node scripts/copia-seguridad.mjs` y envía el `.zip`. Las copias nunca van al repositorio. La copia completa (con
  datos personales) la descarga el propietario desde el panel; no la pidas.
- El entorno **Default** tiene un token de Cloudflare de **solo lectura** (despliegues de Pages y listado de R2):
  `scripts/cloudflare-api.mjs`. No pidas otro ni intentes cambiar nada en Cloudflare.

## Traslado del repositorio a la organización (y privado)

Si el usuario pide hacer el traslado de GitHub, sigue **[`TRASLADO-GITHUB.md`](./TRASLADO-GITHUB.md)** paso a paso.
Explica qué pulsar, espera su confirmación y haz con un PR los cambios de código (paso 2).

## Generador 3D de tipologías (plano → modelo JSON)

Cuando el usuario envíe el **plano de una tipología** (imagen o PDF) para hacer su recorrido 3D, el trabajo es
**escribir el modelo JSON**. No hay que tocar el código de la web: el visor, la subida y la asignación ya existen.

- Formato y validación: `src/model3d.js` (comentario de cabecera y `validateModel3d`).
- Ejemplo completo y correcto: `assets/modelos/demo-piso-2-dormitorios.json`.
- Visor: `assets/js/viewer3d.js`.

### Reglas para pasar el plano a JSON

1. **Unidades y ejes.** Metros, con origen en la esquina superior izquierda de la fachada exterior.
   `x` va hacia la derecha y `y` hacia abajo, como se ve el plano. Saca las medidas de las cotas del plano.
   Si no hay cotas, usa los m² de cada estancia para escalar y avisa de que las medidas son aproximadas.
2. **Muros** (`muros`). Un tramo recto por segmento de pared: `a` y `b` van por el eje del muro.
   - `tipo: "exterior"`, grosor 0.3 (fachada).
   - `"interior"`, grosor 0.1 (tabique).
   - `"baranda"` para terrazas, alto 1.05 por defecto.
   - Los muros deben tocarse en las esquinas.
3. **Huecos** (`huecos`). Los dos extremos `a` y `b` deben estar **sobre la línea de un muro**.
   - `puerta`: 0.8 m en interiores, 0.9 m en la entrada.
   - `ventana`: alto 1.2 y antepecho 0.9 por defecto. En baños y cocinas, alto 0.6 y antepecho 1.5.
   - `balconera`: hasta el suelo.
   - `paso`: hueco sin puerta, por ejemplo entre salón y cocina abierta.
4. **Estancias** (`estancias`).
   - `poligono` es el contorno del suelo, en orden y sin repetir el primer punto.
   - `m2` es el que pone el plano.
   - `tipo` es uno de: salon, cocina, dormitorio, bano, aseo, pasillo, vestibulo, terraza, tendedero, trastero, garaje, oficina, nave, otro.
   - Los nombres se escriben como en el plano: «Dormitorio 1», «Baño», «Salón-comedor»…
5. **Muebles** (`muebles`). Son decorativos y orientativos.
   - `x` e `y` son el centro del mueble, que debe quedar dentro de su estancia.
   - Con `rot: 0` el respaldo o cabecero queda arriba (hacia y menor). `rot` gira en sentido horario: 90 lo deja a la derecha, 180 abajo y 270 a la izquierda.
   - No tapes puertas ni pasos. Usa solo los tipos de `FURNITURE_TYPES`.
6. **Datos generales.**
   - `"version": 1`.
   - `nombre` es el de la tipología (por ejemplo «Tipología VT01 · 3 dormitorios»).
   - `nota: "Modelo orientativo: distribución y medidas aproximadas. Mobiliario decorativo."`.
   - `alturaTecho` es 2.6 salvo que el plano diga otra cosa.
7. **No inventes** estancias, ventanas ni terrazas que no estén en el plano. Si algo no se lee bien, pregúntalo.

### Comprobar antes de entregar

```bash
node scripts/check-model3d.mjs modelo.json                        # validación + avisos (huecos, muebles, m²)
node scripts/preview-model3d.cjs modelo.json carpeta-capturas     # capturas reales: maqueta + paseo por estancia
```

Corrige hasta que `check-model3d` dé ✔ sin avisos. Revisa las capturas y compáralas con el plano: posición de
puertas y ventanas, y orientación de camas y sofás.

### Entrega

Guarda el `.json` en el scratchpad y envíalo al usuario con las capturas de la maqueta y de 2 o 3 estancias.
**No lo subas al repositorio.** El usuario lo sube en la web de una de estas dos formas:

- **Desde la vivienda** (lo más directo): Editar vivienda → apartado **«Modelo 3D»** → «Subir .json» →
  «Previsualizar» → si procede, marcar «Poner este modelo también en las otras viviendas de…» (misma promoción
  y mismo nombre de tipología) → «Guardar cambios».
- **Varias viviendas a la vez**: Admin → Inventario → **«Recorridos 3D»** → «Subir modelo (.json)» →
  Previsualizar → marcar las viviendas → «Guardar asignación».

El archivo debe ocupar menos de 1 MB (lo normal es 5-60 KB).
