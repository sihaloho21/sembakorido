const assert = require('assert');
const fs = require('fs');

// Cutover: saklar bawaan NYALA; rollback eksplisit mematikannya.
delete globalThis.PAKET_FIRESTORE_CATALOG;
const adapter = require('../assets/js/firestore-catalog.js');
assert.strictEqual(adapter.enabled(), true, 'saklar bawaan nyala (cutover)');
globalThis.PAKET_FIRESTORE_CATALOG = false;
assert.strictEqual(adapter.enabled(), false, 'rollback saklar mati');
delete globalThis.PAKET_FIRESTORE_CATALOG;
assert.strictEqual(adapter.config.projectId, 'paketsembako');

// Adapter terpasang di index, saklar bawaan nyala,
// dan semua titik muat katalog lewat withFallback (gagal -> GAS).
const index = fs.readFileSync('index.html', 'utf8');
assert(index.includes('firestore-catalog'), 'index staging memuat adapter');
const scriptJs = fs.readFileSync('assets/js/script.js', 'utf8');
assert((scriptJs.match(/FirestoreCatalog\.withFallback/g) || []).length >= 3, 'produk/kategori/hadiah lewat fallback');
const bannerJs = fs.readFileSync('assets/js/promo-banner-carousel.js', 'utf8');
assert(bannerJs.includes('FirestoreCatalog.withFallback'), 'banner lewat fallback');

function mockFetch(captured) {
  return async (url, opts) => {
    captured.push({ url, body: JSON.parse(opts.body) });
    const coll = captured[captured.length - 1].body.structuredQuery.from[0].collectionId;
    const docs = {
      products: [
        { name: 'projects/p/databases/(default)/documents/products/1', fields: { id: { integerValue: '1' }, nama: { stringValue: 'Tampil' }, harga: { integerValue: '3500' }, stok: { integerValue: '20' }, status: { stringValue: 'tampil' }, is_active: { booleanValue: true } } },
        { name: 'projects/p/databases/(default)/documents/products/2', fields: { id: { integerValue: '2' }, nama: { stringValue: 'Sembunyi' }, status: { stringValue: 'sembunyikan' }, is_active: { booleanValue: true } } }
      ],
      categories: [
        { name: 'projects/p/databases/(default)/documents/categories/9', fields: { id: { integerValue: '9' }, nama: { stringValue: 'Mie' }, is_active: { booleanValue: true } } }
      ],
      banners: [
        { name: 'projects/p/databases/(default)/documents/banners/b1', fields: { id: { stringValue: 'b1' }, title: { stringValue: 'Aktif' }, status: { stringValue: 'active' } } }
      ],
      reward_catalog: [
        { name: 'projects/p/databases/(default)/documents/reward_catalog/7', fields: { id: { integerValue: '7' }, nama: { stringValue: 'Hadiah' }, poin: { integerValue: '2' } } }
      ]
    }[coll] || [];
    return { ok: true, status: 200, json: async () => docs.map(document => ({ document })) };
  };
}

(async () => {
  const captured = [];
  const fetchImpl = mockFetch(captured);
  const products = await adapter.fetchProducts(fetchImpl);
  assert.strictEqual(products.length, 1, 'produk sembunyikan tersaring');
  assert.strictEqual(products[0].nama, 'Tampil');
  assert.strictEqual(products[0].harga, 3500);
  // Query wajib memfilter is_active/status sesuai aturan.
  const q = captured[0].body.structuredQuery;
  assert.strictEqual(q.where.fieldFilter.field.fieldPath, 'is_active');
  assert.strictEqual(q.where.fieldFilter.value.booleanValue, true);

  const banners = await adapter.fetchBanners(fetchImpl);
  assert.strictEqual(banners.length, 1);
  const bq = captured[captured.length - 1].body.structuredQuery;
  assert.strictEqual(bq.where.fieldFilter.field.fieldPath, 'status');
  assert.strictEqual(bq.where.fieldFilter.value.stringValue, 'active');

  const catalog = await adapter.fetchCatalog(fetchImpl);
  assert.strictEqual(catalog.categories.length, 1);
  assert.strictEqual(catalog.rewards.length, 1);
  // Fallback: rollback saklar mati -> GAS; nyala tapi Firestore gagal -> GAS.
  globalThis.PAKET_FIRESTORE_CATALOG = false;
  assert.deepStrictEqual(await adapter.withFallback(async () => ['fs'], async () => ['gas']), ['gas'], 'saklar mati langsung GAS');
  globalThis.PAKET_FIRESTORE_CATALOG = true;
  const fb = await adapter.withFallback(async () => { throw new Error('down'); }, async () => ['gas']);
  assert.deepStrictEqual(fb, ['gas'], 'Firestore gagal fallback GAS');
  const ok = await adapter.withFallback(async () => ['fs'], async () => ['gas']);
  assert.deepStrictEqual(ok, ['fs'], 'Firestore sehat dipakai');
  delete globalThis.PAKET_FIRESTORE_CATALOG;
  console.log('firestore_catalog_adapter_test: OK');
})().catch(e => { console.error(e); process.exit(1); });
