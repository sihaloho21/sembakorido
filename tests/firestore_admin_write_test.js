const assert = require('assert');
const fs = require('fs');

// Penyimpanan mock: sesi persisten localStorage (penyatuan login 2026-12-22).
const sesi = new Map(), lokal = new Map();
global.sessionStorage = { getItem: k => sesi.get(k) ?? null, setItem: (k, v) => sesi.set(k, String(v)), removeItem: k => sesi.delete(k) };
global.localStorage = { getItem: k => lokal.get(k) ?? null, setItem: (k, v) => lokal.set(k, String(v)), removeItem: k => lokal.delete(k) };
delete globalThis.PAKET_FIRESTORE_CATALOG;
const admin = require('../admin/js/firestore-admin.js');
assert.strictEqual(admin.enabled(), true, 'saklar bawaan nyala (cutover)');
globalThis.PAKET_FIRESTORE_CATALOG = false;
assert.strictEqual(admin.enabled(), false, 'rollback saklar mati');
delete globalThis.PAKET_FIRESTORE_CATALOG;

// Normalisasi: sembunyikan memaksa is_active=false, token GAS dibuang.
const n = admin.normalize('products', { id: 'x', status: 'sembunyikan', is_active: true, token: 'rahasia', harga: 3500 });
assert.strictEqual(n.is_active, false);
assert.strictEqual('token' in n, false, 'token GAS tidak tertulis');
assert.strictEqual(admin.normalize('banners', { id: 'b', urutan: 3 }).sort_order, 3);

// Router: saklar mati (rollback) -> GAS; nyala tanpa sesi -> ditolak.
globalThis.PAKET_FIRESTORE_CATALOG = false;
let gasCalls = [];
const gas = {
  create: async (s, d) => { gasCalls.push(['create', s]); return { success: true }; },
  update: async (s, id, d) => { gasCalls.push(['update', s]); return { success: true }; },
  delete: async (s, id) => { gasCalls.push(['delete', s]); return { success: true }; },
  saveCategory: async d => { gasCalls.push(['saveCategory']); return { success: true }; },
  deleteCategory: async id => { gasCalls.push(['deleteCategory']); return { success: true }; },
  bulkUpdateWithFallback: async () => ({ success: 0, failed: 0, failedIds: [], mode: 'gas' })
};
admin.installRouter(gas);

(async () => {
  await gas.create('products', { id: 'p1' });
  assert.deepStrictEqual(gasCalls, [['create', 'products']], 'saklar mati jalur GAS');

  globalThis.PAKET_FIRESTORE_CATALOG = true;
  await assert.rejects(() => gas.create('products', { id: 'p1', nama: 'Uji' }),
    /Belum login Firebase/, 'saklar nyala tanpa sesi ditolak');
  assert.strictEqual(gasCalls.length, 1, 'tidak jatuh diam-diam ke GAS');
  // Sheet belum pindah tetap GAS walau saklar nyala.
  await gas.update('orders', 'o1', { status: 'x' });
  assert.deepStrictEqual(gasCalls[1], ['update', 'orders'], 'pesanan tetap GAS');

  // Login mock -> sesi persisten localStorage, bukan sessionStorage.
  const calls = [];
  const mockFetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    if (url.includes('signInWithPassword')) {
      return { ok: true, status: 200, json: async () => ({ localId: 'uid-super', email: 'super@contoh.id', idToken: 'tok-1', refreshToken: 'ref-1', expiresIn: '3600' }) };
    }
    if (opts.method === 'PATCH' || opts.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({}) };
    }
    // GET dokumen lama untuk gabung update
    return { ok: true, status: 200, json: async () => ({ fields: { id: { stringValue: 'p1' }, nama: { stringValue: 'Lama' }, harga: { integerValue: '3500' }, stok: { integerValue: '20' } } }) };
  };
  global.fetch = mockFetch;
  const user = await admin.signIn('super@contoh.id', 'kata-sandi-uji', mockFetch);
  assert.strictEqual(user.uid, 'uid-super');
  assert(lokal.has(admin.sessionKey), 'sesi persisten di localStorage');
  assert.strictEqual(sesi.has(admin.sessionKey), false, 'sesi tidak di sessionStorage');

  // Tulis produk/kategori/banner/hadiah + sembunyi + hapus lewat router.
  await gas.create('products', { id: 'p2', nama: 'Baru', harga: 1000, status: 'tampil' });
  await gas.update('products', 'p1', { harga: 4000 });
  await gas.saveCategory({ id: 'c1', nama: 'Mie', parent_id: '', is_active: true });
  await gas.create('banners', { id: 'b1', title: 'Promo', status: 'active', urutan: 1 });
  await gas.create('tukar_poin', { id: 'r1', nama: 'Hadiah', poin: 2 });
  await admin.setProductHidden('p2', true, mockFetch);
  await gas.delete('products', 'p2');
  const patch = calls.filter(c => c.method === 'PATCH');
  assert(patch.some(c => c.url.endsWith('/documents/products/p2')), 'produk ke products');
  assert(patch.some(c => c.url.endsWith('/documents/categories/c1')), 'kategori ke categories');
  assert(patch.some(c => c.url.endsWith('/documents/banners/b1')), 'banner ke banners');
  assert(patch.some(c => c.url.endsWith('/documents/reward_catalog/r1')), 'tukar_poin ke reward_catalog');
  assert(patch.every(c => c.headers.Authorization === 'Bearer tok-1'), 'Bearer superadmin');
  const upd = JSON.parse(patch.find(c => c.url.endsWith('/products/p1')).body);
  assert.strictEqual(upd.fields.nama.stringValue, 'Lama', 'update menggabung dokumen lama');
  assert.strictEqual(upd.fields.harga.integerValue, '4000');
  const sembunyi = JSON.parse(patch.filter(c => c.url.endsWith('/products/p2')).pop().body);
  assert.strictEqual(sembunyi.fields.is_active.booleanValue, false, 'sembunyi is_active=false');
  assert(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/products/p2')), 'hapus Firestore');

  // Bulk produk lewat Firestore.
  const bulk = await gas.bulkUpdateWithFallback('products', [{ id: 'p1', payload: { stok: 19 } }]);
  assert.deepStrictEqual([bulk.success, bulk.failed, bulk.mode], [1, 0, 'firestore']);

  // Keluar menghapus sesi; tulis berikutnya ditolak.
  admin.signOut();
  assert.strictEqual(admin.currentUser(), null);
  await assert.rejects(() => gas.create('products', { id: 'p3' }), /Belum login Firebase/);
  delete globalThis.PAKET_FIRESTORE_CATALOG;

  // Pemasangan staging: admin+login memuat modul, form Firebase ada.
  assert(fs.readFileSync('admin/index.html', 'utf8').includes('firestore-admin.js'));
  const login = fs.readFileSync('admin/login.html', 'utf8');
  assert(login.includes('firebase-login-form') && login.includes('firestore-admin.js'));
  console.log('firestore_admin_write_test: OK');
})().catch(e => { console.error(e); process.exit(1); });
