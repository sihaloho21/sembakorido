# Integrasi Katalog Tanpa CORS

## Keputusan arsitektur API — 7 Oktober 2026

Deployment live `paketsembako.com` saat ini menggunakan **GAS-direct** untuk `MAIN_API` dan `ADMIN_API`. Verifikasi publik menunjukkan `https://paketsembako.com/api/products` masih `404`, sehingga route proxy pada `server.js` belum boleh dianggap sebagai endpoint production.

Route `/api/products` dipertahankan sebagai **opsi deployment server** untuk Railway atau host Node yang menjalankan `node server.js`. Frontend production tidak diarahkan ke route tersebut sampai service Node benar-benar dideploy dan smoke test production lulus. Dengan keputusan ini, tidak ada endpoint baru atau default API baru yang diperkenalkan.

Integrasi menggunakan pola **server-to-server**. Browser website kedua hanya memanggil endpoint lokal milik website tersebut, yaitu `/api/products`. Backend sembakorido kemudian mengambil data dari aplikasi fitur-sembako-gemini. Karena request lintas domain berlangsung antarserver, browser tidak memerlukan CORS.

## Alur koneksi

```text
Browser website kedua
        |
        | GET /api/products
        v
Backend website kedua / sembakorido
        |
        | GET ke API fitur-sembako-gemini
        v
fitur-sembako-gemini
```

## Endpoint frontend yang sederhana

```text
GET /api/products
GET /api/products?q=beras
GET /api/products?category=Beras&limit=20&offset=0
```

Endpoint tersebut dirancang melakukan proxy ke:

```text
https://paket-sembako-online-943127658752.asia-southeast1.run.app/api/catalog/products
```

**Verifikasi 7 Oktober 2026:** URL upstream tersebut mengembalikan HTTP `404`. Proxy lokal menerjemahkannya menjadi JSON `CATALOG_UPSTREAM_ERROR`, sehingga route proxy belum dapat dinyatakan siap production. Jangan mengganti path upstream berdasarkan tebakan; tetapkan endpoint resmi dari owner layanan terlebih dahulu.

Frontend cukup menggunakan:

```javascript
const response = await fetch('/api/products?q=beras&limit=20');
const payload = await response.json();
const products = payload.data.items;
```

Tidak perlu menambahkan `mode: 'no-cors'`. Mode tersebut tidak membuat respons JSON dapat dibaca oleh JavaScript.

## Konfigurasi upstream

Jika deployment proxy dipilih, backend sembakorido menggunakan environment variable berikut:

```text
FEATURE_SEMBAKO_API_URL=https://paket-sembako-online-943127658752.asia-southeast1.run.app
```

Jika tidak diatur, URL tersebut digunakan sebagai nilai default. Untuk deployment lain, ubah environment variable tanpa mengubah kode frontend.

## Bentuk respons

```json
{
  "success": true,
  "data": {
    "items": [],
    "total": 0,
    "limit": 20,
    "offset": 0
  }
}
```

Backend proxy menyimpan cache singkat selama 60 detik untuk mengurangi request berulang ke API upstream. API publik upstream tetap read-only dan tidak menyertakan field HPP atau data sensitif.

## Catatan deployment

Setelah service proxy dideploy, uji endpoint pada domain service tersebut, bukan langsung dari browser ke domain fitur-sembako-gemini:

```bash
curl -i 'https://DOMAIN-SEMBAKORIDO/api/products?q=beras&limit=2'
```

Pastikan service sembakorido dapat melakukan koneksi keluar ke URL fitur-sembako-gemini dan environment variable `FEATURE_SEMBAKO_API_URL` telah tersedia pada service tersebut.

## Status acceptance API-01

- [x] Arsitektur production saat ini didokumentasikan sebagai GAS-direct berdasarkan konfigurasi dan response live.
- [x] Proxy `/api/products` memiliki timeout 10 detik, cache 60 detik, dan error schema konsisten jika dipakai pada deployment Node.
- [ ] Upstream katalog resmi terkonfirmasi dan mengembalikan JSON katalog.
- [ ] `/api/products` live pada domain production.
- [ ] Frontend production dipindahkan ke proxy setelah deployment Node dan smoke test disetujui.

## Status 15 Desember 2026 — jalur mati, menunggu upstream resmi

Produksi kini di Netlify; `/api/products` dilayani Netlify Function
(`netlify/functions/products.mjs`) yang meniru proxy `server.js`. Verifikasi
publik 15 Desember 2026:

- Upstream Cloud Run `paket-sembako-online-943127658752.asia-southeast1.run.app`
  masih menjawab `404` kosong, termasuk di root `/` — layanannya tampaknya
  tidak ter-deploy, bukan sekadar path berubah.
- `/api/products` live menjawab `404 CATALOG_UPSTREAM_ERROR` sesuai skema error.
- Tidak ada pemakai nyata di frontend: `assets/js/public-catalog-api.js`
  tidak dimuat halaman mana pun dan `PublicCatalogApi` tidak dipanggil kode
  lain; katalog beranda memakai GAS-direct (66 produk).
- Format yang diharapkan jalur ini (`{success, data:{items,total,limit,offset}}`
  dari aplikasi fitur-sembako-gemini) berbeda dari format GAS, jadi proxy
  **tidak** diarahkan ke GAS — itu mengubah sumber data dan format.

Keputusan yang dibutuhkan: konfirmasi dari pemilik layanan fitur-sembako-gemini
apakah upstream akan dihidupkan kembali (deployment Cloud Run diperbaiki) atau
jalur `/api/products` resmi dipensiunkan. Sampai ada keputusan, jalur ini
dipertahankan apa adanya sebagai opsi, bukan endpoint production.

## Status 15 Desember 2026 — DIPENSIUNKAN atas keputusan RIDO

RIDO meminta rekomendasi terbaik dan menyetujui pelaksanaannya. Rekomendasi:
**pensiunkan**, karena tidak ada pemakai frontend, upstream Cloud Run mati
total, katalog GAS-direct sehat (66 produk), dan menghidupkan kembali Cloud
Run menambah biaya/kompleksitas tanpa manfaat bagi pengunjung.

Yang dihapus pada pensiun ini (reversibel lewat riwayat git):

- Netlify Function `netlify/functions/products.mjs` dan rewrite
  `/api/products` di `netlify.toml` — path itu kini menjawab 404 biasa.
- Klien mati `assets/js/public-catalog-api.js` (terverifikasi tidak dimuat
  halaman mana pun) beserta helper `getPublicCatalogApi*` di
  `assets/js/config.js`.
- Proxy `/api/products` di `server.js` (Railway kini hanya rollback;
  perilaku statis lain dipertahankan), termasuk host Cloud Run dari CSP
  `connect-src` di `server.js` dan `netlify.toml`.
- Tes proxy `tests/netlify_proxy_test.js` dan
  `scripts/test-api-integration.mjs`; `tests/source_block_test.js` kini
  menegaskan jalur ini tetap terhapus dan source tetap terblokir.

Cara menghidupkan kembali bila suatu saat dibutuhkan: pulihkan file-file di
atas dari commit sebelum pensiun (lihat `git log -- docs/PUBLIC_CATALOG_API_INTEGRATION.md`),
tetapkan endpoint upstream resmi dari pemilik layanan fitur-sembako-gemini
(jangan menebak path), deploy ulang layanan upstream, lalu smoke test
`/api/products` sebelum frontend diarahkan ke sana. Bagian-bagian di atas
dokumen ini dipertahankan sebagai catatan sejarah desainnya.
