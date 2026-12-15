// Regresi: bagian info status toko/ongkir dihapus dari beranda
// (keputusan RIDO 2026-12-15). Info ongkir/pembayaran tetap di
// checkout, FAQ, Cara Belanja, footer; label [CONTOH] paket tetap.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const index = read('index.html');
const css = read('assets/css/uiux-20261215.css');
const faq = read('faq.html');

// Elemen + teks persis yang diminta hapus tidak ada lagi di beranda.
for (const gone of [
  'uiux-trust', 'uiux-notice', 'uiux-store-status',
  'Status toko: cek katalog untuk ketersediaan',
  'Isi/harga paket masih [CONTOH] belum final',
]) {
  assert.ok(!index.includes(gone), `beranda bersih: ${gone}`);
  assert.ok(!css.includes(gone), `css bersih: ${gone}`);
}
// "Checkout tamu tersedia" tidak lagi di strip beranda (tetap di FAQ).
const heroToPackages = index.slice(index.indexOf('uiux-hero'), index.indexOf('id="paket-contoh"'));
assert.ok(!heroToPackages.includes('Checkout tamu tersedia'), 'strip checkout tamu hilang dari beranda');
assert.ok(faq.includes('Checkout tamu tersedia'), 'FAQ tetap menyebut checkout tamu');

// Info ongkir/pembayaran tetap di checkout (2 blok data-delivery-options).
assert.equal((index.match(/data-delivery-options/g) || []).length, 2, 'ongkir checkout tetap');
assert.ok(index.includes('Pembayaran: COD, transfer, QRIS, e-wallet'), 'pembayaran checkout tetap');
assert.ok(faq.includes('Gratis ongkir radius 500 meter'), 'FAQ tetap ongkir');

// Label [CONTOH] paket tetap; urutan mobile rapi tanpa celah order.
assert.ok(index.includes('Paket Sembako [CONTOH]'), 'paket tetap [CONTOH]');
assert.ok(css.includes('#paket-contoh{order:4}'), 'paket order 4 sesudah kategori');
assert.ok(css.includes('uiux-20261215') === false, 'css tidak memuat nama file sendiri');
assert.ok(index.includes('uiux-20261215.min.css?v=20261215v'), 'versi css di-bump');

console.log('hapus_info_beranda_test: OK');
