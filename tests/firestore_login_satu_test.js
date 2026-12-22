'use strict';
// Penyatuan login admin 2026-12-22: Firebase utama + sesi persisten,
// token legacy hanya aksi GAS, tanpa fallback basi diam-diam.
const assert = require('assert');
const fs = require('fs');
function mkStorage() {
  return { _d: {}, getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = v; }, removeItem(k) { delete this._d[k]; } };
}
global.localStorage = mkStorage();
global.sessionStorage = mkStorage();
const FA = require('../admin/js/firestore-admin.js');
(async () => {
  const sesi = { uid: 'super', email: 'a@b.c', idToken: 'tok',
    refreshToken: 'r', expiresAt: Date.now() + 3600000 };
  // Sesi lama di sessionStorage dimigrasi ke localStorage persisten.
  sessionStorage.setItem(FA.sessionKey, JSON.stringify(sesi));
  assert.strictEqual(FA.currentUser().uid, 'super');
  assert.ok(localStorage.getItem(FA.sessionKey), 'migrasi ke persisten');
  assert.strictEqual(sessionStorage.getItem(FA.sessionKey), null, 'salinan tab dihapus');
  // Tab baru (sessionStorage kosong): sesi tetap ada.
  assert.strictEqual(FA.currentUser().email, 'a@b.c');
  // Sesi Firebase aktif + Firestore gagal: error jelas, BUKAN data GAS basi.
  let gas = 0;
  await assert.rejects(
    () => FA.readLoyaltyWithFallback('user_points',
      async () => { gas++; return [{ id: 'gas-basi' }]; },
      async () => ({ ok: false, status: 500, json: async () => ({}) })),
    /tidak ditampilkan agar tidak basi/);
  assert.strictEqual(gas, 0, 'fallback basi tidak dipanggil');
  // Keluar menghapus kedua storage.
  sessionStorage.setItem(FA.sessionKey, JSON.stringify(sesi));
  FA.signOut();
  assert.strictEqual(localStorage.getItem(FA.sessionKey), null);
  assert.strictEqual(sessionStorage.getItem(FA.sessionKey), null);
  assert.strictEqual(FA.currentUser(), null);
  // Tanpa sesi Firebase: fallback GAS mode token tetap jalan.
  const rows = await FA.readLoyaltyWithFallback('user_points',
    async () => [{ id: 'gas' }],
    async () => ({ ok: false, status: 401, json: async () => ({}) }));
  assert.strictEqual(rows[0].id, 'gas');

  // Sumber: Firebase form utama sebelum token legacy.
  const login = fs.readFileSync('admin/login.html', 'utf8');
  assert.ok(login.indexOf('firebase-login-form') < login.indexOf('id="login-form"'),
    'login Firebase di atas token legacy');
  assert.match(login, /Login legacy: token GAS/);
  assert.doesNotMatch(login, /Staging Firestore/);
  const loginJs = fs.readFileSync('admin/js/login-script.js', 'utf8');
  assert.match(loginJs, /FirestoreAdmin\.currentUser\(\)/, 'sesi Firebase valid sendirian');
  const adminJs = fs.readFileSync('admin/js/admin-script.js', 'utf8');
  assert.match(adminJs, /token-legacy-warning/, 'peringatan token jelas');
  assert.match(adminJs, /Promise\.allSettled\(\[\s*hasAdminToken\(\) \? fetchSheetRows\(ORDERS_SHEET\)/,
    'pesanan GAS/Firestore independen');
  assert.match(adminJs, /fetchFirestoreFirstRows\(PRODUCTS_SHEET\)/);
  const authJs = fs.readFileSync('admin/js/admin-auth.js', 'utf8');
  assert.match(authJs, /firebaseOk/, 'guard standalone menerima Firebase');
  console.log('firestore_login_satu_test OK');
})().catch((e) => { console.error(e); process.exit(1); });
