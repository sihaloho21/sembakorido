// Regresi: label [CONTOH] basi dibersihkan (keputusan RIDO 15 Des 2026).
// Biaya kemasan gratis; label metode antar/ambil/COD/QRIS tanpa [CONTOH];
// FAQ menyebut checkout tamu; PDF katalog musiman tidak ikut build publik.
// Label [CONTOH] paket/Bayar Gajian/poin disengaja dan tidak diubah.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const script = read('assets/js/script.js');
const index = read('index.html');
const faq = read('faq.html');
const build = read('scripts/build-cloudflare.mjs');
const redirects = read('_redirects');
const toml = read('netlify.toml');

// Biaya kemasan gratis, tanpa label basi, tidak menambah total.
assert.ok(index.includes('>Biaya Kemasan</span>'), 'label Biaya Kemasan bersih');
assert.ok(!index.includes('Biaya Kemasan [CONTOH]'), 'tidak ada Biaya Kemasan [CONTOH]');
assert.ok(index.includes('id="payment-summary-packaging"'), 'elemen kemasan ada');
assert.ok(/payment-summary-packaging"[^>]*>Gratis</.test(index), 'nilai kemasan awal Gratis');
assert.ok(script.includes("packagingEl.textContent = 'Gratis';"), 'render kemasan Gratis');
assert.ok(!script.includes("packagingEl.textContent = '[CONTOH] Belum final'"), 'render kemasan lama hilang');
assert.ok(script.includes('const total = subtotal + shippingFee;'), 'total tanpa biaya kemasan');

// Label metode bersih; keterangan antar sesuai keputusan ongkir.
for (const stale of [
  'Diantar Nikomas [CONTOH]',
  'Ambil di toko [CONTOH]',
  'Tunai/COD [CONTOH]',
  'QRIS [CONTOH]',
  '[CONTOH] Area antar belum final',
]) {
  assert.ok(!script.includes(stale), `label basi hilang: ${stale}`);
}
for (const clean of [
  "label: 'Diantar Nikomas',",
  "label: 'Ambil di toko',",
  "label: 'Tunai/COD',",
  "label: 'QRIS',",
]) {
  assert.ok(script.includes(clean), `label bersih ada: ${clean}`);
}
assert.ok(
  script.includes("areaLabel: 'Gratis ongkir radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan'"),
  'areaLabel antar sesuai keputusan'
);

// Label disengaja tetap ada.
assert.ok(script.includes("label: 'Bayar Gajian [CONTOH]',"), 'Bayar Gajian tetap [CONTOH]');
assert.ok(index.includes('Paket Sembako [CONTOH]'), 'paket tetap [CONTOH]');
assert.ok(index.includes('[CONTOH] Aturan poin belum final'), 'poin tetap [CONTOH]');

// FAQ menyebut checkout tamu.
assert.ok(faq.includes('Checkout tamu tersedia'), 'FAQ menyebut checkout tamu');

// PDF katalog musiman dikeluarkan dari build + redirect blokir.
assert.ok(build.includes("'catalogs',"), 'build memblokir assets/catalogs');
assert.ok(build.includes("'assets/catalogs'"), 'build memverifikasi catalogs tidak di dist');
assert.ok(redirects.includes('/assets/catalogs/* /404.html 301'), '_redirects memblokir catalogs');
assert.ok(toml.includes('from = "/assets/catalogs/*"'), 'netlify.toml memblokir catalogs');

console.log('label_basi_test: OK');
