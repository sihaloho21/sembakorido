const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('assets/css/uiux-20261215.css','utf8');
const min=fs.readFileSync('assets/css/uiux-20261215.min.css','utf8');
const index=fs.readFileSync('index.html','utf8');
// Mobile 329x120 terpusat, menyesuaikan layar lebih sempit
assert(css.includes('#promo-banner-carousel-container{width:329px;max-width:100%;margin-left:auto;margin-right:auto}'),'banner mobile lebar 329px terpusat');
assert(css.includes('.promo-banner-card--p1,.promo-banner-card--p1 .promo-banner-link{height:120px;min-height:120px}'),'banner mobile tinggi 120px');
// Desktop responsif tinggi 150px
assert(css.includes('height:150px;min-height:150px'),'banner desktop tinggi 150px');
// Gambar full memenuhi banner
assert(css.includes('.promo-banner-card--p1 .promo-banner-image-container{position:absolute;inset:0;width:100%'),'gambar full inset 0');
assert(css.includes('.promo-banner-card--p1 .promo-banner-image{object-fit:cover'),'gambar object-fit cover');
// Lapisan hijau transparan sisi kiri + teks kecil di atas tombol kiri bawah
assert(css.includes('linear-gradient(100deg,rgba(20,83,45,.78)'),'lapisan hijau transparan kiri');
assert(css.includes('.promo-banner-card--p1 .promo-banner-caption{position:absolute;left:0;bottom:0'),'caption kiri bawah');
assert(css.includes('.promo-banner-card--p1 .promo-banner-title{color:#fff;font-size:1rem'),'judul kecil desktop');
assert(css.includes('.promo-banner-card--p1 .promo-banner-title{font-size:.82rem}'),'judul kecil mobile ±13px');
assert(css.includes('.promo-banner-card--p1 .promo-banner-subtitle{font-size:.6rem'),'keterangan kecil mobile ±10px');
assert(css.includes('.promo-banner-card--p1 .promo-cta-button{display:inline-block;background:#fff'),'tombol kecil putih');
// Panah pojok kanan atas, titik kecil tetap
assert(css.includes('.promo-carousel-nav{width:44px;height:44px;min-height:44px;opacity:1!important'),'panah desktop 44px');
assert(css.includes('.promo-carousel-nav{width:36px;height:36px;min-height:36px;top:.5rem}'),'panah mobile 36px kanan atas');
assert(css.includes('.promo-carousel-dot.active{width:24px;height:8px}'),'titik aktif pill');
// Jarak header-banner rapat PR #69 dipertahankan
assert(css.includes('#promo-banner-carousel-container{margin-top:.85rem!important}'),'jarak header-banner rapat tetap');
// Fallback statis berlabel kecil + versi bump + min sinkron
assert(index.includes('promo-banner-eyebrow">PAKET SEMBAKO</span>'),'fallback label kecil');
assert(index.includes('uiux-20261215.min.css?v=20261216b'),'versi css di-bump');
assert(min.includes('width:329px')&&min.includes('height:120px')&&min.includes('height:150px'),'css min memuat ukuran banner');
console.log('banner_329_test ok');
