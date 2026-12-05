/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Códigos QR (assets/js/app/qr.js)
   Entrada por código QR y generador de códigos QR (SVG y PNG).
   ========================================================================== */
import { esc } from '../../../src/security.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './visitas.js';
import { notify } from './utilidades.js';
import { STATS } from './catalogo.js';
import { saveStats } from './nube.js';

/* Detección de entrada por Código QR (?qr=1 o ?ref=REF-XX) */
const urlParams = new URLSearchParams(location.search);
if (urlParams.get('qr') || urlParams.get('utm_source') === 'qr') {
  STATS.qrScans = (STATS.qrScans || 0) + 1;
  saveStats();
}
const rawUrlRef = String(urlParams.get('ref') || '').trim().toUpperCase();
if (/^[A-Z0-9-]{2,24}$/.test(rawUrlRef) && !location.hash) {
  location.hash = 'ficha/' + encodeURIComponent(rawUrlRef);
}



/* ==========================================================================
   GENERADOR DE CÓDIGOS QR REALES ISO/IEC 18004 (Versiones 1-10, Nivel M, 100% Escaneables)
   ========================================================================== */
const QR_ENGINE = (() => {
  const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x; GF_LOG[x] = i;
    x <<= 1; if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  const gfMul = (a, b) => (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;

  const rsEncode = (data, nsym) => {
    let g = [1];
    for (let i = 0; i < nsym; i++) {
      const ng = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) {
        ng[j] ^= g[j];
        ng[j + 1] ^= gfMul(g[j], GF_EXP[i]);
      }
      g = ng;
    }
    const res = data.concat(new Array(nsym).fill(0));
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef) for (let j = 1; j < g.length; j++) res[i + j] ^= gfMul(g[j], coef);
    }
    return res.slice(data.length);
  };

  // [ver, data_cw, ec_per_block, g1b, g1d, g2b, g2d, aligns]
  const SPECS = [
    null,
    [1,  16, 10, 1, 16, 0,  0, []],
    [2,  28, 16, 1, 28, 0,  0, [6, 18]],
    [3,  44, 26, 1, 44, 0,  0, [6, 22]],
    [4,  64, 18, 2, 32, 0,  0, [6, 26]],
    [5,  86, 24, 2, 43, 0,  0, [6, 30]],
    [6, 108, 16, 4, 27, 0,  0, [6, 34]],
    [7, 124, 18, 4, 31, 0,  0, [6, 22, 38]],
    [8, 154, 22, 2, 38, 2, 39, [6, 24, 42]],
    [9, 182, 22, 3, 36, 2, 37, [6, 26, 46]],
    [10,216, 26, 4, 43, 1, 44, [6, 28, 50]]
  ];

  const bchFmt = d5 => {
    let d = d5 << 10;
    for (let i = 4; i >= 0; i--) if (d & (1 << (i + 10))) d ^= 0x537 << i;
    return ((d5 << 10) | d) ^ 0x5412;
  };
  const bchVer = v => {
    let d = v << 12;
    for (let i = 5; i >= 0; i--) if (d & (1 << (i + 12))) d ^= 0x1f25 << i;
    return (v << 12) | d;
  };
  const maskFn = (m, r, c) => {
    switch (m) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  function encode(text) {
    const raw = new TextEncoder().encode(String(text || 'https://pablodepinto22-code.github.io/DELTACOR-PROPERTIES-S.L/'));
    let spec = null;
    for (let v = 1; v <= 10; v++) {
      const s = SPECS[v], ccBits = v <= 9 ? 8 : 16;
      if (4 + ccBits + raw.length * 8 <= s[1] * 8) { spec = s; break; }
    }
    if (!spec) spec = SPECS[10];
    const [ver, dataCw, ecPb, g1b, g1d, g2b, g2d, aligns] = spec;
    const size = ver * 4 + 17;
    const maxBytes = Math.floor((dataCw * 8 - 4 - (ver <= 9 ? 8 : 16)) / 8);
    const bytes = raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;

    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) push(b, 8);
    const capBits = dataCw * 8;
    push(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let p = 0; bits.length < capBits; p++) push(p & 1 ? 0x11 : 0xec, 8);

    const cws = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cws.push(v);
    }

    const blocks = [], ecs = [];
    let off = 0;
    for (let i = 0; i < g1b; i++) { const b = cws.slice(off, off + g1d); off += g1d; blocks.push(b); ecs.push(rsEncode(b, ecPb)); }
    for (let i = 0; i < g2b; i++) { const b = cws.slice(off, off + g2d); off += g2d; blocks.push(b); ecs.push(rsEncode(b, ecPb)); }

    const finalCw = [];
    const maxD = Math.max(...blocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) finalCw.push(b[i]);
    for (let i = 0; i < ecPb; i++) for (const e of ecs) finalCw.push(e[i]);

    const mat = Array.from({ length: size }, () => new Uint8Array(size));
    const isFn = Array.from({ length: size }, () => new Uint8Array(size));
    const setFn = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) { mat[r][c] = v ? 1 : 0; isFn[r][c] = 1; } };
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onB = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inI = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r0 + dr, c0 + dc, inO && (onB || inI));
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    for (const r of aligns) for (const c of aligns) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    for (let i = 0; i < 9; i++) if (i !== 6) { setFn(8, i, 0); setFn(i, 8, 0); }
    for (let i = 0; i < 8; i++) { setFn(8, size - 1 - i, 0); setFn(size - 1 - i, 8, 0); }
    setFn(size - 8, 8, 1);
    if (ver >= 7) {
      const vb = bchVer(ver);
      for (let i = 0; i < 18; i++) {
        const bit = (vb >> i) & 1;
        setFn((i / 3) | 0, size - 11 + (i % 3), bit);
        setFn(size - 11 + (i % 3), (i / 3) | 0, bit);
      }
    }

    const dataBits = [];
    for (const cw of finalCw) for (let b = 7; b >= 0; b--) dataBits.push((cw >> b) & 1);
    let bi = 0, up = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let k = 0; k < size; k++) {
        const r = up ? size - 1 - k : k;
        for (let dc = 0; dc >= -1; dc--) {
          const c = col + dc;
          if (!isFn[r][c]) mat[r][c] = bi < dataBits.length ? dataBits[bi++] : 0;
        }
      }
      up = !up;
    }

    const putFmt = (g, m) => {
      const fmt = bchFmt((0b00 << 3) | m);
      for (let i = 0; i < 6; i++) g[8][i] = (fmt >> (14 - i)) & 1;
      g[8][7] = (fmt >> 8) & 1; g[8][8] = (fmt >> 7) & 1; g[7][8] = (fmt >> 6) & 1;
      for (let i = 0; i < 6; i++) g[5 - i][8] = (fmt >> (5 - i)) & 1;
      for (let i = 0; i < 7; i++) g[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) g[8][size - 8 + i] = (fmt >> (7 - i)) & 1;
    };

    let best = null, bestPen = 1e9;
    for (let m = 0; m < 8; m++) {
      const g = mat.map(row => row.slice());
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!isFn[r][c] && maskFn(m, r, c)) g[r][c] ^= 1;
      putFmt(g, m);
      let pen = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let rc = 1;
        for (let c = 0; c < size; c++) {
          dark += g[r][c];
          if (c > 0) {
            if (g[r][c] === g[r][c - 1]) { rc++; if (rc === 5) pen += 3; else if (rc > 5) pen += 1; } else rc = 1;
          }
        }
      }
      for (let c = 0; c < size; c++) {
        let rc = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === g[r - 1][c]) { rc++; if (rc === 5) pen += 3; else if (rc > 5) pen += 1; } else rc = 1;
        }
      }
      for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
        const s2 = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1];
        if (s2 === 0 || s2 === 4) pen += 3;
      }
      pen += Math.abs(((dark * 20) / (size * size) | 0) - 10) * 10;
      if (pen < bestPen) { bestPen = pen; best = g; }
    }
    return best;
  }
  return { encode };
})();

const QR_SVG_CACHE = new Map();
export function makeQrSvg(text, label = '', sublabel = '') {
  const cacheKey = `${text}\u0000${label}\u0000${sublabel}`;
  const cached = QR_SVG_CACHE.get(cacheKey);
  if (cached) return cached;
  const grid = QR_ENGINE.encode(text);
  const n = grid.length, q = 4, total = n + q * 2;
  const parts = [];
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!grid[r][c]) { c++; continue; }
      const c0 = c;
      while (c < n && grid[r][c]) c++;
      const run = c - c0;
      parts.push(`M${c0 + q} ${r + q}h${run}v1h-${run}z`);
    }
  }
  const extraH = label ? (sublabel ? 7.2 : 4.8) : 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total + extraH}" shape-rendering="crispEdges" role="img" aria-label="Código QR ${esc(label || text)}">
    <rect width="100%" height="100%" fill="#ffffff"/>
    <path fill="#2b3844" d="${parts.join('')}"/>
    ${label ? `<rect x="${q}" y="${total + 0.2}" width="${n}" height="0.32" fill="#4f7d17"/><text x="${total / 2}" y="${total + 3.0}" text-anchor="middle" font-family="Plus Jakarta Sans,Helvetica,Arial,sans-serif" font-size="2.0" font-weight="700" fill="#2b3844">${esc(label)}</text>` : ''}
    ${sublabel ? `<text x="${total / 2}" y="${total + 5.4}" text-anchor="middle" font-family="Plus Jakarta Sans,Helvetica,Arial,sans-serif" font-size="1.25" font-weight="600" fill="#4f7d17">${esc(sublabel)}</text>` : ''}
  </svg>`;
  if (QR_SVG_CACHE.size >= 120) QR_SVG_CACHE.clear();
  QR_SVG_CACHE.set(cacheKey, svg);
  return svg;
}

export function downloadQrSvg(text, filename, label = '', sublabel = '') {
  const svgStr = makeQrSvg(text, label, sublabel);
  const a = document.createElement('a');
  a.download = filename + '.svg';
  a.href = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1200);
  notify('QR vectorial descargado (' + filename + '.svg)');
}

export function downloadQrPng(text, filename, label = '', sublabel = '') {
  const svgStr = makeQrSvg(text, label, sublabel);
  const img = new Image();
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  img.onerror = () => {
    URL.revokeObjectURL(url);
    notify('No se pudo generar la imagen PNG del QR');
  };
  img.onload = () => {
    const vb = svgStr.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const ratio = vb ? Number(vb[2]) / Number(vb[1]) : 1;
    const canvas = document.createElement('canvas');
    canvas.width = 1200; canvas.height = Math.round(1200 * ratio);
    const c2 = canvas.getContext('2d');
    c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, canvas.width, canvas.height);
    c2.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    const a = document.createElement('a');
    a.download = filename + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    notify('QR descargado en alta resolución (' + filename + '.png)');
  };
  img.src = url;
}
