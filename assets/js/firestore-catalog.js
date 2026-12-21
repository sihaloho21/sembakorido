/**
 * Adapter baca katalog publik dari Firestore — Tahap 3 migrasi Firebase.
 *
 * CUTOVER 2026-12-21: saklar bawaan NYALA — katalog publik membaca
 * Firestore, gagal/kosong fallback otomatis ke GAS/spreadsheet.
 * Rollback: PAKET_FIRESTORE_CATALOG=false atau localStorage
 * 'paket_firestore_catalog'='0' (lihat saklarNyala).
 *
 * Baca memakai Firestore REST publik + konfigurasi web publik proyek
 * "paketsembako" (bukan rahasia; keamanan dijaga Security Rules).
 * Query WAJIB memfilter is_active/status: aturan menolak query publik
 * tanpa filter aktif.
 */
(function (global) {
  'use strict';

  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyD_n2Ch2ryH-SHwP8FXURJeyO2PF5r871s',
    authDomain: 'paketsembako.firebaseapp.com',
    projectId: 'paketsembako',
    storageBucket: 'paketsembako.firebasestorage.app',
    messagingSenderId: '738715841730',
    appId: '1:738715841730:web:718100ebf4a5f5a572775b'
  };

  // Cutover katalog 2026-12-21: saklar bawaan NYALA (baca+tulis katalog
  // Firestore, fallback GAS untuk baca publik). Rollback instan:
  // window.PAKET_FIRESTORE_CATALOG = false sebelum file dimuat, atau
  // localStorage 'paket_firestore_catalog' = '0'.
  function saklarNyala() {
    if (global.PAKET_FIRESTORE_CATALOG === false) return false;
    try {
      if (typeof localStorage !== 'undefined' &&
        localStorage.getItem('paket_firestore_catalog') === '0') return false;
    } catch (e) { /* abaikan, bawaan nyala */ }
    return true;
  }

  function decodeValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
    if ('mapValue' in v) {
      var out = {};
      var fields = v.mapValue.fields || {};
      Object.keys(fields).forEach(function (k) { out[k] = decodeValue(fields[k]); });
      return out;
    }
    return null;
  }

  function decodeDocument(doc) {
    var out = {};
    var fields = (doc && doc.fields) || {};
    Object.keys(fields).forEach(function (k) { out[k] = decodeValue(fields[k]); });
    if (out.id === undefined && doc && doc.name) {
      out.id = doc.name.split('/').pop();
    }
    return out;
  }

  function filterSama(fieldPath, value) {
    return { fieldFilter: { field: { fieldPath: fieldPath }, op: 'EQUAL', value: value } };
  }

  async function runQuery(collectionId, where, fetchImpl) {
    var doFetch = fetchImpl || global.fetch;
    var url = 'https://firestore.googleapis.com/v1/projects/' +
      FIREBASE_CONFIG.projectId + '/databases/(default)/documents:runQuery';
    var structuredQuery = { from: [{ collectionId: collectionId }] };
    if (where) structuredQuery.where = where;
    var res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: structuredQuery })
    });
    if (!res.ok) {
      throw new Error('Firestore ' + collectionId + ' -> HTTP ' + res.status);
    }
    var rows = await res.json();
    return rows.filter(function (r) { return r.document; })
      .map(function (r) { return decodeDocument(r.document); });
  }

  var FirestoreCatalog = {
    config: FIREBASE_CONFIG,
    enabled: saklarNyala,
    decodeDocument: decodeDocument,
    // Produk aktif saja. Catatan Tahap 3: normalisasi sinkronisasi awal
    // menandai produk berstatus 'sembunyikan' sebagai is_active=true,
    // jadi adapter menyaringnya lagi di klien agar sama dengan publik GAS.
    // Perbaikan permanen (is_active=false untuk 'sembunyikan' + sinkron
    // ulang) wajib sebelum cutover, karena aturan saja belum menutupnya.
    fetchProducts: async function (fetchImpl) {
      var rows = await runQuery('products', filterSama('is_active', { booleanValue: true }), fetchImpl);
      return rows.filter(function (p) {
        return String(p.status || '').trim().toLowerCase() !== 'sembunyikan';
      });
    },
    fetchCategories: function (fetchImpl) {
      return runQuery('categories', filterSama('is_active', { booleanValue: true }), fetchImpl);
    },
    fetchBanners: async function (fetchImpl) {
      var rows = await runQuery('banners', filterSama('status', { stringValue: 'active' }), fetchImpl);
      return rows.sort(function (a, b) {
        return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
      });
    },
    // Saklar nyala (bawaan) -> Firestore, gagal/kosong -> GAS.
    // Saklar mati (rollback) -> langsung GAS.
    withFallback: async function (fsFn, gasFn) {
      if (!saklarNyala()) return gasFn();
      try {
        var hasil = await fsFn();
        if (Array.isArray(hasil) && hasil.length === 0) throw new Error('Firestore kosong');
        return hasil;
      } catch (e) {
        if (typeof console !== 'undefined') console.warn('[FirestoreCatalog] fallback GAS:', e && e.message);
        return gasFn();
      }
    },
    // reward_catalog terbaca publik penuh menurut aturan.
    fetchRewards: function (fetchImpl) {
      return runQuery('reward_catalog', null, fetchImpl);
    },
    fetchCatalog: async function (fetchImpl) {
      var hasil = await Promise.all([
        this.fetchProducts(fetchImpl),
        this.fetchCategories(fetchImpl),
        this.fetchBanners(fetchImpl),
        this.fetchRewards(fetchImpl)
      ]);
      return { products: hasil[0], categories: hasil[1], banners: hasil[2], rewards: hasil[3] };
    }
  };

  global.FirestoreCatalog = FirestoreCatalog;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FirestoreCatalog;
  }
})(typeof window !== 'undefined' ? window : globalThis);
