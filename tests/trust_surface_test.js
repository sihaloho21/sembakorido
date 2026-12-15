const assert = require('node:assert/strict');
const fs = require('node:fs');

// Klaim pemasaran tanpa dukungan data tidak boleh tampil di halaman utama:
// banner fallback hard-coded dan statistik modal Tentang.
const index = fs.readFileSync('index.html', 'utf8');
assert.doesNotMatch(index, /Diskon [Hh]ingga 50%/, 'index.html tidak boleh memuat klaim diskon 50%');
assert.match(index, /Lihat Katalog/, 'banner fallback harus ber-CTA Lihat Katalog');
assert.doesNotMatch(index, />500\+</, 'modal Tentang tidak boleh mengklaim 500+ produk');
assert.doesNotMatch(index, />10rb\+</, 'modal Tentang tidak boleh mengklaim 10rb+ pelanggan');
assert.doesNotMatch(index, /4\.9&#9733;/, 'modal Tentang tidak boleh mengklaim rating 4.9');
assert.match(index, /0899-3370-200/, 'kontak WhatsApp yang benar harus tetap tampil');
assert.match(index, /online@paketsembako\.com/, 'kontak email yang benar harus tetap tampil');

// Placeholder contoh di panel admin juga tidak mencontohkan klaim diskon.
const adminIndex = fs.readFileSync('admin/index.html', 'utf8');
assert.doesNotMatch(adminIndex, /Diskon [Hh]ingga 50%/, 'admin/index.html tidak boleh memuat klaim diskon 50%');

// category-manager.html wajib punya gerbang token admin yang mengalihkan
// ke login admin sebelum data dimuat, dengan kunci storage yang sama
// seperti GASActions.getAdminToken() di assets/js/gas-actions.js.
const categoryManager = fs.readFileSync('category-manager.html', 'utf8');
const gasActions = fs.readFileSync('assets/js/gas-actions.js', 'utf8');
const tokenKeys = [
    'sembako_admin_api_token',
    'sembako_admin_write_token',
    'sembako_admin_token',
    'admin_token',
    'api_token',
    'sembako_api_token',
    'gos_admin_token',
    'gos_api_token'
];
for (const key of tokenKeys) {
    assert.ok(gasActions.includes(`'${key}'`), `gas-actions.js harus mengenal kunci ${key}`);
    assert.ok(categoryManager.includes(`'${key}'`), `gerbang category-manager harus memeriksa kunci ${key}`);
}
assert.match(
    categoryManager,
    /window\.location\.replace\('admin\/login\.html'\)/,
    'tanpa token admin, category-manager harus mengalihkan ke admin/login.html'
);
// Gerbang harus berada di <head>, sebelum body/data produk dirender.
assert.ok(
    categoryManager.indexOf("admin/login.html") < categoryManager.indexOf('<body'),
    'gerbang category-manager harus berjalan sebelum body dimuat'
);

console.log('trust_surface_test: OK');
