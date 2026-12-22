/**
 * Admin-tulis katalog ke Firestore — gelombang admin sebelum cutover baca.
 * Keputusan RIDO 2026-12-21: admin tulis Firestore didahulukan.
 *
 * SAKLAR SAMA dengan adapter baca katalog, BAWAAAN MATI
 * (localStorage 'paket_firestore_catalog'='1' atau
 * window.PAKET_FIRESTORE_CATALOG=true, staging saja). Saklar mati =
 * admin persis live: login token lama + tulis GAS/spreadsheet.
 * Saklar nyala + sesi Firebase superadmin = tulis katalog
 * (products/categories/banners/tukar_poin->reward_catalog) ke Firestore;
 * sheet lain (pesanan/pengaturan/blog/notifikasi/poin/kredit) tetap GAS.
 *
 * Login memakai Firebase Authentication REST email/kata sandi.
 * Sesi (idToken+refreshToken) hanya di sessionStorage tab ini,
 * tidak pernah localStorage, dan dihapus saat keluar.
 * Keamanan tulis dijaga Security Rules: hanya UID superadmin.
 */
(function (global) {
  'use strict';

  var CONFIG = {
    apiKey: 'AIzaSyD_n2Ch2ryH-SHwP8FXURJeyO2PF5r871s',
    projectId: 'paketsembako'
  };
  // Konfigurasi web publik sama dengan adapter baca (bukan rahasia).
  if (global.FirestoreCatalog && global.FirestoreCatalog.config) {
    CONFIG.apiKey = global.FirestoreCatalog.config.apiKey;
    CONFIG.projectId = global.FirestoreCatalog.config.projectId;
  }

  var SESSION_KEY = 'paket_firestore_admin_session_v1';
  var KOLEKSI = {
    products: 'products',
    categories: 'categories',
    banners: 'banners',
    tukar_poin: 'reward_catalog',
    blog_posts: 'blog_posts',
    notifications: 'notifications',
    orders: 'orders'
  };
  var SHEET_KONTEN = { blog_posts: true, notifications: true };
  var STATUS_SEMBUNYI = ['sembunyikan', 'sembunyi', 'hidden', 'inactive',
    'nonaktif', 'tidak aktif', 'draft'];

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

  function storage() {
    try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; }
    catch (e) { return null; }
  }

  function bacaSesi() {
    var s = storage(); if (!s) return null;
    try {
      var sesi = JSON.parse(s.getItem(SESSION_KEY) || 'null');
      if (!sesi || !sesi.idToken || !sesi.uid) return null;
      return sesi;
    } catch (e) { return null; }
  }

  function simpanSesi(sesi) {
    var s = storage(); if (s) s.setItem(SESSION_KEY, JSON.stringify(sesi));
  }

  async function signIn(email, password, fetchImpl) {
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(
      'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' +
        encodeURIComponent(CONFIG.apiKey),
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(email || '').trim(),
          password: String(password || ''), returnSecureToken: true }) });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok || !body.idToken) {
      var kode = (body.error && body.error.message) || ('HTTP ' + res.status);
      throw new Error('Login Firebase gagal: ' + kode);
    }
    var sesi = { uid: body.localId, email: body.email || String(email || '').trim(),
      idToken: body.idToken, refreshToken: body.refreshToken || '',
      expiresAt: Date.now() + (Number(body.expiresIn) || 3600) * 1000 };
    simpanSesi(sesi);
    return { uid: sesi.uid, email: sesi.email };
  }

  function signOut() {
    var s = storage(); if (s) s.removeItem(SESSION_KEY);
  }

  // Token segar: refresh bila <5 menit lagi kedaluwarsa.
  async function tokenSegar(fetchImpl) {
    var sesi = bacaSesi();
    if (!sesi) throw new Error('Belum login Firebase. Masuk dulu sebagai superadmin.');
    if (sesi.expiresAt - Date.now() > 5 * 60 * 1000) return sesi.idToken;
    if (!sesi.refreshToken) { signOut(); throw new Error('Sesi Firebase kedaluwarsa, masuk lagi.'); }
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(
      'https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(CONFIG.apiKey),
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(sesi.refreshToken) });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok || !body.id_token) { signOut(); throw new Error('Sesi Firebase kedaluwarsa, masuk lagi.'); }
    sesi.idToken = body.id_token;
    sesi.refreshToken = body.refresh_token || sesi.refreshToken;
    sesi.expiresAt = Date.now() + (Number(body.expires_in) || 3600) * 1000;
    simpanSesi(sesi);
    return sesi.idToken;
  }

  function nilaiFirestore(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
      return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (Array.isArray(v)) return { arrayValue: { values: v.map(nilaiFirestore) } };
    if (typeof v === 'object') {
      var fields = {};
      Object.keys(v).forEach(function (k) { fields[k] = nilaiFirestore(v[k]); });
      return { mapValue: { fields: fields } };
    }
    return { stringValue: String(v) };
  }

  // Normalisasi sama dengan sinkronisasi bayangan: status sembunyi
  // memaksa is_active=false agar aturan menutup baca publik langsung.
  function normalisasi(sheet, data) {
    var dok = {};
    Object.keys(data || {}).forEach(function (k) {
      // Token/role GAS tidak boleh ikut tertulis ke Firestore.
      if (['token', 'admin_token', 'role', 'admin_role'].indexOf(k) === -1) dok[k] = data[k];
    });
    if (sheet === 'products' || sheet === 'categories') {
      var status = String(dok.status || '').trim().toLowerCase();
      if (STATUS_SEMBUNYI.indexOf(status) !== -1 || dok.tampil === false) {
        dok.is_active = false;
      } else if (dok.is_active === undefined) {
        dok.is_active = true;
      } else {
        dok.is_active = dok.is_active === true || dok.is_active === 'true' || dok.is_active === 1;
      }
    }
    if (sheet === 'banners' && dok.sort_order === undefined && dok.urutan !== undefined) {
      dok.sort_order = Number(dok.urutan) || 0;
    }
    dok.updated_at = new Date().toISOString();
    return dok;
  }

  function urlDokumen(koleksi, id) {
    return 'https://firestore.googleapis.com/v1/projects/' + CONFIG.projectId +
      '/databases/(default)/documents/' + koleksi + '/' + encodeURIComponent(String(id));
  }

  async function tulis(sheet, id, data, fetchImpl) {
    var koleksi = KOLEKSI[sheet];
    if (!koleksi) throw new Error('Sheet ' + sheet + ' belum pindah ke Firestore.');
    if (id === undefined || id === null || String(id) === '') {
      throw new Error('ID wajib untuk tulis Firestore ' + sheet + '.');
    }
    var token = await tokenSegar(fetchImpl);
    var dok = normalisasi(sheet, Object.assign({}, data, { id: (data && data.id !== undefined) ? data.id : id }));
    var fields = {};
    Object.keys(dok).forEach(function (k) { fields[k] = nilaiFirestore(dok[k]); });
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(urlDokumen(koleksi, id), {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: fields })
    });
    if (!res.ok) throw new Error('Firestore tulis ' + koleksi + '/' + id + ' -> HTTP ' + res.status);
    return { success: true, affected: 1, id: String(id), source: 'firestore' };
  }

  async function hapus(sheet, id, fetchImpl) {
    var koleksi = KOLEKSI[sheet];
    if (!koleksi) throw new Error('Sheet ' + sheet + ' belum pindah ke Firestore.');
    var token = await tokenSegar(fetchImpl);
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(urlDokumen(koleksi, id), {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + token }
    });
    if (!res.ok) throw new Error('Firestore hapus ' + koleksi + '/' + id + ' -> HTTP ' + res.status);
    return { success: true, affected: 1, id: String(id), source: 'firestore' };
  }

  // Sembunyikan/tampilkan produk = update status+is_active sekaligus.
  function setProdukSembunyi(id, sembunyi, fetchImpl) {
    return tulis('products', id,
      { status: sembunyi ? 'sembunyikan' : 'tampil', is_active: !sembunyi }, fetchImpl);
  }

  /**
   * Bungkus GASActions: saklar nyala + sesi Firebase + sheet katalog
   * -> Firestore; selain itu jalur GAS lama persis. Tanpa sesi Firebase
   * saat saklar nyala, tulis katalog DITOLAK (bukan diam-diam ke GAS)
   * agar tidak ada dua sumber kebenaran.
   */
  function installRouter(gas) {
    if (!gas || gas.__firestoreRouter) return gas;
    var asli = { create: gas.create.bind(gas), update: gas.update.bind(gas),
      delete: gas.delete.bind(gas), saveCategory: gas.saveCategory && gas.saveCategory.bind(gas),
      deleteCategory: gas.deleteCategory && gas.deleteCategory.bind(gas),
      bulkUpdateWithFallback: gas.bulkUpdateWithFallback && gas.bulkUpdateWithFallback.bind(gas) };
    function saklarKontenNyala() {
      // Cutover konten 2026-12-22: bawaan NYALA, rollback =false/'0'.
      if (global.PAKET_FIRESTORE_CONTENT === false) return false;
      try {
        if (typeof localStorage !== 'undefined' &&
          localStorage.getItem('paket_firestore_content') === '0') return false;
      } catch (e) { /* abaikan, bawaan nyala */ }
      return true;
    }
    function keFirestore(sheet) {
      if (sheet === 'orders') return false;
      if (!KOLEKSI[sheet]) return false;
      // Blog/notifikasi gelombang tersendiri, cutover nyala; katalog
      // mengikuti saklar katalog yang sudah cutover.
      return SHEET_KONTEN[sheet] ? saklarKontenNyala() : saklarNyala();
    }
    gas.create = function (sheet, data) {
      if (!keFirestore(sheet)) return asli.create(sheet, data);
      return tulis(sheet, data && data.id, data);
    };
    gas.update = function (sheet, id, data) {
      if (!keFirestore(sheet)) return asli.update(sheet, id, data);
      // PATCH Firestore mengganti seluruh dokumen: gabung dulu dengan
      // dokumen lama agar field lain tidak hilang.
      return bacaDokumen(sheet, id).then(function (lama) {
        return tulis(sheet, id, Object.assign({}, lama || {}, data || {}));
      });
    };
    gas.delete = function (sheet, id) {
      if (!keFirestore(sheet)) return asli.delete(sheet, id);
      return hapus(sheet, id);
    };
    if (asli.saveCategory) gas.saveCategory = function (data) {
      if (!keFirestore('categories')) return asli.saveCategory(data);
      return bacaDokumen('categories', data && data.id).then(function (lama) {
        return tulis('categories', data && data.id, Object.assign({}, lama || {}, data || {}));
      });
    };
    if (asli.deleteCategory) gas.deleteCategory = function (id) {
      if (!keFirestore('categories')) return asli.deleteCategory(id);
      return hapus('categories', id);
    };
    if (asli.bulkUpdateWithFallback) gas.bulkUpdateWithFallback = async function (sheet, updates, deps) {
      if (!keFirestore(sheet)) return asli.bulkUpdateWithFallback(sheet, updates, deps);
      var rows = Array.isArray(updates) ? updates : [];
      var success = 0, failed = 0, failedIds = [];
      for (var i = 0; i < rows.length; i++) {
        try { await gas.update(sheet, rows[i].id, rows[i].payload || rows[i].data || {}); success++; }
        catch (e) { failed++; failedIds.push(String(rows[i].id)); }
        if (deps && deps.onProgress) deps.onProgress(i + 1, rows.length);
      }
      return { success: success, failed: failed, failedIds: failedIds, mode: 'firestore' };
    };
    gas.__firestoreRouter = true;
    return gas;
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
      var out = {}, f = v.mapValue.fields || {};
      Object.keys(f).forEach(function (k) { out[k] = decodeValue(f[k]); });
      return out;
    }
    return null;
  }

  async function bacaDokumen(sheet, id, fetchImpl) {
    var token = await tokenSegar(fetchImpl);
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(urlDokumen(KOLEKSI[sheet], id),
      { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Firestore baca ' + sheet + '/' + id + ' -> HTTP ' + res.status);
    var doc = await res.json();
    var out = {}, f = doc.fields || {};
    Object.keys(f).forEach(function (k) { out[k] = decodeValue(f[k]); });
    return out;
  }


  // Gelombang pesanan: saklar BAWAAAN NYALA; rollback false/'0'.
  function saklarPesananNyala() {
    if (global.PAKET_FIRESTORE_ORDERS === false) return false;
    try { return !(typeof localStorage !== 'undefined' &&
      localStorage.getItem('paket_firestore_orders') === '0'); }
    catch (e) { return true; }
  }
  async function listOrders(fetchImpl) {
    var token = await tokenSegar(fetchImpl);
    var doFetch = fetchImpl || global.fetch;
    var url = 'https://firestore.googleapis.com/v1/projects/' + CONFIG.projectId +
      '/databases/(default)/documents/orders?pageSize=300';
    var res = await doFetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Firestore orders HTTP ' + res.status);
    var body = await res.json();
    return (body.documents || []).map(function (doc) {
      var out = {}, f = doc.fields || {};
      Object.keys(f).forEach(function (k) { out[k] = decodeValue(f[k]); });
      if (!out.id) out.id = doc.name.split('/').pop();
      out._source = 'firestore';
      if (out.poin === undefined && out.poin_estimasi !== undefined) out.poin = out.poin_estimasi;
      return out;
    });
  }
  // PATCH updateMask: hanya field berubah, dokumen lain utuh.
  async function patchOrder(id, data, fetchImpl) {
    var token = await tokenSegar(fetchImpl);
    var dok = Object.assign({}, data, { updated_at: new Date().toISOString() });
    var fields = {}; Object.keys(dok).forEach(function (k) { fields[k] = nilaiFirestore(dok[k]); });
    var mask = Object.keys(dok).map(function (k) {
      return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
    var doFetch = fetchImpl || global.fetch;
    var res = await doFetch(urlDokumen('orders', id) + '?' + mask, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: fields }) });
    if (!res.ok) throw new Error('Firestore orders/' + id + ' HTTP ' + res.status);
    return { success: true, affected: 1, id: String(id), source: 'firestore' };
  }
  function updateOrderStatus(id, status, fetchImpl) {
    return patchOrder(id, { status: String(status || '') }, fetchImpl);
  }
  // Gabung daftar lama spreadsheet + Firestore, dedupe per id
  // (Firestore menang), urut tanggal desc bila bisa.
  function mergeOrders(gasRows, fsRows) {
    var map = {};
    (gasRows || []).forEach(function (o) { map[String(o.id || o.order_id)] = Object.assign({}, o, { _source: o._source || 'gas' }); });
    (fsRows || []).forEach(function (o) { map[String(o.id || o.order_id)] = o; });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  var FirestoreAdmin = {
    enabled: saklarNyala,
    sessionKey: SESSION_KEY,
    collections: KOLEKSI,
    signIn: signIn,
    signOut: signOut,
    currentUser: function () {
      var s = bacaSesi();
      return s ? { uid: s.uid, email: s.email } : null;
    },
    write: tulis,
    remove: hapus,
    read: bacaDokumen,
    setProductHidden: setProdukSembunyi,
    normalize: normalisasi,
    installRouter: installRouter,
    ordersEnabled: saklarPesananNyala,
    listOrders: listOrders,
    patchOrder: patchOrder,
    updateOrderStatus: updateOrderStatus,
    mergeOrders: mergeOrders
  };

  global.FirestoreAdmin = FirestoreAdmin;
  if (typeof module !== 'undefined' && module.exports) module.exports = FirestoreAdmin;
  // Di browser admin: pasang router begitu GASActions tersedia.
  if (global.GASActions) installRouter(global.GASActions);
})(typeof window !== 'undefined' ? window : globalThis);
