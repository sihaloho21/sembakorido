# Batch 4 — Backend GAS: patch siap tempel + runbook

Status: **patch disiapkan di repo, GAS live BELUM diubah.** Frontend sudah
kompatibel dua arah (mencoba `bulk_update`, fallback otomatis ke update
satu-satu), jadi urutan deploy bebas: frontend dulu aman, GAS menyusul.

## 1. Identifikasi dari repo (2026-12-15)

- Deployment GAS yang dipakai frontend: satu URL yang sama untuk
  `MAIN_API` dan `ADMIN_API` di `assets/js/config.js`
  (`https://script.google.com/macros/s/AKfycbwDmh_cc-J9c0cuzcSThFQBdiZ7lpy3oUjDENZhHW-4UszuKwPB20g6OeRccVsgvp79hw/exec`).
  URL ini publik di frontend; bisa ditimpa per-browser lewat localStorage
  (`sembako_main_api_url` / `sembako_admin_api_url`).
- Format request:
  - Baca: `GET ?sheet=<sheet>` (array baris) atau `GET ?action=<public_*>`.
    Admin menyertakan `token` di query untuk sheet sensitif.
  - Tulis: `POST` FormData field `json` berisi
    `{action, sheet, id?, data?, token, admin_token, role, admin_role}`
    (menghindari CORS preflight). Respons JSON; error berbentuk
    `{error, message?}`.
- Action yang dipanggil frontend (non-minified):
  - Publik/GET: `public_store_status`, `public_category_showcase_config`,
    `public_promo_flyers`, `public_login`, `public_user_profile`,
    `public_user_points`, `public_points_check`, `public_user_orders`,
    `public_user_notifications`, `public_referral_config`,
    `public_referral_history`, `public_claim_history`,
    `public_rewards_catalog`, `public_paylater_config`,
    `public_paylater_summary`, `public_paylater_invoices`,
    `public_paylater_invoice_detail`, `search` (`?sheet=tukar_poin&action=search&id=…`).
  - POST publik: `create` (orders/users/claims), `claim_reward`,
    `attach_referral`, `public_update_profile`,
    `public_mark_notification_read`, `public_mark_all_notifications_read`.
  - POST admin: `create`/`update`/`delete` generik per sheet,
    `category_tree_save`/`category_tree_delete` (wajib `sheet:'categories'`),
    `upsert_setting`, `admin_ping` (verifikasi login; backend lama menjawab
    "Invalid action" setelah auth lolos dan frontend menganggap itu sukses),
    `promo_governance_*` (8 action), paylater/credit (`credit_account_*`,
    `credit_invoice_*`, `credit_limit_from_profit`,
    `process_paylater_limit_from_orders`, scheduler paylater,
    `run_paylater_*`, `get_paylater_*`), referral admin
    (`evaluate_referral`, `sync_referral_order_status`,
    `notify_referral_alert`).
- Titik baca katalog: beranda `assets/js/script.js` →
  `ApiService.get('?sheet=products')` + `?sheet=categories` (cache browser
  5 menit, tapi GAS tetap membaca full sheet tiap cache-miss);
  banner `?sheet=banners`; admin `buildAdminGetUrl(sheet)` dengan token.
- Titik bulk edit admin saat ini (pengulangan update satu-satu):
  `admin/js/admin-script.js` → `saveBulkEditedProducts()` (edit massal
  per-baris) dan `applyBulkProductUpdate()` (satu field untuk banyak
  produk). Keduanya kini lewat `GASActions.bulkUpdateWithFallback`.
  Bulk delete/create masih satu-satu (di luar cakupan batch ini).

## 2. Diff salinan `docs/*.gs` di repo vs live — risiko menimpa

| File | Baris | Catatan |
|---|---|---|
| `gas_v62_referral_hardening.gs` | 6.386 | Header "Version 7.1", tanpa `public_store_status` |
| `gas_v63_blog_support.gs` | 6.689 | + blog, `public_store_status`, `public_promo_flyers` |
| `gas_v71_blog_support_latest.gs` | 6.689 | **Identik byte-per-byte** dengan v63 |
| `gas_v71_category_showcase_merged.gs` | 6.790 | v63 + `public_category_showcase_config` — salinan repo termutakhir |
| `gas_v64_category_showcase.gs` | 119 | Patch kecil, bukan backend utama |
| `update_category_showcase_images.gs` | 215 | Utilitas sekali jalan |
| `deploy_promo_flyers_schema.gs` | 186 | Skema promo flyers |

Live: `Gas_V6.2.gs` ±7.225 baris, 16 file, versi 196. Salinan repo
termutakhir (6.790 baris) **tertinggal ±435 baris** dan TIDAK memuat fitur
yang sudah dipakai frontend live: `category_tree_save/delete`,
`promo_governance_*`, `admin_ping`. `public_store_status`/`store_closed`
sudah ada sejak v63. Tidak ada `bulk_update` di salinan mana pun;
`CacheService` sudah dipakai untuk sesi/cooldown, bukan katalog.

**Risiko: menempel salinan repo ke live akan menghapus category tree,
promo governance, dan admin ping. DILARANG.** Patch batch ini karena itu
berbentuk file baru aditif + 4 hook kecil, tanpa menyentuh fungsi lama.

## 3. Isi patch (`gas_batch4_patch.gs`, file baru di proyek GAS)

a. **Cache katalog** `CacheService` TTL 180 dtk, kunci berversi
   `batch4:v1:catalog:<sheet>:g<generasi>:<chunk>` (chunk 90KB, batas
   CacheService 100KB). Hanya GET publik full-sheet `products` /
   `categories` / `banners` tanpa token dan tanpa filter. Data
   pribadi/pesanan/token tidak pernah di-cache; request admin (bertoken)
   selalu baca segar. Invalidasi = naikkan generasi di Script Properties
   pada setiap write produk/kategori/bundle(baris products)/banner/
   `upsert_setting`/`category_tree_*`/`promo_governance_*`, dilakukan
   sebelum write (gagal write = cache dingin saja). Perlindungan race:
   hasil baca tidak disimpan bila generasi berubah selama baca atau ada
   write katalog <5 dtk sebelumnya; sisa risiko basi terikat TTL 180 dtk.

b. **`bulk_update` sejati**: auth memakai guard doPost yang sudah ada
   (token master wajib; role guard mengikuti setting lama). Allowlist
   sheet `products` saja, maks 100 item, allowlist field
   (`nama,harga,harga_coret,stok,kategori,deskripsi,gambar,variasi,grosir`),
   validasi numerik, id duplikat ditolak per-item, satu kali baca sheet,
   tulis hanya baris berubah (blok berurutan digabung), dibungkus
   `withScriptLock`. Respons per-item `{id, success, affected|error}` +
   ringkasan `updated/failed`; tanpa `error` level atas untuk kegagalan
   per-item. Idempoten: nilai absolut; `request_id` opsional → hasil
   di-cache 10 menit dan replay tidak menulis ulang.

c. **Role tahap 1 (tanpa mengunci)**: role tak dikenal hanya dicatat
   `Logger.log`, request tetap jalan. Role kosong pada write sensitif
   ditolak **hanya** bila Script Property `BATCH4_REJECT_EMPTY_ROLE=true`
   (default mati). Frontend admin selalu mengirim role setelah login
   (`login-script.js` menetapkan role, default `superadmin`), tetapi sesi
   lama bisa kosong — aktifkan hanya setelah log bersih. Role guard penuh
   (`admin_role_enforce`) tidak diubah.

## 4. Runbook untuk koordinator utama (browser GAS)

Prasyarat: akses editor proyek "GoSembako Referral", token admin tersedia
untuk uji (jangan tampilkan/simpan token di chat/repo).

1. **Cadangan versi bernama**: Deploy → Manage deployments → catat
   deployment yang URL-nya sama persis dengan URL frontend di §1
   (deployment aktif lain jangan disentuh dulu). Buat versi cadangan:
   Deploy → New deployment TIDAK dipakai; gunakan
   "Manage deployments → Edit (deployment frontend) → Version: New version"
   hanya di langkah 5. Untuk cadangan, simpan salinan kode: File →
   Make a copy proyek (nama `GoSembako Referral — cadangan pra-batch4
   2026-12-15`), ATAU catat nomor versi deployment frontend saat ini
   (diketahui: versi 196) sebagai titik rollback. Batas 200 versi:
   jangan membuat versi uji berulang-ulang.
2. **Tempel patch**: di editor, tambah file baru `Batch4Patch`, tempel
   seluruh isi `docs/gas-batch4/gas_batch4_patch.gs`. Jangan mengubah
   nama fungsi.
3. **Tambah 4 hook** di file utama (`Gas_V6.2.gs`), cari teks jangkar
   persis (bila jangkar tidak ditemukan persis, BERHENTI dan laporkan —
   jangan menebak):
   - Hook A (doGet, setelah cek sheet sensitif, sebelum `try { const sheet = getSheet(sheetName);`):
     ```js
     var batch4Cached = batch4TryServeCatalogCache(sheetName, params, token);
     if (batch4Cached) return batch4Cached;
     ```
   - Hook B (doGet, ganti `return jsonOutput(rows);` **terakhir** di doGet,
     jalur full-sheet setelah cek id/phone/whatsapp/search):
     ```js
     return batch4CatalogJsonOutput(sheetName, params, token, rows);
     ```
   - Hook C (doPost, tepat setelah `if (authError) return jsonOutput(authError);`):
     ```js
     var batch4RoleError = batch4CheckRoleStage1(actionKey, sheetName, adminRole);
     if (batch4RoleError) return jsonOutput(batch4RoleError);
     batch4MaybeInvalidateCatalog(actionKey, sheetName);
     ```
   - Hook D (doPost, tepat sebelum `const sheet = getSheet(sheetName);`
     yang generik setelah dispatch action khusus):
     ```js
     if (action === 'bulk_update') {
       return jsonOutput(withScriptLock(function () {
         return handleBatch4BulkUpdate(sheetName, body);
       }));
     }
     ```
   Catatan: bila live ternyata sudah punya handler `bulk_update`/
   `category_tree_*` di file lain, hook D tetap ditaruh sebelum jalur
   generik; pastikan tidak ada dua handler `bulk_update` — bila sudah ada,
   berhenti dan laporkan.
4. **Simpan** (Ctrl+S). Jangan deploy dulu; periksa tidak ada error sintaks
   (ikon peringatan editor).
5. **Deploy versi baru pada deployment yang SAMA**: Deploy → Manage
   deployments → Edit deployment yang URL-nya = URL frontend → Version:
   New version, deskripsi `Batch4 cache+bulk_update+role-tahap1
   2026-12-15` → Deploy. URL `/exec` tidak berubah; JANGAN membuat
   deployment baru (frontend tidak akan menunjuk ke sana).
6. **Uji** (berurutan, berhenti bila gagal):
   - Katalog publik: buka `<URL>?sheet=products` dan `?sheet=categories`
     dua kali; respons array sama, panggilan kedua dari cache (lebih
     cepat). Beranda paketsembako.com tampil normal.
   - `?action=public_store_status` tetap `{success:true, store_closed:…}`.
   - Admin login (token benar) berhasil; daftar produk admin tampil.
   - Bulk: di admin, edit 2 produk dummy/[CONTOH] atau stok produk uji
     lewat bulk edit → sukses; ubah kembali. Periksa Network: satu POST
     `bulk_update`, respons `results` per-item.
   - Unauthorized: POST `bulk_update` tanpa token / token salah (mis. via
     halaman admin dengan token dikosongkan di sesi uji, atau curl dari
     terminal koordinator) → `{error:'Unauthorized'}` dan data tidak
     berubah.
   - Invalidasi: setelah bulk update, GET publik `?sheet=products`
     langsung memuat nilai baru (bukan menunggu 180 dtk).
   - Category tree & settings: simpan satu kategori tanpa mengubah isi
     (atau buka category-manager) dan pastikan tidak error; status toko
     tidak berubah.
7. **Rollback** bila uji gagal: Manage deployments → Edit deployment
   frontend → Version: pilih versi cadangan (196 / versi sebelum batch4)
   → Deploy. Frontend tetap aman karena fallback satu-satu. Laporkan
   kegagalan persisnya sebelum mencoba lagi; jangan membuat banyak versi.
8. **Arsip deployment lama**: HANYA setelah langkah 6 hijau dan URL
   frontend terverifikasi menunjuk deployment yang dipatch. Arsipkan
   deployment yang jelas tidak dipakai siapa pun (cek dulu tidak ada
   pemakai lain: webhook/trigger/pihak ketiga). Sisakan minimal deployment
   frontend + satu cadangan. Mengarsipkan membebaskan ruang versi
   (196/200) — lakukan bertahap, catat yang diarsipkan.
9. **Role tahap 1 lanjutan** (beberapa hari kemudian, terpisah): periksa
   Executions/Logger untuk `[batch4][role]`. Bila tidak ada role kosong
   sah, set Script Property `BATCH4_REJECT_EMPTY_ROLE=true`, deploy versi
   baru deployment sama, uji login+bulk+delete dummy. Role guard penuh
   adalah keputusan terpisah, bukan bagian batch ini.

## 5. Frontend (sudah di repo)

- `assets/js/gas-actions.js`: `GASActions.bulkUpdate(sheet, items)` +
  `bulkUpdateWithFallback(sheet, updates, deps)` — mencoba `bulk_update`
  per chunk 100; respons format valid (termasuk sebagian gagal) dipakai
  apa adanya; endpoint belum ada/format rusak/network error → fallback
  update satu-satu persis perilaku lama. Perilaku sukses tidak berubah.
- `admin/js/admin-script.js`: `saveBulkEditedProducts` dan
  `applyBulkProductUpdate` memakai helper tersebut; status/toast/fetch
  ulang sama.
- Cache-busting admin naik: `gas-actions.js?v=20261215-batch4`,
  `admin-script.js?v=20261215-batch4`.
- Tes: `tests/batch4_gas_backend_test.js` (unit fallback + statis patch).
