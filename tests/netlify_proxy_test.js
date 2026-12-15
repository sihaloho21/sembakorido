const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Batch D: Netlify padanan proxy /api/products di server.js (Railway).
// Tes statis menegaskan aturan rewrite + function ada dan perilaku server.js
// tidak berubah; tes perilaku menjalankan function dengan mock fetch.

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// --- Statis: netlify.toml ---
const toml = read('netlify.toml');
assert.match(
    toml,
    /\[\[redirects\]\]\s*\n(?:\s*#.*\n)*\s*from = "\/api\/products"\s*\n\s*to = "\/\.netlify\/functions\/products"\s*\n\s*status = 200\s*\n\s*force = true/,
    'netlify.toml harus me-rewrite /api/products (200, force) ke function products'
);
assert.match(
    toml,
    /from = "\/admin"\s*\n\s*to = "\/admin\/"\s*\n\s*status = 308/,
    '/admin harus 308 ke /admin/ seperti server.js'
);
assert.match(toml, /\[functions\]\s*\n\s*directory = "netlify\/functions"/, 'direktori functions eksplisit');
assert.match(toml, /\[build\]\s*\npublish = "\."/, 'publish root tidak berubah');
// Header keamanan statis tetap ada untuk halaman/aset.
for (const header of [
    'Content-Security-Policy-Report-Only',
    'Permissions-Policy',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy'
]) {
    assert.ok(toml.includes(header), `netlify.toml header ${header}`);
}

// --- Statis: perilaku Railway tidak berubah ---
const server = read('server.js');
assert.ok(server.includes("parsedUrl.pathname === '/api/products'"), 'server.js route /api/products');
assert.ok(
    server.includes('/api/catalog/products${query}'),
    'server.js meneruskan query ke /api/catalog/products upstream'
);
assert.match(server, /CATALOG_PROXY_CACHE_SECONDS = 60/, 'server.js cache proxy 60 detik');
assert.match(server, /CATALOG_PROXY_TIMEOUT_MS = 10000/, 'server.js timeout proxy 10 detik');
assert.ok(server.includes("'CATALOG_UPSTREAM_ERROR'"), 'server.js skema error upstream');
assert.ok(server.includes("'CATALOG_UPSTREAM_TIMEOUT'"), 'server.js skema error timeout');
assert.ok(server.includes("'CATALOG_API_UNAVAILABLE'"), 'server.js skema error unavailable');
assert.match(read('railway.json'), /"startCommand": "node server\.js"/, 'railway.json start tidak berubah');

// --- Perilaku function dengan mock fetch ---
async function main() {
    process.env.FEATURE_SEMBAKO_API_URL = 'https://upstream.example.test/';
    const { default: products } = await import(
        pathToFileURL(path.join(root, 'netlify/functions/products.mjs')).href
    );
    assert.equal(typeof products, 'function', 'function mengekspor handler default');

    const calls = [];
    let behaviour = () =>
        new Response(JSON.stringify({ success: true, data: [{ id: 1 }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    global.fetch = async (url, options) => {
        calls.push({ url: String(url), options });
        return behaviour(url, options);
    };
    const req = (suffix, init) =>
        new Request(`https://lustrous-custard-fa4e7c.netlify.app/api/products${suffix}`, init);

    // Sukses: query diteruskan persis, hanya header Accept, tanpa cookie klien.
    let res = await products(req('?q=beras%20premium&limit=2', {
        headers: { Cookie: 'session=rahasia', Authorization: 'Bearer rahasia' }
    }));
    assert.equal(res.status, 200);
    assert.equal(
        calls[0].url,
        'https://upstream.example.test/api/catalog/products?q=beras%20premium&limit=2',
        'query mentah diteruskan verbatim ke upstream (slash env dibuang)'
    );
    assert.deepEqual(calls[0].options.headers, { Accept: 'application/json' });
    assert.ok(calls[0].options.signal instanceof AbortSignal, 'timeout memakai AbortSignal');
    assert.deepEqual(await res.json(), { success: true, data: [{ id: 1 }] });
    assert.equal(res.headers.get('content-type'), 'application/json; charset=UTF-8');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
    assert.equal(res.headers.get('netlify-cdn-cache-control'), 'public, max-age=60');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(res.headers.get('content-security-policy-report-only').includes("default-src 'self'"));

    // Cache 60 detik: query sama tidak memanggil upstream lagi.
    res = await products(req('?q=beras%20premium&limit=2'));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1, 'query sama dilayani dari cache function');

    // Query berbeda = entri cache tunggal diganti, upstream dipanggil lagi.
    res = await products(req('?limit=3'));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2, 'query berbeda memanggil upstream');

    // HEAD: header sama, body kosong.
    res = await products(req('?limit=3', { method: 'HEAD' }));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
    assert.ok(Number(res.headers.get('content-length')) > 0, 'HEAD membawa Content-Length body');

    // Upstream error: body upstream dibuang, skema CATALOG_UPSTREAM_ERROR,
    // status upstream dipertahankan, tidak di-cache.
    behaviour = () => new Response('upstream secret detail', { status: 404 });
    res = await products(req('?limit=404'));
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), {
        success: false,
        error: 'CATALOG_UPSTREAM_ERROR',
        message: 'Catalog upstream request failed'
    });
    assert.equal(res.headers.get('cache-control'), 'no-store');

    // Jaringan gagal: 502 CATALOG_API_UNAVAILABLE.
    // Function mencatat error ke console seperti server.js; diamkan di tes.
    const realConsoleError = console.error;
    console.error = () => {};
    behaviour = () => { throw new TypeError('fetch failed'); };
    res = await products(req('?limit=down'));
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'CATALOG_API_UNAVAILABLE');

    // Timeout (AbortError): 502 CATALOG_UPSTREAM_TIMEOUT.
    behaviour = () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
    };
    res = await products(req('?limit=slow'));
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'CATALOG_UPSTREAM_TIMEOUT');
    console.error = realConsoleError;

    // Method selain GET/HEAD: 405 + Allow, upstream tidak dipanggil.
    const before = calls.length;
    res = await products(req('', { method: 'POST', body: '{}' }));
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    assert.equal(await res.text(), 'Method Not Allowed');
    assert.equal(calls.length, before, 'POST tidak diteruskan ke upstream');

    console.log('netlify_proxy_test: OK');
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
