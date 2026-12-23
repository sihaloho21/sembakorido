'use strict';
// Cloudflare Web Analytics: snippet ada tepat sekali di halaman publik,
// tidak ada di admin, dan CSP mengizinkan script + endpoint beacon.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const TOKEN = '088cd3b792884d90888f0ff82ee49d43';
const SNIPPET = `<script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "${TOKEN}"}'></script>`;

const publicPages = [
  '404.html', 'akun.html', 'blog-detail.html', 'blog.html',
  'blog/cara-menyusun-paket-sembako-bulanan/index.html',
  'blog/tips-cek-stok-dapur/index.html',
  'cara-belanja.html', 'disclaimer.html', 'faq.html', 'index.html',
  'notifikasi.html', 'privacy.html', 'returns.html', 'terms.html',
  'transaksi.html',
];
for (const page of publicPages) {
  const html = read(page);
  assert.strictEqual(html.split(SNIPPET).length - 1, 1,
    `${page}: snippet Cloudflare Web Analytics harus tepat sekali`);
  assert(html.indexOf(SNIPPET) < html.indexOf('</body>'),
    `${page}: snippet harus sebelum </body>`);
}

const adminPages = [
  'admin-produk.html', 'admin/index.html', 'admin/login.html',
  'admin/blog-manager.html', 'admin/katalog-manager.html',
  'category-manager.html',
];
for (const page of adminPages) {
  assert(!read(page).includes('cloudflareinsights'),
    `${page}: admin tidak boleh memuat analytics`);
}

for (const file of ['_headers', 'server.js']) {
  const csp = read(file);
  assert(/script-src[^;"]*https:\/\/static\.cloudflareinsights\.com/.test(csp),
    `${file}: CSP script-src harus mengizinkan static.cloudflareinsights.com`);
  assert(/connect-src[^;"]*https:\/\/cloudflareinsights\.com/.test(csp),
    `${file}: CSP connect-src harus mengizinkan cloudflareinsights.com`);
}

console.log('cloudflare analytics test passed');
