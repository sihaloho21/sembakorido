/**
 * Batch 4 — patch GAS paketsembako.com (cache katalog + bulk_update + role tahap 1)
 * =================================================================================
 * CARA PAKAI: tempel SELURUH file ini sebagai file BARU di proyek GAS live
 * (mis. nama file "Batch4Patch"), lalu tambahkan 4 hook kecil di file utama
 * sesuai README.md di folder ini. JANGAN menimpa file utama dengan salinan
 * docs/*.gs dari repo — salinan repo tertinggal dari live (tidak punya
 * category_tree_*, promo_governance_*, admin_ping).
 *
 * Patch ini ADITIF: tidak mengubah fungsi lama, tidak mengaktifkan role
 * guard penuh, tidak mengubah token. Auth bulk_update memakai guard yang
 * sudah ada di doPost (token master wajib; role guard hanya bila setting
 * admin_role_enforce=true seperti sebelumnya).
 *
 * Bergantung pada helper yang sudah ada di file utama live:
 *   getSheet(sheetName), jsonOutput(data), withScriptLock(cb),
 *   isPublicPostAllowed(actionKey, sheetName), normalizeAdminRole(role)
 * (normalizeAdminRole dipakai defensif via typeof; bila tidak ada, fallback
 * daftar role dikenal di bawah.)
 */

// ---------------------------------------------------------------------------
// Konfigurasi Batch 4
// ---------------------------------------------------------------------------

var BATCH4_CACHE_VERSION = 'v1';
var BATCH4_CATALOG_TTL_SECONDS = 180; // 3 menit (rentang aman 60-300)
var BATCH4_CATALOG_SHEETS = { products: true, categories: true, banners: true };
var BATCH4_CACHE_CHUNK_CHARS = 90000; // batas nilai CacheService 100KB
var BATCH4_GEN_PROP_KEY = 'BATCH4_CATALOG_GEN';
var BATCH4_LAST_WRITE_PROP_KEY = 'BATCH4_CATALOG_LAST_WRITE_AT';
var BATCH4_REJECT_EMPTY_ROLE_PROP_KEY = 'BATCH4_REJECT_EMPTY_ROLE'; // default OFF
var BATCH4_BULK_MAX_ITEMS = 100;
var BATCH4_BULK_ALLOWED_SHEETS = { products: true }; // tahap ini products saja
var BATCH4_BULK_ALLOWED_FIELDS = {
  nama: true, harga: true, harga_coret: true, stok: true, kategori: true,
  deskripsi: true, gambar: true, variasi: true, grosir: true
};
var BATCH4_KNOWN_ROLES = { superadmin: true, manager: true, operator: true, viewer: true };
var BATCH4_SENSITIVE_WRITE_ACTIONS = {
  'delete': true, upsert_setting: true, bulk_update: true,
  category_tree_delete: true, ensure_schema: true,
  install_paylater_limit_scheduler: true, remove_paylater_limit_scheduler: true,
  install_paylater_due_notification_scheduler: true,
  remove_paylater_due_notification_scheduler: true
};
// Aksi write yang harus menginvalidasi cache katalog (bundle = baris products).
var BATCH4_INVALIDATING_ACTIONS = {
  create: true, update: true, 'delete': true, bulk_update: true,
  bulk_insert: true, category_tree_save: true, category_tree_delete: true,
  upsert_setting: true
};
var BATCH4_READ_STARTED_AT_ = 0;
var BATCH4_READ_GEN_ = '';

// ---------------------------------------------------------------------------
// (a) Cache katalog publik — hanya GET sheet publik tanpa filter & tanpa token
// ---------------------------------------------------------------------------

function batch4CatalogGen_() {
  try {
    return String(PropertiesService.getScriptProperties()
      .getProperty(BATCH4_GEN_PROP_KEY) || '1');
  } catch (e) {
    return '1';
  }
}

function batch4CatalogKey_(sheetName, gen, part) {
  return 'batch4:' + BATCH4_CACHE_VERSION + ':catalog:' + sheetName +
    ':g' + gen + ':' + part;
}

function batch4IsCacheableCatalogGet_(sheetName, params, token) {
  if (!BATCH4_CATALOG_SHEETS[sheetName]) return false;
  if (token) return false; // request admin selalu baca segar dari sheet
  var p = params || {};
  // Filter apa pun (id/phone/whatsapp/search/dll) tidak di-cache.
  if (p.id !== undefined || p.phone !== undefined || p.whatsapp !== undefined) return false;
  if (p.action && String(p.action).trim() !== 'read') return false;
  return true;
}

/**
 * Hook doGet #1 — panggil setelah cek sheet sensitif, sebelum baca sheet.
 * Mengembalikan TextOutput bila cache hit, atau null bila harus baca sheet.
 * Data pribadi/pesanan/token tidak pernah masuk cache: hanya sheet
 * products/categories/banners tanpa token dan tanpa filter.
 */
function batch4TryServeCatalogCache(sheetName, params, token) {
  BATCH4_READ_STARTED_AT_ = Date.now();
  BATCH4_READ_GEN_ = batch4CatalogGen_();
  if (!batch4IsCacheableCatalogGet_(sheetName, params, token)) return null;
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(batch4CatalogKey_(sheetName, BATCH4_READ_GEN_, 'meta'));
    if (!metaRaw) return null;
    var meta = JSON.parse(metaRaw);
    var chunks = Number(meta && meta.chunks) || 0;
    if (chunks < 1 || chunks > 50) return null;
    var keys = [];
    for (var i = 0; i < chunks; i += 1) {
      keys.push(batch4CatalogKey_(sheetName, BATCH4_READ_GEN_, String(i)));
    }
    var parts = cache.getAll(keys);
    var joined = '';
    for (var j = 0; j < keys.length; j += 1) {
      if (parts[keys[j]] === undefined || parts[keys[j]] === null) return null;
      joined += parts[keys[j]];
    }
    // Validasi JSON sebelum disajikan; rusak = anggap miss.
    JSON.parse(joined);
    return ContentService.createTextOutput(joined)
      .setMimeType(ContentService.MimeType.JSON);
  } catch (e) {
    Logger.log('[batch4] cache read gagal, lanjut baca sheet: ' + e);
    return null;
  }
}

/**
 * Hook doGet #2 — ganti `return jsonOutput(rows);` terakhir di doGet
 * (jalur full-sheet) dengan return fungsi ini. Menyimpan salinan ke cache
 * bila layak, lalu mengembalikan respons yang sama persis seperti sebelumnya.
 */
function batch4CatalogJsonOutput(sheetName, params, token, rows) {
  try {
    if (batch4IsCacheableCatalogGet_(sheetName, params, token)) {
      var props = PropertiesService.getScriptProperties();
      var genNow = batch4CatalogGen_();
      var lastWriteAt = Number(props.getProperty(BATCH4_LAST_WRITE_PROP_KEY) || 0);
      // Jangan simpan bila ada write katalog yang baru saja terjadi / sedang
      // berjalan (gen berubah sejak baca dimulai, atau write <5 dtk lalu):
      // baris yang terbaca bisa jadi versi sebelum write selesai.
      var writeRace = genNow !== BATCH4_READ_GEN_ ||
        (lastWriteAt > 0 && BATCH4_READ_STARTED_AT_ - lastWriteAt < 5000);
      if (!writeRace) {
        var payload = JSON.stringify(rows);
        var chunks = [];
        for (var i = 0; i < payload.length; i += BATCH4_CACHE_CHUNK_CHARS) {
          chunks.push(payload.slice(i, i + BATCH4_CACHE_CHUNK_CHARS));
        }
        if (chunks.length === 0) chunks.push('[]');
        var entries = {};
        entries[batch4CatalogKey_(sheetName, genNow, 'meta')] =
          JSON.stringify({ chunks: chunks.length, stored_at: Date.now() });
        for (var c = 0; c < chunks.length; c += 1) {
          entries[batch4CatalogKey_(sheetName, genNow, String(c))] = chunks[c];
        }
        CacheService.getScriptCache().putAll(entries, BATCH4_CATALOG_TTL_SECONDS);
      }
    }
  } catch (e) {
    Logger.log('[batch4] cache write gagal (respons tetap dikirim): ' + e);
  }
  return jsonOutput(rows);
}

/** Invalidasi: naikkan generasi; kunci lama yatim dan kedaluwarsa sendiri. */
function batch4InvalidateCatalogCache() {
  try {
    var props = PropertiesService.getScriptProperties();
    var next = String((Number(props.getProperty(BATCH4_GEN_PROP_KEY) || 1) || 1) + 1);
    var updates = {};
    updates[BATCH4_GEN_PROP_KEY] = next;
    updates[BATCH4_LAST_WRITE_PROP_KEY] = String(Date.now());
    props.setProperties(updates);
  } catch (e) {
    Logger.log('[batch4] invalidasi cache gagal: ' + e);
  }
}

/**
 * Hook doPost #1 — panggil tepat setelah guardActionAuthorization lolos,
 * sebelum dispatch aksi. Invalidasi dilakukan SEBELUM write: bila write
 * gagal, akibatnya hanya cache dingin (aman). Write pada sheet katalog,
 * category_tree_*, upsert_setting (settings terkait status/showcase), dan
 * promo_governance_* (bisa mengubah harga promo) semuanya menginvalidasi.
 * Create publik (orders/users/claims) tidak menginvalidasi katalog.
 */
function batch4MaybeInvalidateCatalog(actionKey, sheetName) {
  var action = String(actionKey || '').trim();
  var sheet = String(sheetName || '').trim();
  var isCatalogSheet = Boolean(BATCH4_CATALOG_SHEETS[sheet]);
  var isPromoGovernance = action.indexOf('promo_governance_') === 0;
  if (isPromoGovernance) {
    batch4InvalidateCatalogCache();
    return;
  }
  if (!BATCH4_INVALIDATING_ACTIONS[action]) return;
  if (action === 'upsert_setting' || action.indexOf('category_tree_') === 0 || isCatalogSheet) {
    batch4InvalidateCatalogCache();
  }
}

// ---------------------------------------------------------------------------
// (b) bulk_update sejati — products saja, satu baca sheet, lock transaksi
// ---------------------------------------------------------------------------

function batch4BulkValidateItem_(item, seenIds) {
  if (!item || typeof item !== 'object') return 'item bukan objek';
  var id = String(item.id === undefined || item.id === null ? '' : item.id).trim();
  if (!id) return 'id wajib diisi';
  if (seenIds[id]) return 'id duplikat dalam satu request: ' + id;
  seenIds[id] = true;
  var data = item.data || item.payload;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 'data wajib objek';
  }
  var fields = Object.keys(data);
  if (fields.length === 0) return 'data kosong';
  for (var i = 0; i < fields.length; i += 1) {
    var field = fields[i];
    if (!BATCH4_BULK_ALLOWED_FIELDS[field]) return 'field tidak diizinkan: ' + field;
    var value = data[field];
    if (field === 'harga' || field === 'harga_coret') {
      if (field === 'harga_coret' && String(value).trim() === '') continue;
      var amount = Number(String(value).replace(/[^0-9.-]/g, ''));
      if (!isFinite(amount) || amount < 0 || (field === 'harga' && amount <= 0)) {
        return field + ' harus angka ' + (field === 'harga' ? '> 0' : '>= 0');
      }
    }
    if (field === 'stok') {
      var stock = Number(value);
      if (!isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) {
        return 'stok harus bilangan bulat >= 0';
      }
    }
    if (typeof value === 'object' && value !== null) {
      return field + ' harus nilai skalar';
    }
  }
  return '';
}

/**
 * Handler action=bulk_update. Auth TIDAK diulang di sini: doPost sudah
 * menjalankan guardActionAuthorization (token master wajib; role guard
 * mengikuti setting yang ada) sebelum dispatch ke fungsi ini.
 *
 * Request : { action:'bulk_update', sheet:'products', request_id?:string,
 *             items:[{ id, data:{field:nilai,...} }, ...] }   (maks 100)
 * Response: { success, action:'bulk_update', sheet, total, updated, failed,
 *             results:[{ id, success, affected? , error? }, ...] }
 * Tanpa field `error` di level atas untuk kegagalan per-item, supaya
 * frontend membedakan "endpoint ada, sebagian gagal" dari "endpoint belum
 * ada" (yang memicu fallback update satu-satu).
 *
 * Idempoten: nilai bersifat absolut (bukan delta), jadi mengulang request
 * yang sama menghasilkan keadaan akhir yang sama. Bila request_id dikirim,
 * hasil request yang sama dikembalikan dari cache 10 menit tanpa menulis
 * ulang.
 */
function handleBatch4BulkUpdate(sheetName, body) {
  var sheet = String(sheetName || (body && body.sheet) || '').trim();
  if (!BATCH4_BULK_ALLOWED_SHEETS[sheet]) {
    return {
      success: false,
      error: 'BULK_SHEET_NOT_ALLOWED',
      message: 'bulk_update tahap ini hanya untuk sheet: products'
    };
  }
  var items = (body && (body.items || (body.data && body.data.items))) || null;
  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, error: 'BULK_ITEMS_REQUIRED', message: 'items wajib array tidak kosong' };
  }
  if (items.length > BATCH4_BULK_MAX_ITEMS) {
    return {
      success: false,
      error: 'BULK_TOO_MANY_ITEMS',
      message: 'Maksimal ' + BATCH4_BULK_MAX_ITEMS + ' item per request'
    };
  }

  var requestId = String((body && body.request_id) || '').trim();
  var idemKey = requestId
    ? 'batch4:' + BATCH4_CACHE_VERSION + ':bulk:' +
      Utilities.base64EncodeWebSafe(
        Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, requestId))
    : '';
  if (idemKey) {
    try {
      var cached = CacheService.getScriptCache().get(idemKey);
      if (cached) {
        var replay = JSON.parse(cached);
        replay.idempotent_replay = true;
        return replay;
      }
    } catch (e) {
      Logger.log('[batch4] baca cache idempotensi gagal: ' + e);
    }
  }

  var sheetObj = getSheet(sheet);
  var values = sheetObj.getDataRange().getValues();
  if (!values.length) {
    return { success: false, error: 'SHEET_NO_HEADERS', message: 'Sheet tidak punya header: ' + sheet };
  }
  var headers = values[0].map(function (h) { return String(h || '').trim(); });
  var idCol = headers.indexOf('id');
  if (idCol === -1) {
    return { success: false, error: 'ID_COLUMN_NOT_FOUND', message: 'Kolom id tidak ditemukan' };
  }
  var rowById = {};
  for (var r = 1; r < values.length; r += 1) {
    var rowId = String(values[r][idCol]).trim();
    if (rowId && rowById[rowId] === undefined) rowById[rowId] = r; // 0-based di values
  }

  var seenIds = {};
  var results = [];
  var changedRows = {}; // values-index -> true
  items.forEach(function (item) {
    var id = String(item && item.id !== undefined && item.id !== null ? item.id : '').trim();
    var invalid = batch4BulkValidateItem_(item, seenIds);
    if (invalid) {
      results.push({ id: id, success: false, error: invalid });
      return;
    }
    var rowIndex = rowById[id];
    if (rowIndex === undefined) {
      results.push({ id: id, success: false, error: 'Record not found' });
      return;
    }
    var data = item.data || item.payload;
    Object.keys(data).forEach(function (field) {
      var col = headers.indexOf(field);
      if (col !== -1) values[rowIndex][col] = data[field];
    });
    changedRows[rowIndex] = true;
    results.push({ id: id, success: true, affected: 1 });
  });

  // Tulis hanya baris yang berubah; baris berurutan digabung satu setValues.
  var changedIndexes = Object.keys(changedRows).map(Number).sort(function (a, b) { return a - b; });
  var start = 0;
  while (start < changedIndexes.length) {
    var end = start;
    while (end + 1 < changedIndexes.length &&
           changedIndexes[end + 1] === changedIndexes[end] + 1) {
      end += 1;
    }
    var block = values.slice(changedIndexes[start], changedIndexes[end] + 1);
    sheetObj.getRange(changedIndexes[start] + 1, 1, block.length, headers.length)
      .setValues(block);
    start = end + 1;
  }
  if (changedIndexes.length > 0) {
    SpreadsheetApp.flush();
    batch4InvalidateCatalogCache();
  }

  var updated = results.filter(function (x) { return x.success; }).length;
  var response = {
    success: updated === results.length,
    action: 'bulk_update',
    sheet: sheet,
    total: results.length,
    updated: updated,
    failed: results.length - updated,
    results: results
  };
  if (idemKey) {
    try {
      CacheService.getScriptCache().put(idemKey, JSON.stringify(response), 600);
    } catch (e) {
      Logger.log('[batch4] simpan cache idempotensi gagal: ' + e);
    }
  }
  return response;
}

// ---------------------------------------------------------------------------
// (c) Pengerasan token/role tahap 1 — log saja, TIDAK mengunci siapa pun
// ---------------------------------------------------------------------------

function batch4NormalizeRole_(role) {
  if (typeof normalizeAdminRole === 'function') return normalizeAdminRole(role);
  var raw = String(role || '').trim().toLowerCase();
  return BATCH4_KNOWN_ROLES[raw] ? raw : '';
}

/**
 * Hook doPost #2 — panggil tepat setelah guardActionAuthorization lolos.
 * - Role tak dikenal (non-kosong tapi bukan superadmin/manager/operator/
 *   viewer atau aliasnya): hanya dicatat ke Logger, request tetap jalan.
 * - Role kosong pada write sensitif: ditolak HANYA bila Script Property
 *   BATCH4_REJECT_EMPTY_ROLE='true'. Default mati. Frontend admin selalu
 *   mengirim role setelah login (login-script menetapkan role, default
 *   superadmin), tetapi sesi lama/manual bisa kosong — jadi aktifkan hanya
 *   setelah log bersih beberapa hari. Role guard penuh
 *   (admin_role_enforce) TIDAK diubah oleh patch ini.
 * Mengembalikan objek error atau null.
 */
function batch4CheckRoleStage1(actionKey, sheetName, adminRole) {
  var action = String(actionKey || '').trim();
  if (typeof isPublicPostAllowed === 'function' &&
      isPublicPostAllowed(action, sheetName)) {
    return null; // aksi publik memang tanpa role admin
  }
  var rawRole = String(adminRole || '').trim().toLowerCase();
  if (rawRole && !batch4NormalizeRole_(rawRole)) {
    Logger.log('[batch4][role] role tak dikenal "' + rawRole +
      '" pada action=' + action + ' sheet=' + String(sheetName || '') +
      ' — diizinkan (tahap 1, log saja)');
    return null;
  }
  if (!rawRole && BATCH4_SENSITIVE_WRITE_ACTIONS[action]) {
    var reject = false;
    try {
      reject = String(PropertiesService.getScriptProperties()
        .getProperty(BATCH4_REJECT_EMPTY_ROLE_PROP_KEY) || '')
        .trim().toLowerCase() === 'true';
    } catch (e) {
      reject = false;
    }
    if (reject) {
      return {
        error: 'ROLE_REQUIRED',
        message: 'Role admin wajib dikirim untuk aksi sensitif ini. Login ulang di admin.'
      };
    }
    Logger.log('[batch4][role] role kosong pada write sensitif action=' +
      action + ' — diizinkan (BATCH4_REJECT_EMPTY_ROLE mati)');
  }
  return null;
}
