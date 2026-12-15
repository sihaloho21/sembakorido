const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const index = fs.readFileSync('index.html', 'utf8');
const script = fs.readFileSync('assets/js/script.js', 'utf8');
const showcase = fs.readFileSync('assets/js/category-showcase.js', 'utf8');
const banner = fs.readFileSync('assets/js/promo-banner-carousel.js', 'utf8');
const blog = fs.readFileSync('blog.html', 'utf8');
const blogDetail = fs.readFileSync('blog-detail.html', 'utf8');
const blogJs = fs.readFileSync('assets/js/blog.js', 'utf8');

function extractFn(source, name) {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `fungsi ${name} ada`);
    let depth = 0;
    for (let i = source.indexOf('{', start); i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        if (source[i] === '}') { depth -= 1; if (depth === 0) return source.slice(start, i + 1); }
    }
    throw new Error(`fungsi ${name} tidak tertutup`);
}

// --- Kategori kosong tidak tampil sebagai chip, rute kosong tetap jujur ---
const sandbox = {
    allProducts: [
        { nama: 'Beras', category: 'Bahan Pokok', stok: 5 },
        { nama: 'Bundle Contoh', category: 'Paket Sembako', stok: 0 },
        { nama: 'Sembunyi', category: 'Promo', stok: 9, isHidden: true },
        { nama: 'Variasi', category: 'Kebutuhan Dapur', stok: 0, variations: [{ stok: 2 }] }
    ],
    allCategories: [
        { id: '1', name: 'Promo', active: true },
        { id: '2', name: 'Bahan Pokok', active: true },
        { id: '3', name: 'Paket Sembako', active: true },
        { id: '4', name: 'Kebutuhan Dapur', active: true }
    ]
};
vm.createContext(sandbox);
vm.runInContext([
    extractFn(script, 'normalizeCategoryLabel'),
    extractFn(script, 'hasProductAvailableStock'),
    extractFn(script, 'deriveCategoriesFromProducts'),
    extractFn(script, 'getAllCategoryNames'),
    extractFn(script, 'getDisplayCategories'),
    extractFn(script, 'sortCatalogProducts'),
    extractFn(script, 'normalizeSearch'),
    extractFn(script, 'tokenize'),
    extractFn(script, 'matchesQuery')
].join('\n'), sandbox);
assert.deepEqual([...sandbox.getDisplayCategories()], ['Bahan Pokok', 'Kebutuhan Dapur'],
    'chip hanya kategori berproduk tersedia, urutan sheet');
assert.ok(sandbox.getAllCategoryNames().includes('Promo'), 'rute kategori kosong tetap dikenal');
assert.match(script, /resolveCategoryNameFromRoute\(getAllCategoryNames\(\)/, 'resolusi rute pakai semua kategori');
assert.match(script, /Belum ada produk tersedia di kategori \$\{categoryPageCategory/, 'empty state kategori jujur');
assert.match(index, /id="category-empty-actions" hidden/, 'CTA kategori kosong ada');
assert.match(index, /Lihat Katalog<\/a>/, 'CTA katalog kategori kosong');
assert.doesNotMatch(index, /harga promo yang jelas/, 'copy katalog tanpa klaim promo');
assert.doesNotMatch(banner, /PROMO PILIHAN/, 'eyebrow banner netral');
assert.doesNotMatch(showcase, /Tambahkan gambar promo dari panel admin/, 'teks admin tidak tampil publik');

// --- Sidebar yatim dihapus, pemicu kategori mobile tetap ada ---
for (const gone of ['category-sidebar', 'sidebar-overlay', 'select-sidebar-category']) {
    assert.ok(!index.includes(gone), `index tanpa ${gone}`);
}
for (const gone of ['openCategorySidebar', 'closeCategorySidebar', 'loadSidebarCategories']) {
    assert.ok(!script.includes(gone), `script tanpa ${gone}`);
}
assert.match(index, /data-action="open-category-sheet"[^>]*aria-controls="category-sheet"/, 'tombol Kategori mobile ada');
assert.match(index, /id="category-sheet"/, 'bottom sheet kategori ada');

// --- Sortir, count aria-live, empty state, pencarian ---
const items = [
    { nama: 'Gula', harga: 17000 }, { nama: 'Beras', harga: 12000 },
    { nama: 'Tanpa Harga', harga: 0 }, { nama: 'Minyak', harga: 19000 }
];
assert.deepEqual([...sandbox.sortCatalogProducts(items, 'harga-asc')].map((p) => p.nama),
    ['Beras', 'Gula', 'Minyak', 'Tanpa Harga'], 'sortir harga naik, tak valid terakhir');
assert.deepEqual([...sandbox.sortCatalogProducts(items, 'harga-desc')].map((p) => p.nama),
    ['Minyak', 'Gula', 'Beras', 'Tanpa Harga'], 'sortir harga turun, tak valid terakhir');
assert.deepEqual([...sandbox.sortCatalogProducts(items, 'nama-az')].map((p) => p.nama),
    ['Beras', 'Gula', 'Minyak', 'Tanpa Harga'], 'sortir nama A-Z');
assert.deepEqual([...sandbox.sortCatalogProducts(items, 'relevan')].map((p) => p.nama),
    items.map((p) => p.nama), 'relevan mempertahankan urutan katalog');
assert.match(index, /id="catalog-sort"[^>]*aria-label="Urutkan produk"/, 'select sortir berlabel');
assert.match(index, /id="catalog-results-count" role="status" aria-live="polite"/, 'count hasil aria-live');
assert.match(script, /updateCatalogResultsCount\(filteredProducts\.length\)/, 'count diperbarui saat filter');
assert.match(script, /data-action="reset-catalog"/, 'empty state punya tombol reset');
assert.match(script, /Coba kata kunci yang lebih umum/, 'empty state memberi saran');
assert.equal(sandbox.matchesQuery({ nama: 'Beras 5kg', category: 'Bahan Pokok', deskripsi: '' }, 'bahan pokok'), true,
    'pencarian mencocokkan kategori');
assert.match(script, /allProducts\.filter\(\(product\) => product && product\.isHidden !== true && hasProductAvailableStock\(product\)\)\.map/,
    'saran pencarian hanya produk tersedia');

// --- Gambar/alt/dimensi ---
assert.match(script, /alt="Foto produk \$\{escapeHtml\(p\.nama\)\}"[^>]*loading="lazy" decoding="async" width="720" height="540"/,
    'kartu produk alt+lazy+dimensi');
assert.match(script, /this\.src='assets\/img\/product-placeholder\.svg'/, 'gambar gagal -> placeholder lokal');
assert.match(showcase, /category-showcase-promo__image[^>]*loading="lazy" decoding="async" width="800" height="600"/,
    'showcase lazy+dimensi');
assert.match(banner, /loading="\$\{imageLoading\}"[^>]*width="\$\{imageWidth\}" height="400"/, 'banner dimensi');
assert.doesNotMatch(index, /alt="Product Image"/, 'alt lightbox Bahasa Indonesia');

// --- Blog statis + fallback jujur + canonical dinamis ---
for (const slug of ['cara-menyusun-paket-sembako-bulanan', 'tips-cek-stok-dapur']) {
    const article = fs.readFileSync(`blog/${slug}/index.html`, 'utf8');
    assert.match(article, new RegExp(`<link rel="canonical" href="https://paketsembako\\.com/blog/${slug}/">`), `${slug} canonical`);
    assert.match(article, /property="og:title"/, `${slug} OG`);
    assert.match(article, /href="\/#katalog"/, `${slug} tautan katalog`);
    assert.doesNotMatch(article, /Rp\s?\d|diskon|gratis ongkir/i, `${slug} tanpa harga/klaim final`);
    assert.ok(blog.includes(`/blog/${slug}/`), `blog.html menautkan ${slug}`);
}
assert.match(fs.readFileSync('blog/cara-menyusun-paket-sembako-bulanan/index.html', 'utf8'),
    /\[CONTOH\] dan belum final/, 'artikel paket menandai contoh belum final');
assert.doesNotMatch(blog, /getSamplePosts|menghemat pengeluaran hingga 30%/, 'fallback contoh ber-klaim dihapus');
assert.match(blogDetail, /<link rel="canonical" id="canonical-url" href="https:\/\/paketsembako\.com\/blog\.html">/,
    'blog-detail canonical awal');
assert.match(blogJs, /canonicalEl\.href = canonicalUrl/, 'canonical blog-detail dinamis per artikel');

// --- Produk statis noindex + sitemap bersih ---
const produkDirs = fs.readdirSync('produk').filter((d) => fs.existsSync(path.join('produk', d, 'index.html')));
assert.equal(produkDirs.length, 15, '15 halaman produk statis');
for (const dir of produkDirs) {
    const page = fs.readFileSync(path.join('produk', dir, 'index.html'), 'utf8');
    assert.match(page, /<meta name="robots" content="noindex, follow">/, `${dir} noindex`);
    assert.match(page, /<link rel="canonical" href="https:\/\/paketsembako\.com\/">/, `${dir} canonical katalog`);
    assert.match(page, /Harga dan stok di halaman ini dapat sudah berubah/, `${dir} pemberitahuan basi`);
    assert.doesNotMatch(page, /"@type":"Product"/, `${dir} tanpa structured data harga basi`);
}
const sitemapPages = fs.readFileSync('sitemap-pages.xml', 'utf8');
for (const gone of ['akun.html', 'transaksi.html', 'notifikasi.html', '/produk/']) {
    assert.ok(!sitemapPages.includes(gone), `sitemap-pages tanpa ${gone}`);
}
assert.ok(sitemapPages.includes('/blog/tips-cek-stok-dapur/'), 'sitemap memuat artikel statis');
assert.ok(!fs.readFileSync('sitemap.xml', 'utf8').includes('sitemap-products'), 'sitemap index tanpa produk basi');
assert.ok(!fs.readFileSync('sitemap-products.xml', 'utf8').includes('<loc>'), 'sitemap-products kosong');
const generator = fs.readFileSync('scripts/generate-sitemap.js', 'utf8');
assert.doesNotMatch(generator, /products\.csv|renderProductPage/, 'generator tidak lagi dari CSV lama');

console.log('batch3_katalog_test: OK');
