// Regresi batch legal/FAQ (keputusan RIDO 15 Des 2026, batch 23 Des 2026):
// S&K memuat identitas/alamat/jam/kontak, refund jelas, kemasan gratis;
// FAQ estimasi antar tanpa janji pasti; kemasan gratis di cara-belanja/footer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const terms = read('terms.html');
const faq = read('faq.html');
const cara = read('cara-belanja.html');
const index = read('index.html');

for (const s of [
  'Toko Sembako Rido',
  'Jl. Raya Ciruas, Kaserangan, Kota Serang',
  '06.30–22.00 WIB',
  'WhatsApp 0899-3370-200',
  'online@paketsembako.com',
  'COD (bayar di tempat), transfer, QRIS, dan e-wallet',
  'radius 500 meter',
  'Rp50.000',
  'Biaya kemasan gratis',
  'dalam 24 jam sejak diterima',
  'periksa barang saat diterima sebelum membayar',
  'penggantian barang, pengiriman kekurangan, atau pengembalian dana',
]) assert.ok(terms.includes(s), `terms memuat: ${s}`);

for (const s of [
  'Estimasi waktu antar dikonfirmasi via WhatsApp',
  'tidak menjanjikan waktu tiba yang pasti',
  'biaya kemasan gratis',
  'COD, transfer, QRIS, e-wallet',
]) assert.ok(faq.includes(s), `faq memuat: ${s}`);

assert.ok(cara.includes('Biaya kemasan gratis'), 'cara-belanja kemasan gratis');
assert.ok(index.includes('Biaya kemasan gratis'), 'footer beranda kemasan gratis');
console.log('legal_faq_kemasan_test OK');
