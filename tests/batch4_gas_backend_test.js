const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const gasActionsSrc = fs.readFileSync('assets/js/gas-actions.js', 'utf8');
const adminScript = fs.readFileSync('admin/js/admin-script.js', 'utf8');
const adminIndex = fs.readFileSync('admin/index.html', 'utf8');
const patch = fs.readFileSync('docs/gas-batch4/gas_batch4_patch.gs', 'utf8');
const runbook = fs.readFileSync('docs/gas-batch4/README.md', 'utf8');

const sandbox = { console, sessionStorage: { getItem: () => '', setItem: () => {} },
    localStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} },
    document: { getElementById: () => null } };
vm.createContext(sandbox);
vm.runInContext(`${gasActionsSrc}\n;globalThis.GASActions = GASActions;`, sandbox);
const GASActions = sandbox.GASActions;

const updates = [
    { id: 'P1', payload: { harga: '10000' } },
    { id: 'P2', payload: { stok: '5' } },
    { id: 'P3', payload: { kategori: 'Kebutuhan Dapur' } }
];

(async () => {
    // 1) Endpoint ada, semua sukses: satu panggilan bulk, tanpa fallback.
    let bulkCalls = 0;
    let oneCalls = 0;
    let outcome = await GASActions.bulkUpdateWithFallback('products', updates, {
        bulkUpdate: async (sheet, items) => {
            bulkCalls += 1;
            assert.equal(sheet, 'products');
            assert.deepEqual(items.map((i) => i.id), ['P1', 'P2', 'P3']);
            assert.deepEqual(items[0].data, { harga: '10000' });
            return { success: true, total: 3, updated: 3, failed: 0,
                results: items.map((i) => ({ id: i.id, success: true, affected: 1 })) };
        },
        updateOne: async () => { oneCalls += 1; return { success: true, affected: 1 }; }
    });
    assert.equal(bulkCalls, 1);
    assert.equal(oneCalls, 0);
    assert.deepEqual(
        { success: outcome.success, failed: outcome.failed, mode: outcome.mode },
        { success: 3, failed: 0, mode: 'bulk' });

    // 2) Endpoint ada, sebagian gagal per-item: dipakai apa adanya,
    //    item sukses TIDAK ditulis ulang lewat fallback.
    oneCalls = 0;
    outcome = await GASActions.bulkUpdateWithFallback('products', updates, {
        bulkUpdate: async () => ({ success: false, total: 3, updated: 2, failed: 1,
            results: [
                { id: 'P1', success: true, affected: 1 },
                { id: 'P2', success: false, error: 'Record not found' },
                { id: 'P3', success: true, affected: 1 }
            ] }),
        updateOne: async () => { oneCalls += 1; return { success: true, affected: 1 }; }
    });
    assert.equal(oneCalls, 0, 'kegagalan per-item valid tidak memicu fallback');
    assert.deepEqual([...outcome.failedIds], ['P2']);
    assert.equal(outcome.success, 2);
    assert.equal(outcome.failed, 1);

    // 3) Endpoint belum ada (backend lama: error Invalid action via payload
    //    yang dilempar post()) -> fallback update satu-satu.
    const seen = [];
    outcome = await GASActions.bulkUpdateWithFallback('products', updates, {
        bulkUpdate: async () => {
            const err = new Error('Invalid action or request format');
            err.payload = { error: 'Invalid action or request format' };
            throw err;
        },
        updateOne: async (sheet, id, payload) => {
            seen.push([sheet, id, payload]);
            return { success: true, affected: 1 };
        }
    });
    assert.equal(outcome.mode, 'fallback');
    assert.equal(outcome.success, 3);
    assert.deepEqual(seen.map((s) => s[1]), ['P1', 'P2', 'P3']);
    assert.deepEqual(seen[1][2], { stok: '5' });

    // 4) Network error tanpa payload -> fallback; kegagalan satu item
    //    dicatat, item lain tetap jalan (perilaku lama).
    outcome = await GASActions.bulkUpdateWithFallback('products', updates, {
        bulkUpdate: async () => { throw new Error('Failed to fetch'); },
        updateOne: async (sheet, id) => {
            if (id === 'P2') throw new Error('HTTP 500');
            return { success: true, affected: 1 };
        }
    });
    assert.equal(outcome.mode, 'fallback');
    assert.equal(outcome.success, 2);
    assert.deepEqual([...outcome.failedIds], ['P2']);

    // 5) Format respons rusak (results tidak sepanjang items) -> fallback.
    oneCalls = 0;
    outcome = await GASActions.bulkUpdateWithFallback('products', updates, {
        bulkUpdate: async () => ({ success: true, results: [{ id: 'P1', success: true }] }),
        updateOne: async () => { oneCalls += 1; return { success: true, affected: 1 }; }
    });
    assert.equal(outcome.mode, 'fallback');
    assert.equal(oneCalls, 3);

    // 6) Chunking batas backend 100 item.
    const many = Array.from({ length: 101 }, (_, i) => ({ id: `P${i}`, payload: { stok: '1' } }));
    const chunkSizes = [];
    outcome = await GASActions.bulkUpdateWithFallback('products', many, {
        bulkUpdate: async (sheet, items) => {
            chunkSizes.push(items.length);
            return { success: true, results: items.map((i) => ({ id: i.id, success: true })) };
        },
        updateOne: async () => { throw new Error('tidak boleh fallback'); }
    });
    assert.deepEqual(chunkSizes, [100, 1]);
    assert.equal(outcome.success, 101);

    // 7) Kosong: tidak ada panggilan apa pun.
    outcome = await GASActions.bulkUpdateWithFallback('products', [], {
        bulkUpdate: async () => { throw new Error('tidak boleh dipanggil'); },
        updateOne: async () => { throw new Error('tidak boleh dipanggil'); }
    });
    assert.deepEqual(
        { success: outcome.success, failed: outcome.failed },
        { success: 0, failed: 0 });

    // --- Statis: admin memakai helper di kedua titik bulk, cache-bust naik ---
    assert.equal((adminScript.match(/bulkUpdateWithFallback/g) || []).length, 2,
        'saveBulkEditedProducts + applyBulkProductUpdate memakai helper');
    assert.match(adminIndex, /gas-actions\.js\?v=20261215-batch4/);
    assert.match(adminIndex, /admin-script\.js\?v=20261215-batch4/);
    assert.match(gasActionsSrc, /action: 'bulk_update'/);

    // --- Statis: patch GAS aditif & sesuai batasan ---
    assert.match(patch, /function handleBatch4BulkUpdate/);
    assert.match(patch, /BATCH4_BULK_ALLOWED_SHEETS = \{ products: true \}/);
    assert.match(patch, /BATCH4_BULK_MAX_ITEMS = 100/);
    assert.match(patch, /CacheService\.getScriptCache\(\)/);
    assert.match(patch, /BATCH4_CATALOG_TTL_SECONDS = 180/);
    assert.match(patch, /batch4:v1|BATCH4_CACHE_VERSION = 'v1'/);
    assert.match(patch, /BATCH4_REJECT_EMPTY_ROLE/);
    assert.doesNotMatch(patch, /function doGet|function doPost/,
        'patch tidak menimpa handler utama');
    assert.doesNotMatch(patch, /setPropert\w*\([^)]*admin_role_enforce|PROMO_POP_ROLE_ENFORCE/,
        'patch tidak mengaktifkan role guard penuh');
    // Cache hanya sheet publik; sheet sensitif tidak masuk daftar cache.
    assert.doesNotMatch(patch, /BATCH4_CATALOG_SHEETS = \{[^}]*orders/);
    assert.doesNotMatch(patch, /BATCH4_CATALOG_SHEETS = \{[^}]*users/);

    // --- Runbook memuat langkah wajib ---
    for (const needle of ['cadangan', 'deployment yang SAMA', 'Rollback',
        'Unauthorized', 'category_tree', 'DILARANG']) {
        assert.ok(runbook.includes(needle), `runbook memuat: ${needle}`);
    }

    // --- Simulasi patch GAS dengan mock layanan Apps Script ---
    const cacheStore = new Map();
    const propStore = new Map();
    const sheetValues = [
        ['id', 'nama', 'harga', 'harga_coret', 'gambar', 'stok', 'kategori', 'deskripsi', 'variasi', 'grosir'],
        ['P1', 'Beras', '10000', '', '', '3', 'Bahan Pokok', '', '', ''],
        ['P2', 'Minyak', '20000', '', '', '4', 'Kebutuhan Dapur', '', '', '']
    ];
    const gasSandbox = {
        console,
        Logger: { log: () => {} },
        CacheService: { getScriptCache: () => ({
            get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
            getAll: (keys) => Object.fromEntries(keys.filter((k) => cacheStore.has(k)).map((k) => [k, cacheStore.get(k)])),
            put: (k, v) => cacheStore.set(k, v),
            putAll: (entries) => Object.entries(entries).forEach(([k, v]) => cacheStore.set(k, v))
        }) },
        PropertiesService: { getScriptProperties: () => ({
            getProperty: (k) => (propStore.has(k) ? propStore.get(k) : null),
            setProperties: (obj) => Object.entries(obj).forEach(([k, v]) => propStore.set(k, v))
        }) },
        ContentService: {
            MimeType: { JSON: 'JSON' },
            createTextOutput: (text) => ({ text, setMimeType() { return this; } })
        },
        Utilities: {
            DigestAlgorithm: { SHA_256: 'SHA_256' },
            computeDigest: (algo, text) => [...Buffer.from(text)],
            base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url')
        },
        SpreadsheetApp: { flush: () => {} },
        getSheet: () => ({
            getDataRange: () => ({ getValues: () => sheetValues.map((r) => [...r]) }),
            getRange: (row, col, numRows) => ({
                setValues: (block) => block.forEach((r, i) => { sheetValues[row - 1 + i] = [...r]; })
            })
        }),
        jsonOutput: (data) => ({ text: JSON.stringify(data) }),
        isPublicPostAllowed: (action) => action === 'claim_reward',
        normalizeAdminRole: (role) => (['superadmin', 'manager', 'operator', 'viewer'].includes(role) ? role : '')
    };
    vm.createContext(gasSandbox);
    vm.runInContext(`${patch}\n;globalThis.__b4 = { handleBatch4BulkUpdate, batch4TryServeCatalogCache,
        batch4CatalogJsonOutput, batch4MaybeInvalidateCatalog, batch4CheckRoleStage1 };`, gasSandbox);
    const b4 = gasSandbox.__b4;

    // Bulk: 1 sukses, 1 tidak ditemukan, 1 field terlarang.
    let res = b4.handleBatch4BulkUpdate('products', { request_id: 'req-1', items: [
        { id: 'P1', data: { harga: '11000', stok: '7' } },
        { id: 'PX', data: { harga: '1' } },
        { id: 'P2', data: { token: 'x' } }
    ] });
    assert.equal(res.updated, 1);
    assert.equal(res.failed, 2);
    assert.equal(sheetValues[1][2], '11000');
    assert.equal(sheetValues[1][5], '7');
    assert.equal(sheetValues[2][2], '20000', 'item gagal tidak mengubah baris');
    // Replay request_id sama: hasil sama, tanpa tulis ulang.
    sheetValues[1][2] = '99999';
    res = b4.handleBatch4BulkUpdate('products', { request_id: 'req-1', items: [
        { id: 'P1', data: { harga: '11000' } }
    ] });
    assert.equal(res.idempotent_replay, true);
    assert.equal(sheetValues[1][2], '99999', 'replay tidak menulis ulang');
    // Sheet di luar allowlist & melebihi batas ditolak.
    assert.equal(b4.handleBatch4BulkUpdate('orders', { items: [{ id: '1', data: { stok: '1' } }] }).error,
        'BULK_SHEET_NOT_ALLOWED');
    assert.equal(b4.handleBatch4BulkUpdate('products', {
        items: Array.from({ length: 101 }, (_, i) => ({ id: `P${i}`, data: { stok: '1' } }))
    }).error, 'BULK_TOO_MANY_ITEMS');

    // Cache katalog: simpan lalu sajikan; token/filter tidak di-cache.
    // (Hapus penanda write terakhir: guard race memang menolak menyimpan
    // cache <5 dtk setelah write katalog.)
    propStore.delete('BATCH4_CATALOG_LAST_WRITE_AT');
    const rows = [{ id: 'P1', nama: 'Beras' }];
    b4.batch4TryServeCatalogCache('products', {}, '');
    b4.batch4CatalogJsonOutput('products', {}, '', rows);
    const hit = b4.batch4TryServeCatalogCache('products', {}, '');
    assert.ok(hit && JSON.parse(hit.text)[0].id === 'P1', 'cache hit katalog publik');
    assert.equal(b4.batch4TryServeCatalogCache('products', {}, 'token-admin'), null,
        'request bertoken tidak dilayani cache');
    assert.equal(b4.batch4TryServeCatalogCache('orders', {}, ''), null,
        'sheet pesanan tidak pernah di-cache');
    // Invalidasi write katalog membuat cache lama tidak terpakai.
    b4.batch4MaybeInvalidateCatalog('update', 'products');
    assert.equal(b4.batch4TryServeCatalogCache('products', {}, ''), null,
        'setelah write, cache generasi lama tidak disajikan');
    // Create pesanan publik tidak menginvalidasi katalog.
    propStore.delete('BATCH4_CATALOG_LAST_WRITE_AT');
    b4.batch4TryServeCatalogCache('products', {}, '');
    b4.batch4CatalogJsonOutput('products', {}, '', rows);
    b4.batch4MaybeInvalidateCatalog('create', 'orders');
    assert.ok(b4.batch4TryServeCatalogCache('products', {}, ''),
        'create orders tidak menginvalidasi cache katalog');

    // Role tahap 1: tak dikenal & kosong diizinkan (log saja) secara default.
    assert.equal(b4.batch4CheckRoleStage1('delete', 'products', 'hacker'), null);
    assert.equal(b4.batch4CheckRoleStage1('delete', 'products', ''), null);
    assert.equal(b4.batch4CheckRoleStage1('claim_reward', '', ''), null);
    propStore.set('BATCH4_REJECT_EMPTY_ROLE', 'true');
    assert.equal(b4.batch4CheckRoleStage1('bulk_update', 'products', '').error, 'ROLE_REQUIRED');
    assert.equal(b4.batch4CheckRoleStage1('bulk_update', 'products', 'manager'), null);
    assert.equal(b4.batch4CheckRoleStage1('update', 'products', ''), null,
        'write non-sensitif tetap jalan walau flag aktif');

    console.log('batch4_gas_backend_test: OK');
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
