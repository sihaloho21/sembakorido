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
assert.ok(index.includes('<span class="payment-summary-label text-sm text-gray-600">Ongkos Kirim</span>'), 'label ongkir singkat');
assert.ok(index.includes('id="payment-summary-shipping" class="payment-summary-value text-sm font-bold text-gray-800">Dikonfirmasi toko</span>'), 'nilai ongkir singkat Dikonfirmasi toko');
assert.ok(index.includes('id="payment-summary-shipping-note"'), 'keterangan ongkir baris kecil lebar penuh');
assert.ok(index.includes('Dihitung saat konfirmasi WhatsApp — gratis radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan.'), 'keterangan ongkir sesuai keputusan');
assert.ok(script.includes("shippingEl.textContent = isPickup ? 'Rp0 (ambil di toko)' : 'Dikonfirmasi toko';"), 'render nilai ongkir singkat');
assert.ok(script.includes("shippingEl.className = 'payment-summary-value text-sm font-bold text-gray-800';"), 'kelas tata letak nilai ongkir dipertahankan');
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
assert.ok(index.includes('script.min.js?v=20261215o'), 'versi script di-bump');
console.log('ongkir_checkout_test: OK');
