// Regresi: nominal ongkir karangan Rp2.000 dihapus (keputusan RIDO 2026-12-15).
// Ongkir gratis radius 500 meter Kota Serang min. belanja Rp50.000; di luar
// radius menyesuaikan, dikonfirmasi toko via WhatsApp. Total perkiraan =
// subtotal saja.
const fs = require('fs');
const assert = require('assert');
const read = (p) => fs.readFileSync(p, 'utf8');
const index = read('index.html');
const script = read('assets/js/script.js');
const min = read('assets/js/script.min.js');

assert.ok(!/fee:\s*2000/.test(script), 'tidak ada fee ongkir 2000');
assert.ok(!index.includes('Ongkos Kirim [CONTOH]'), 'label ongkir bukan [CONTOH]');
assert.ok(index.includes('Ongkos Kirim — dihitung saat konfirmasi WhatsApp (gratis radius 500 meter Kota Serang, min. belanja Rp50.000)'), 'baris ongkir checkout sesuai keputusan');
assert.ok(index.includes('Total Perkiraan (belum termasuk ongkir — bukan tagihan final)'), 'label total perkiraan');
assert.ok(!index.includes('belum termasuk ongkir [CONTOH]'), 'subtotal keranjang tanpa [CONTOH] ongkir');
assert.ok(script.includes("const SHIPPING_FEE_CONFIRM_TEXT = 'Dihitung saat konfirmasi WhatsApp (gratis radius 500 meter Kota Serang, min. belanja Rp50.000)';"), 'teks ongkir konfirmasi WA');
assert.ok(script.includes("label: 'Diantar ke rumah',"), 'label antar ke rumah tanpa [CONTOH]');
assert.ok(script.includes('`*Ongkir:* ${shippingFeeText}\\n`'), 'pesan WA ongkir tanpa nominal karangan');
assert.ok(script.includes('Catatan: ongkir dikonfirmasi toko via WhatsApp'), 'pesan WA catatan ongkir');
assert.ok(!script.includes('area antar, ongkir, dan metode pembayaran [CONTOH] belum final'), 'pesan WA tanpa label contoh lama');
// Bundle termuat ikut diperbarui.
assert.ok(min.includes('Dihitung saat konfirmasi WhatsApp'), 'script.min.js memuat teks ongkir baru');
assert.ok(!/fee:2e3|fee:2000/.test(min), 'script.min.js tanpa fee 2000');
assert.ok(index.includes('script.min.js?v=20261215i'), 'versi script di-bump');
console.log('ongkir_checkout_test: OK');
