const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const ok = (c, m) => { if (!c) throw new Error("[settings-delivery-payment] " + m); };
const D = "Gratis ongkir radius 500 meter Kota Serang untuk belanja minimal Rp50.000. Di luar radius tersebut ongkir menyesuaikan — konfirmasi via WhatsApp 0899-3370-200 sebelum membayar.";
const P = "COD, transfer, QRIS, e-wallet — detail dikonfirmasi via WhatsApp";
const admin = read("admin/index.html"), adminJs = read("admin/js/admin-script.js");
const index = read("index.html"), uiux = read("assets/js/uiux-20261215.js");
// 4 field Pengaturan terhubung: id + label for
for (const id of ["settings-contact-email", "settings-contact-phone", "settings-delivery-options", "settings-operating-hours"]) {
  ok(admin.includes(`id="${id}"`), "field id " + id);
  ok(admin.includes(`for="${id}"`), "label for " + id);
}
ok(admin.includes(D), "default opsi pengiriman = keputusan ongkir");
ok(!admin.includes("[CONTOH] Area antar, ongkir"), "admin tanpa label contoh ongkir");
// load + save via sheet settings
for (const key of ["contact_email", "contact_phone", "delivery_options", "operating_hours"]) {
  ok(adminJs.includes(`getLatestSettingValue(rows, '${key}'`), "load " + key);
  ok(adminJs.includes(`['${key}',`), "save " + key);
}
ok(adminJs.includes(D), "fallback delivery_options di loadSettings");
// alert sukses bersyarat hasil upsert
ok(adminJs.includes("settingsSaved") && adminJs.includes("r.success === false"), "cek success:false");
ok(adminJs.includes("Pengaturan GAGAL disimpan"), "alert gagal tampil");
ok(adminJs.indexOf("Pengaturan GAGAL disimpan") < adminJs.indexOf("Pengaturan Berhasil Disimpan"), "gagal menghentikan sukses");
// storefront checkout + trust strip
ok(index.includes("data-delivery-options") && index.includes(D), "checkout tampil ongkir keputusan");
ok(index.includes(P), "checkout tampil pembayaran keputusan");
ok(!index.includes("COD [CONTOH] belum final"), "trust strip tanpa COD contoh");
ok(!index.includes("[CONTOH] Area antar, ongkir, dan metode pembayaran belum final"), "tanpa notice contoh ongkir/pembayaran");
// paket tetap [CONTOH]
ok(index.includes("Paket Sembako [CONTOH]"), "paket tetap contoh");
// hook publik aman: hanya public_store_status, bukan sheet settings
ok(uiux.includes("payload.delivery_options") && uiux.includes("public_store_status"), "hook delivery_options publik");
ok(!uiux.includes("sheet=settings") && !uiux.includes("sheet: 'settings'"), "storefront tidak membaca sheet settings");
// faq + cara belanja selaras
for (const f of ["faq.html", "cara-belanja.html"]) {
  const t = read(f);
  ok(t.includes(P), f + " pembayaran keputusan");
  ok(!t.includes("Metode pembayaran belum final"), f + " tanpa metode belum final");
}
console.log("settings_delivery_payment_test: OK");
