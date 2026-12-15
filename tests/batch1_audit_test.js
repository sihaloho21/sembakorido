const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const expect = (condition, message) => {
  if (!condition) throw new Error(`[batch1-audit] ${message}`);
};

// Batch 3: sidebar kategori yatim dihapus (duplikat chip + bottom sheet
// Kategori mobile + menu header desktop); pemicu sheet tetap ada.
const index = read("index.html");
expect(!index.includes('id="category-sidebar"'), "sidebar yatim dihapus");
expect(index.includes('data-action="open-category-sheet"'), "tombol Kategori mobile ada");
expect(index.includes('id="modal-qty" value="1" min="1" readonly aria-label="Jumlah produk"'),
  "modal-qty aria-label");
expect(index.includes('<label for="customer-name"') && index.includes('id="customer-name-error"'),
  "customer-name visible, labelled, with error slot (batch2)");

// Notifikasi/transaksi: Tailwind lokal, bukan CDN render-blocking; canonical;
// tidak ada konten setelah </html>.
for (const page of ["notifikasi.html", "transaksi.html"]) {
  const html = read(page);
  expect(!html.includes("cdn.tailwindcss.com"), `${page} no Tailwind CDN`);
  expect(html.includes('<link rel="stylesheet" href="assets/css/tailwind.min.css">'),
    `${page} local tailwind`);
  expect(html.includes(`<link rel="canonical" href="https://paketsembako.com/${page}">`),
    `${page} canonical`);
  expect(html.trimEnd().endsWith("</html>"), `${page} nothing after </html>`);
}
expect(read("promo_katalog.html").includes(
  '<link rel="canonical" href="https://paketsembako.com/promo_katalog.html">'),
  "promo_katalog canonical");

// Cover blog tidak memakai src kosong (request ke URL halaman sendiri).
const blogDetail = read("blog-detail.html");
expect(!blogDetail.includes('id="article-cover" src=""'), "article-cover no empty src");

// Halaman admin/demo tidak terindeks mesin pencari.
for (const page of ["admin-produk.html", "admin/katalog-manager.html",
                    "product-card-structured-tailwind.html"]) {
  expect(read(page).includes('<meta name="robots" content="noindex, nofollow"'),
    `${page} noindex`);
}

// Referensi mati di halaman demo product card sudah diganti aset/rute nyata.
const demo = read("product-card-structured-tailwind.html");
expect(!demo.includes("/detail-produk.html"), "demo no dead detail-produk link");
expect(!demo.includes("beras-ramos-5kg.webp"), "demo no missing image");
expect(fs.existsSync(path.join(root, "assets/img/product-placeholder.svg")),
  "placeholder asset exists");

// target=_blank selalu noopener di halaman yang diperbaiki.
for (const page of ["admin-produk.html", "admin/katalog-manager.html"]) {
  for (const tag of read(page).match(/<a\b[^>]*target="_blank"[^>]*>/g) || []) {
    expect(tag.includes('rel="noopener noreferrer"'), `${page} noopener: ${tag}`);
  }
}

// Label admin terhubung ke kontrolnya (for=) dan filter punya aria-label.
const admin = read("admin/index.html");
for (const id of ["bundle-name", "bundle-category", "bundle-stock"]) {
  expect(admin.includes(`for="${id}"`), `admin label for=${id}`);
}
expect(read("admin/login.html").includes('for="admin-token"'), "admin login label");
expect(read("admin/login.html").includes('for="admin-role"'), "admin role label");
expect(read("admin-produk.html").includes('id="filter-status" onchange="applyFilter()" aria-label='),
  "admin-produk filter label");
expect(read("admin/blog-manager.html").includes('id="posts-status-filter" class="form-input w-auto" aria-label='),
  "blog-manager filter label");
expect(read("admin_katalog.html").includes('onclick="clearPDF()" class="text-red-600 hover:text-red-800" aria-label='),
  "clearPDF aria-label");

// Input angka admin tidak menerima nilai negatif.
for (const id of ["form-harga", "form-harga-coret", "form-stok", "form-tukar-poin"]) {
  expect(admin.includes(`<input type="number" id="${id}" min="0"`), `${id} min=0`);
}

// Sitemap halaman memuat halaman publik info, generator dan XML sinkron.
const sitemap = read("sitemap-pages.xml");
const generator = read("scripts/generate-sitemap.js");
for (const page of ["blog.html", "cara-belanja.html", "faq.html", "privacy.html",
                    "terms.html", "disclaimer.html", "returns.html"]) {
  expect(sitemap.includes(`<loc>https://paketsembako.com/${page}</loc>`),
    `sitemap-pages ${page}`);
  expect(generator.includes(`\${domain}/${page}`), `generate-sitemap ${page}`);
  expect(fs.existsSync(path.join(root, page)), `${page} exists`);
}

console.log("batch1_audit_test: OK");
