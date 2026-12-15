const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const productRoot = path.join(root, "produk");
const productPages = fs.existsSync(productRoot)
  ? fs.readdirSync(productRoot).map((slug) => path.join(productRoot, slug, "index.html"))
    .filter((file) => fs.existsSync(file))
  : [];

const fail = (message) => {
  throw new Error(`[SEO-02] ${message}`);
};

// Audit P0/P1 2026-12-15: halaman /produk/* lama dihapus + redirect katalog.
if (productPages.length !== 0) fail("stale generated product pages must be removed");

// Batch 3: halaman produk statis dari CSV lama, harga/stok berisiko basi.
// Kebijakan aman: noindex + canonical katalog, tanpa Product JSON-LD.
for (const file of productPages) {
  const html = fs.readFileSync(file, "utf8");
  const slug = path.basename(path.dirname(file));
  const jsonLdBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const product = jsonLdBlocks.find((data) => data["@type"] === "Product");
  const breadcrumb = jsonLdBlocks.find((data) => data["@type"] === "BreadcrumbList");

  if (!html.includes('<meta name="robots" content="noindex, follow">')) fail(`${slug}: noindex missing`);
  if (!html.includes('<link rel="canonical" href="https://paketsembako.com/">')) fail(`${slug}: canonical must point to catalog`);
  if (product) fail(`${slug}: stale Product JSON-LD must be removed`);
  if (!html.includes("Harga dan stok di halaman ini dapat sudah berubah")) fail(`${slug}: stale-price notice missing`);
  if (!breadcrumb || breadcrumb.itemListElement?.length < 2) fail(`${slug}: BreadcrumbList incomplete`);
}

const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");
if (!homepage.includes('"@type": "Organization"') || !homepage.includes('https://paketsembako.com/assets/img/logo-optimized.webp')) {
  fail("homepage Organization schema or absolute logo is missing");
}

console.log("SEO-02 markup passed (stale product pages removed, homepage schema ok)");
