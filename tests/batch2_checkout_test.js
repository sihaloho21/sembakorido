const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const index = fs.readFileSync('index.html', 'utf8');
const script = fs.readFileSync('assets/js/script.js', 'utf8');
const admin = fs.readFileSync('admin/index.html', 'utf8');
const adminScript = fs.readFileSync('admin/js/admin-script.js', 'utf8');
const caraBelanja = fs.readFileSync('cara-belanja.html', 'utf8');

// --- Form checkout terlihat, error aria-live, fokus field pertama ---
assert.match(index, /<label for="customer-name"/, 'label nama terlihat');
assert.match(index, /<label for="customer-phone"/, 'label WhatsApp terlihat');
assert.match(index, /id="customer-name-error"[^>]*aria-live="polite"/, 'error nama aria-live');
assert.match(index, /id="customer-phone-error"[^>]*aria-live="polite"/, 'error telepon aria-live');
assert.match(index, /id="payment-method-error"[^>]*aria-live="polite"/, 'error pembayaran aria-live');
assert.doesNotMatch(index, /id="customer-(name|phone)" tabindex="-1"/, 'field pemesan tidak tersembunyi');
assert.match(script, /focusOrderField\(validationState\.firstInvalidField\)/, 'fokus ke field salah pertama');
// CTA tidak di-disable hanya karena form invalid, agar klik memicu error+fokus.
assert.doesNotMatch(script, /sendButton\.disabled = !validationState\.isValid/, 'CTA checkout tetap bisa diklik untuk validasi');

// --- Validasi telepon Indonesia (fungsi asli diekstrak & dijalankan) ---
function extractFn(name) {
    const start = script.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `fungsi ${name} ada`);
    let depth = 0;
    for (let i = script.indexOf('{', start); i < script.length; i += 1) {
        if (script[i] === '{') depth += 1;
        if (script[i] === '}') { depth -= 1; if (depth === 0) return script.slice(start, i + 1); }
    }
    throw new Error(`fungsi ${name} tidak tertutup`);
}
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(`${extractFn('normalizePhoneNumber')}\n${extractFn('getOrderPhoneValidationMessage')}`, sandbox);
for (const ok of ['08993370200', '0899-3370-200', '+628993370200', '628993370200', '8993370200']) {
    assert.equal(sandbox.getOrderPhoneValidationMessage(ok), '', `nomor valid diterima: ${ok}`);
}
for (const bad of ['', '1234567890', '02112345678', '08123', '089933702000000', 'abcdefghij', '0800000000']) {
    assert.notEqual(sandbox.getOrderPhoneValidationMessage(bad), '', `nomor invalid ditolak: ${bad}`);
}

// --- Total konsisten, tanpa gratis ongkir karangan ---
assert.doesNotMatch(script, /total >= 100000/, 'tidak ada aturan gratis ongkir >=100rb');
assert.doesNotMatch(script, /shippingFee > 0 \? shippingFee : 5000/, 'tidak ada ongkir fallback 5000');
assert.doesNotMatch(script, /'Gratis!'/, 'tidak ada klaim Gratis! di checkout');
assert.doesNotMatch(index, /Gratis!|tanpa biaya/, 'tidak ada klaim gratis di markup checkout');
assert.doesNotMatch(script, /fee: 2000/, 'tidak ada nominal ongkir karangan Rp2.000');
assert.match(script, /SHIPPING_FEE_CONFIRM_TEXT/, 'ongkir dihitung saat konfirmasi WhatsApp');
assert.match(script, /const total = subtotal \+ shippingFee;/, 'total perkiraan = subtotal (fee 0)');
assert.match(index, /Total Perkiraan \(belum termasuk ongkir — bukan tagihan final\)/, 'total berlabel belum termasuk ongkir');
assert.match(script, /\*Subtotal:\*/, 'pesan WA memuat subtotal');
assert.match(script, /TOTAL PERKIRAAN/, 'pesan WA memuat total sementara');
assert.match(script, /wa\.me\/628993370200\?text=/, 'CTA WA ke nomor benar dengan pesan terisi');

// --- Kejelasan dummy [CONTOH] ---
assert.match(index, /\[CONTOH\][^\n<]*belum final/i, 'index menandai dummy belum final');
assert.match(script, /Bayar Gajian \[CONTOH\]/, 'script menandai Bayar Gajian contoh');
assert.match(index, /Gratis ongkir radius 500 meter Kota Serang untuk belanja minimal Rp50\.000/,
    'notice ongkir keputusan toko di checkout');
assert.match(index, /COD, transfer, QRIS, e-wallet — detail dikonfirmasi via WhatsApp/,
    'metode pembayaran keputusan toko di checkout');
assert.match(caraBelanja, /Gratis ongkir radius 500 meter Kota Serang untuk belanja minimal Rp50\.000/, 'cara-belanja ongkir final');
assert.doesNotMatch(caraBelanja, /1–2 hari kerja|BCA, BRI|Bayar tunai saat barang tiba/,
    'cara-belanja tidak menjanjikan estimasi/metode belum final');
assert.doesNotMatch(admin, /info@sembako\.com|value=\"08123456789\"|area Jakarta/,
    'default admin tidak memuat kontak/area dummy salah');
assert.match(admin, /online@paketsembako\.com/, 'email admin benar');
assert.match(admin, /id="settings-delivery-options"[^>]*>Gratis ongkir radius 500 meter Kota Serang/,
    'opsi pengiriman admin terhubung dan berisi keputusan toko');

// --- Status toko: satu sumber kebenaran store_closed, publik menghormati tutup ---
assert.match(adminScript, /upsertSetting\('store_closed'/, 'admin menulis settings store_closed');
assert.match(adminScript, /toggle\.checked = !isClosed;/, 'switch admin ON = toko buka');
assert.match(adminScript, /const isClosed = !toggle\.checked;/, 'toggle admin membalik switch ke store_closed');
assert.match(admin, /Toko buka: ON berarti toko buka, OFF berarti toko tutup/, 'label switch admin jelas');
assert.doesNotMatch(script, /showStoreWarning\(\(\) => \{\s*proceed(AddToCart|DirectOrder)/,
    'tidak ada bypass lanjutkan pesanan saat toko tutup');
for (const fn of ['addToCart', 'directOrder', 'openOrderModal', 'sendToWA']) {
    const body = extractFn(fn);
    assert.match(body, /isStoreClosedNow\(\)/, `${fn} memeriksa status toko`);
    assert.match(body, /showStoreClosedNotice/, `${fn} memberi pesan toko tutup`);
}
assert.match(extractFn('updateQty'), /delta > 0 && isStoreClosedNow\(\)/, 'tambah qty diblokir saat tutup');
assert.match(index, /data-store-closed-notice/, 'notice toko tutup di keranjang/checkout');
assert.doesNotMatch(index, /Pesanan Anda akan kami terima|akan diproses setelah toko kembali buka/,
    'tidak menjanjikan pesanan diterima saat tutup');

// --- Keranjang kosong / stok 0 tidak bisa checkout ---
assert.match(script, /knownStock <= 0/, 'item stok 0 dikeluarkan dari pesanan');
assert.match(extractFn('openOrderModal'), /cart\.length === 0/, 'checkout keranjang kosong dicegah');
assert.match(script, /getOrderItemsForPayMethod\(getSelectedPayMethodValue\(\)\)\.length === 0/,
    'kirim WA tanpa item bisa-dipesan dicegah');

// --- Kepercayaan: tidak ada notifikasi pembelian palsu ---
assert.doesNotMatch(script, /baru saja membeli/, 'tidak ada social proof palsu');
assert.match(script, /notifikasi pembelian palsu/, 'loop notifikasi palsu dinonaktifkan secara eksplisit');

console.log('batch2_checkout_test: OK');
