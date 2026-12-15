const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const index = fs.readFileSync('index.html', 'utf8');
const script = fs.readFileSync('assets/js/script.js', 'utf8');
const admin = fs.readFileSync('admin/index.html', 'utf8');
const adminScript = fs.readFileSync('admin/js/admin-script.js', 'utf8');
const adminCss = fs.readFileSync('admin/css/admin-style.css', 'utf8');
const p4 = fs.readFileSync('assets/css/homepage-priority-p4.css', 'utf8');

function extractFn(name) {
    const start = script.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `fungsi ${name} ada`);
    let depth = 0;
    for (let i = script.indexOf('{', start); i < script.length; i += 1) {
        if (script[i] === '{') depth += 1;
        if (script[i] === '}') { depth -= 1; if (depth === 0) return script.slice(start, i + 1); }
    }
    throw new Error(name);
}

// Checkout tamu: tidak ada gerbang login di openOrderModal
assert.doesNotMatch(extractFn('openOrderModal'), /Silakan Login atau Daftar/,
    'checkout tidak digerbang login');
assert.match(index, /id="guest-checkout-notice"/, 'notice tamu ada');
assert.match(index, /Checkout sebagai tamu/, 'login dinyatakan opsional');
// PayLater tetap butuh login
assert.match(script, /paylaterInput\.disabled = !isLoggedIn/, 'PayLater tetap wajib login');

// Alamat field wajib + validasi + fokus
assert.match(index, /<label for="customer-address"/, 'label alamat');
assert.match(index, /id="customer-address-error"[^>]*aria-live="polite"/, 'error alamat aria-live');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(extractFn('getOrderAddressValidationMessage'), sandbox);
assert.notEqual(sandbox.getOrderAddressValidationMessage('', 'Antar Kerumah'), '', 'alamat kosong ditolak antar');
assert.notEqual(sandbox.getOrderAddressValidationMessage('Jl. A', 'Antar Kerumah'), '', 'alamat singkat ditolak');
assert.equal(sandbox.getOrderAddressValidationMessage('Jl. Contoh No. 1, Ciruas, Serang', 'Antar Kerumah'), '', 'alamat lengkap diterima');
assert.equal(sandbox.getOrderAddressValidationMessage('', 'Ambil Ditempat'), '', 'ambil di toko tanpa alamat');
assert.match(script, /const order = \['name', 'phone', 'address', 'payment'\]/, 'urutan fokus termasuk alamat');
assert.doesNotMatch(script, /Silakan lengkapi alamat pengiriman terlebih dahulu/,
    'alamat tidak lagi dicek setelah klik kirim');

// Urutan pesanan: dibuat hanya di sendToWA, WA dibuka setelah tercatat,
// gagal = tab ditutup + keranjang utuh
const send = extractFn('sendToWA');
assert.match(send, /window\.open\('', '_blank'\)/, 'tab WA dibuka dalam gestur klik');
assert.ok(send.indexOf('await logOrderToGAS') < send.indexOf('waWindow.location.href = waUrl'),
    'WA diarahkan hanya setelah pesanan tercatat');
assert.ok(send.indexOf('await logOrderToGAS') < send.indexOf('cart = []'),
    'keranjang dikosongkan hanya setelah pesanan tercatat');
assert.match(send, /waWindow\.close\(\)/, 'gagal membuat pesanan menutup tab WA');
assert.match(send, /keranjang Anda tetap utuh/, 'gagal: pelanggan tahu keranjang utuh');
assert.match(script, /Menunggu Konfirmasi WhatsApp/, 'status awal menunggu konfirmasi WA');
assert.doesNotMatch(extractFn('openOrderModal'), /logOrderToGAS/, 'membuka checkout tidak membuat pesanan');

// Switch toko + dashboard
assert.match(adminCss, /#store-closed-toggle:checked \+ \.store-switch \{ background-color: #16a34a/,
    'switch ON hijau eksplisit');
assert.match(adminCss, /translateX\(100%\)/, 'knob ON ke kanan');
assert.match(adminScript, /Promise\.allSettled/, 'dashboard tidak tertahan satu endpoint gagal');
assert.match(admin, /id="stat-total-produk"[^>]*>…</, 'total produk placeholder memuat, bukan 0 palsu');

// Visual + aria
assert.match(p4, /\.promo-banner-caption \{ padding-left: 4\.75rem/, 'caption banner bebas panah');
assert.match(p4, /min-height: calc\(1\.35em \* 2\)/, 'nama produk dua baris penuh');
assert.match(p4, /\.order-dialog__submit\.is-unavailable/, 'submit belum valid tampak nonaktif');
assert.match(script, /control\.setAttribute\('aria-label', `\$\{nextState\.quantity\} item di keranjang`\)/,
    'aria-label jumlah keranjang ikut berubah');
assert.match(adminCss, /aside \.sidebar-item \{ white-space: nowrap; \}/, 'sidebar tidak wrap');

console.log('e2e_findings_test: OK');
