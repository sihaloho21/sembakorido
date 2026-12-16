const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const redirects = fs.readFileSync(path.join(root, '_redirects'), 'utf8');
const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8');

// Netlify diputus 16 Des 2026: netlify.toml tidak boleh ada lagi.
assert.ok(!fs.existsSync(path.join(root, 'netlify.toml')), 'netlify.toml sudah dihapus');

// Aturan _redirects Cloudflare valid; blokir source berupa 301 ke /404.html
// karena Cloudflare tidak mendukung rewrite status 404.
const cfRules = new Map();
for (const line of redirects.split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const [src, dst, code] = t.split(/\s+/);
  assert.ok(src && dst && code, `baris _redirects valid: ${line}`);
  assert.ok(['301', '302', '303', '307', '308'].includes(code), `kode didukung Cloudflare: ${line}`);
  assert.ok(line.length <= 1000, 'baris _redirects <= 1000 karakter');
  cfRules.set(src, `${dst} ${code}`);
}
assert.ok(cfRules.size >= 40, 'aturan _redirects terbaca');
assert.equal(cfRules.get('/admin'), '/admin/index.html 308');
assert.equal(cfRules.get('/server.js'), '/404.html 301');
assert.equal(cfRules.get('/produk/*'), '/#katalog 301');

// Header keamanan + cache di _headers.
for (const h of ['Content-Security-Policy-Report-Only', 'Strict-Transport-Security', 'Permissions-Policy', 'X-Content-Type-Options', 'Referrer-Policy']) {
  assert.ok(headers.includes(h), `header ${h} ada`);
}
assert.ok(headers.includes('/*\n'), 'blok header /* ada');
assert.ok(headers.includes('/assets/*\n  Cache-Control: public, max-age=604800, stale-while-revalidate=86400'));
for (const line of headers.split('\n')) {
  assert.ok(line.length <= 2000, 'baris _headers <= 2000 karakter');
}

// Build dist benar-benar mengeluarkan source/CSV dan memuat situs publik.
execFileSync(process.execPath, ['scripts/build-cloudflare.mjs'], { cwd: root, stdio: 'pipe' });
const dist = path.join(root, 'dist');
for (const required of ['index.html', '404.html', '_redirects', '_headers', 'admin/index.html', 'robots.txt']) {
  assert.ok(fs.existsSync(path.join(dist, required)), `dist memuat ${required}`);
}
for (const forbidden of [
  'server.js', 'package.json', 'package-lock.json', 'netlify.toml', 'README.md',
  'tests', 'scripts', 'docs', 'reports', 'audits', 'sql', '.github',
  'Paket Sembako - products.csv', 'Paket Sembako - settings.csv',
]) {
  assert.ok(!fs.existsSync(path.join(dist, forbidden)), `dist tidak memuat ${forbidden}`);
}
const distRoot = fs.readdirSync(dist);
assert.ok(!distRoot.some((f) => /\.(md|csv)$/i.test(f)), 'tidak ada .md/.csv di root dist');

console.log('cloudflare_pages_test: OK');
