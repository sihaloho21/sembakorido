const fs=require('fs'),assert=require('assert');
const js=fs.readFileSync('assets/js/script.js','utf8');
const showcase=fs.readFileSync('assets/js/category-showcase.js','utf8');
const css=fs.readFileSync('assets/css/category-showcase.css','utf8');
const index=fs.readFileSync('index.html','utf8');
// Drag mouse: capture sejak pointerdown + cegah drag gambar bawaan browser
assert(js.includes("grid.addEventListener('dragstart'"),'p2 cegah dragstart bawaan');
assert(js.includes('grid.setPointerCapture(event.pointerId)'),'p2 pointer capture');
assert(showcase.includes('function enableTrackDrag(track)'),'drag rail kategori ada');
assert(showcase.includes('enableTrackDrag(track);'),'rail kategori terhubung drag');
assert(showcase.includes("track.addEventListener('dragstart'"),'kategori cegah dragstart bawaan');
assert(showcase.includes('track.setPointerCapture(event.pointerId)'),'kategori pointer capture');
assert(showcase.includes('track.scrollLeft = startScroll - delta;'),'drag menggeser scrollLeft');
assert(css.includes('.category-showcase-track.is-dragging'),'css dragging kategori');
assert(css.includes('scroll-behavior: auto;'),'snap/smooth mati saat drag');
// Riwayat terpusat di showDetail efektif: semua jalur klik tercatat
const second=js.lastIndexOf('function showDetail(p)');
assert(js.slice(second,second+600).includes('rememberRecentlyViewed(p);'),'showDetail mencatat riwayat');
assert(js.includes('const P2_RECENTLY_VIEWED_LIMIT = 12;'),'riwayat maks 12');
assert(js.includes('.filter((item) => item !== id)'),'riwayat tanpa duplikat');
// Versi bump
assert(index.includes('script.min.js?v=20261216f'),'versi script');
assert(index.includes('category-showcase.min.js?v=20261216f'),'versi showcase js');
assert(index.includes('category-showcase.min.css?v=20261216f'),'versi showcase css');
console.log('rail_drag_riwayat_test ok');
