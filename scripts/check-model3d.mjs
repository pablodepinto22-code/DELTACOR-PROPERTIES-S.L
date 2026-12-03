#!/usr/bin/env node
/* Comprueba un modelo 3D (.json) antes de subirlo (Editar vivienda → «Modelo 3D», o Inventario → «Recorridos 3D»).
   Uso: node scripts/check-model3d.mjs ruta/al/modelo.json
   Usa la misma validación que el panel y el servidor (src/model3d.js) y añade avisos de
   calidad: huecos que no caen sobre un muro, muebles fuera de las estancias y m² descuadrados. */
import fs from 'node:fs';
import { parseModel3dText, buildWallPieces, summarizeModel3d, modelBounds, pointInPolygon, polygonArea } from '../src/model3d.js';

const file = process.argv[2];
if (!file) {
  console.error('Uso: node scripts/check-model3d.mjs modelo.json');
  process.exit(2);
}
const text = fs.readFileSync(file, 'utf8');
const r = parseModel3dText(text);
if (!r.ok) {
  console.error(`✘ ${file}: NO válido`);
  r.errors.forEach(e => console.error(`  - ${e}`));
  process.exit(1);
}
const m = r.model;
const warnings = [];
const { unplaced } = buildWallPieces(m);
if (unplaced) warnings.push(`${unplaced} hueco(s) no caen sobre ningún muro (sus dos extremos deben estar en la línea del muro)`);
m.muebles.forEach((f, i) => {
  if (!m.estancias.some(room => pointInPolygon([f.x, f.y], room.poligono))) warnings.push(`muebles[${i}] (${f.tipo}) en (${f.x}, ${f.y}) está fuera de todas las estancias`);
});
m.estancias.forEach((room, i) => {
  const calc = polygonArea(room.poligono);
  if (Math.abs(calc - room.m2) / room.m2 > 0.15) warnings.push(`estancias[${i}] «${room.nombre}»: m2 = ${room.m2} pero el polígono mide ${calc.toFixed(2)} m² (diferencia > 15 %)`);
});
const b = modelBounds(m);
console.log(`✔ ${file}: válido · «${m.nombre}»`);
console.log(`  ${summarizeModel3d(m)} · ${m.muros.length} muros · huella ${(b.maxX - b.minX).toFixed(2)} × ${(b.maxY - b.minY).toFixed(2)} m · ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);
m.estancias.forEach(room => console.log(`  · ${room.nombre} (${room.tipo}): ${room.m2} m²`));
if (warnings.length) {
  console.log(`⚠ ${warnings.length} aviso(s):`);
  warnings.forEach(w => console.log(`  - ${w}`));
  process.exit(3);
}
