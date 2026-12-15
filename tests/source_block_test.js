const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');

// Publish root = repo root: source/internal paths must be force-404'd.
const blocked = [
    '/netlify/*', '/server.js', '/tests/*', '/scripts/*', '/docs/*',
    '/reports/*', '/audits/*', '/sql/*', '/package.json', '/package-lock.json',
    '/railway.json', '/tailwind.config.js', '/fix_loyalty_points.js',
    '/Procfile', '/nginx.conf', '/README.md',
    '/Paket%20Sembako%20-%20products.csv', '/Paket%20Sembako%20-%20settings.csv',
    '/Paket%20Sembako%20-%20tukar_poin.csv'
];
for (const p of blocked) {
    const rule = new RegExp(
        '\\[\\[redirects\\]\\]\\s*\\n\\s*from = "' +
        p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '"\\s*\\n\\s*to = "/404\\.html"\\s*\\n\\s*status = 404\\s*\\n\\s*force = true'
    );
    assert.match(toml, rule, `netlify.toml harus force-404 ${p}`);
}

// /api/products retired 15 Dec 2026: no rewrite/function may remain, and
// the retired client/proxy files must stay deleted.
assert.ok(!toml.includes('from = "/api/products"'), 'rewrite /api/products harus sudah dihapus');
assert.ok(!toml.includes('/.netlify/functions/'), 'tidak boleh ada function endpoint tersisa');
for (const gone of ['netlify/functions/products.mjs', 'assets/js/public-catalog-api.js', 'tests/netlify_proxy_test.js']) {
    assert.ok(!fs.existsSync(path.join(root, gone)), `${gone} harus sudah dihapus`);
}
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
assert.ok(!server.includes('/api/products'), 'proxy server.js harus sudah dihapus');

// /admin must land on the dashboard file. Netlify normalises trailing
// slashes when matching redirects, so to="/admin/" loops on /admin/ itself.
assert.match(
    toml,
    /\[\[redirects\]\]\s*\n\s*from = "\/admin"\s*\n\s*to = "\/admin\/index\.html"\s*\n\s*status = 308\s*\n\s*force = true/,
    'redirect /admin harus ke /admin/index.html'
);
assert.ok(!toml.includes('to = "/admin/"'), 'redirect ke /admin/ menyebabkan loop, jangan dipakai');

// 404 page exists and is not indexable.
const notFound = fs.readFileSync(path.join(root, '404.html'), 'utf8');
assert.ok(notFound.includes('noindex'), '404.html harus noindex');
assert.ok(notFound.includes('href="/"'), '404.html harus menaut beranda');

console.log('source_block_test: OK');
