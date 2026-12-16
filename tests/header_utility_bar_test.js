// Regresi: utility bar header tidak terpotong/tidak sejajar.
// Akar: strip desktop 2rem (homepage-priority-p1.css) vs aturan global
// button,a{min-height:44px} + overflow:hidden di strip.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const index = read('index.html');
const css = read('assets/css/uiux-20261215.css');
const minCss = read('assets/css/uiux-20261215.min.css');

// Isi/urutan utility bar tidak diubah.
const strip = index.slice(index.indexOf('header-top-strip'), index.indexOf('header-main-row'));
for (const label of ['Tentang Paket Sembako', 'Cara Belanja', 'Tukar Poin', 'Hubungi Kami', 'Blog']) {
  assert.ok(strip.includes(label), `utility bar tetap: ${label}`);
}

// Tautan/tombol strip bebas min-height global, setinggi strip, sejajar tengah.
assert.ok(
  css.includes('#main-header .header-top-strip button,#main-header .header-top-strip a{min-height:0;height:100%;display:inline-flex;align-items:center;line-height:1;'),
  'item utility bar min-height 0, inline-flex sejajar',
);
assert.ok(css.includes('#main-header .header-top-strip .flex{align-items:center;height:100%}'), 'grup utility bar sejajar tengah');
assert.ok(minCss.includes('.header-top-strip button') && minCss.includes('min-height:0'), 'css min memuat perbaikan');
assert.ok(index.includes('uiux-20261215.min.css?v=20261216a'), 'versi css di-bump');

console.log('header_utility_bar_test: OK');
