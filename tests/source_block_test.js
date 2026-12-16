const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const redirects = fs.readFileSync(path.join(root, '_redirects'), 'utf8');

// Netlify diputus 16 Des 2026 (keputusan RIDO): tidak ada konfigurasi
// Netlify tersisa di repo; produksi Cloudflare Pages.
assert.ok(!fs.existsSync(path.join(root, 'netlify.toml')), 'netlify.toml sudah dihapus');
assert.ok(!fs.existsSync(path.join(root, 'netlify')), 'folder netlify tidak ada');

// Build dist mengeluarkan source; _redirects lapis kedua memblokir
// path source/internal ke /404.html.
const blocked = [
    '/server.js', '/tests/*', '/scripts/*', '/docs/*',
    '/reports/*', '/audits/*', '/sql/*', '/package.json', '/package-lock.json',
    '/railway.json', '/tailwind.config.js', '/fix_loyalty_points.js',
    '/Procfile', '/nginx.conf', '/README.md',
    '/Paket%20Sembako%20-%20products.csv', '/Paket%20Sembako%20-%20settings.csv',
    '/Paket%20Sembako%20-%20tukar_poin.csv'
];
for (const p of blocked) {
    assert.ok(redirects.includes(`${p} /404.html 301`), `_redirects harus memblokir ${p}`);
}

// /api/products retired 15 Dec 2026: no rewrite/function may remain, and
// the retired client/proxy files must stay deleted.
assert.ok(!redirects.includes('/api/products'), 'rewrite /api/products harus sudah dihapus');
for (const gone of ['assets/js/public-catalog-api.js', 'tests/netlify_proxy_test.js']) {
    assert.ok(!fs.existsSync(path.join(root, gone)), `${gone} harus sudah dihapus`);
}
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
assert.ok(!server.includes('/api/products'), 'proxy server.js harus sudah dihapus');

// /admin must land on the dashboard file (308, tanpa loop trailing slash).
assert.ok(redirects.includes('/admin /admin/index.html 308'), 'redirect /admin harus ke /admin/index.html');

// 404 page exists and is not indexable.
const notFound = fs.readFileSync(path.join(root, '404.html'), 'utf8');
assert.ok(notFound.includes('noindex'), '404.html harus noindex');
assert.ok(notFound.includes('href="/"'), '404.html harus menaut beranda');

console.log('source_block_test: OK');
