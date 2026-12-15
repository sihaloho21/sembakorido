const fs = require('fs');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
const read = (p) => fs.readFileSync(p, 'utf8');
const index = read('index.html'), script = read('assets/js/script.js'), uiux = read('assets/js/uiux-20261215.js');
const css = read('assets/css/uiux-20261215.css'), blog = read('blog.html'), nf = read('404.html');
const admin = read('admin/index.html'), login = read('admin/login.html'), adminJs = read('admin/js/admin-script.js');
// A
assert(index.includes('uiux-hero') && index.includes('Lihat Paket') && index.includes('Belanja Satuan'), 'hero package-first');
assert((index.match(/uiux-package-card/g) || []).length >= 3 && index.includes('[CONTOH] Belum dijual'), 'kartu paket contoh');
assert(!index.includes('uiux-trust') && !index.includes('uiux-notice'), 'info status/ongkir beranda dihapus (keputusan RIDO)');
// B
assert(!index.includes('/kategori/mie-instan') && index.includes('href="transaksi.html"'), 'tautan footer bekerja');
assert(!index.includes('2026 <span class="text-green-400 font-semibold">Paket Sembako</span> -'), 'footer copyright');
assert(blog.includes('id="hero-total">2<'), 'blog hitungan');
assert(nf.includes('/#katalog') && nf.includes('WhatsApp'), '404 bermanfaat');
assert(css.includes('.header-auth-button-primary') && css.includes('#15803d'), 'hijau primer');
// C
assert(script.includes('product-card-unit') && !script.includes('+ Keranjang') && script.includes('aria-label="Tambah ke Keranjang"'), 'kartu katalog');
assert(script.includes('poin rewards'), 'badge poin berlabel aksesibel');
assert(!index.includes('data-uiux-search') && index.includes('Kategori Belanja'), 'chip Populer dihapus, fungsi ke Kategori Belanja');
// D
assert(index.includes('order-summary-lines') && index.includes('checkout-cta-reason'), 'ringkasan + alasan CTA');
assert(uiux.includes('gosembako_user') && uiux.includes('Khusus akun terdaftar'), 'kredit khusus akun');
assert(uiux.includes('Alamat utama'), 'alamat contoh dibersihkan');
assert(!script.includes('Total QTY'), 'QTY diganti');
// E
assert(admin.includes('sidebar-group-label') && admin.includes('Akun Kredit') && !admin.includes('Credit Accounts'), 'sidebar admin');
assert(login.includes('Token Admin') && login.includes('toggle-token-visibility'), 'login token tersamar');
assert(adminJs.includes('AdminDialog.ask(confirmMsg)'), 'konfirmasi toggle toko');
// F
assert(css.includes('min-height:44px') && css.includes(':focus-visible'), 'target sentuh + fokus');
assert(css.includes('@media (max-width:768px)') && css.includes('@media (max-width:400px)'), 'responsif');
console.log('uiux_batch_test: OK');
