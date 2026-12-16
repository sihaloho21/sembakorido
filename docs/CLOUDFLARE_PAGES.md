# Cloudflare Pages — paketsembako.com

Produksi di Cloudflare Pages gratis. Netlify diputus total 16 Des 2026
(keputusan RIDO): `netlify.toml` dihapus, proyek Netlify tidak lagi
terhubung ke repo. Rollback tersisa: riwayat deploy Cloudflare Pages
dan Railway.

## Pengaturan proyek Pages

- Repository: `sihaloho21/sembakorido`, branch produksi `main`
- Build command: `node scripts/build-cloudflare.mjs`
- Build output directory: `dist`
- Root directory: kosong (root repo)

Build menyalin situs publik ke `dist/` dan mengeluarkan source/internal
(`server.js`, `tests/`, `scripts/`, `docs/`, CSV, `package.json`, dll).
Ini pertahanan utama: `_redirects` Cloudflare tidak mendukung rewrite
status 404, jadi aturan blokir di `_redirects` berupa 301 ke `/404.html`
sebagai lapis kedua bila output salah konfigurasi.

## Padanan aturan

- `_redirects`: semua redirect; blokir source → 301 `/404.html`;
  `/admin` → `/admin/index.html` 308; halaman yatim → `/#katalog` 301.
- `_headers`: header keamanan `/*` dan cache `/assets/*` 7 hari +
  stale-while-revalidate.
- www → apex: ditangani DNS/Cloudflare (redirect domain-level tidak
  didukung `_redirects`). Domain apex Pages mensyaratkan zona Cloudflare;
  subdomain bisa CNAME eksternal.

## Verifikasi setelah deploy

- Beranda, katalog, `/admin`, blog normal; www 301 ke apex.
- `/server.js`, `/package.json`, `/tests/`, CSV data: 404, bukan unduhan.
- Header keamanan dan cache `/assets/*` terbaca di respons.
