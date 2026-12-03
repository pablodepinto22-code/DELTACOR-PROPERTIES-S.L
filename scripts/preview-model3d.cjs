#!/usr/bin/env node
/* Capturas del visor 3D real (assets/js/viewer3d.js) para revisar un modelo antes de subirlo.
   Uso: node scripts/preview-model3d.cjs modelo.json carpeta-salida
   Genera maqueta.png, maqueta-sin-muebles.png y paseo-<n>-<estancia>.png (una por estancia).
   Necesita Playwright con Chromium (preinstalado en los entornos en la nube de Claude Code). */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const [modelPath, outDir] = process.argv.slice(2);
if (!modelPath || !outDir) {
  console.error('Uso: node scripts/preview-model3d.cjs modelo.json carpeta-salida');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });
const modelText = fs.readFileSync(modelPath, 'utf8');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html' };
const page = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/styles.css"></head><body><script type="module">
import('/assets/js/viewer3d.js').then(m => m.open3dViewer({ href: '/__modelo.json', title: 'Vista previa', subtitle: ${JSON.stringify(path.basename(modelPath))} }))
  .then(() => { window.__ok = 1; }).catch(e => { window.__err = String(e); });
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost').pathname;
  if (u === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page); }
  if (u === '/__modelo.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(modelText); }
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !/^\/(assets|src)\//.test(u) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(`http://127.0.0.1:${server.address().port}/`);
    await p.waitForFunction(() => window.__ok || window.__err, null, { timeout: 30000 });
    const err = await p.evaluate(() => window.__err || (document.querySelector('.v3d-msg.err') || {}).textContent || '');
    if (err) throw new Error(err);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(outDir, 'maqueta.png') });
    await p.click('[data-v3d-furn]');
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(outDir, 'maqueta-sin-muebles.png') });
    await p.click('[data-v3d-furn]');
    await p.click('[data-v3d-mode="paseo"]');
    const rooms = await p.$$eval('[data-v3d-room]', l => l.map(b => b.firstChild.textContent.trim()));
    for (let i = 0; i < rooms.length; i++) {
      await p.click(`[data-v3d-room="${i}"]`);
      await p.waitForTimeout(700);
      const slug = rooms[i].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      await p.screenshot({ path: path.join(outDir, `paseo-${i + 1}-${slug}.png`) });
    }
    if (errors.length) throw new Error(errors.join(' | '));
    console.log(`✔ ${rooms.length + 2} capturas en ${outDir}`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error('✘', e.message); process.exit(1); });
