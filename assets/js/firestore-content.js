/**
 * Adapter baca blog + notifikasi publik dari Firestore — gelombang
 * migrasi sesudah cutover katalog (2026-12-22, staging).
 *
 * CUTOVER 2026-12-22: saklar bawaan NYALA — blog/notifikasi publik
 * membaca Firestore, gagal/kosong fallback otomatis ke GAS.
 * Rollback: PAKET_FIRESTORE_CONTENT=false atau localStorage
 * 'paket_firestore_content'='0'.
 *
 * Query wajib memfilter status sesuai Security Rules:
 * blog_posts status='published', notifications status='Published'.
 * Notifikasi per-pengguna (public_user_notifications) TIDAK di sini:
 * tetap GAS sampai gelombang pesanan/akun.
 */
(function (global) {
  'use strict';
  var PROJECT_ID = 'paketsembako';

  function saklarNyala() {
    if (global.PAKET_FIRESTORE_CONTENT === false) return false;
    try {
      if (typeof localStorage !== 'undefined' &&
        localStorage.getItem('paket_firestore_content') === '0') return false;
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
      var out = {}; var fields = v.mapValue.fields || {};
      Object.keys(fields).forEach(function (k) { out[k] = decodeValue(fields[k]); });
      return out;
    }
    return null;
  }

  function decodeDocument(doc) {
    var out = {}; var fields = (doc && doc.fields) || {};
    Object.keys(fields).forEach(function (k) { out[k] = decodeValue(fields[k]); });
    if (out.id === undefined && doc && doc.name) out.id = doc.name.split('/').pop();
    return out;
  }

  async function runQuery(collectionId, status, fetchImpl) {
    var doFetch = fetchImpl || global.fetch;
    var url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID +
      '/databases/(default)/documents:runQuery';
    var res = await doFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: collectionId }],
        where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL',
          value: { stringValue: status } } }
      } })
    });
    if (!res.ok) throw new Error('Firestore ' + collectionId + ' HTTP ' + res.status);
    var rows = await res.json();
    return (Array.isArray(rows) ? rows : [])
      .filter(function (r) { return r && r.document; })
      .map(function (r) { return decodeDocument(r.document); });
  }

  var FirestoreContent = {
    saklarNyala: saklarNyala,
    fetchBlogPosts: function (fetchImpl) {
      return runQuery('blog_posts', 'published', fetchImpl);
    },
    fetchNotifications: function (fetchImpl) {
      return runQuery('notifications', 'Published', fetchImpl);
    },
    // Bungkus pemuat GAS: saklar mati langsung GAS; nyala coba
    // Firestore, gagal/kosong fallback GAS.
    denganFallback: async function (jenis, gasFn, fetchImpl) {
      if (!saklarNyala()) return gasFn();
      try {
        var hasil = jenis === 'blog'
          ? await this.fetchBlogPosts(fetchImpl)
          : await this.fetchNotifications(fetchImpl);
        if (!hasil.length) throw new Error('Firestore kosong');
        return hasil;
      } catch (e) {
        if (typeof console !== 'undefined') {
          console.warn('[FirestoreContent] fallback GAS:', e && e.message);
        }
        return gasFn();
      }
    }
  };

  global.FirestoreContent = FirestoreContent;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FirestoreContent;
  }
})(typeof window !== 'undefined' ? window : globalThis);
