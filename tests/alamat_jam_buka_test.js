// Alamat & jam buka final RIDO 2026-12-15 tampil di footer/Tentang/FAQ/cara-belanja.
const fs = require('fs');
const assert = require('assert');
const read = (p) => fs.readFileSync(p, 'utf8');
const ALAMAT = 'Jl. Raya Ciruas, Kaserangan, Kota Serang';
const JAM = '06.30–22.00 WIB';
for (const f of ['index.html', 'faq.html', 'cara-belanja.html']) {
  const t = read(f);
  assert.ok(t.includes(ALAMAT), `${f} alamat toko`);
  assert.ok(t.includes(JAM), `${f} jam buka`);
}
// Footer + modal Tentang di index: alamat muncul minimal 2 kali.
assert.ok(read('index.html').split(ALAMAT).length - 1 >= 2, 'index alamat di footer dan Tentang');
// Alamat lama Jl. Nambo tidak boleh muncul lagi di sumber (ambil di toko/struk).
for (const f of ['index.html', 'assets/js/script.js', 'admin/js/admin-script.js']) {
  assert.ok(!read(f).includes('Nambo'), `${f} tanpa alamat lama Nambo`);
}
assert.ok(read('assets/js/script.js').includes("const DEFAULT_PICKUP_ADDRESS = 'Jl. Raya Ciruas, Kaserangan, Kota Serang';"), 'alamat ambil di toko final');
console.log('alamat_jam_buka_test: OK');
