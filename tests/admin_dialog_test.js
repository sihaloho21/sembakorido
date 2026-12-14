const assert = require('node:assert/strict');
const fs = require('node:fs');

// Dialog bawaan browser dapat ter-batal otomatis di sebagian lingkungan,
// sehingga panel admin harus memakai dialog di dalam halaman (AdminDialog).
const scopedFiles = [
    'admin/js/admin-script.js',
    'admin/js/banner-management.js',
    'admin/js/blog-manager.js',
    'category-manager.html'
];

const nativeDialogPattern = /(?:window\s*\.\s*)?(?<![\w.])(?:confirm|prompt)\s*\(/;

for (const file of scopedFiles) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
        source,
        nativeDialogPattern,
        `${file} tidak boleh memakai dialog bawaan browser`
    );
    assert.match(
        source,
        /AdminDialog\.(?:ask|input)\s*\(/,
        `${file} harus memakai AdminDialog`
    );
}

// File minified yang benar-benar dimuat admin/index.html juga harus bersih.
const bannerMinified = fs.readFileSync('admin/js/banner-management.min.js', 'utf8');
assert.doesNotMatch(bannerMinified, nativeDialogPattern, 'banner-management.min.js harus bebas dialog bawaan');
assert.match(bannerMinified, /AdminDialog/, 'banner-management.min.js harus memakai AdminDialog');

// Implementasi dialog: Promise, Escape/backdrop membatalkan, teks aman.
const dialogSource = fs.readFileSync('admin/js/admin-dialog.js', 'utf8');
assert.match(dialogSource, /window\.AdminDialog\s*=/, 'admin-dialog.js harus mengekspos AdminDialog');
assert.match(dialogSource, /ask:\s*function/, 'AdminDialog.ask harus ada');
assert.match(dialogSource, /input:\s*function/, 'AdminDialog.input harus ada');
assert.match(dialogSource, /'Escape'/, 'dialog harus bisa dibatalkan dengan Escape');
assert.match(dialogSource, /event\.target === backdrop/, 'klik backdrop harus membatalkan dialog');
assert.match(dialogSource, /message\.textContent/, 'pesan dialog harus ditampilkan sebagai teks');
assert.doesNotMatch(dialogSource, /\.innerHTML\s*=/, 'dialog tidak boleh menyuntikkan HTML');

// Script dialog harus dimuat sebelum script admin di setiap halaman.
const pageExpectations = [
    ['admin/index.html', 'js/admin-dialog.js', 'js/admin-script.js'],
    ['admin/index.html', 'js/admin-dialog.js', 'js/banner-management.min.js'],
    ['admin/blog-manager.html', 'js/admin-dialog.js', 'js/blog-manager.js'],
    ['category-manager.html', 'admin/js/admin-dialog.js', 'async function saveChanges']
];

for (const [page, dialogScript, laterScript] of pageExpectations) {
    const markup = fs.readFileSync(page, 'utf8');
    const dialogIndex = markup.indexOf(dialogScript);
    const laterIndex = markup.indexOf(laterScript);
    assert.notEqual(dialogIndex, -1, `${page} harus memuat ${dialogScript}`);
    assert.notEqual(laterIndex, -1, `${page} harus memuat ${laterScript}`);
    assert.ok(dialogIndex < laterIndex, `${page}: ${dialogScript} harus dimuat sebelum ${laterScript}`);
}

console.log('admin_dialog_test: OK');
