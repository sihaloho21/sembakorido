const fs = require("fs");
const path = require("path");

// Batch 3: sitemap hanya halaman publik yang memang layak diindeks.
// - akun/transaksi/notifikasi dikeluarkan (halaman personal/transaksi).
// - Halaman produk statis /produk/* TIDAK lagi digenerate dari CSV lama
//   (harga/stok berisiko basi) dan kini noindex + canonical ke katalog.
//   Regenerasi hanya boleh dari data publik terverifikasi, bukan CSV lama.
// - Artikel blog statis di repo dimasukkan; blog dinamis GAS tidak.
const domain = "https://paketsembako.com";
const today = new Date().toISOString().slice(0, 10);

const pages = [
  { loc: `${domain}/`, changefreq: "weekly", priority: "1.0" },
  { loc: `${domain}/promo_katalog.html`, changefreq: "monthly", priority: "0.7" },
  { loc: `${domain}/blog.html`, changefreq: "weekly", priority: "0.7" },
  { loc: `${domain}/blog/cara-menyusun-paket-sembako-bulanan/`, changefreq: "monthly", priority: "0.6" },
  { loc: `${domain}/blog/tips-cek-stok-dapur/`, changefreq: "monthly", priority: "0.6" },
  { loc: `${domain}/cara-belanja.html`, changefreq: "monthly", priority: "0.6" },
  { loc: `${domain}/faq.html`, changefreq: "monthly", priority: "0.6" },
  { loc: `${domain}/privacy.html`, changefreq: "yearly", priority: "0.3" },
  { loc: `${domain}/terms.html`, changefreq: "yearly", priority: "0.3" },
  { loc: `${domain}/disclaimer.html`, changefreq: "yearly", priority: "0.3" },
  { loc: `${domain}/returns.html`, changefreq: "yearly", priority: "0.3" }
];

const buildUrlset = (entries) => {
  const urls = entries
    .map((entry) => {
      return [
        "  <url>",
        `    <loc>${entry.loc}</loc>`,
        `    <lastmod>${entry.lastmod || today}</lastmod>`,
        entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>` : "",
        entry.priority ? `    <priority>${entry.priority}</priority>` : "",
        "  </url>"
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>"
  ].join("\n");
};

const root = path.resolve(__dirname, "..");
fs.writeFileSync(path.join(root, "sitemap-pages.xml"), buildUrlset(pages) + "\n");
// sitemap-products.xml sengaja dikosongkan: halaman /produk/* statis
// noindex (harga/stok basi). File dipertahankan agar URL lama tidak 404.
fs.writeFileSync(
  path.join(root, "sitemap-products.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Halaman produk statis noindex sejak Batch 3; lihat docs/batch3-katalog-konten.md -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n'
);
const sitemapIndex = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  "  <sitemap>",
  `    <loc>${domain}/sitemap-pages.xml</loc>`,
  `    <lastmod>${today}</lastmod>`,
  "  </sitemap>",
  "</sitemapindex>"
].join("\n");
fs.writeFileSync(path.join(root, "sitemap.xml"), sitemapIndex + "\n");

console.log("Sitemap files generated.");
