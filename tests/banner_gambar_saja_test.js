const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('assets/css/uiux-20261215.css','utf8');
const min=fs.readFileSync('assets/css/uiux-20261215.min.css','utf8');
const js=fs.readFileSync('assets/js/promo-banner-carousel.js','utf8');
const index=fs.readFileSync('index.html','utf8');
// Ukuran rekomendasi: mobile 339x160, desktop 88% x 200
assert(css.includes('.promo-carousel-slide{flex:0 0 min(339px,90%)}'),'banner mobile lebar 339px maks 90%');
assert(css.includes('.promo-banner-card--p1,.promo-banner-card--p1 .promo-banner-link{height:160px;min-height:160px}'),'banner mobile tinggi 160px');
assert(css.includes('.promo-carousel-slide{flex:0 0 88%;width:auto;scroll-snap-align:center}'),'banner desktop 88% snap tengah');
assert(css.includes('height:200px;min-height:200px'),'banner desktop tinggi 200px');
// Rail geser scroll-snap, tepi tetangga mengintip
assert(css.includes('overflow-x:auto;scroll-snap-type:x mandatory'),'rail scroll-snap');
assert(css.includes('padding:.25rem calc((100% - min(339px,90%))/2) .6rem'),'padding rail mobile agar tetangga mengintip');
assert(css.includes('padding:.25rem 6% .6rem'),'padding rail desktop agar tetangga mengintip');
assert(js.includes('data-clone="true"')&&js.includes('settleClone'),'clone ujung agar tepi kiri-kanan mengintip');
assert(js.includes('nearestSlideIndex')&&js.includes('updateDots'),'titik mengikuti banner aktif tengah');
// Gambar full saja: tanpa label/judul/keterangan/tombol overlay
assert(css.includes('.promo-banner-card--p1 .promo-banner-image-container{position:absolute;inset:0;width:100%'),'gambar full inset 0');
assert(css.includes('.promo-banner-card--p1 .promo-banner-image{object-fit:cover'),'gambar object-fit cover');
for(const gone of ['promo-banner-caption','promo-banner-eyebrow','promo-banner-title','promo-banner-subtitle','promo-cta-button','promo-banner-ornament']){
  assert(!js.includes(gone),'JS tanpa overlay '+gone);
  assert(!index.includes(gone),'fallback tanpa overlay '+gone);
}
assert(js.includes('aria-label="${ariaLabel}"'),'seluruh banner klik + aria-label judul');
assert(index.includes('aria-label="Gratis Ongkir Radius 500 Meter"'),'fallback aria-label');
// Autoplay + panah desktop kecil di tepi, mobile tanpa panah
assert(js.includes('this.enableAutoRotate();'),'autoplay aktif');
assert(css.includes('.promo-carousel-nav{width:36px;height:36px;min-height:36px'),'panah desktop kecil');
assert(css.includes('.promo-carousel-prev{left:.35rem;right:auto}'),'panah kiri tepi');
assert(css.includes('.promo-carousel-nav{display:none}'),'mobile tanpa panah');
assert(css.includes('.promo-carousel-dot.active{width:24px;height:8px}'),'titik aktif pill');
// Jarak header-banner rapat PR #69 + versi bump + min sinkron
assert(css.includes('#promo-banner-carousel-container{margin-top:.85rem!important}'),'jarak header-banner rapat tetap');
assert(index.includes('uiux-20261215.min.css?v=20261216c'),'versi css di-bump');
assert(index.includes('promo-banner-carousel.min.js?v=20261216c'),'versi js banner di-bump');
assert(min.includes('min(339px,90%)')&&min.includes('height:160px')&&min.includes('height:200px'),'css min memuat ukuran banner');
console.log('banner_gambar_saja_test ok');
