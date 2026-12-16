// Regresi: jarak header fixed ke banner/konten pertama rapat (±14-16px).
// Akar lama: homepage-priority-p0 margin-top 5.2rem (83px) di mobile,
// padahal body sudah padding-top setinggi header — jarak dobel.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const index = read('index.html');
const css = read('assets/css/uiux-20261215.css');
const minCss = read('assets/css/uiux-20261215.min.css');
const pkg = JSON.parse(read('package.json'));

// Offset header tetap satu sumber: body padding-top var --header-height.
assert.ok(css.includes('body:has(#main-header){padding-top:var(--header-height)}'), 'offset header tetap');

// Mobile: banner order pertama, margin-top rapat menimpa 5.2rem lama.
const blok = css.slice(css.indexOf('Jarak header ke konten pertama'));
assert.ok(blok.includes('@media (max-width:768px)'), 'aturan mobile ada');
assert.ok(blok.includes('#promo-banner-carousel-container{margin-top:.85rem!important}'), 'mobile banner margin-top .85rem (~14px)');
assert.ok(css.includes('#promo-banner-carousel-container{order:1;'), 'banner tetap urutan pertama mobile');
assert.ok(css.includes('#katalog .uiux-hero{display:none}'), 'hero tetap tersembunyi mobile (tanpa ruang sisa)');

// Desktop: konten pertama (hero) bernapas 1rem di bawah header, tidak menempel.
assert.ok(blok.includes('@media (min-width:769px)'), 'aturan desktop ada');
assert.ok(blok.includes('#katalog{padding-top:1rem}'), 'desktop padding-top 1rem (16px)');

// Desain header/banner tidak diubah.
assert.ok(index.includes('id="main-header"'), 'header tetap');
assert.ok(index.includes('promo-banner-card--p1'), 'banner P1 tetap');
assert.ok(css.includes('linear-gradient(120deg,#14532d,#16a34a)'), 'gradasi banner P1 tetap');

// CSS min + versi + pendaftaran tes.
assert.ok(minCss.includes('#promo-banner-carousel-container{margin-top:.85rem!important}'), 'css min memuat margin mobile rapat');
assert.ok(minCss.includes('#katalog{padding-top:1rem}'), 'css min memuat padding desktop');
assert.ok(index.includes('uiux-20261215.min.css?v=20261216b'), 'versi css di-bump');
assert.ok(pkg.scripts.test.includes('tests/jarak_header_banner_test.js'), 'test terdaftar di npm test');

console.log('jarak_header_banner_test: OK');
