# Batch 3 — Katalog & Konten (2026-12-15)

## Keputusan

1. **Kategori kosong disembunyikan dari chip/menu/sheet.** `getDisplayCategories()`
   hanya menampilkan kategori yang punya ≥1 produk tersedia (tidak
   disembunyikan, stok > 0 termasuk variasi). Promo dan Paket Sembako/Parsel
   (bundle [CONTOH] stok 0) tidak lagi tampil sebagai chip kosong. Urutan
   kategori sheet dipertahankan. URL langsung ke kategori kosong tetap
   dikenali (`getAllCategoryNames()` untuk resolusi rute) dan menampilkan
   keadaan kosong jujur + CTA Lihat Katalog / WhatsApp.
2. **Sidebar kategori yatim dihapus bersih.** Mobile sudah punya bottom sheet
   Kategori, desktop punya menu kategori header, dan chip filter selalu ada.
   Sidebar lama duplikat ketiganya dan tidak punya pemicu UI.
3. **Pencarian/filter/sortir.** Ditambah sortir (relevan, harga terendah/
   tertinggi, nama A–Z; harga tak valid selalu terakhir), hitungan hasil
   `aria-live` di homepage, empty state dengan saran + tombol reset + WA.
   Pencarian kini juga mencocokkan nama kategori; saran pencarian hanya dari
   produk tersedia (sebelumnya produk stok 0/disembunyikan ikut disarankan).
4. **Gambar.** Kartu produk: alt "Foto produk …", width/height 720×540 sesuai
   aspect wrapper 4/3, `onerror` mengganti ke placeholder lokal. Mini-card,
   quick-view, terkait, keranjang, showcase, banner, blog: lazy + dimensi +
   fallback placeholder. Teks publik "Tambahkan gambar promo dari panel
   admin" dan eyebrow "PROMO PILIHAN" diganti netral.
5. **Blog.** Dua artikel statis baru di repo (tanpa harga/klaim final):
   `/blog/cara-menyusun-paket-sembako-bulanan/` dan
   `/blog/tips-cek-stok-dapur/`, canonical/OG benar, tautan internal katalog,
   tampil di blog.html tanpa tergantung GAS. Fallback artikel contoh
   ber-klaim (hemat 30% dll.) saat API gagal dihapus — blog jujur kosong.
   `blog-detail.html` kini punya canonical + og:url yang diperbarui dinamis
   per artikel. Blog lama GoSembako tidak dihidupkan.
6. **Halaman produk statis `/produk/*` (15 halaman).** Risiko harga/stok basi
   nyata (digenerate dari CSV lama). Pilihan aman: `noindex, follow` +
   canonical ke katalog (`https://paketsembako.com/`), structured data
   Product (harga/availability) dihapus, pemberitahuan terlihat bahwa
   harga/stok dapat berubah + CTA katalog/WA. Generator sitemap tidak lagi
   membuat halaman produk dari CSV lama; `sitemap-products.xml` dikosongkan
   (file dipertahankan agar URL lama tidak 404). Regenerasi hanya boleh dari
   data publik terverifikasi.
7. **Sitemap.** akun/transaksi/notifikasi dikeluarkan dari sitemap-pages;
   dua artikel blog statis dimasukkan.

## Masih perlu koordinator utama / admin (data GAS, tidak disentuh batch ini)

- Banner GAS: pastikan CTA mengarah ke katalog/paket yang benar; bila
  menyinggung paket dummy, teks wajib berlabel [CONTOH]; tanpa klaim
  diskon/paket final. Kode fallback banner sudah jujur ke `#katalog`.
- Showcase GAS: kategori kosong kini otomatis tidak dirender; periksa
  konfigurasi showcase agar tidak menunjuk Promo/Paket Sembako sebelum
  isinya final dan berstok.
- Blog GAS: artikel dinamis lama perlu ditinjau isinya (klaim/harga) sebelum
  dianggap final; dua artikel statis di repo bisa disalin ke admin bila mau.
- Bundle [CONTOH] (Hemat/Bulanan/Parsel stok 0): tetap tidak tampil publik
  sampai RIDO memfinalkan isi/harga dan stok diisi.
