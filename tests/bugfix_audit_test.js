// Regresi audit bug 2026-12-15: CSP img-src, teks final ongkir/pembayaran, robots admin.
const fs = require('fs');
const assert = require('assert');
const read = (p) => fs.readFileSync(p, 'utf8');

for (const f of ['_headers', 'netlify.toml']) {
  const t = read(f);
  assert.ok(t.includes('https://c.alfagift.id'), `${f} img-src alfagift`);
  assert.ok(t.includes('https://image.astronauts.cloud'), `${f} img-src astronauts`);
}
for (const f of ['faq.html', 'cara-belanja.html']) {
  const t = read(f);
  assert.ok(!t.includes('[CONTOH]'), `${f} tanpa CONTOH basi`);
  assert.ok(t.includes('radius 500 meter Kota Serang'), `${f} ongkir final`);
  assert.ok(t.includes('Rp50.000'), `${f} minimum gratis ongkir`);
  assert.ok(/COD/.test(t) && /QRIS/.test(t) && /e-wallet/i.test(t), `${f} metode pembayaran`);
}
assert.ok(read('robots.txt').includes('Disallow: /admin-produk.html'), 'robots blokir admin-produk');
console.log('bugfix_audit_test: OK');
