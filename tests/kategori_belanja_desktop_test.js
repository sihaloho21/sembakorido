const fs=require('fs');const assert=require('assert');
const html=fs.readFileSync('index.html','utf8');
const css=fs.readFileSync('assets/css/uiux-20261215.css','utf8');
const minCss=fs.readFileSync('assets/css/uiux-20261215.min.css','utf8');
const js=fs.readFileSync('assets/js/script.js','utf8');
const minJs=fs.readFileSync('assets/js/script.min.js','utf8');
const uiuxJs=fs.readFileSync('assets/js/uiux-20261215.js','utf8');
// Chip kategori + Populer hilang di semua tampilan
for(const s of ['id="category-filters"','category-filter-dock','uiux-search-chips','data-uiux-search','scroll-category','<span>Populer:</span>'])
  assert(!html.includes(s),'beranda tanpa '+s);
assert(!js.includes('category-filters')&&!js.includes('scrollCategoryCarousel'),'js tanpa render chip');
assert(!uiuxJs.includes('data-uiux-search'),'uiux js tanpa handler Populer');
assert(!css.includes('.uiux-search-chips'),'css tanpa chip Populer');
// Kategori Belanja semua tampilan + kartu Semua
assert(html.includes('<section class="klik-kategori"'),'seksi tidak mobile-only');
assert(html.includes('data-klik-category="Semua" aria-pressed="true"'),'kartu Semua aktif awal');
for(const c of ['Mie','Beras','Kebutuhan Dapur','Susu, Olahan &amp; Telur'])
  assert(html.includes(`data-klik-category="${c}" aria-pressed="false"`),'kartu '+c);
assert(css.includes('@media (min-width:769px)')&&css.includes('.klik-kategori{display:block'),'desktop tampil');
assert(css.includes('grid-template-columns:repeat(5,1fr)'),'desktop grid 5 kartu');
assert(css.includes('.klik-kat.active{')&&css.includes('.klik-kat.active::after'),'kartu aktif ditandai');
assert(minCss.includes('.klik-kat.active'),'css min memuat kartu aktif');
// Filter bekerja + sinkron header/sheet
assert(js.includes("closest('[data-klik-category]')")&&js.includes('setCategory(category)'),'klik kartu memfilter');
assert(js.includes('function syncKlikCategoryCards()')&&js.includes('syncKlikCategoryCards();'),'sinkron kartu aktif');
assert(js.includes('syncHeaderCategoryMenuState()')&&js.includes('renderCategoryFilterSheet(categories)'),'header dropdown + sheet tetap');
assert(!js.includes('window.innerWidth >= 768) return'),'Lihat Semua berfungsi di desktop');
assert(html.includes('data-action="open-category-sheet"'),'tombol Lihat Semua ada');
assert(minJs.includes('data-klik-category'),'script min memuat handler kartu');
// Versi cache di-bump
assert(html.includes('uiux-20261215.min.css?v=20261216c'),'versi css');
assert(html.includes('script.min.js?v=20261215s'),'versi script');
assert(html.includes('id="main-header"'),'header tetap');
console.log('kategori_belanja_desktop_test OK');
