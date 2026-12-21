const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('admin/index.html', 'utf8');
const js = fs.readFileSync('admin/js/admin-script.js', 'utf8');
const bannerJs = fs.readFileSync('admin/js/banner-management.js', 'utf8');
const css = fs.readFileSync('admin/css/admin-style.css', 'utf8');
const blog = fs.readFileSync('admin/blog-manager.html', 'utf8');

// Sidebar Desain A: hijau tua, grup benar berurutan, satu pintu produk/kategori
assert(html.includes('bg-[#14532d]'), 'sidebar hijau tua');
// CSS responsif tidak boleh menimpa hijau tua sidebar dengan slate lama
for (const f of ['admin/css/admin-mobile.css', 'admin/css/hamburger.css', 'admin/css/admin-mobile.min.css', 'admin/css/hamburger.min.css']) {
  const c = fs.readFileSync(f, 'utf8');
  assert(!/background-color:\s*#1e293b/i.test(c), `${f} tidak menimpa sidebar dengan slate`);
  assert(/background-color:\s*#14532d/i.test(c), `${f} sidebar hijau tua`);
}
const groups = ['Ringkasan', 'Katalog', 'Penjualan', 'Kredit & Poin', 'Konten', 'Pengaturan'];
let last = -1;
for (const g of groups) {
  const i = html.indexOf(`sidebar-group-label">${g}<`);
  assert(i > last, `grup ${g} berurutan`);
  last = i;
}
const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
assert(!nav.includes('Produk (halaman penuh)'), 'menu duplikat produk hilang');
assert(!nav.includes('Pengelola Kategori'), 'menu duplikat kategori hilang');
assert(nav.indexOf('data-section="tiered-pricing"') < nav.indexOf('>Penjualan<'), 'Harga Grosir di Katalog');
assert(nav.indexOf('data-section="pesanan"') > nav.indexOf('>Penjualan<'), 'Pesanan di Penjualan');
assert(nav.indexOf('blog-manager.html') > nav.indexOf('>Konten<'), 'Blog di Konten');
assert(nav.indexOf('blog-manager.html') < nav.indexOf('>Pengaturan<'), 'Blog bukan di Pengaturan');

// Istilah Indonesia
for (const bad of ['Bundle Builder', 'Logged in as', 'Apply Penalty', '>Refresh<', '>Next<']) {
  assert(!html.includes(bad), `istilah lama hilang: ${bad}`);
}
assert(html.includes('Pembuat Paket') && html.includes('Masuk sebagai:'));
assert(js.includes("bundle: 'Pembuat Paket'") && js.includes("'credit-ledger': 'Buku Besar Kredit'"));
assert(!blog.includes('Logout') && blog.includes('Keluar'));

// Dropdown kategori terisi saat masuk Produk / buka modal
assert(js.includes("if (sectionId === 'produk') { fetchAdminProducts(); if (allCategories.length === 0) fetchCategories(); }"));
assert(js.includes('function openAddModal() {\n    if (allCategories.length === 0) fetchCategories();'));

// Hash per section + aria
assert(js.includes("history.replaceState(null, '', `#${sectionId}`)"));
assert(js.includes("activeNav.setAttribute('aria-current', 'page')"));
assert(js.includes("knownSections.includes(hashSection)"));
assert(html.includes('id="admin-toast-container"') && html.includes('aria-live="polite"'));

// Dasbor tanpa nol palsu + kartu stok menipis bisa diklik
assert(!/id="stat-stok-menipis"[^>]*>0</.test(html), 'stok menipis bukan 0 palsu');
assert(html.includes('data-action="show-low-stock"'));
assert(js.includes("action === 'show-low-stock'") && js.includes('productLowStockOnly'));

// Dialog hapus menyebut nama + tanpa alert native di admin utama/banner
assert(js.includes('Hapus produk "${nama}"'));
assert(js.includes('Hapus kategori "${nama}"'));
assert(bannerJs.includes('Hapus banner "${nama}"'));
assert(!/\balert\(/.test(js), 'tidak ada alert() admin-script');
assert(!/\balert\(/.test(bannerJs), 'tidak ada alert() banner');

// Toggle toko tampil di mobile + target ikon
assert(!/<div class="flex items-center gap-2 hide-mobile">\s*<span id="store-status-label"/.test(html));
assert(css.includes('min-width: 40px; min-height: 40px'));
assert(js.includes('aria-label="Ubah produk ${safeNameAttr}"'));

console.log('admin_desain_a_test: OK');
