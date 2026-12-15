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

// The catalog proxy rewrite must stay intact and unblocked.
assert.match(
    toml,
    /\[\[redirects\]\]\s*\n\s*from = "\/api\/products"\s*\n\s*to = "\/\.netlify\/functions\/products"\s*\n\s*status = 200\s*\n\s*force = true/,
    'rewrite /api/products ke function harus tetap ada'
);
assert.ok(!toml.includes('from = "/.netlify/*"'), 'endpoint function tidak boleh diblokir');

// 404 page exists and is not indexable.
const notFound = fs.readFileSync(path.join(root, '404.html'), 'utf8');
assert.ok(notFound.includes('noindex'), '404.html harus noindex');
assert.ok(notFound.includes('href="/"'), '404.html harus menaut beranda');

console.log('source_block_test: OK');
