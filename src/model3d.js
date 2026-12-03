/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Modelos 3D de viviendas (src/model3d.js)
   Formato JSON de un recorrido 3D por tipología y su validación. Lo usan el
   visor (assets/js/viewer3d.js), el panel admin (al subir un modelo) y la
   función de Cloudflare que lo guarda en R2 (src/cloudflare/photo-upload.js).

   Formato (medidas en metros, plano visto desde arriba: x → derecha, y → abajo):
   {
     "version": 1,
     "nombre": "Tipología VT01 · 3 dormitorios",
     "nota": "Modelo orientativo",                  // opcional
     "alturaTecho": 2.6,                            // opcional (2,2 – 4)
     "muros":    [{ "a": [0, 0], "b": [9.5, 0], "grosor": 0.3, "tipo": "exterior" }],
     "huecos":   [{ "tipo": "ventana", "a": [2, 0], "b": [3.4, 0], "alto": 1.2, "antepecho": 0.9 }],
     "estancias":[{ "nombre": "Salón", "tipo": "salon", "poligono": [[0,0],[5,0],[5,4],[0,4]], "m2": 20 }],
     "muebles":  [{ "tipo": "sofa", "x": 2, "y": 3, "ancho": 2.2, "fondo": 0.9, "rot": 0 }]
   }
   Muebles: (x, y) es el centro; «ancho» va en horizontal y «fondo» en vertical del plano con
   rot = 0, y entonces el respaldo / cabecero queda arriba (hacia y menor). «rot» gira en grados
   en sentido horario (90 → respaldo a la derecha, 180 → abajo, 270 → a la izquierda).
   Los huecos (puertas, ventanas, balconeras) se dibujan sobre el muro en el que
   caen sus dos extremos; el visor recorta el muro alrededor de cada hueco.
   ========================================================================== */

export const MODEL3D_FORMAT_VERSION = 1;
export const MODEL3D_MAX_BYTES = 1024 * 1024; // 1 MB: un piso completo con muebles ocupa ~20-60 KB
export const MODEL3D_KEY_RE = /^modelos3d\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/;
export const MODEL3D_DEMO_KEY_RE = /^assets\/modelos\/[a-z0-9-]{1,60}\.json$/;

export const WALL_TYPES = ['exterior', 'interior', 'baranda'];
export const OPENING_TYPES = ['puerta', 'ventana', 'balconera', 'paso'];
export const ROOM_TYPES = ['salon', 'cocina', 'dormitorio', 'bano', 'aseo', 'pasillo', 'vestibulo', 'terraza', 'tendedero', 'trastero', 'garaje', 'oficina', 'nave', 'otro'];
export const FURNITURE_TYPES = [
  'cama', 'cama_doble', 'sofa', 'sillon', 'mesa', 'mesa_baja', 'silla', 'escritorio', 'armario', 'comoda', 'mesilla',
  'cocina', 'isla', 'nevera', 'inodoro', 'lavabo', 'ducha', 'banera', 'tv', 'estanteria', 'planta', 'caja'
];

const LIMITS = { muros: 600, huecos: 300, estancias: 80, muebles: 400, puntos: 80, coord: 500 };

const DEFAULT_OPENING = {
  puerta: { alto: 2.1, antepecho: 0 },
  paso: { alto: 2.1, antepecho: 0 },
  balconera: { alto: 2.2, antepecho: 0 },
  ventana: { alto: 1.2, antepecho: 0.9 }
};

const DEFAULT_FURNITURE_SIZE = {
  cama: [0.95, 2.0, 0.55], cama_doble: [1.6, 2.05, 0.55], sofa: [2.2, 0.95, 0.85], sillon: [0.9, 0.9, 0.85],
  mesa: [1.6, 0.9, 0.75], mesa_baja: [1.1, 0.6, 0.42], silla: [0.45, 0.5, 0.9], escritorio: [1.2, 0.6, 0.75],
  armario: [1.8, 0.62, 2.4], comoda: [1.2, 0.5, 0.85], mesilla: [0.45, 0.4, 0.5], cocina: [2.4, 0.62, 0.9],
  isla: [1.8, 0.9, 0.9], nevera: [0.6, 0.65, 1.9], inodoro: [0.38, 0.65, 0.42], lavabo: [0.8, 0.48, 0.85],
  ducha: [0.9, 1.2, 0.05], banera: [0.75, 1.7, 0.55], tv: [1.4, 0.45, 0.5], estanteria: [1.0, 0.35, 1.9],
  planta: [0.45, 0.45, 1.1], caja: [1, 1, 1]
};

const isNum = n => typeof n === 'number' && Number.isFinite(n);
const clampStr = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function readPoint(p, where, errors) {
  if (!Array.isArray(p) || p.length !== 2 || !isNum(p[0]) || !isNum(p[1])) {
    errors.push(`${where}: el punto debe ser [x, y] con números`);
    return null;
  }
  if (Math.abs(p[0]) > LIMITS.coord || Math.abs(p[1]) > LIMITS.coord) {
    errors.push(`${where}: coordenadas fuera de rango (máximo ${LIMITS.coord} m)`);
    return null;
  }
  return [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
}

function readNum(v, def, min, max, where, label, errors) {
  if (v === undefined || v === null || v === '') return def;
  if (!isNum(v) || v < min || v > max) {
    errors.push(`${where}: ${label} debe estar entre ${min} y ${max}`);
    return def;
  }
  return v;
}

/** Área de un polígono (fórmula del área de Gauss), siempre positiva, en m². */
export function polygonArea(points) {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** Centro de masas del polígono (para colocar la etiqueta de la estancia). */
export function polygonCentroid(points) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = points.length || 1;
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** ¿Está el punto dentro del polígono? (rayo horizontal) */
export function pointInPolygon([x, y], points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Valida y normaliza un modelo 3D (objeto ya parseado). Nunca lanza excepciones.
 * @returns {{ ok: boolean, errors: string[], model: object|null }}
 */
export function validateModel3d(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['El archivo no contiene un modelo 3D (se esperaba un objeto JSON)'], model: null };
  }
  const version = raw.version === undefined ? 1 : raw.version;
  if (version !== MODEL3D_FORMAT_VERSION) errors.push(`Versión de formato no compatible (${clampStr(version, 10)}); se esperaba ${MODEL3D_FORMAT_VERSION}`);
  const nombre = clampStr(raw.nombre, 120);
  if (nombre.length < 2) errors.push('Falta «nombre» (por ejemplo «Tipología VT01 · 3 dormitorios»)');
  const alturaTecho = readNum(raw.alturaTecho, 2.6, 2.2, 4, 'alturaTecho', 'la altura de techo', errors);

  const list = (key, max) => {
    const v = raw[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) { errors.push(`«${key}» debe ser una lista`); return []; }
    if (v.length > max) errors.push(`«${key}»: máximo ${max} elementos`);
    return v.slice(0, max);
  };

  const muros = [];
  list('muros', LIMITS.muros).forEach((w, i) => {
    const where = `muros[${i}]`;
    if (!w || typeof w !== 'object') { errors.push(`${where}: no es un muro válido`); return; }
    const a = readPoint(w.a, `${where}.a`, errors);
    const b = readPoint(w.b, `${where}.b`, errors);
    if (!a || !b) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.02) { errors.push(`${where}: el muro mide menos de 2 cm`); return; }
    const tipo = WALL_TYPES.includes(w.tipo) ? w.tipo : 'interior';
    const grosor = readNum(w.grosor, tipo === 'exterior' ? 0.3 : tipo === 'baranda' ? 0.06 : 0.1, 0.02, 1.2, where, 'el grosor', errors);
    const alto = readNum(w.alto, tipo === 'baranda' ? 1.05 : alturaTecho, 0.3, 6, where, 'la altura', errors);
    muros.push({ a, b, grosor, alto, tipo });
  });
  if (!muros.length) errors.push('El modelo necesita al menos un muro');

  const huecos = [];
  list('huecos', LIMITS.huecos).forEach((h, i) => {
    const where = `huecos[${i}]`;
    if (!h || typeof h !== 'object') { errors.push(`${where}: no es un hueco válido`); return; }
    const tipo = OPENING_TYPES.includes(h.tipo) ? h.tipo : null;
    if (!tipo) { errors.push(`${where}: tipo debe ser ${OPENING_TYPES.join(', ')}`); return; }
    const a = readPoint(h.a, `${where}.a`, errors);
    const b = readPoint(h.b, `${where}.b`, errors);
    if (!a || !b) return;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) { errors.push(`${where}: el hueco mide menos de 20 cm`); return; }
    const d = DEFAULT_OPENING[tipo];
    const antepecho = readNum(h.antepecho, d.antepecho, 0, 2.5, where, 'el antepecho', errors);
    const alto = readNum(h.alto, d.alto, 0.3, 3.5, where, 'la altura', errors);
    huecos.push({ tipo, a, b, alto, antepecho });
  });

  const estancias = [];
  list('estancias', LIMITS.estancias).forEach((r, i) => {
    const where = `estancias[${i}]`;
    if (!r || typeof r !== 'object') { errors.push(`${where}: no es una estancia válida`); return; }
    const pts = Array.isArray(r.poligono) ? r.poligono : null;
    if (!pts || pts.length < 3 || pts.length > LIMITS.puntos) { errors.push(`${where}: «poligono» necesita entre 3 y ${LIMITS.puntos} puntos`); return; }
    const poligono = [];
    for (let k = 0; k < pts.length; k++) {
      const p = readPoint(pts[k], `${where}.poligono[${k}]`, errors);
      if (!p) return;
      poligono.push(p);
    }
    const areaCalc = polygonArea(poligono);
    if (areaCalc < 0.3) { errors.push(`${where}: la superficie del polígono es demasiado pequeña`); return; }
    const m2 = readNum(r.m2, Math.round(areaCalc * 100) / 100, 0.3, 5000, where, 'm2', errors);
    estancias.push({
      nombre: clampStr(r.nombre, 60) || 'Estancia',
      tipo: ROOM_TYPES.includes(r.tipo) ? r.tipo : 'otro',
      poligono,
      m2: Math.round(m2 * 100) / 100,
      centro: polygonCentroid(poligono)
    });
  });

  const muebles = [];
  list('muebles', LIMITS.muebles).forEach((f, i) => {
    const where = `muebles[${i}]`;
    if (!f || typeof f !== 'object') { errors.push(`${where}: no es un mueble válido`); return; }
    const tipo = FURNITURE_TYPES.includes(f.tipo) ? f.tipo : 'caja';
    const [dw, dd, dh] = DEFAULT_FURNITURE_SIZE[tipo];
    if (!isNum(f.x) || !isNum(f.y) || Math.abs(f.x) > LIMITS.coord || Math.abs(f.y) > LIMITS.coord) {
      errors.push(`${where}: «x» e «y» deben ser números (posición del centro en metros)`);
      return;
    }
    muebles.push({
      tipo,
      x: f.x,
      y: f.y,
      ancho: readNum(f.ancho, dw, 0.1, 12, where, 'el ancho', errors),
      fondo: readNum(f.fondo, dd, 0.1, 12, where, 'el fondo', errors),
      alto: readNum(f.alto, dh, 0.02, 4, where, 'el alto', errors),
      rot: readNum(f.rot, 0, -360, 360, where, 'la rotación', errors)
    });
  });

  const model = {
    version: MODEL3D_FORMAT_VERSION,
    nombre: nombre || 'Recorrido 3D',
    nota: clampStr(raw.nota, 240),
    alturaTecho,
    muros,
    huecos,
    estancias,
    muebles
  };
  return { ok: errors.length === 0, errors, model: errors.length ? null : model };
}

/** Parsea el texto de un archivo .json y lo valida. */
export function parseModel3dText(text) {
  const t = String(text ?? '');
  if (t.length > MODEL3D_MAX_BYTES) return { ok: false, errors: ['El modelo ocupa más de 1 MB'], model: null };
  let raw;
  try {
    raw = JSON.parse(t.replace(/^﻿/, ''));
  } catch (err) {
    return { ok: false, errors: [`El archivo no es un JSON válido (${String(err?.message || err).slice(0, 120)})`], model: null };
  }
  return validateModel3d(raw);
}

/** Resumen legible para el panel: «6 estancias · 72,4 m² útiles · 31 muebles». */
export function summarizeModel3d(model) {
  if (!model) return '';
  const interior = model.estancias.filter(r => !['terraza', 'tendedero'].includes(r.tipo));
  const util = interior.reduce((s, r) => s + r.m2, 0);
  const parts = [`${model.estancias.length} estancia${model.estancias.length === 1 ? '' : 's'}`];
  if (util > 0) parts.push(`${util.toLocaleString('es-ES', { maximumFractionDigits: 1 })} m² útiles`);
  parts.push(`${model.huecos.length} hueco${model.huecos.length === 1 ? '' : 's'}`);
  if (model.muebles.length) parts.push(`${model.muebles.length} mueble${model.muebles.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** Límites del modelo en planta (para encuadrar la cámara). */
export function modelBounds(model) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = ([x, y]) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  model.muros.forEach(w => { add(w.a); add(w.b); });
  model.estancias.forEach(r => r.poligono.forEach(add));
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1, cx: 0.5, cy: 0.5, size: 1 };
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, size: Math.max(maxX - minX, maxY - minY, 1) };
}

/**
 * Trocea cada muro alrededor de sus huecos. Devuelve bloques listos para dibujar como cajas:
 * { x, y (centro en planta), len, ang (radianes), grosor, y0, y1 (alturas), tipo, muro }
 * y la lista de huecos situados: { tipo, x, y, len, ang, grosor, y0, y1, muro }.
 */
export function buildWallPieces(model) {
  const pieces = [];
  const openings = [];
  const used = new Set();
  model.muros.forEach((w, wi) => {
    const dx = w.b[0] - w.a[0];
    const dy = w.b[1] - w.a[1];
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const ang = Math.atan2(dy, dx);
    const tol = Math.max(w.grosor / 2, 0.05) + 0.06;
    const along = p => (p[0] - w.a[0]) * ux + (p[1] - w.a[1]) * uy;
    const dist = p => Math.abs((p[0] - w.a[0]) * uy - (p[1] - w.a[1]) * ux);
    const cuts = [];
    model.huecos.forEach((h, hi) => {
      if (used.has(hi)) return;
      if (dist(h.a) > tol || dist(h.b) > tol) return;
      let t0 = along(h.a), t1 = along(h.b);
      if (t0 > t1) [t0, t1] = [t1, t0];
      if (t1 < -0.01 || t0 > len + 0.01) return;
      t0 = Math.max(0, t0); t1 = Math.min(len, t1);
      if (t1 - t0 < 0.1) return;
      used.add(hi);
      const top = Math.min(w.alto, h.antepecho + h.alto);
      cuts.push({ t0, t1, y0: Math.min(h.antepecho, top), y1: top, h });
    });
    cuts.sort((p, q) => p.t0 - q.t0);
    const at = t => [w.a[0] + ux * t, w.a[1] + uy * t];
    const push = (t0, t1, y0, y1, kind = w.tipo) => {
      if (t1 - t0 < 0.005 || y1 - y0 < 0.005) return;
      const [x, y] = at((t0 + t1) / 2);
      pieces.push({ x, y, len: t1 - t0, ang, grosor: w.grosor, y0, y1, tipo: kind, muro: wi });
    };
    // Los extremos se alargan medio grosor para que las esquinas queden cerradas
    const ext = w.tipo === 'baranda' ? 0 : w.grosor / 2;
    let t = -ext;
    cuts.forEach(c => {
      const start = Math.max(c.t0, t);
      push(t, start, 0, w.alto);
      push(start, c.t1, 0, c.y0);          // antepecho bajo la ventana
      push(start, c.t1, c.y1, w.alto);     // dintel sobre el hueco
      const [x, y] = at((start + c.t1) / 2);
      if (c.t1 - start > 0.05) openings.push({ tipo: c.h.tipo, x, y, len: c.t1 - start, ang, grosor: w.grosor, y0: c.y0, y1: c.y1, muro: wi });
      t = Math.max(t, c.t1);
    });
    push(t, len + ext, 0, w.alto);
  });
  const unplaced = model.huecos.length - used.size;
  return { pieces, openings, unplaced };
}

/** Referencia guardada en la vivienda (Firestore): solo metadatos, nunca el modelo. */
export function normalizeModel3dRef(ref) {
  if (!ref || typeof ref !== 'object') return null;
  const key = String(ref.key || '').replace(/^\.?\//, '');
  const source = MODEL3D_KEY_RE.test(key) ? 'r2' : MODEL3D_DEMO_KEY_RE.test(key) ? 'demo' : '';
  if (!source) return null;
  return {
    key,
    name: clampStr(ref.name, 120) || 'Recorrido 3D',
    summary: clampStr(ref.summary, 160),
    size: Number.isFinite(Number(ref.size)) && Number(ref.size) > 0 ? Math.round(Number(ref.size)) : 0,
    uploadedAt: String(ref.uploadedAt || '').slice(0, 40),
    source
  };
}

/** Ruta del propio sitio desde la que se descarga el modelo (R2 servido en /modelos3d/ o demo en /assets/modelos/). */
export function model3dHref(ref) {
  const m = normalizeModel3dRef(ref);
  return m ? `./${m.key}` : '';
}
