const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('assets/css/homepage-priority-p2.css','utf8');
const min=fs.readFileSync('assets/css/homepage-priority-p2.min.css','utf8');
const js=fs.readFileSync('assets/js/script.js','utf8');
const index=fs.readFileSync('index.html','utf8');
// Akar masalah: induk flex/grid tanpa min-width:0 melebar selebar isi,
// terpotong overflow-x:clip halaman, rail tak punya overflow internal.
assert(css.includes('.p2-personalized-sections { display:grid; gap:1rem; margin-bottom:1.35rem; min-width:0; max-width:100%; }'),'induk seksi min-width:0');
assert(css.includes('min-width:0; max-width:100%; }'),'rail min-width:0');
// Rail geser semua ukuran, bukan hanya mobile
assert(css.includes('.p2-product-rail__grid { display:flex; overflow-x:auto;'),'rail flex overflow-x auto');
assert(css.includes('scroll-snap-type:x proximity'),'scroll-snap rail');
assert(css.includes('overscroll-behavior-x:contain'),'overscroll tertahan di rail');
assert(css.includes('.p2-product-rail__grid::-webkit-scrollbar { display:none; }'),'scrollbar tersembunyi');
assert(!css.includes('grid-template-columns:repeat(6'),'grid desktop 6 kolom dihapus');
// Kartu berikutnya mengintip di desktop, ukuran mobile tetap
assert(css.includes('flex:0 0 calc((100% - 5 * .65rem) / 6.35)'),'kartu desktop 6.35 agar mengintip');
assert(css.includes('.p2-mini-card { flex:0 0 8.8rem; }'),'kartu mobile 8.8rem');
// Cukup produk agar benar-benar ada yang digeser
assert(js.includes('const P2_RECENTLY_VIEWED_LIMIT = 12;'),'terakhir dilihat maks 12');
assert(js.includes('}).slice(0, 12);'),'rekomendasi 12 produk');
// Drag desktop + tahan klik sesudah drag, klik detail tetap ada
assert(js.includes('function enableP2RailDrag(grid)'),'drag rail desktop');
assert(js.includes("grid.dataset.railDragBound = 'true'"),'drag terikat sekali');
assert(js.includes('event.stopPropagation();'),'klik sesudah drag ditahan');
assert(js.includes('document.querySelectorAll(\'.p2-product-rail__grid\').forEach(enableP2RailDrag);'),'kedua rail terhubung drag');
assert(js.includes('data-action="show-detail"'),'klik kartu membuka detail tetap');
// Versi bump + min sinkron
assert(index.includes('homepage-priority-p2.min.css?v=20261216d'),'versi css p2 di-bump');
assert(index.includes('script.min.js?v=20261216d'),'versi script di-bump');
assert(min.includes('overflow-x:auto')&&min.includes('min-width:0'),'css min memuat rail geser');
console.log('rail_pilihan_rekomendasi_test ok');
