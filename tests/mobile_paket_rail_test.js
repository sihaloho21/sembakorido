// Regresi: paket [CONTOH] mobile 1 baris geser kiri-kanan, desktop grid tetap.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const index = read('index.html');
const css = read('assets/css/uiux-20261215.css');
const minCss = read('assets/css/uiux-20261215.min.css');
const pkg = JSON.parse(read('package.json'));

// Isi kartu/label tidak diubah.
for (const label of ['Paket Sembako [CONTOH]', 'Paket Hemat Keluarga', 'Paket Bulanan Lengkap', 'Paket Parsel Sembako', '[CONTOH] Belum dijual', 'Belum Dijual']) {
  assert.ok(index.includes(label), `isi paket tetap: ${label}`);
}
assert.equal((index.match(/class="uiux-package-card"/g) || []).length, 3, '3 kartu paket');
assert.equal((index.match(/<button type="button" disabled>Belum Dijual<\/button>/g) || []).length, 3, 'tombol paket tetap nonaktif');

// Desktop: grid multi-kolom tetap.
assert.ok(css.includes('.uiux-package-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1rem}'), 'desktop grid paket tetap');
assert.ok(!css.includes('.uiux-package-grid{grid-template-columns:1fr}'), 'mobile tidak lagi 1 kolom memanjang');

// Mobile: rail horizontal scroll-snap, kartu 82% agar berikutnya mengintip.
const rail = css.slice(css.indexOf('Paket [CONTOH] mobile'));
assert.ok(rail.includes('@media (max-width:768px)'), 'rail khusus mobile');
assert.ok(rail.includes('.uiux-package-grid{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;'), 'rail flex geser + snap');
assert.ok(rail.includes('scrollbar-width:none') && rail.includes('.uiux-package-grid::-webkit-scrollbar{display:none}'), 'scrollbar rail tersembunyi');
assert.ok(rail.includes('.uiux-package-card{flex:0 0 82%;scroll-snap-align:start}'), 'kartu 82% snap awal');
assert.ok(/\.uiux-package-grid\{display:flex;[^}]*overflow-x:auto;[^}]*scroll-snap-type:x mandatory/.test(minCss), 'css min memuat rail');
assert.ok(index.includes('uiux-20261215.min.css?v=20261215x'), 'versi css di-bump');
assert.ok(pkg.scripts.test.includes('tests/mobile_paket_rail_test.js'), 'test terdaftar di npm test');

console.log('mobile_paket_rail_test: OK');
