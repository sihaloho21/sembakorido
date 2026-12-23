// Regresi: pengumuman Natal 2026 di beranda — strip di bawah header,
// auto-sembunyi setelah 27 Des 2026 23.59 WIB, header tidak diubah.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// Posisi: sesudah </header>, di awal <main>, sebelum katalog/banner.
const strip = index.indexOf('id="pengumuman-natal-2026"');
assert.ok(strip > index.indexOf('</header>'), 'strip di bawah header');
assert.ok(strip > index.indexOf('<main id="main-content"'), 'strip di awal main');
assert.ok(strip < index.indexOf('<section id="katalog"'), 'strip sebelum katalog');

// Teks persis keputusan RIDO.
assert.ok(index.includes('Toko TUTUP Jumat 25 Des 2026'), 'teks tutup 25 Des');
assert.ok(index.includes('Buka normal 06.30&ndash;22.00 WIB 24, 26, 27 Des'), 'teks buka normal');

// Auto-sembunyi: default hidden, JS hanya menampilkan s.d. 27 Des 23.59 WIB.
assert.ok(index.includes('id="pengumuman-natal-2026" hidden'), 'default hidden');
assert.ok(index.includes("Date.parse('2026-12-27T23:59:59+07:00')"), 'batas akhir WIB eksplisit');
assert.ok(index.includes('el.hidden = false'), 'JS menampilkan sebelum batas');

// Mobile rapi: font fluid, teks tengah, padding ringkas.
assert.ok(index.includes('font-size:clamp(.8rem,3.6vw,.95rem)'), 'font fluid mobile');
assert.ok(index.includes('text-align:center'), 'teks tengah');

// Header utuh + test terdaftar.
assert.ok(index.includes('id="main-header"'), 'header tetap');
assert.ok(pkg.scripts.test.includes('tests/pengumuman_natal_test.js'), 'test terdaftar di npm test');

console.log('pengumuman_natal_test: OK');
