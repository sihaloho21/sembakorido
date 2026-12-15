// Batch 5 performa & polish: beranda memuat aset minify, satu h1,
// gambar status lazy, kontras teks kecil, cache header aset statis.
// Catatan: konversi GIF/logo biner tidak bisa lewat konektor GitHub
// (UTF-8 saja), jadi optimasi biner ditunda; GIF status sudah lazy
// dan tidak dimuat di beban awal beranda.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('index.html', 'utf8');
const script = fs.readFileSync('assets/js/script.js', 'utf8');
const toml = fs.readFileSync('netlify.toml', 'utf8');

// Satu h1 di beranda (judul maintenance turun jadi h2).
assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'beranda harus tepat satu h1');
assert.ok(html.includes('<h2 id="homepage-maintenance-title"'), 'judul maintenance h2');

// Semua script lokal beranda versi minify.
const scriptSrcs = [...html.matchAll(/<script src="(assets\/js\/[^"]+)"/g)].map((m) => m[1]);
assert.ok(scriptSrcs.length >= 13, 'script beranda terdaftar');
for (const src of scriptSrcs) {
    assert.ok(src.includes('.min.js'), `script belum minify: ${src}`);
    assert.ok(fs.existsSync(src.split('?')[0]), `file minify hilang: ${src}`);
}

// Stylesheet lokal beranda versi minify.
const cssHrefs = [...html.matchAll(/<link rel="stylesheet" href="(assets\/css\/[^"]+)"/g)].map((m) => m[1]);
assert.ok(cssHrefs.length >= 10, 'stylesheet beranda terdaftar');
for (const href of cssHrefs) {
    assert.ok(href.includes('.min.css'), `css belum minify: ${href}`);
    assert.ok(fs.existsSync(href.split('?')[0]), `file css minify hilang: ${href}`);
}

// Gambar status dimuat lazy dengan dimensi.
assert.ok(script.includes('loading="lazy" decoding="async" width="32"'), 'gambar status lazy');

// Kontras teks kecil di latar terang.
assert.ok(!html.includes('text-[10px] text-gray-400'), 'teks 10px gray-400 kontras rendah');
assert.ok(html.includes('text-[10px] text-gray-600'), 'teks 10px gray-600');

// Cache header aset statis, HTML tidak ikut ter-cache lama.
assert.ok(toml.includes('for = "/assets/*"'), 'cache header /assets/*');
assert.ok(toml.includes('max-age=604800'), 'cache aset 7 hari');

console.log('batch5_performa_test: OK');
