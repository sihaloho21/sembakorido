'use strict';
const assert = require('assert');
global.localStorage = { _d: {}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=v;} };
global.sessionStorage = { _d: {}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=v;}, removeItem(k){delete this._d[k];} };
const FA = require('../admin/js/firestore-admin.js');
(async () => {
  assert.strictEqual(FA.loyaltyEnabled(), true, 'bawaan nyala');
  assert.strictEqual(FA.classifySetting('store_name'), 'public');
  assert.strictEqual(FA.classifySetting('paylater_due_notification_webhook'), 'private');
  assert.strictEqual(FA.classifySetting('paylater_pilot_allow_phones'), 'private');
  globalThis.PAKET_FIRESTORE_LOYALTY = false;
  assert.strictEqual(FA.loyaltyEnabled(), false, 'rollback mati');
  // saklar mati: baca fallback GAS
  let gas = 0;
  const rows = await FA.readLoyaltyWithFallback('user_points', async () => { gas++; return [{id:'gas'}]; });
  assert.strictEqual(gas, 1); assert.strictEqual(rows[0].id, 'gas');
  // router mati: tulis loyalitas ke GAS
  const calls = [];
  const fakeGas = { create: async (s,d)=>{calls.push(['create',s]); return {created:1};},
    update: async (s,id,d)=>{calls.push(['update',s]); return {affected:1};},
    delete: async (s,id)=>{calls.push(['delete',s]); return {affected:1};},
    upsertSetting: async (k,v)=>{calls.push(['setting',k]); return {success:true};} };
  FA.installRouter(fakeGas);
  await fakeGas.create('user_points', {id:'08', points:1});
  await fakeGas.upsertSetting('store_name','x');
  assert.deepStrictEqual(calls, [['create','user_points'],['setting','store_name']]);
  // nyala: setting rahasia ditolak, tidak ke GAS
  globalThis.PAKET_FIRESTORE_LOYALTY = true;
  assert.strictEqual(FA.loyaltyEnabled(), true);
  await assert.rejects(() => fakeGas.upsertSetting('referral_alert_webhook','https://x'), /rahasia/);
  // sesi mock untuk transaksi poin
  sessionStorage.setItem(FA.sessionKey, JSON.stringify({uid:'super',email:'a@b.c',idToken:'tok',refreshToken:'r',expiresAt:Date.now()+3600000}));
  const seen = [];
  const mockFetch = async (url, opt) => {
    seen.push({url, body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/orders/ORD-1')) return {ok:true,status:200,json:async()=>({fields:{status:{stringValue:'Terima'}}})};
    if (url.includes('/user_points/')) return {ok:true,status:200,json:async()=>({fields:{points:{integerValue:'10'}},updateTime:'2026-12-22T00:00:00.000000Z'})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const r = await FA.awardOrderPoints({id:'ORD-1',phone:'0899-3370-200',poin:15}, mockFetch);
  assert.strictEqual(r.awarded, 15); assert.strictEqual(r.balance, 25);
  const patches = seen.filter(x=>x.body && x.body.fields);
  assert.strictEqual(patches.length, 3, 'klaim ledger+saldo+marker');
  assert.ok(patches[0].url.includes('point_transactions/order_ORD-1?currentDocument.exists=false'),
    'anti-dobel klaim precondition');
  assert.ok(!seen.some(x=>x.url.includes(':beginTransaction') || x.url.includes(':commit')),
    'tanpa endpoint transaksi REST (403 token klien)');
  // sudah diproses: rollback, awarded 0
  const dupFetch = async (url) => {
    if (url.includes('/point_transactions/')) return {ok:true,status:200,json:async()=>({fields:{points_delta:{integerValue:'15'}}})};
    if (url.includes('/orders/')) return {ok:true,status:200,json:async()=>({fields:{point_processed:{stringValue:'Yes'}}})};
    return {ok:true,status:200,json:async()=>({})};
  };
  const d = await FA.awardOrderPoints({id:'ORD-1',phone:'08993370200',poin:15}, dupFetch);
  assert.strictEqual(d.duplicate, true); assert.strictEqual(d.awarded, 0);
  // Bug 2026-12-22: telepon 62 dinormalisasi, poin dari total bila
  // field poin kosong, pesanan spreadsheet (tanpa dokumen orders)
  // tidak membuat dokumen parsial, ledger mencegah dobel.
  const seen2 = [];
  const mock2 = async (url, opt) => {
    seen2.push({url, body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const r2 = await FA.awardOrderPoints(
    {id:'ORD-342310', phone:'6281234567890', total:10500}, mock2);
  assert.strictEqual(r2.awarded, 1, 'Rp10.500 = 1 poin');
  const patches2 = seen2.filter(x=>x.body && x.body.fields);
  assert.strictEqual(patches2.length, 2, 'tanpa dokumen orders parsial');
  assert.ok(patches2[1].url.includes('user_points/081234567890'),
    'telepon 62 -> 08');
  // Checkout: poin snapshot dari total, bukan floor per item.
  const scriptSrc = require('fs').readFileSync('assets/js/script.js','utf8');
  assert.ok(scriptSrc.includes('const totalPoints = Math.floor(total / pointValue);'),
    'poin checkout dari total');
  const adminSrc = require('fs').readFileSync('admin/js/admin-script.js','utf8');
  assert.ok(adminSrc.includes('FirestoreAdmin.awardOrderPoints('),
    'admin Terima memanggil awardOrderPoints');
  assert.ok(adminSrc.includes("fetchLoyaltyRows('user_points')"),
    'Poin Pengguna baca Firestore');
  // Bug tampilan 2026-12-22: dokumen sinkronisasi awal memakai
  // whatsapp/poin/updated_at -> tabel kosong + NaN. Adapter wajib
  // memetakan ke phone/points/last_updated; dokumen award kanonis
  // tetap utuh; saldo rusak jadi 0, bukan NaN.
  const listFetch = async (url) => {
    if (url.includes('/user_points?')) return {ok:true,status:200,json:async()=>({documents:[
      {name:'projects/p/databases/(default)/documents/user_points/8993370200',
       fields:{whatsapp:{stringValue:'8993370200'},poin:{integerValue:'1'},
               updated_at:{stringValue:'2026-08-18T00:00:00.000Z'}}},
      {name:'projects/p/databases/(default)/documents/user_points/081234567890',
       fields:{id:{stringValue:'081234567890'},phone:{stringValue:'081234567890'},
               points:{integerValue:'1'},last_updated:{stringValue:'2026-12-22T05:20:00.000Z'}}},
      {name:'projects/p/databases/(default)/documents/user_points/081200000000',
       fields:{balance:{stringValue:'bukan-angka'}}}
    ]})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const poinRows = await FA.listCollection('user_points', listFetch);
  assert.strictEqual(poinRows[0].phone, '8993370200');
  assert.strictEqual(poinRows[0].points, 1);
  assert.strictEqual(poinRows[0].last_updated, '2026-08-18T00:00:00.000Z');
  assert.strictEqual(poinRows[1].phone, '081234567890');
  assert.strictEqual(poinRows[1].points, 1);
  assert.strictEqual(poinRows[2].phone, '081200000000', 'phone fallback id dokumen');
  assert.strictEqual(poinRows[2].points, 0, 'saldo rusak -> 0 bukan NaN');
  assert.strictEqual(poinRows[2].last_updated, '-');
  // award di atas saldo alias lama: poin (bukan points) terbaca,
  // hasil tulis kanonis, anti-dobel ledger tetap.
  const seen3 = [];
  const mock3 = async (url, opt) => {
    seen3.push({url, body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/user_points/')) return {ok:true,status:200,json:async()=>({fields:{whatsapp:{stringValue:'081234567890'},poin:{integerValue:'1'}},updateTime:'2026-12-22T00:00:00.000000Z'})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const r3 = await FA.awardOrderPoints({id:'ORD-036237',phone:'081234567890',poin:1}, mock3);
  assert.strictEqual(r3.balance, 2, 'saldo alias poin=1 + 1 = 2');
  const patches3 = seen3.filter(x=>x.body && x.body.fields);
  assert.ok(patches3[0].url.includes('currentDocument.exists=false'), 'anti-dobel ledger');
  const saldoWrite = patches3[1].body.fields;
  assert.strictEqual(saldoWrite.phone.stringValue, '081234567890');
  assert.strictEqual(saldoWrite.points.integerValue, '2');
  assert.ok(saldoWrite.last_updated.stringValue, 'last_updated kanonis tertulis');
  // Dokumen alias ber-ID 8993370200: award nomor 08993370200
  // menulis balik ke dokumen yang sama, bukan duplikat baru.
  const seen4 = [];
  const mock4 = async (url, opt) => {
    seen4.push({url, body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/user_points/8993370200')) return {ok:true,status:200,json:async()=>({fields:{whatsapp:{stringValue:'8993370200'},poin:{integerValue:'1'}},updateTime:'2026-12-22T00:00:00.000000Z'})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const r4 = await FA.awardOrderPoints({id:'ORD-ALIAS',phone:'08993370200',poin:1}, mock4);
  assert.strictEqual(r4.balance, 2);
  const patches4 = seen4.filter(x=>x.body && x.body.fields);
  assert.ok(patches4[1].url.includes('user_points/8993370200?'),
    'tulis balik dokumen alias, tanpa duplikat');
  assert.strictEqual(patches4[1].body.fields.phone.stringValue, '08993370200');
  // UI defensif tidak menampilkan NaN lagi
  assert.ok(adminSrc.includes('u.whatsapp'), 'render alias whatsapp');
  assert.ok(!adminSrc.includes('parseFloat(u.points).toFixed(1)'), 'tidak ada NaN Poin');
  // Reproduksi persis ORD-036237 (2026-12-22): poin snapshot 0,
  // total Rp10.500, telepon 62, dokumen orders ada, ledger/
  // user_points belum ada. Endpoint transaksi REST ditolak 403
  // untuk token Firebase klien (live banner PR #88), jadi award
  // wajib tanpa beginTransaction/commit: klaim ledger
  // exists=false, saldo PATCH exists=false; PATCH saldo pertama
  // bentrok precondition -> baca ulang + ulangi, saldo masuk 1.
  let saldoPatch = 0; const seen5 = [];
  const mock5 = async (url, opt) => {
    seen5.push({url, method: opt && opt.method,
      body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (url.includes(':beginTransaction') || url.includes(':commit'))
      return {ok:false,status:403,json:async()=>({error:{status:'PERMISSION_DENIED'}})};
    if (opt && opt.method === 'PATCH' && url.includes('/user_points/')) {
      saldoPatch++;
      if (saldoPatch === 1) return {ok:false,status:400,
        json:async()=>({error:{status:'FAILED_PRECONDITION',message:'precondition failed'}})};
      return {ok:true,status:200,json:async()=>({})};
    }
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/orders/ORD-036237')) return {ok:true,status:200,json:async()=>({fields:{status:{stringValue:'Terima'},total:{integerValue:'10500'},poin_estimasi:{integerValue:'1'}}})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const r5 = await FA.awardOrderPoints(
    {id:'ORD-036237', phone:'6281234567890', poin:0, total:10500}, mock5);
  assert.strictEqual(saldoPatch, 2, 'saldo bentrok precondition diulang');
  assert.strictEqual(r5.awarded, 1, 'poin 0 tidak menghalangi hitung total');
  assert.strictEqual(r5.balance, 1);
  const patches5 = seen5.filter(x=>x.method==='PATCH');
  assert.strictEqual(patches5.length, 4, 'klaim+saldo x2+marker');
  assert.ok(patches5[0].url.includes('point_transactions/order_ORD-036237?currentDocument.exists=false'));
  assert.ok(patches5[1].url.includes('user_points/081234567890?'));
  assert.ok(patches5[1].url.includes('currentDocument.exists=false'));
  assert.strictEqual(patches5[1].body.fields.points.integerValue, '1');
  assert.ok(!seen5.some(x=>x.url.includes(':beginTransaction') || x.url.includes(':commit')),
    'award tanpa endpoint transaksi REST');
  // Klaim ledger ditolak rules (403) tidak diulang, pesan tampil,
  // saldo tidak disentuh.
  let klaim403 = 0, saldo403 = 0;
  const mock6 = async (url, opt) => {
    if (opt && opt.method === 'PATCH' && url.includes('/point_transactions/')) { klaim403++;
      return {ok:false,status:403,json:async()=>({error:{status:'PERMISSION_DENIED',message:'Missing or insufficient permissions.'}})}; }
    if (opt && opt.method === 'PATCH' && url.includes('/user_points/')) saldo403++;
    return {ok:false,status:404,json:async()=>({})};
  };
  await assert.rejects(
    () => FA.awardOrderPoints({id:'ORD-036237',phone:'081234567890',poin:1}, mock6),
    /PERMISSION_DENIED|Missing or insufficient/);
  assert.strictEqual(klaim403, 1, '403 tidak diulang');
  assert.strictEqual(saldo403, 0, 'klaim gagal = saldo tidak disentuh');
  // Saldo gagal total setelah klaim: ledger klaim dihapus agar
  // award bisa diulang, tidak terkunci yatim.
  let ledgerDihapus = 0;
  const mockSaldoGagal = async (url, opt) => {
    if (opt && opt.method === 'DELETE' && url.includes('/point_transactions/')) {
      ledgerDihapus++; return {ok:true,status:200,json:async()=>({})}; }
    if (opt && opt.method === 'PATCH' && url.includes('/user_points/'))
      return {ok:false,status:403,json:async()=>({error:{status:'PERMISSION_DENIED',message:'denied'}})};
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    return {ok:false,status:404,json:async()=>({})};
  };
  await assert.rejects(
    () => FA.awardOrderPoints({id:'ORD-GAGAL',phone:'081234567890',poin:1}, mockSaldoGagal),
    /403/);
  assert.strictEqual(ledgerDihapus, 1, 'klaim dilepas saat saldo gagal');
  // Reproduksi live pasca-PR #86: Dibatalkan->Terima wajib award,
  // marker point_processed='Yes' TANPA ledger tidak boleh skip
  // diam-diam (commit parsial/jalur lama sembuh sendiri), ledger
  // ada = duplikat. Caller memakai keputusanAward, bukan marker.
  const ordBatal = {id:'ORD-036237', status:'Dibatalkan', phone:'6281234567890',
    poin:0, poin_estimasi:1, total:10500, point_processed:'Yes', _source:'firestore'};
  const kep = FA.keputusanAward(ordBatal, 'Terima');
  assert.strictEqual(kep.perlu, true, 'Dibatalkan->Terima wajib award');
  assert.strictEqual(kep.phone, '081234567890');
  assert.strictEqual(kep.poin, 1);
  assert.strictEqual(kep.markerLama, true);
  assert.strictEqual(FA.keputusanAward(ordBatal, 'Dikirim').perlu, false);
  assert.strictEqual(FA.keputusanAward({...ordBatal, phone:''}, 'Terima').alasan, 'telepon-kosong');
  assert.strictEqual(FA.keputusanAward({...ordBatal, poin:0, poin_estimasi:0, total:3500}, 'Terima').alasan, 'poin-nol');
  let klaimHeal = 0;
  const mockHeal = async (url, opt) => {
    if (opt && opt.method === 'PATCH' && url.includes('/point_transactions/')) klaimHeal++;
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/orders/ORD-036237')) return {ok:true,status:200,json:async()=>({fields:{
      status:{stringValue:'Terima'}, point_processed:{stringValue:'Yes'},
      total:{integerValue:'10500'}}})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const rHeal = await FA.awardOrderPoints(
    {id:'ORD-036237', phone:kep.phone, poin:kep.poin}, mockHeal);
  assert.strictEqual(klaimHeal, 1, 'marker tanpa ledger tetap klaim+award');
  assert.strictEqual(rHeal.awarded, 1, 'poin sembuh masuk');
  assert.strictEqual(rHeal.healedMarker, true);
  assert.strictEqual(rHeal.balance, 1);
  // Ledger ada (marker apa pun) = duplikat, tanpa commit.
  let patchDup = 0;
  const mockLedger = async (url, opt) => {
    if (opt && opt.method === 'PATCH') { patchDup++; return {ok:true,status:200,json:async()=>({})}; }
    if (url.includes('/point_transactions/')) return {ok:true,status:200,json:async()=>({fields:{points_delta:{integerValue:'1'}}})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const rDup = await FA.awardOrderPoints(
    {id:'ORD-036237', phone:'081234567890', poin:1}, mockLedger);
  assert.strictEqual(rDup.duplicate, true, 'ledger = anti-dobel otoritatif');
  assert.strictEqual(patchDup, 0, 'ledger ada = tanpa tulis');
  // Jejak award terakhir tersimpan untuk diagnosis.
  FA.catatAwardTerakhir({order_id:'ORD-036237', hasil:'masuk', awarded:1});
  assert.strictEqual(FA.awardTerakhir().hasil, 'masuk');
  // Caller tidak lagi gerbang marker, selalu keputusan + catat.
  assert.ok(!adminSrc.includes("newStatus === 'Terima' && order.point_processed !== 'Yes'"),
    'caller tanpa gerbang marker diam-diam');
  assert.ok(adminSrc.includes('FirestoreAdmin.keputusanAward(order, newStatus)'),
    'caller memakai keputusanAward');
  assert.ok(adminSrc.includes('catatAward('), 'caller mencatat hasil award');
  assert.ok(adminSrc.includes('Saklar loyalitas Firestore mati'),
    'saklar mati dilaporkan eksplisit');
  // scheduler manual: kandidat saja, wajib konfirmasi
  const jobs = FA.manualCreditJobs({now:'2026-12-22T00:00:00Z', settings:{freeze_days:7,lock_days:30,default_days:90,notify_days_before:3},
    invoices:[{id:'INV1',phone:'08',status:'unpaid',due_date:'2026-12-01'},
              {id:'INV2',phone:'08',status:'paid',due_date:'2026-01-01'},
              {id:'INV3',phone:'08',status:'unpaid',due_date:'2026-12-24'}]});
  assert.deepStrictEqual(jobs.map(j=>j.type), ['freeze','due_reminder']);
  await assert.rejects(() => FA.applyManualCreditJob(jobs[0], false), /konfirmasi/);
  // Jejak persisten pasca-PR #87: banner elemen, bukan toast 5 detik.
  const indexSrc = require('fs').readFileSync('admin/index.html','utf8');
  assert.ok(indexSrc.includes('id="award-terakhir-info"'),
    'elemen banner jejak ada di Poin Pengguna');
  assert.ok(adminSrc.includes("getElementById('award-terakhir-info')"),
    'fetchUserPoints merender banner jejak');
  assert.ok(!adminSrc.includes('Award terakhir ${terakhir.order_id'),
    'jejak tidak lagi hanya toast');
  assert.ok(FA.formatAwardTerakhir({order_id:'ORD-036237',hasil:'error',
    error:'Firestore commit poin HTTP 403'}).includes('ORD-036237'));
  assert.ok(FA.formatAwardTerakhir({order_id:'ORD-036237',hasil:'error',
    error:'HTTP 403'}).includes('error: HTTP 403'));
  assert.strictEqual(FA.formatAwardTerakhir(null), '');
  // Reproduksi jalur dropdown persis: ekstrak updateOrderStatus dari
  // admin-script.js, jalankan dengan stub. Semua hasil Terima wajib
  // menulis jejak paket_award_terakhir_v1, termasuk affected=0 dan
  // status error (sebelumnya catat hanya di dalam affected>0).
  const mulai = adminSrc.indexOf('async function updateOrderStatus(');
  const akhir = adminSrc.indexOf('// ============ NOTIFICATION FUNCTIONS');
  assert.ok(mulai > 0 && akhir > mulai, 'fungsi dropdown ditemukan');
  const fnSrc = adminSrc.slice(mulai, akhir);
  async function jalankanDropdown(skenario) {
    const toasts = [];
    global.window = globalThis;
    global.allOrders = [{id:'ORD-036237', status:'Dibatalkan',
      phone:'6281234567890', poin:0, poin_estimasi:1, total:10500,
      point_processed:'Yes', _source:'firestore'}];
    global.ORDERS_SHEET = 'orders';
    global.normalizePhone = (p) => String(p||'').replace(/\D/g,'')
      .replace(/^62/,'0');
    global.parseCurrencyValue = (v) => Number(v) || 0;
    global.showAdminToast = (m,t) => toasts.push([m,t]);
    global.fetchLoyaltyRows = async () => [];
    global.ensureOrderStatusNotification = async () => {};
    global.renderOrderTable = () => {};
    global.updateOrderStats = () => {};
    global.GASActions = { update: async () => ({affected:1}),
      post: async () => ({}), create: async () => ({created:1}) };
    global.FirestoreAdmin = Object.assign({}, FA, {
      updateOrderStatus: skenario.status,
      awardOrderPoints: skenario.award,
      loyaltyEnabled: () => true });
    const fn = eval('(' + fnSrc.replace('async function updateOrderStatus',
      'async function') + ')');
    await fn('ORD-036237', 'Terima', {disabled:false});
    return { jejak: FA.awardTerakhir(), toasts };
  }
  let hasil = await jalankanDropdown({
    status: async () => ({affected:0}),
    award: async () => { throw new Error('tidak boleh dipanggil'); } });
  assert.strictEqual(hasil.jejak.hasil, 'status-gagal-affected-0',
    'affected=0 tetap berjejak');
  hasil = await jalankanDropdown({
    status: async () => { throw new Error('Firestore orders HTTP 403'); },
    award: async () => { throw new Error('tidak boleh dipanggil'); } });
  assert.strictEqual(hasil.jejak.hasil, 'status-error',
    'status error tetap berjejak');
  assert.ok(hasil.jejak.error.includes('403'));
  hasil = await jalankanDropdown({
    status: async () => ({affected:1}),
    award: async () => { throw new Error('Firestore commit poin HTTP 403: PERMISSION_DENIED'); } });
  assert.strictEqual(hasil.jejak.hasil, 'error', 'award error berjejak');
  assert.ok(hasil.jejak.error.includes('PERMISSION_DENIED'));
  hasil = await jalankanDropdown({
    status: async () => ({affected:1}),
    award: async () => ({duplicate:false, awarded:1, balance:1}) });
  assert.strictEqual(hasil.jejak.hasil, 'masuk', 'award sukses berjejak');
  assert.strictEqual(hasil.jejak.phone, '081234567890');
  // Reproduksi Edit Poin live 2026-12-22: reset saldo
  // 081234567890 1 -> 0 tidak berlaku diam-diam. Akar: GASActions
  // dideklarasikan `const` di script klasik sehingga TIDAK menjadi
  // window.GASActions; firestore-admin gagal memasang router,
  // tulis Edit Poin nyasar ke GAS/spreadsheet (baris uji hanya ada
  // di Firestore -> affected=0), dan editUserPoints tidak punya
  // cabang else sehingga kegagalan senyap.
  const gasSrc = require('fs').readFileSync('assets/js/gas-actions.js','utf8');
  assert.ok(gasSrc.includes('window.GASActions = GASActions'),
    'GASActions diekspos ke window agar router terpasang');
  // Router terpasang: update user_points points=0 benar-benar PATCH
  // Firestore, alias poin lama ikut 0 (tidak menutupi reset).
  const seenEdit = [];
  global.fetch = async (url, opt) => {
    seenEdit.push({url, method: opt && opt.method,
      body: opt && opt.body ? JSON.parse(opt.body) : null});
    if (opt && opt.method === 'PATCH') return {ok:true,status:200,json:async()=>({})};
    if (url.includes('/user_points/081234567890')) return {ok:true,status:200,
      json:async()=>({fields:{id:{stringValue:'081234567890'},
        phone:{stringValue:'081234567890'},points:{integerValue:'1'},
        poin:{integerValue:'1'}}})};
    return {ok:false,status:404,json:async()=>({})};
  };
  const gasEdit = { create: async()=>({created:1}),
    update: async()=>{ throw new Error('tidak boleh ke GAS'); },
    delete: async()=>({affected:1}) };
  FA.installRouter(gasEdit);
  const editRes = await gasEdit.update('user_points', '081234567890',
    {points:0, last_updated:'2026-12-22T08:00:00.000Z'});
  assert.strictEqual(editRes.affected, 1, 'reset 0 affected=1');
  const patchEdit = seenEdit.find(x=>x.method==='PATCH');
  assert.ok(patchEdit.url.includes('/user_points/081234567890'),
    'PATCH dokumen Firestore yang benar');
  assert.strictEqual(patchEdit.body.fields.points.integerValue, '0',
    'points=0 tertulis (bukan falsy terbuang)');
  assert.strictEqual(patchEdit.body.fields.poin.integerValue, '0',
    'alias poin lama ikut 0');
  delete global.fetch;
  // editUserPoints: 0 diteruskan, affected=0/error tampil jelas,
  // input invalid ditolak sebelum tulis.
  const editMulai = adminSrc.indexOf('async function editUserPoints(');
  const editAkhir = adminSrc.indexOf('// ============ CATEGORY SHOWCASE');
  assert.ok(editMulai > 0 && editAkhir > editMulai, 'fungsi Edit Poin ditemukan');
  const editFnSrc = adminSrc.slice(editMulai, editAkhir);
  async function jalankanEdit(skenario) {
    const toasts = []; const updates = [];
    global.AdminDialog = { input: async () => skenario.input };
    global.fetchLoyaltyRows = async () => [{id:'081234567890',
      phone:'081234567890', points:1}];
    global.normalizePhone = (p) => String(p||'').replace(/\D/g,'').replace(/^62/,'0');
    global.showAdminToast = (m,t) => toasts.push([m,t]);
    global.fetchUserPoints = () => {};
    global.GASActions = { update: async (s,id,d) => {
      updates.push([s,id,d]); return skenario.result; } };
    const fn = eval('(' + editFnSrc.replace('async function editUserPoints',
      'async function') + ')');
    await fn('081234567890', 1);
    return { toasts, updates };
  }
  let editHasil = await jalankanEdit({input:'0', result:{affected:1}});
  assert.strictEqual(editHasil.updates.length, 1, 'input 0 diteruskan ke tulis');
  assert.strictEqual(editHasil.updates[0][2].points, 0, 'saldo baru tepat 0');
  assert.ok(editHasil.toasts.some(([m,t])=>t==='success'), 'sukses dilaporkan');
  editHasil = await jalankanEdit({input:'0', result:{affected:0}});
  assert.ok(editHasil.toasts.some(([m,t])=>t==='error' && m.includes('TIDAK berubah')),
    'affected=0 tampil error, tidak senyap');
  editHasil = await jalankanEdit({input:'abc', result:{affected:1}});
  assert.strictEqual(editHasil.updates.length, 0, 'bukan angka ditolak sebelum tulis');
  assert.ok(editHasil.toasts.some(([m,t])=>t==='error'), 'invalid tampil error');
  editHasil = await jalankanEdit({input:'-1', result:{affected:1}});
  assert.strictEqual(editHasil.updates.length, 0, 'negatif ditolak sebelum tulis');
  delete globalThis.PAKET_FIRESTORE_LOYALTY;
  assert.strictEqual(FA.loyaltyEnabled(), true);
  console.log('firestore_loyalty_test: OK');
})().catch(e => { console.error(e); process.exit(1); });
