// Código de la web pública para las pruebas: assets/js/app.js y sus módulos de assets/js/app/,
// unidos en el orden en que se ejecutan (cada módulo importa primero el anterior).
import fs from 'node:fs';
import path from 'node:path';

const CHAIN_COMMENT = '// El módulo anterior, antes que los demás de assets/js/app/';

/** Archivos de assets/js/app/ en orden de ejecución, seguidos de app.js (rutas relativas a root). */
export function appSourceFiles(root) {
  const dir = path.join(root, 'assets/js/app');
  const previous = new Map(); // módulo → módulo anterior
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = text.split(CHAIN_COMMENT)[1]?.match(/^[^\n]*\n(?:import|[^\n]*from) [^;]*?'\.\/([a-z0-9-]+\.js)(?:\?v=[0-9a-f]+)?'/s);
    previous.set(f, m ? m[1] : null);
  }
  const next = new Map([...previous].filter(([, p]) => p).map(([f, p]) => [p, f]));
  const first = [...previous].filter(([, p]) => !p).map(([f]) => f);
  if (first.length !== 1) throw new Error(`Debe haber un solo primer módulo en assets/js/app/: ${first.join(', ')}`);
  const order = [];
  for (let f = first[0]; f; f = next.get(f)) order.push(f);
  if (order.length !== previous.size) throw new Error('La cadena de módulos de assets/js/app/ no los recorre todos');
  return [...order.map(f => `assets/js/app/${f}`), 'assets/js/app.js'];
}

/** Texto de app.js y todos sus módulos (sirve igual para el repositorio o para un dist/). */
export function readAppSource(root) {
  return appSourceFiles(root).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
}
