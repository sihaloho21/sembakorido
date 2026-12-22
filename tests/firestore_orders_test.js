'use strict';
const assert = require('assert');
global.localStorage = { _d: {}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=v;} };
const FO = require('../assets/js/firestore-orders.js');
const order = { id:'ORD-UJI-1', order_id:'ORD-UJI-1', pelanggan:'Uji', phone:'0899',
  produk:'Beras (x2)', items:[{name:'Beras',qty:2,unitPrice:75000,total:150000}],
  qty:2, subtotal:150000, shipping_fee:0, total:150000,
  status:'Menunggu Konfirmasi WhatsApp', tanggal:'22/12/2026', payment_method:'cod', poin:15,
  point_processed:'No' };
(async () => {
  assert.strictEqual(FO.saklarNyala(), true, 'bawaan nyala');
  globalThis.PAKET_FIRESTORE_ORDERS = false;
  assert.strictEqual(FO.saklarNyala(), false, 'rollback mati');
  delete globalThis.PAKET_FIRESTORE_ORDERS;
  FO.validasi(order);
  assert.throws(() => FO.validasi({...order,total:1000}), /Total/);
  assert.throws(() => FO.validasi({...order,items:[]}), /Item/);
  assert.throws(() => FO.validasi({...order,status:'Pending PayLater'}), /Status/);
  const dok = FO.dokumen(order);
  assert.ok(!('point_processed' in dok) && !('profit_net' in dok));
  assert.strictEqual(dok.poin_estimasi, 15);
  // saklar mati (rollback) -> GAS
  globalThis.PAKET_FIRESTORE_ORDERS = false;
  let gas = 0;
  await FO.withFallback(order, async () => { gas++; return {source:'gas'}; });
  assert.strictEqual(gas, 1);
  // nyala + mock sukses -> Firestore, URL/status benar
  globalThis.PAKET_FIRESTORE_ORDERS = true;
  let seen = null;
  const okFetch = async (url, opt) => { seen = {url, body: JSON.parse(opt.body)};
    return { ok:true, status:200, json: async () => ({}) }; };
  const r = await FO.withFallback(order, async () => { gas++; }, okFetch);
  assert.strictEqual(r.source, 'firestore'); assert.strictEqual(gas, 1);
  assert.ok(seen.url.includes('/documents/orders?documentId=ORD-UJI-1'));
  assert.strictEqual(seen.body.fields.status.stringValue, 'Menunggu Konfirmasi WhatsApp');
  assert.strictEqual(seen.body.fields.total.integerValue, '150000');
  // nyala + Firestore gagal -> fallback GAS
  const failFetch = async () => ({ ok:false, status:403, json: async () => ({}) });
  await FO.withFallback(order, async () => { gas++; return {source:'gas'}; }, failFetch);
  assert.strictEqual(gas, 2);
  delete globalThis.PAKET_FIRESTORE_ORDERS;
  // admin merge dedupe
  const FA = require('../admin/js/firestore-admin.js');
  assert.strictEqual(FA.ordersEnabled(), true);
  const merged = FA.mergeOrders([{id:'1',status:'Lama'},{id:'2'}],
    [{id:'1',status:'Baru',_source:'firestore'},{id:'3',_source:'firestore'}]);
  assert.strictEqual(merged.length, 3);
  assert.strictEqual(merged.find(o=>o.id==='1').status, 'Baru');
  console.log('firestore_orders_test: OK');
})().catch(e => { console.error(e); process.exit(1); });
