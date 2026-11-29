import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { extractInlineScriptHashes, buildCspHeader } from '../src/server-security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

// Explicit allowlist of public static files deployed to static hosting (Cloudflare Pages / GitHub Pages / OVH).
// Never copies server.js, src/server-security.js, firestore.rules, package.json, scripts/, tests/, docs, or dotfiles.
const PUBLIC_FILES = [
  'index.html',
  'manifest.webmanifest',
  'robots.txt',
  '_headers',
  'logo-deltacor.png',
  'logo-deltacor-icon.png',
  'og-deltacor.jpg',
  'og-deltacor-square.jpg',
  'src/config.js',
  'src/security.js',
  'src/solicitations.js',
  'src/units.js',
  'src/apps-script-template.js',
  'assets/demo/fachada_residencial_cadmia.webp',
  'assets/demo/salon_mirador_sur.webp',
  'assets/demo/cocina_roble_norte.webp',
  'assets/demo/suite_principal_obra_nueva.webp',
  'assets/demo/terraza_panoramica_mostoles.webp',
  'assets/demo/bano_porcelanico_gres.webp',
];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

let copied = 0;
for (const rel of PUBLIC_FILES) {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required public file: ${rel}`);
  }
  const dst = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied += 1;
}

// Automatically compile exact SHA-256 CSP script hashes into dist/_headers (eliminating 'unsafe-inline' in script-src)
const indexHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const scriptHashes = extractInlineScriptHashes(indexHtml);
if (scriptHashes.length > 0) {
  const strictCsp = buildCspHeader({ isHttps: true, scriptHashes });
  const headersPath = path.join(DIST, '_headers');
  const rawHeaders = fs.readFileSync(headersPath, 'utf8');
  const updatedHeaders = rawHeaders.replace(
    /^(\s*Content-Security-Policy:\s*).*$/m,
    `$1${strictCsp}`
  );
  fs.writeFileSync(headersPath, updatedHeaders, 'utf8');

  // Endurece también el <meta http-equiv="Content-Security-Policy"> de dist/index.html
  // (hostings que ignoran _headers, como GitHub Pages). Solo se sustituye 'unsafe-inline'
  // dentro de script-src: el resto de directivas del meta se conserva intacto y los
  // cuerpos de los <script> no cambian, por lo que los hashes siguen siendo válidos.
  const metaRe = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i;
  if (metaRe.test(indexHtml)) {
    const hardenedHtml = indexHtml.replace(metaRe, (_m, pre, content, post) => {
      const hardened = content
        .split(';')
        .map(d => {
          const dir = d.trim();
          if (!dir.startsWith('script-src ')) return d;
          return d.replace(/\s'unsafe-inline'/, ` ${scriptHashes.join(' ')}`);
        })
        .join(';');
      return `${pre}${hardened}${post}`;
    });
    fs.writeFileSync(path.join(DIST, 'index.html'), hardenedHtml, 'utf8');
  }
}

console.log(`Built clean static dist/ with ${copied} public files (${scriptHashes.length} SHA-256 CSP script hashes).`);
