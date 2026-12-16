const fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,"..");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const ok=(c,m)=>{if(!c)throw new Error("[p0p1] "+m)};
const index=read("index.html"),script=read("assets/js/script.js"),uiux=read("assets/js/uiux-20261215.js"),css=read("assets/css/uiux-20261215.css");
// P0 header offset dinamis
ok(css.includes("body:has(#main-header){padding-top:var(--header-height)}"),"header offset");
ok(uiux.includes("syncHeaderOffset")&&uiux.includes("--header-height"),"ukur header JS");
ok(css.includes("flex-wrap:nowrap"),"utility bar satu baris");
// P0 total perkiraan + WA konfirmasi
ok(index.includes("Total Perkiraan (belum termasuk ongkir — bukan tagihan final)"),"label total perkiraan");
ok(script.includes("TOTAL PERKIRAAN (BUKAN TAGIHAN FINAL)"),"WA total perkiraan");
ok(script.includes("Jangan membayar sebelum toko mengonfirmasi total final"),"WA jangan bayar dulu");
// P0 lacak -> transaksi saya
ok(index.includes(">Transaksi Saya</a>")&&!index.includes(">Lacak Pesanan</a>"),"transaksi saya");
// P0 bayar gajian contoh + ketentuan
ok(index.includes("Bayar Gajian [CONTOH — syarat belum final]"),"gajian contoh");
ok(index.includes('href="terms.html">Baca ketentuan'),"tautan ketentuan gajian");
// P1 klaim lunak
ok(!index.includes("Estimasi 1–2 hari kerja")&&!index.includes(">Harga Terbaik<"),"klaim tentang lunak");
const cara=read("cara-belanja.html");
ok(!cara.includes("biasanya dalam 1 jam")&&!cara.includes("dikirim otomatis")&&!cara.includes("mengembalikan dana Anda sepenuhnya"),"klaim cara belanja lunak");
// carousel paket selaras
ok(read("assets/js/promo-banner-carousel.js").includes("#paket-contoh"),"carousel ke paket contoh");
// chrome tidak ganda
ok(uiux.includes("hasHeader && hasFooter"),"chrome dedupe");
// blog hitungan statis+dinamis + meta
const blog=read("blog.html");
ok(blog.includes("allPosts.length + staticCount"),"blog total statis+dinamis");
ok((blog.match(/data-static-article/g)||[]).length>=2&&blog.includes("15 Desember 2026"),"blog kartu meta");
for(const slug of ["cara-menyusun-paket-sembako-bulanan","tips-cek-stok-dapur"]){
  const a=read(`blog/${slug}/index.html`);
  ok(a.includes("Artikel Terkait")&&a.includes("uiux-20261215"),`artikel ${slug} chrome+terkait`);
}
// poin selaras
ok(read("assets/js/payment-logic.js").includes("tanpa poin pecahan"),"poin tanpa pecahan");
ok(script.includes("rewardPoints >= 1"),"badge poin hanya >=1");
// format harga, qty, di sini, 404
ok(index.includes("Rp150.000")&&!index.includes("Rp 150.000"),"format harga paket");
ok(!index.includes(">Qty<")&&index.includes(">Jumlah</p>"),"qty jadi jumlah");
ok(index.includes("di sini...")&&!index.includes("disini"),"di sini");
ok(!read("404.html").includes("[CONTOH]"),"404 tanpa contoh");
// pencarian + rekomendasi
ok(index.includes('id="search-clear"')&&uiux.includes("wireSearchClear"),"tombol hapus pencarian");
ok(script.includes("is-searching")&&css.includes("body.is-searching #category-showcase"),"rail sembunyi saat cari");
ok(script.includes("if (!viewed.length || !recommendations.length)"),"rekomendasi hanya riwayat");
// PIN
const akun=read("akun.html");
ok(akun.includes('id="login-pin"')&&akun.includes('autocomplete="current-password"'),"pin login attrs");
ok(uiux.includes("wirePinToggles")&&uiux.includes("Tampilkan PIN"),"toggle pin");
// halaman yatim + redirect + sitemap
for(const f of ["promo_katalog.html","admin_katalog.html","product-card-structured-tailwind.html"])
  ok(!fs.existsSync(path.join(root,f)),f+" dihapus");
ok(!fs.existsSync(path.join(root,"produk")),"produk lama dihapus");
const redirects=read("_redirects");
for(const from of ["/produk/*","/promo_katalog.html","/admin_katalog.html","/product-card-structured-tailwind.html"])
  ok(redirects.includes(from+" "),"redirect "+from);
ok(!fs.existsSync(path.join(root,"netlify.toml")),"netlify.toml dihapus");
ok(!read("sitemap-pages.xml").includes("promo_katalog"),"sitemap tanpa promo");
ok(index.includes('href="mailto:online@paketsembako.com"'),"mailto footer");
console.log("p0p1_audit_test: OK");
