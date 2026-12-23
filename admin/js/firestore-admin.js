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
 * Penyatuan login 2026-12-22: sesi persisten di localStorage
 * (setara persistensi LOCAL Firebase SDK) agar tidak hilang saat
 * tab/browser ditutup; sesi lama sessionStorage dimigrasi.
 * Dihapus total saat keluar. Rollback: saklar katalog mati =
 * login token legacy seperti semula.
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
    orders: 'orders',
    user_points: 'user_points',
    point_transactions: 'point_transactions',
    referrals: 'referrals',
    credit_accounts: 'credit_accounts',
    credit_invoices: 'credit_invoices',
    credit_ledger: 'credit_ledger',
    settings_public: 'settings_public'
  };
  var SHEET_LOYALITAS = { user_points: true, point_transactions: true,
    referrals: true, credit_accounts: true, credit_invoices: true,
    credit_ledger: true, settings_public: true };
  // Gelombang terakhir cutover 2026-12-22: saklar BAWAAAN NYALA
  // (poin/kredit/pengaturan Firestore, fallback GAS). Rollback:
  // window.PAKET_FIRESTORE_LOYALTY=false atau localStorage
  // 'paket_firestore_loyalty'='0'.
  function saklarLoyalitasNyala() {
    if (global.PAKET_FIRESTORE_LOYALTY === false) return false;
    try { return !(typeof localStorage !== 'undefined' &&
      localStorage.getItem('paket_firestore_loyalty') === '0'); }
    catch (e) { return true; }
  }
  // Pengaturan rahasia tidak pernah ditulis dari browser ke
  // settings_public; settings_private tertutup total oleh aturan.
  function klasifikasiSetting(key) {
    var k = String(key || '').toLowerCase();
    if (/webhook|token|secret|password|api_key|pilot_allow|allow_phones|alert_email|notification_email/.test(k)) return 'private';
    return 'public';
  }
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

  function storages() {
    var out = [];
    try { if (typeof localStorage !== 'undefined') out.push(localStorage); } catch (e) {}
    try { if (typeof sessionStorage !== 'undefined') out.push(sessionStorage); } catch (e) {}
    return out;
  }

  function bacaSesi() {
    var daftar = storages();
    for (var i = 0; i < daftar.length; i++) {
      try {
        var sesi = JSON.parse(daftar[i].getItem(SESSION_KEY) || 'null');
        if (sesi && sesi.idToken && sesi.uid) {
          if (i > 0) simpanSesi(sesi); // migrasi sessionStorage -> persisten
          return sesi;
        }
      } catch (e) { /* coba storage berikut */ }
    }
    return null;
  }

  function simpanSesi(sesi) {
    var daftar = storages();
    if (daftar.length) daftar[0].setItem(SESSION_KEY, JSON.stringify(sesi));
    // Satu sumber kebenaran: hapus salinan tab lama.
    for (var i = 1; i < daftar.length; i++) daftar[i].removeItem(SESSION_KEY);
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
    storages().forEach(function (s) { s.removeItem(SESSION_KEY); });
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
    if (sheet === 'user_points') {
      // Samakan alias lama agar saldo basi tidak menutupi nilai baru
      // (terutama reset ke 0: points=0, poin lama=1).
      if (dok.points !== undefined && dok.points !== null) {
        dok.poin = Number(dok.points) || 0;
        dok.points = dok.poin;
      }
      if (dok.phone && !dok.whatsapp) dok.whatsapp = dok.phone;
      if (dok.whatsapp && !dok.phone) dok.phone = dok.whatsapp;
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
      bulkUpdateWithFallback: gas.bulkUpdateWithFallback && gas.bulkUpdateWithFallback.bind(gas),
      upsertSetting: gas.upsertSetting && gas.upsertSetting.bind(gas) };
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
      if (SHEET_LOYALITAS[sheet]) return saklarLoyalitasNyala();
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
    if (asli.upsertSetting) gas.upsertSetting = function (key, value) {
      if (!saklarLoyalitasNyala()) return asli.upsertSetting(key, value);
      if (klasifikasiSetting(key) === 'private') {
        return Promise.reject(new Error('Setting rahasia ' + key +
          ' tidak ditulis dari browser; tetap di jalur aman GAS/konsol.'));
      }
      return tulis('settings_public', key, { key: String(key), value: String(value) });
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


  // Dokumen user_points hasil sinkronisasi awal memakai nama field
  // whatsapp/poin/updated_at, sedangkan UI admin (dan awardOrderPoints)
  // memakai phone/points/last_updated. Tanpa pemetaan ini tabel Poin
  // Pengguna tampil kosong + "NaN Poin" (bug uji live 2026-12-22).
  // Normalisasi di adapter agar semua pembaca (tabel, Edit Poin,
  // rekonsiliasi) menerima bentuk kanonis yang sama.
  function normalisasiBarisPoin(row) {
    var out = Object.assign({}, row || {});
    var phone = out.phone || out.whatsapp || out.no_whatsapp ||
      out.nomor_whatsapp || out.wa || '';
    if (!phone && out.id && /^\+?[0-9][0-9\- ]{7,}$/.test(String(out.id))) {
      phone = out.id;
    }
    out.phone = String(phone || '');
    var saldo = [out.points, out.poin, out.balance, out.saldo,
      out.total_points, out.point].find(function (v) {
        return v !== undefined && v !== null && v !== '';
      });
    var angka = Number(String(saldo).replace(',', '.'));
    out.points = isFinite(angka) ? angka : 0;
    out.last_updated = out.last_updated || out.updated_at ||
      out.last_update || out.tanggal_update || '-';
    if (!out.id && out.phone) out.id = out.phone;
    return out;
  }

  async function listCollection(sheet, fetchImpl) {
    if (!KOLEKSI[sheet]) throw new Error('Sheet ' + sheet + ' belum pindah.');
    var token = await tokenSegar(fetchImpl);
    var doFetch = fetchImpl || global.fetch;
    var url = 'https://firestore.googleapis.com/v1/projects/' + CONFIG.projectId +
      '/databases/(default)/documents/' + KOLEKSI[sheet] + '?pageSize=300';
    var res = await doFetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Firestore ' + sheet + ' HTTP ' + res.status);
    var body = await res.json();
    return (body.documents || []).map(function (doc) {
      var out = {}, f = doc.fields || {};
      Object.keys(f).forEach(function (k) { out[k] = decodeValue(f[k]); });
      if (!out.id) out.id = doc.name.split('/').pop();
      out._source = 'firestore';
      return sheet === 'user_points' ? normalisasiBarisPoin(out) : out;
    });
  }
  // Saklar mati/gagal baca -> GAS. Tulis TIDAK fallback diam-diam
  // (dua sumber kebenaran); pemanggil memutuskan.
  async function readLoyaltyWithFallback(sheet, gasFn, fetchImpl) {
    if (!saklarLoyalitasNyala()) return gasFn();
    try { return await listCollection(sheet, fetchImpl); }
    catch (e) {
      // Sesi Firebase aktif: JANGAN diam-diam tampil data spreadsheet
      // basi (membingungkan, bug 2026-12-22). Fallback hanya mode token.
      if (bacaSesi()) throw new Error('Gagal membaca ' + sheet +
        ' dari Firestore (' + (e.message || e) + '). Data spreadsheet ' +
        'tidak ditampilkan agar tidak basi; periksa koneksi/login Firebase.');
      return gasFn();
    }
  }
  function namaDokumen(koleksi, id) {
    return 'projects/' + CONFIG.projectId + '/databases/(default)/documents/' +
      koleksi + '/' + String(id);
  }
  function fieldsDari(dok) {
    var f = {}; Object.keys(dok).forEach(function (k) { f[k] = nilaiFirestore(dok[k]); });
    return f;
  }
  /**
   * Poin pesanan Terima, transaksional anti-dobel:
   * satu transaksi Firestore membaca orders/{id} + user_points/{phone},
   * lalu menulis point_transactions/order_{id} (precondition belum ada),
   * saldo user_points, dan orders.point_processed='Yes' sekaligus.
   * Sudah diproses / transaksi bentrok = tidak ada poin ganda.
   */
  // Keputusan award murni untuk caller status: transisi APA PUN ke
  // Terima (termasuk Dibatalkan->Terima) wajib award. Marker
  // point_processed di pesanan TIDAK lagi jadi gerbang skip di
  // caller: penanda anti-dobel otoritatif hanya ledger
  // point_transactions/order_{id}. Marker 'Yes' tanpa ledger
  // (commit parsial/jalur lama) harus sembuh sendiri, bukan
  // mengunci poin selamanya secara diam-diam (bug live 2026-12-22:
  // Dibatalkan->Terima->Dikirim->Terima poin tetap tidak ada dan
  // tidak ada laporan alasan).
  function keputusanAward(order, newStatus) {
    if (String(newStatus || '') !== 'Terima') {
      return { perlu: false, alasan: 'status-bukan-terima' };
    }
    var phone = String((order && order.phone) || '').replace(/\D/g, '');
    if (phone.indexOf('62') === 0) phone = '0' + phone.slice(2);
    else if (phone.indexOf('8') === 0) phone = '0' + phone;
    var poin = Number(order &&
      (order.poin !== undefined && order.poin !== null
        ? order.poin : order.poin_estimasi)) || 0;
    if (!(poin > 0)) poin = Math.floor((Number(order && order.total) || 0) / 10000);
    if (!phone) return { perlu: false, alasan: 'telepon-kosong', poin: poin };
    if (!(poin > 0)) return { perlu: false, alasan: 'poin-nol', phone: phone };
    return { perlu: true, alasan: 'terima', phone: phone, poin: poin,
      markerLama: !!(order && order.point_processed === 'Yes') };
  }
  // Jejak hasil award terakhir agar kegagalan/skip tidak hilang
  // bersama toast 5 detik; ditampilkan di Poin Pengguna.
  var AWARD_TERAKHIR_KEY = 'paket_award_terakhir_v1';
  function catatAwardTerakhir(hasil) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AWARD_TERAKHIR_KEY, JSON.stringify(
          Object.assign({ waktu: new Date().toISOString() }, hasil || {})));
      }
    } catch (e) { /* jejak best-effort */ }
    return hasil;
  }
  function awardTerakhir() {
    try {
      if (typeof localStorage === 'undefined') return null;
      return JSON.parse(localStorage.getItem(AWARD_TERAKHIR_KEY) || 'null');
    } catch (e) { return null; }
  }
  // Teks jejak untuk banner PERSISTEN di Poin Pengguna. Sebelumnya
  // jejak hanya toast 5 detik di fetchUserPoints: mudah terlewat
  // screenshot/pemeriksaan dan dikira tidak ada (live pasca-PR #87).
  function formatAwardTerakhir(j) {
    if (!j) return '';
    var teks = 'Award poin terakhir: ' + (j.order_id || '-') +
      ' — hasil: ' + (j.hasil || '-');
    if (j.awarded !== undefined && j.awarded !== null) {
      teks += ', +' + j.awarded + ' poin';
    }
    if (j.phone) teks += ' ke ' + j.phone;
    if (j.saldo !== undefined && j.saldo !== null) {
      teks += ', saldo ' + j.saldo;
    }
    if (j.alasan) teks += ' (' + j.alasan + ')';
    if (j.error) teks += ' — error: ' + j.error;
    if (j.waktu) teks += ' [' + j.waktu + ']';
    return teks;
  }
  // Award TANPA endpoint transaksi REST: beginTransaction/commit/
  // rollback Firestore REST menuntut OAuth IAM (scope datastore/
  // cloud-platform); token Firebase Auth klien ditolak HTTP 403
  // PERMISSION_DENIED sebelum rules dievaluasi (bukti live
  // 2026-12-22 banner "Firestore transaksi HTTP 403", padahal
  // baca daftar + update status pesanan dengan token sama lolos
  // rules superadmin). CRUD dokumen biasa (GET/PATCH/DELETE)
  // menerima token Firebase + Security Rules, jadi anti-dobel
  // dijaga precondition dokumen:
  // 1) klaim ledger point_transactions/order_{id} hanya bila
  //    belum ada (currentDocument.exists=false) — atomik, yang
  //    kalah balapan = duplikat;
  // 2) saldo user_points di-PATCH dengan precondition
  //    updateTime/exists=false, bentrok = baca ulang + ulangi,
  //    jadi increment tidak hilang oleh award bersamaan;
  // 3) saldo gagal total = klaim ledger dihapus agar Terima
  //    berikutnya bisa mencoba lagi (poin tidak terkunci);
  // 4) marker orders.point_processed best-effort, ledger tetap
  //    penanda anti-dobel otoritatif.
  async function awardSekali(order, fetchImpl) {
    if (!saklarLoyalitasNyala()) throw new Error('Saklar loyalitas mati; poin tetap GAS.');
    var id = String((order && (order.id || order.order_id)) || '');
    var phone = String((order && order.phone) || '').replace(/\D/g, '');
    if (phone.indexOf('62') === 0) phone = '0' + phone.slice(2);
    else if (phone.indexOf('8') === 0) phone = '0' + phone;
    var poin = Number(order && (order.poin !== undefined ? order.poin : order.poin_estimasi)) || 0;
    if (!(poin > 0)) poin = Math.floor((Number(order && order.total) || 0) / 10000);
    if (!id || !phone || !(poin > 0)) throw new Error('Pesanan/poin tidak valid.');
    var token = await tokenSegar(fetchImpl);
    var doFetch = fetchImpl || global.fetch;
    var base = 'https://firestore.googleapis.com/v1/projects/' + CONFIG.projectId +
      '/databases/(default)/documents';
    var headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    async function pesanError(res, konteks) {
      var errBody = await res.json().catch(function () { return {}; });
      var errMsg = (errBody.error && (errBody.error.message || errBody.error.status)) || '';
      var err = new Error('Firestore ' + konteks + ' HTTP ' + res.status +
        (errMsg ? ': ' + errMsg : '') + ' (tidak ada poin ganda)');
      err.httpStatus = res.status;
      err.firestoreStatus = errBody.error && errBody.error.status;
      return err;
    }
    async function getDoc(koleksi, docId) {
      var res = await doFetch(base + '/' + koleksi + '/' + encodeURIComponent(docId),
        { headers: headers });
      if (res.status === 404) return null;
      if (!res.ok) throw await pesanError(res, 'baca ' + koleksi);
      return res.json();
    }
    async function patchDoc(koleksi, docId, data, query) {
      return doFetch(base + '/' + koleksi + '/' + encodeURIComponent(docId) +
        (query ? '?' + query : ''),
        { method: 'PATCH', headers: headers,
          body: JSON.stringify({ fields: fieldsDari(data) }) });
    }
    var orderDoc = await getDoc('orders', id);
    var orderData = {};
    if (orderDoc) Object.keys(orderDoc.fields || {}).forEach(function (k) {
      orderData[k] = decodeValue(orderDoc.fields[k]); });
    var ledgerId = 'order_' + id;
    if (await getDoc('point_transactions', ledgerId)) {
      return { success: true, awarded: 0, duplicate: true, id: id };
    }
    var markerTanpaLedger = orderData.point_processed === 'Yes';
    var now = new Date().toISOString();
    var klaim = await patchDoc('point_transactions', ledgerId,
      { id: ledgerId, phone: phone, points_delta: poin, order_id: id,
        type: 'order_reward', created_at: now },
      'currentDocument.exists=false');
    if (!klaim.ok) {
      // Kalah balapan klaim = ledger kini ada = duplikat sah.
      if (await getDoc('point_transactions', ledgerId).catch(function () { return null; })) {
        return { success: true, awarded: 0, duplicate: true, id: id };
      }
      throw await pesanError(klaim, 'klaim ledger poin');
    }
    var saldoAkhir = null;
    try {
      for (var percobaan = 0; percobaan < 3 && saldoAkhir === null; percobaan++) {
        var userDocId = phone;
        var userDoc = await getDoc('user_points', phone);
        if (!userDoc && phone.indexOf('0') === 0) {
          var aliasIds = [phone.slice(1), '62' + phone.slice(1)];
          for (var ai = 0; ai < aliasIds.length && !userDoc; ai++) {
            userDoc = await getDoc('user_points', aliasIds[ai]);
            if (userDoc) userDocId = aliasIds[ai];
          }
        }
        var saldo = 0;
        if (userDoc && userDoc.fields) {
          saldo = Number(decodeValue(userDoc.fields.points || userDoc.fields.poin ||
            userDoc.fields.balance || userDoc.fields.saldo ||
            userDoc.fields.total_points)) || 0;
        }
        var syarat = userDoc && userDoc.updateTime
          ? 'currentDocument.updateTime=' + encodeURIComponent(userDoc.updateTime)
          : 'currentDocument.exists=false';
        var mask = ['id', 'phone', 'points', 'last_updated'].map(function (f) {
          return 'updateMask.fieldPaths=' + f; }).join('&');
        var tulisSaldo = await patchDoc('user_points', userDocId,
          { id: phone, phone: phone, points: saldo + poin,
            last_updated: new Date().toISOString() },
          mask + '&' + syarat);
        if (tulisSaldo.ok) { saldoAkhir = saldo + poin; break; }
        var errSaldo = await pesanError(tulisSaldo, 'tulis saldo poin');
        var bentrok = errSaldo.httpStatus === 409 || errSaldo.httpStatus === 412 ||
          errSaldo.firestoreStatus === 'FAILED_PRECONDITION' ||
          errSaldo.firestoreStatus === 'ABORTED';
        if (!bentrok || percobaan === 2) throw errSaldo;
      }
    } catch (e) {
      // Lepas klaim agar award bisa diulang; tanpa ini ledger
      // yatim mengunci poin selamanya.
      await doFetch(base + '/point_transactions/' + encodeURIComponent(ledgerId),
        { method: 'DELETE', headers: headers }).catch(function () {});
      throw e;
    }
    var markerError = '';
    if (orderDoc) {
      var marker = await patchDoc('orders', id,
        { point_processed: 'Yes', updated_at: new Date().toISOString() },
        'updateMask.fieldPaths=point_processed&updateMask.fieldPaths=updated_at')
        .catch(function (e) { return { ok: false, _err: e }; });
      if (!marker.ok) markerError = marker._err ? marker._err.message
        : 'HTTP ' + marker.status;
    }
    return { success: true, awarded: poin, duplicate: false, id: id,
      balance: saldoAkhir, healedMarker: markerTanpaLedger,
      markerError: markerError || undefined };
  }
  // Bentrok precondition di luar saldo (klaim/marker) aman diulang
  // sekali: klaim ledger exists=false menjaga anti-dobel.
  async function awardOrderPoints(order, fetchImpl) {
    try { return await awardSekali(order, fetchImpl); }
    catch (e) {
      if (e && (e.httpStatus === 409 || e.firestoreStatus === 'ABORTED')) {
        return awardSekali(order, fetchImpl);
      }
      throw e;
    }
  }
  /**
   * Pengganti scheduler kredit di Spark: hitung kandidat saja.
   * Tidak menulis apa pun; admin menekan tombol per pekerjaan dan
   * applyManualCreditJob wajib konfirmasi eksplisit.
   */
  function manualCreditJobs(input) {
    var now = new Date((input && input.now) || Date.now());
    var invoices = (input && input.invoices) || [];
    var cfg = (input && input.settings) || {};
    var jobs = [];
    invoices.forEach(function (inv) {
      var status = String(inv.status || '').toLowerCase();
      if (['paid', 'lunas', 'cancelled', 'dibatalkan', 'defaulted'].indexOf(status) !== -1) return;
      var due = new Date(inv.due_date || inv.jatuh_tempo || '');
      if (isNaN(due)) return;
      var hari = Math.floor((now - due) / 86400000);
      var base = { invoice_id: String(inv.id || ''), phone: String(inv.phone || ''),
        overdue_days: hari, requires_confirmation: true };
      if (hari >= Number(cfg.default_days || 90)) jobs.push(Object.assign({}, base, { type: 'default' }));
      else if (hari >= Number(cfg.lock_days || 30)) jobs.push(Object.assign({}, base, { type: 'lock' }));
      else if (hari >= Number(cfg.freeze_days || 7)) jobs.push(Object.assign({}, base, { type: 'freeze' }));
      else if (hari > 0) jobs.push(Object.assign({}, base, { type: 'penalty' }));
      else if (hari >= -Number(cfg.notify_days_before || 3)) jobs.push(Object.assign({}, base, { type: 'due_reminder' }));
    });
    return jobs;
  }
  async function applyManualCreditJob(job, confirmed, fetchImpl) {
    if (!confirmed) throw new Error('Pekerjaan kredit manual wajib konfirmasi admin.');
    if (!saklarLoyalitasNyala()) throw new Error('Saklar loyalitas mati; kredit tetap GAS.');
    var ledgerId = 'manual_' + job.type + '_' + job.invoice_id + '_' +
      new Date().toISOString().slice(0, 10);
    return tulis('credit_ledger', ledgerId, { id: ledgerId, type: job.type,
      invoice_id: job.invoice_id, phone: job.phone,
      overdue_days: job.overdue_days, source: 'manual_admin',
      created_at: new Date().toISOString() }, fetchImpl);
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
    mergeOrders: mergeOrders,
    loyaltyEnabled: saklarLoyalitasNyala,
    classifySetting: klasifikasiSetting,
    listCollection: listCollection,
    readLoyaltyWithFallback: readLoyaltyWithFallback,
    awardOrderPoints: awardOrderPoints,
    keputusanAward: keputusanAward,
    catatAwardTerakhir: catatAwardTerakhir,
    awardTerakhir: awardTerakhir,
    formatAwardTerakhir: formatAwardTerakhir,
    normalizeUserPointsRow: normalisasiBarisPoin,
    manualCreditJobs: manualCreditJobs,
    applyManualCreditJob: applyManualCreditJob
  };

  global.FirestoreAdmin = FirestoreAdmin;
  if (typeof module !== 'undefined' && module.exports) module.exports = FirestoreAdmin;
  // Di browser admin: pasang router begitu GASActions tersedia.
  if (global.GASActions) installRouter(global.GASActions);
})(typeof window !== 'undefined' ? window : globalThis);
