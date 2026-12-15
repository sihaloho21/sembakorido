// Build output Cloudflare Pages: salin situs publik ke dist/ tanpa
// source/internal/data. Publish root Netlify adalah root repo dan
// mengandalkan force-404; Cloudflare _redirects tidak mendukung rewrite
// 404, jadi pertahanan utamanya adalah file-file ini tidak ikut terdeploy.
// Aturan _redirects tetap dipasang sebagai lapis kedua.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');

const blockedDirs = new Set([
  '.git', '.github', 'node_modules', 'dist',
  'netlify', 'tests', 'scripts', 'docs', 'reports', 'audits', 'sql',
  'slides_category_filters_mobile', 'slides_product_grid_card',
  // PDF katalog musiman lama (Januari/Imlek 2026) tidak dirujuk situs;
  // jangan ikut terbit publik.
  'catalogs',
]);
const blockedFiles = new Set([
  'server.js', 'package.json', 'package-lock.json', 'railway.json',
  'tailwind.config.js', 'fix_loyalty_points.js', 'Procfile', 'nginx.conf',
  'netlify.toml', '.gitignore', 'akun.html.gz', 'akun.html.br',
]);

function isBlocked(rel) {
  const parts = rel.split(path.sep);
  if (parts.some((p) => blockedDirs.has(p))) return true;
  const base = parts[parts.length - 1];
  if (blockedFiles.has(base)) return true;
  // Dokumen dan data ekspor di root tidak pernah publik.
  if (parts.length === 1 && /\.(md|csv)$/i.test(base)) return true;
  if (base.startsWith('.env')) return true;
  return false;
}

fs.rmSync(out, { recursive: true, force: true });
let copied = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(root, abs);
    if (isBlocked(rel)) continue;
    if (entry.isDirectory()) walk(abs);
    else if (entry.isFile()) {
      const dest = path.join(out, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(abs, dest);
      copied += 1;
    }
  }
}
walk(root);

for (const required of ['index.html', '404.html', '_redirects', '_headers', 'admin/index.html']) {
  if (!fs.existsSync(path.join(out, required))) {
    throw new Error(`build-cloudflare: ${required} hilang dari dist/`);
  }
}
for (const forbidden of ['server.js', 'package.json', 'tests', 'scripts', 'docs', 'assets/catalogs']) {
  if (fs.existsSync(path.join(out, forbidden))) {
    throw new Error(`build-cloudflare: ${forbidden} tidak boleh ada di dist/`);
  }
}
console.log(`build-cloudflare: ${copied} file publik -> dist/`);
