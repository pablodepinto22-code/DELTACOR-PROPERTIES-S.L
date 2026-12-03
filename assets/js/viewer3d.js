/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Visor de recorridos 3D (assets/js/viewer3d.js)
   Se carga bajo demanda solo cuando alguien pulsa «Ver en 3D» en una ficha.
   Dibuja con three.js (incluido en la web, sin CDN externo) el modelo JSON de
   la tipología (formato en src/model3d.js) en dos modos:
     · Maqueta: vista desde arriba sin techos, se gira y se acerca.
     · Paseo: a la altura de los ojos; se camina pulsando el suelo o con WASD/flechas.
   ========================================================================== */
import * as THREE from '../vendor/three-0.170.0.module.min.js';
import { parseModel3dText, buildWallPieces, modelBounds, pointInPolygon } from '../../src/model3d.js';

const EYE = 1.6;
const BODY_R = 0.22;
const WALK_SPEED = 1.5;
const ORBIT_FOV = 45;
const WALK_FOV = 70;

const FLOOR_STYLE = {
  salon: 'wood', dormitorio: 'wood', pasillo: 'wood', vestibulo: 'wood', oficina: 'wood',
  cocina: 'tile', bano: 'tile', aseo: 'tile', tendedero: 'tile',
  terraza: 'deck', garaje: 'concrete', trastero: 'concrete', nave: 'concrete', otro: 'wood'
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtM2 = n => `${Number(n).toLocaleString('es-ES', { maximumFractionDigits: 1 })} m²`;

/** Texturas dibujadas en un canvas (sin descargar imágenes): tarima, baldosa, exterior y hormigón. */
function makeFloorTexture(kind, maxAniso) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  let metersPerTile = 1;
  if (kind === 'wood') {
    metersPerTile = 1.2;
    const tones = ['#c8a07a', '#c09671', '#cfa883', '#b98f69', '#c59c75'];
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r * 256) / rows;
      let x = -((r * 97) % 256);
      while (x < 256) {
        const w = 150 + ((r * 53 + x) % 90);
        g.fillStyle = tones[(r + Math.abs(Math.round(x))) % tones.length];
        g.fillRect(x, y, w, 256 / rows);
        g.fillStyle = 'rgba(80,50,25,.10)';
        for (let k = 0; k < 4; k++) g.fillRect(x, y + 4 + k * 7, w, 1);
        g.fillStyle = 'rgba(60,40,20,.35)';
        g.fillRect(x, y, 1.5, 256 / rows);
        x += w;
      }
      g.fillStyle = 'rgba(60,40,20,.32)';
      g.fillRect(0, y, 256, 1.5);
    }
  } else if (kind === 'tile') {
    metersPerTile = 1.2;
    g.fillStyle = '#e2ded6';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 ? '#dcd7ce' : '#e6e2db';
      g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124);
    }
    g.fillStyle = '#c9c3b8';
    g.fillRect(0, 0, 256, 2); g.fillRect(0, 128, 256, 2); g.fillRect(0, 0, 2, 256); g.fillRect(128, 0, 2, 256);
  } else if (kind === 'deck') {
    metersPerTile = 1.2;
    for (let r = 0; r < 10; r++) {
      g.fillStyle = r % 2 ? '#9d8c78' : '#a69581';
      g.fillRect(0, r * 25.6, 256, 25.6);
      g.fillStyle = 'rgba(40,30,20,.35)';
      g.fillRect(0, r * 25.6, 256, 2);
    }
  } else {
    metersPerTile = 2;
    g.fillStyle = '#b7b8b3';
    g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 600; k++) {
      g.fillStyle = `rgba(${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},.05)`;
      g.fillRect((k * 73) % 256, (k * 151) % 256, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / metersPerTile, 1 / metersPerTile);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso || 1);
  return tex;
}

/** Construye la escena 3D a partir del modelo validado. Devuelve grupos y datos para la navegación. */
function buildScene(model, renderer) {
  const root = new THREE.Group();
  const furniture = new THREE.Group();
  const floors = [];
  const disposables = [];
  const keep = x => { disposables.push(x); return x; };
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const mats = {};
  const mat = (key, opts) => mats[key] || (mats[key] = keep(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...opts })));
  const floorMats = {};
  const floorMat = kind => floorMats[kind] || (floorMats[kind] = keep(new THREE.MeshStandardMaterial({ map: keep(makeFloorTexture(kind, maxAniso)), roughness: kind === 'tile' ? 0.45 : 0.8 })));

  const b = modelBounds(model);

  // Losa general bajo la vivienda (canto oscuro como en una maqueta)
  const slabGeo = keep(new THREE.BoxGeometry(b.maxX - b.minX + 0.6, 0.3, b.maxY - b.minY + 0.6));
  const slab = new THREE.Mesh(slabGeo, mat('slab', { color: 0x5d6870, roughness: 0.95 }));
  slab.position.set(b.cx, -0.31, b.cy);
  slab.receiveShadow = true;
  root.add(slab);

  // Suelos de cada estancia
  model.estancias.forEach((room, idx) => {
    const shape = new THREE.Shape(room.poligono.map(([x, y]) => new THREE.Vector2(x, -y)));
    const geo = keep(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }));
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -0.12, 0);
    const mesh = new THREE.Mesh(geo, [floorMat(FLOOR_STYLE[room.tipo] || 'wood'), mat('floorEdge', { color: 0x8a8378 })]);
    mesh.receiveShadow = true;
    mesh.userData.roomIndex = idx;
    floors.push(mesh);
    root.add(mesh);
  });

  // Techos (solo en el modo paseo; en la maqueta se ve desde arriba sin techo)
  const ceilings = new THREE.Group();
  const ceilMat = mat('ceil', { color: 0xfbfaf7, roughness: 1, side: THREE.DoubleSide });
  model.estancias.filter(r => r.tipo !== 'terraza').forEach(room => {
    const shape = new THREE.Shape(room.poligono.map(([x, y]) => new THREE.Vector2(x, -y)));
    const geo = keep(new THREE.ShapeGeometry(shape));
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, ceilMat);
    mesh.position.y = model.alturaTecho - 0.005;
    ceilings.add(mesh);
  });
  ceilings.visible = false;
  root.add(ceilings);

  // Muros troceados alrededor de puertas y ventanas
  const { pieces, openings } = buildWallPieces(model);
  const wallSide = mat('wall', { color: 0xf3f1ec, roughness: 0.92 });
  const wallExt = mat('wallExt', { color: 0xe8e3da, roughness: 0.95 });
  const wallTop = mat('wallTop', { color: 0x4d5963, roughness: 0.9 });
  const glass = mat('glass', { color: 0xbcd8e6, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, depthWrite: false });
  const frameMat = mat('frame', { color: 0x59636b, roughness: 0.6, metalness: 0.2 });
  const doorMat = mat('door', { color: 0xd9cbb5, roughness: 0.7 });
  const blockers = [];
  pieces.forEach(p => {
    const h = p.y1 - p.y0;
    let mesh;
    if (p.tipo === 'baranda') {
      const g = new THREE.Group();
      const pane = new THREE.Mesh(keep(new THREE.BoxGeometry(p.len, h, 0.03)), glass);
      pane.position.y = h / 2;
      const rail = new THREE.Mesh(keep(new THREE.BoxGeometry(p.len, 0.05, 0.07)), frameMat);
      rail.position.y = h;
      g.add(pane, rail);
      mesh = g;
    } else {
      const side = p.tipo === 'exterior' ? wallExt : wallSide;
      mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(p.len, h, p.grosor)), [side, side, wallTop, side, side, side]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.y = h / 2;
    }
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(p.x, p.y0, p.y);
    holder.rotation.y = -p.ang;
    root.add(holder);
    if (p.y0 < 0.9 && p.y1 > 0.6) {
      const ux = Math.cos(p.ang), uy = Math.sin(p.ang);
      blockers.push({ ax: p.x - (ux * p.len) / 2, ay: p.y - (uy * p.len) / 2, bx: p.x + (ux * p.len) / 2, by: p.y + (uy * p.len) / 2, r: p.grosor / 2 + BODY_R });
    }
  });

  // Carpintería: cristal en ventanas y balconeras, hoja abierta en puertas
  openings.forEach(o => {
    const holder = new THREE.Group();
    holder.position.set(o.x, 0, o.y);
    holder.rotation.y = -o.ang;
    const h = o.y1 - o.y0;
    if (o.tipo === 'ventana' || o.tipo === 'balconera') {
      const pane = new THREE.Mesh(keep(new THREE.BoxGeometry(o.len, h, 0.025)), glass);
      pane.position.y = o.y0 + h / 2;
      holder.add(pane);
      const bar = keep(new THREE.BoxGeometry(o.len, 0.05, Math.min(o.grosor, 0.12)));
      [o.y0 + 0.025, o.y1 - 0.025].forEach(y => { const m = new THREE.Mesh(bar, frameMat); m.position.y = y; holder.add(m); });
      const post = keep(new THREE.BoxGeometry(0.05, h, Math.min(o.grosor, 0.12)));
      [-o.len / 2 + 0.025, o.len / 2 - 0.025, ...(o.len > 1.1 ? [0] : [])].forEach(x => { const m = new THREE.Mesh(post, frameMat); m.position.set(x, o.y0 + h / 2, 0); holder.add(m); });
    } else if (o.tipo === 'puerta') {
      const leafLen = Math.max(0.3, o.len - 0.04);
      const leafGeo = keep(new THREE.BoxGeometry(leafLen, h - 0.02, 0.04));
      leafGeo.translate(leafLen / 2, (h - 0.02) / 2, 0);
      const leaf = new THREE.Mesh(leafGeo, doorMat);
      leaf.castShadow = true;
      leaf.position.set(-o.len / 2 + 0.02, 0, o.grosor / 2);
      leaf.rotation.y = -Math.PI / 2 * 0.82;
      holder.add(leaf);
    }
    root.add(holder);
  });

  // Mobiliario sencillo (piezas básicas, solo decorativo)
  const box = (w, h, d, m, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  const cyl = (r, h, m, x = 0, y = 0, z = 0, seg = 20) => {
    const mesh = new THREE.Mesh(keep(new THREE.CylinderGeometry(r, r, h, seg)), m);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = true;
    return mesh;
  };
  const M = {
    wood: mat('fWood', { color: 0xa47c58 }), woodLight: mat('fWoodL', { color: 0xcfb08b }), white: mat('fWhite', { color: 0xf6f5f2, roughness: 0.5 }),
    fabric: mat('fFab', { color: 0x8e9aa3, roughness: 1 }), fabricGreen: mat('fFabG', { color: 0x9db27a, roughness: 1 }), dark: mat('fDark', { color: 0x2e3439, roughness: 0.4 }),
    steel: mat('fSteel', { color: 0xc5c9cc, roughness: 0.35, metalness: 0.5 }), counter: mat('fCounter', { color: 0x3f4549, roughness: 0.4 }),
    leaf: mat('fLeaf', { color: 0x5f8f3a, roughness: 1 }), pot: mat('fPot', { color: 0xb5674a, roughness: 0.9 }), gray: mat('fGray', { color: 0xb8bcbf })
  };
  model.muebles.forEach(f => {
    const g = new THREE.Group();
    const W = f.ancho, D = f.fondo, H = f.alto;
    switch (f.tipo) {
      case 'cama':
      case 'cama_doble':
        g.add(box(W, 0.28, D, M.wood));
        g.add(box(W - 0.04, 0.2, D - 0.06, M.white, 0, 0.28, 0.02));
        g.add(box(W - 0.02, 0.05, D * 0.62, M.fabricGreen, 0, 0.48, D * 0.18));
        g.add(box(W, 0.9, 0.06, M.wood, 0, 0, -D / 2 + 0.03));
        (f.tipo === 'cama_doble' ? [-W / 4, W / 4] : [0]).forEach(x => g.add(box(Math.min(0.6, W / 2 - 0.08), 0.12, 0.35, M.white, x, 0.48, -D / 2 + 0.28)));
        break;
      case 'sofa':
      case 'sillon':
        g.add(box(W, 0.42, D, M.fabric));
        g.add(box(W, 0.45, 0.22, M.fabric, 0, 0.4, -D / 2 + 0.11));
        g.add(box(0.18, 0.22, D, M.fabric, -W / 2 + 0.09, 0.42, 0));
        g.add(box(0.18, 0.22, D, M.fabric, W / 2 - 0.09, 0.42, 0));
        break;
      case 'mesa':
      case 'mesa_baja':
      case 'escritorio': {
        const top = f.tipo === 'mesa_baja' ? M.woodLight : M.wood;
        g.add(box(W, 0.04, D, top, 0, H - 0.04, 0));
        const lx = W / 2 - 0.06, lz = D / 2 - 0.06;
        [[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].forEach(([x, z]) => g.add(box(0.05, H - 0.04, 0.05, M.dark, x, 0, z)));
        break;
      }
      case 'silla':
        g.add(box(W, 0.04, D, M.woodLight, 0, 0.44, 0));
        g.add(box(W, 0.45, 0.04, M.woodLight, 0, 0.48, -D / 2 + 0.02));
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => g.add(box(0.035, 0.44, 0.035, M.dark, sx * (W / 2 - 0.03), 0, sz * (D / 2 - 0.03))));
        break;
      case 'armario':
      case 'comoda':
      case 'mesilla':
      case 'estanteria':
        g.add(box(W, H, D, f.tipo === 'armario' ? M.woodLight : M.wood));
        if (f.tipo === 'armario' && W > 0.8) g.add(box(0.01, H - 0.1, 0.01, M.dark, 0, 0.05, D / 2 + 0.005));
        break;
      case 'cocina':
      case 'isla':
        g.add(box(W, H - 0.04, D, M.white));
        g.add(box(W + 0.02, 0.04, D + 0.02, M.counter, 0, H - 0.04, 0));
        if (f.tipo === 'cocina') {
          g.add(box(Math.min(0.6, W / 3), 0.01, 0.42, M.dark, -W / 4, H, 0));
          g.add(box(Math.min(0.5, W / 4), 0.02, 0.4, M.steel, W / 4, H, 0));
          g.add(box(W, 0.7, 0.34, M.white, 0, 1.5, -D / 2 + 0.17));
        }
        break;
      case 'nevera':
        g.add(box(W, H, D, M.steel));
        break;
      case 'inodoro':
        g.add(cyl(Math.min(W, D) * 0.45, 0.4, M.white, 0, 0, D * 0.1));
        g.add(box(W, 0.32, 0.18, M.white, 0, 0.3, -D / 2 + 0.09));
        break;
      case 'lavabo':
        g.add(box(W, H - 0.12, D, M.woodLight));
        g.add(box(W, 0.12, D, M.white, 0, H - 0.12, 0));
        g.add(box(0.03, 0.5, 0.02, M.steel, 0, H + 0.3, -D / 2 + 0.01));
        break;
      case 'ducha':
        g.add(box(W, 0.06, D, M.white));
        g.add(box(0.02, 1.9, D, mats.glass || M.white, W / 2 - 0.01, 0.06, 0));
        break;
      case 'banera':
        g.add(box(W, H, D, M.white));
        g.add(box(W - 0.12, 0.02, D - 0.12, mat('water', { color: 0xd7e6ec, roughness: 0.2 }), 0, H, 0));
        break;
      case 'tv':
        g.add(box(W, H, D, M.wood));
        g.add(box(Math.min(1.3, W * 0.9), 0.72, 0.05, M.dark, 0, H + 0.05, -D / 2 + 0.1));
        break;
      case 'planta':
        g.add(cyl(W * 0.35, 0.38, M.pot, 0, 0, 0));
        { const s = new THREE.Mesh(keep(new THREE.SphereGeometry(W * 0.55, 16, 12)), M.leaf); s.position.y = 0.38 + W * 0.5; s.castShadow = true; g.add(s); }
        break;
      default:
        g.add(box(W, H, D, M.gray));
    }
    g.position.set(f.x, 0, f.y);
    g.rotation.y = -(f.rot * Math.PI) / 180;
    furniture.add(g);
  });
  root.add(furniture);

  return { root, furniture, ceilings, floors, blockers, bounds: b, dispose: () => disposables.forEach(d => d.dispose?.()) };
}

/** Distancia de un punto a un segmento (colisiones al pasear). */
function distToSeg(px, py, s) {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / l2));
  return Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

/**
 * Abre el visor a pantalla completa.
 * `container`: dónde se inserta (por defecto <body>). Desde un <dialog> modal abierto hay que pasar
 * el propio diálogo: lo que queda fuera de él no se ve ni recibe clics mientras está abierto.
 * @param {{ href: string, title?: string, subtitle?: string, onClose?: () => void, container?: HTMLElement }} opts
 * @returns {Promise<{ close: () => void }>}
 */
export async function open3dViewer({ href, title = 'Recorrido 3D', subtitle = '', onClose = null, container = null } = {}) {
  const prevFocus = document.activeElement;
  const prevOverflow = document.body.style.overflow;
  const wrap = document.createElement('div');
  wrap.className = 'v3d';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', `Recorrido 3D · ${title}`);
  wrap.innerHTML = `
    <div class="v3d-top">
      <div class="v3d-title"><b>${esc(title)}</b>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div>
      <div class="v3d-tools">
        <div class="v3d-seg" role="group" aria-label="Modo de vista">
          <button type="button" data-v3d-mode="maqueta" class="on" aria-pressed="true">Maqueta</button>
          <button type="button" data-v3d-mode="paseo" aria-pressed="false">Paseo</button>
        </div>
        <button type="button" class="v3d-btn" data-v3d-furn aria-pressed="true">Muebles</button>
        <button type="button" class="v3d-btn v3d-close" data-v3d-close aria-label="Cerrar recorrido 3D">✕</button>
      </div>
    </div>
    <div class="v3d-stage" data-v3d-stage>
      <div class="v3d-labels" data-v3d-labels aria-hidden="true"></div>
      <div class="v3d-msg" data-v3d-msg role="status">Cargando el modelo 3D…</div>
      <div class="v3d-hint" data-v3d-hint></div>
    </div>
    <div class="v3d-bottom">
      <div class="v3d-rooms" data-v3d-rooms role="group" aria-label="Estancias"></div>
      <small class="v3d-note" data-v3d-note>Modelo orientativo · medidas aproximadas · mobiliario decorativo</small>
    </div>`;
  (container || document.body).appendChild(wrap);
  document.body.style.overflow = 'hidden';
  const $q = sel => wrap.querySelector(sel);
  const stage = $q('[data-v3d-stage]');
  const msg = $q('[data-v3d-msg]');
  const hint = $q('[data-v3d-hint]');
  $q('[data-v3d-close]').focus();

  let raf = 0;
  let closed = false;
  let renderer = null;
  let built = null;
  const cleanups = [];
  const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); cleanups.push(() => el.removeEventListener(ev, fn, opt)); };

  const close = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    cleanups.forEach(fn => fn());
    try { built?.dispose(); renderer?.dispose(); renderer?.forceContextLoss?.(); } catch { /* sin WebGL */ }
    wrap.remove();
    document.body.style.overflow = prevOverflow;
    if (typeof onClose === 'function') setTimeout(onClose, 0);
    else if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) prevFocus.focus();
  };
  on($q('[data-v3d-close]'), 'click', close);
  on(document, 'keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();   // que la misma tecla no cierre también el diálogo (el que lo contiene o el que se abre después)
    e.stopPropagation();
    close();
  });

  const fail = text => { msg.textContent = text; msg.classList.add('err'); msg.hidden = false; };

  if (!webglAvailable()) {
    fail('Tu navegador o dispositivo no puede mostrar gráficos 3D (WebGL desactivado). Prueba con otro navegador.');
    return { close };
  }

  let model;
  try {
    const res = await fetch(href, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseModel3dText(await res.text());
    if (!parsed.ok) throw new Error(parsed.errors.slice(0, 3).join(' · '));
    model = parsed.model;
  } catch (err) {
    console.warn('Modelo 3D no disponible:', err);
    if (!closed) fail('No se pudo cargar el modelo 3D. Inténtalo de nuevo en unos minutos.');
    return { close };
  }
  if (closed) return { close };

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    console.warn('WebGL no disponible:', err);
    fail('Tu dispositivo no puede mostrar gráficos 3D en este momento.');
    return { close };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'v3d-canvas';
  renderer.domElement.setAttribute('aria-label', `Vista 3D de ${title}`);
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef2ea);
  built = buildScene(model, renderer);
  scene.add(built.root);
  const b = built.bounds;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9cfc2, 1.25));
  const indoor = new THREE.AmbientLight(0xfff8ef, 0);   // luz interior extra en el modo paseo
  scene.add(indoor);
  const sun = new THREE.DirectionalLight(0xfff6e8, 1.9);
  sun.position.set(b.cx - b.size * 0.6, b.size * 1.4 + 6, b.cy - b.size * 0.9);
  sun.target.position.set(b.cx, 0, b.cy);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = b.size * 0.85 + 2;
  Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 0.5, far: b.size * 4 + 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(b.size * 8 + 40, b.size * 8 + 40), new THREE.ShadowMaterial({ opacity: 0.12 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(b.cx, -0.46, b.cy);
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1, 0.05, 400);
  let walkFov = WALK_FOV;
  const orbit = { theta: -0.75, phi: 0.92, radius: b.size * 1.55 + 2, tx: b.cx, tz: b.cy };
  const walk = { x: b.cx, z: b.cy, yaw: 0, pitch: 0.06, target: null };
  let mode = 'maqueta';

  // Etiquetas de estancias (solo en maqueta)
  const labelsBox = $q('[data-v3d-labels]');
  const labels = model.estancias.map(r => {
    const el = document.createElement('span');
    el.className = 'v3d-label';
    el.innerHTML = `${esc(r.nombre)}<small>${fmtM2(r.m2)}</small>`;
    labelsBox.appendChild(el);
    return { el, pos: new THREE.Vector3(r.centro[0], 0.15, r.centro[1]) };
  });

  // Botones de estancias: en maqueta centran la vista; en paseo te llevan a la estancia
  const roomsBox = $q('[data-v3d-rooms]');
  roomsBox.innerHTML = model.estancias.map((r, i) => `<button type="button" data-v3d-room="${i}">${esc(r.nombre)}<small>${fmtM2(r.m2)}</small></button>`).join('');

  const startRoom = model.estancias.find(r => r.tipo === 'salon') || [...model.estancias].sort((p, q) => q.m2 - p.m2)[0];
  // Colisiones: no atravesar muros (los huecos de puertas sí se pueden cruzar)
  const canStand = (x, z) => !built.blockers.some(s => distToSeg(x, z, s) < s.r);
  const insideAnyRoom = (x, z) => model.estancias.some(r => pointInPolygon([x, z], r.poligono));
  const freeDistance = (x, z, yaw, max = 12, room = null) => {
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let d = 0;
    while (d < max) {
      const nd = d + 0.1;
      const px = x + dx * nd, pz = z + dz * nd;
      if (!canStand(px, pz) || !(room ? pointInPolygon([px, pz], room.poligono) : insideAnyRoom(px, pz))) break;
      d = nd;
    }
    return d;
  };
  /** Coloca al visitante en la estancia mirando hacia donde hay más espacio libre y un poco hacia atrás. */
  const placeWalkerIn = room => {
    let [x, z] = room ? room.centro : [b.cx, b.cy];
    if (!canStand(x, z)) {
      const alt = room?.poligono.map(([px, py]) => [x + (px - x) * 0.5, z + (py - z) * 0.5]).find(([px, pz]) => canStand(px, pz));
      if (alt) [x, z] = alt;
    }
    // Se elige la dirección que, retrocediendo hasta la pared contraria, deja ver más muebles de la
    // estancia (y si no tiene, la que ve más fondo), sin «escaparse» por la puerta a otra habitación.
    const inRoom = room ? model.muebles.filter(f => pointInPolygon([f.x, f.y], room.poligono)) : [];
    let best = { yaw: 0, score: -Infinity, back: 0 };
    for (let i = 0; i < 36; i++) {
      const yaw = (i / 36) * Math.PI * 2;
      const back = Math.min(freeDistance(x, z, yaw + Math.PI, 4, room) * 0.8, 2.2);
      const cx = x + Math.sin(yaw) * back, cz = z + Math.cos(yaw) * back;
      const fwd = freeDistance(cx, cz, yaw, 12, room);
      const escape = freeDistance(cx, cz, yaw, 12) - fwd > 0.4 ? 1 : 0;
      const seen = inRoom.filter(f => {
        const dx = f.x - cx, dz = f.y - cz;
        if (Math.hypot(dx, dz) < 0.5) return false;
        const diff = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - yaw), Math.cos(Math.atan2(-dx, -dz) - yaw));
        return Math.abs(diff) < 0.55;
      }).length;
      const score = seen * 1.2 + fwd * 0.5 - escape * 1.5;
      if (score > best.score + 0.01) best = { yaw, score, back };
    }
    walk.x = x + Math.sin(best.yaw) * best.back;
    walk.z = z + Math.cos(best.yaw) * best.back;
    walk.yaw = best.yaw;
    walk.pitch = room && room.m2 < 7 ? 0.32 : 0.06;   // positivo = mirar hacia abajo (más en estancias pequeñas)
    walk.target = null;
  };
  placeWalkerIn(startRoom);

  const setHint = () => {
    const touch = matchMedia('(pointer: coarse)').matches;
    hint.textContent = mode === 'maqueta'
      ? (touch ? 'Arrastra para girar · pellizca para acercar · toca dos veces el suelo para pasear' : 'Arrastra para girar · rueda para acercar · doble clic en el suelo para pasear')
      : (touch ? 'Arrastra para mirar · toca el suelo para caminar' : 'Arrastra para mirar · clic en el suelo o WASD / flechas para caminar');
  };
  const setMode = m => {
    mode = m;
    wrap.querySelectorAll('[data-v3d-mode]').forEach(btn => {
      const onBtn = btn.dataset.v3dMode === m;
      btn.classList.toggle('on', onBtn);
      btn.setAttribute('aria-pressed', String(onBtn));
    });
    wrap.classList.toggle('is-walk', m === 'paseo');
    labelsBox.hidden = m !== 'maqueta';
    built.ceilings.visible = m === 'paseo';
    indoor.intensity = m === 'paseo' ? 0.9 : 0;
    camera.fov = m === 'paseo' ? walkFov : ORBIT_FOV;
    camera.updateProjectionMatrix();
    setHint();
  };
  wrap.querySelectorAll('[data-v3d-mode]').forEach(btn => on(btn, 'click', () => setMode(btn.dataset.v3dMode)));
  on($q('[data-v3d-furn]'), 'click', e => {
    built.furniture.visible = !built.furniture.visible;
    e.currentTarget.setAttribute('aria-pressed', String(built.furniture.visible));
    e.currentTarget.classList.toggle('off', !built.furniture.visible);
  });
  on(roomsBox, 'click', e => {
    const btn = e.target.closest('[data-v3d-room]');
    if (!btn) return;
    const room = model.estancias[Number(btn.dataset.v3dRoom)];
    if (!room) return;
    if (mode === 'paseo') placeWalkerIn(room);
    else { orbit.tx = room.centro[0]; orbit.tz = room.centro[1]; orbit.radius = Math.max(4, Math.sqrt(room.m2) * 2.6); }
  });

  const tryMove = (nx, nz) => {
    if (canStand(nx, nz) && insideAnyRoom(nx, nz)) { walk.x = nx; walk.z = nz; return true; }
    if (canStand(nx, walk.z) && insideAnyRoom(nx, walk.z)) { walk.x = nx; return true; }
    if (canStand(walk.x, nz) && insideAnyRoom(walk.x, nz)) { walk.z = nz; return true; }
    return false;
  };

  // Ratón y táctil
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickFloor = (clientX, clientY) => {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(built.floors, false)[0];
    return hit ? hit.point : null;
  };
  const pointers = new Map();
  let drag = null;
  let lastTap = 0;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  on(canvas, 'pointerdown', e => {
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY, moved: 0, pinch: pointers.size === 2 ? null : undefined };
  });
  on(canvas, 'pointermove', e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag) drag.moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (drag && drag.pinch) {
        const k = drag.pinch / dist;
        if (mode === 'maqueta') orbit.radius = Math.min(b.size * 4 + 10, Math.max(2.5, orbit.radius * k));
        else { walkFov = Math.min(85, Math.max(40, walkFov * k)); camera.fov = walkFov; camera.updateProjectionMatrix(); }
      }
      if (drag) drag.pinch = dist;
      return;
    }
    const speed = 0.0055;
    if (mode === 'maqueta') {
      orbit.theta -= dx * speed;
      orbit.phi = Math.min(1.42, Math.max(0.12, orbit.phi - dy * speed));
    } else {
      walk.yaw += dx * 0.0045;
      walk.pitch = Math.min(0.9, Math.max(-0.9, walk.pitch + dy * 0.0035));
      walk.target = null;
    }
  });
  const endPointer = e => {
    pointers.delete(e.pointerId);
    if (!drag || pointers.size) return;
    const wasTap = drag.moved < 8 && drag.pinch === undefined;
    drag = null;
    if (!wasTap) return;
    const now = performance.now();
    const p = pickFloor(e.clientX, e.clientY);
    if (mode === 'paseo') {
      if (p) walk.target = { x: p.x, z: p.z };
    } else if (now - lastTap < 350 && p && canStand(p.x, p.z)) {
      const yaw = Math.atan2(-(p.x - camera.position.x), -(p.z - camera.position.z));
      walk.x = p.x; walk.z = p.z; walk.target = null; walk.yaw = yaw; walk.pitch = 0.06;
      setMode('paseo');
    }
    lastTap = now;
  };
  on(canvas, 'pointerup', endPointer);
  on(canvas, 'pointercancel', e => { pointers.delete(e.pointerId); drag = null; });
  on(canvas, 'wheel', e => {
    e.preventDefault();
    if (mode === 'maqueta') orbit.radius = Math.min(b.size * 4 + 10, Math.max(2.5, orbit.radius * (1 + Math.sign(e.deltaY) * 0.1)));
    else { walkFov = Math.min(85, Math.max(40, walkFov + Math.sign(e.deltaY) * 3)); camera.fov = walkFov; camera.updateProjectionMatrix(); }
  }, { passive: false });
  on(canvas, 'dblclick', e => e.preventDefault());

  const keys = new Set();
  on(document, 'keydown', e => {
    if (!/^(KeyW|KeyA|KeyS|KeyD|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|ShiftLeft|ShiftRight)$/.test(e.code)) return;
    if (e.target.closest?.('input,textarea,select')) return;
    keys.add(e.code);
    if (mode === 'paseo' && e.code.startsWith('Arrow')) e.preventDefault();
  });
  on(document, 'keyup', e => keys.delete(e.code));
  on(window, 'blur', () => keys.clear());

  // Tamaño
  const resize = () => {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!fitted) { fitted = true; orbit.radius *= Math.max(1, Math.min(1.8, 1.15 / camera.aspect)); }
  };
  let fitted = false;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (ro) { ro.observe(stage); cleanups.push(() => ro.disconnect()); } else on(window, 'resize', resize);
  resize();

  const tmp = new THREE.Vector3();
  let last = performance.now();
  const frame = now => {
    if (closed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (mode === 'maqueta') {
      const r = orbit.radius;
      camera.position.set(orbit.tx + r * Math.sin(orbit.phi) * Math.sin(orbit.theta), r * Math.cos(orbit.phi), orbit.tz + r * Math.sin(orbit.phi) * Math.cos(orbit.theta));
      camera.lookAt(orbit.tx, 0, orbit.tz);
    } else {
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const turn = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      walk.yaw += turn * dt * 1.6;
      const sp = WALK_SPEED * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2 : 1) * dt;
      if (fwd || side) {
        walk.target = null;
        const sx = Math.sin(walk.yaw), cz = Math.cos(walk.yaw);
        tryMove(walk.x + (-sx * fwd + cz * side) * sp, walk.z + (-cz * fwd - sx * side) * sp);
      } else if (walk.target) {
        const dx = walk.target.x - walk.x, dz = walk.target.z - walk.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.05) walk.target = null;
        else {
          const want = Math.atan2(-dx, -dz);
          let dy = want - walk.yaw;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          walk.yaw += dy * Math.min(1, dt * 6);
          const step = Math.min(d, WALK_SPEED * 1.3 * dt);
          if (!tryMove(walk.x + (dx / d) * step, walk.z + (dz / d) * step)) walk.target = null;
        }
      }
      camera.position.set(walk.x, EYE, walk.z);
      tmp.set(walk.x - Math.sin(walk.yaw) * Math.cos(walk.pitch), EYE - Math.sin(walk.pitch), walk.z - Math.cos(walk.yaw) * Math.cos(walk.pitch));
      camera.lookAt(tmp);
    }
    renderer.render(scene, camera);
    if (mode === 'maqueta') {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      labels.forEach(l => {
        tmp.copy(l.pos).project(camera);
        const visible = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
        l.el.style.display = visible ? '' : 'none';
        if (visible) l.el.style.transform = `translate(-50%,-50%) translate(${((tmp.x + 1) / 2) * w}px,${((1 - tmp.y) / 2) * h}px)`;
      });
    }
  };
  msg.hidden = true;
  setMode('maqueta');
  raf = requestAnimationFrame(frame);
  wrap.dataset.ready = '1';
  return { close };
}
