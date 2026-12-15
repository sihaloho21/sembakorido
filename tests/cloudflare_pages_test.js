const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
const redirects = fs.readFileSync(path.join(root, '_redirects'), 'utf8');
const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8');

// Setiap redirect netlify.toml punya padanan _redirects; force-404 menjadi
// 301 ke /404.html karena Cloudflare tidak mendukung rewrite status 404.
const tomlRules = [...toml.matchAll(/from = "([^"]+)"\s*\n\s*to = "([^"]+)"\s*\n\s*status = (\d+)/g)];
assert.ok(tomlRules.length >= 40, 'aturan netlify.toml terbaca');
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
for (const [, src, dst, code] of tomlRules) {
  const expected = `${dst} ${code === '404' ? '301' : code}`;
  assert.equal(cfRules.get(src), expected, `padanan Cloudflare untuk ${src}`);
}
assert.equal(cfRules.get('/admin'), '/admin/index.html 308');
assert.equal(cfRules.get('/server.js'), '/404.html 301');
assert.equal(cfRules.get('/produk/*'), '/#katalog 301');

// Header keamanan + cache sama persis dengan netlify.toml.
for (const m of toml.matchAll(/^\s*((?:Content-Security|Permissions|Strict|X-|Referrer|Cache)[\w-]*) = "([^"]*)"/gm)) {
  assert.ok(headers.includes(`  ${m[1]}: ${m[2]}`), `header ${m[1]} sama dengan netlify.toml`);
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
