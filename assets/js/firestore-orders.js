/**
 * Checkout tamu -> Firestore orders — gelombang pesanan (cutover).
 * Saklar BAWAAAN NYALA; rollback: window.PAKET_FIRESTORE_ORDERS=false
 * atau localStorage 'paket_firestore_orders'='0'.
 * Mati/gagal = fallback GAS persis live. Status awal terkunci aturan:
 * 'Menunggu Konfirmasi WhatsApp'; PayLater tetap GAS (status lain).
 */
(function (global) {
  'use strict';
  var PROJECT_ID = 'paketsembako';
  var STATUS_AWAL = 'Menunggu Konfirmasi WhatsApp';

  function saklarNyala() {
    if (global.PAKET_FIRESTORE_ORDERS === false) return false;
    try {
      return !(typeof localStorage !== 'undefined' &&
        localStorage.getItem('paket_firestore_orders') === '0');
    } catch (e) { return true; }
  }

  function validasi(order) {
    if (!order || typeof order !== 'object') throw new Error('Pesanan kosong.');
    if (!String(order.id || order.order_id || '').trim()) throw new Error('ID pesanan wajib.');
    if (order.status !== STATUS_AWAL) throw new Error('Status awal harus ' + STATUS_AWAL + '.');
    var total = Number(order.total);
    if (!isFinite(total) || total < 0) throw new Error('Total pesanan tidak valid.');
    var items = Array.isArray(order.items) ? order.items : [];
    if (!items.length) throw new Error('Item pesanan wajib.');
    var sum = 0;
    items.forEach(function (it) {
      var qty = Number(it.qty), harga = Number(it.unitPrice);
      if (!String(it.name || '').trim() || !(qty > 0) || !(harga >= 0)) {
        throw new Error('Item pesanan tidak valid.');
      }
      sum += qty * harga;
    });
    var subtotal = Number(order.subtotal !== undefined ? order.subtotal : sum);
    if (Math.abs(subtotal - sum) > 1) throw new Error('Subtotal tidak cocok dengan item.');
    if (total < subtotal) throw new Error('Total lebih kecil dari subtotal.');
    return true;
  }

  function nilai(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(nilai) } };
    if (typeof v === 'object') {
      var f = {}; Object.keys(v).forEach(function (k) { f[k] = nilai(v[k]); });
      return { mapValue: { fields: f } };
    }
    return { stringValue: String(v) };
  }

  // Dokumen bersih: tanpa point_processed/profit_net (ditolak aturan),
  // tanpa token. poin hanya estimasi, diproses gelombang poin.
  function dokumen(order) {
    validasi(order);
    var dok = {
      id: String(order.id || order.order_id),
      order_id: String(order.order_id || order.id),
      pelanggan: String(order.pelanggan || ''),
      phone: String(order.phone || ''),
      produk: String(order.produk || ''),
      items: order.items,
      qty: Number(order.qty) || order.items.reduce(function (a, i) { return a + Number(i.qty); }, 0),
      subtotal: Number(order.subtotal),
      shipping_fee: Number(order.shipping_fee) || 0,
      total: Number(order.total),
      status: STATUS_AWAL,
      tanggal: String(order.tanggal || new Date().toLocaleString('id-ID')),
      created_at: new Date().toISOString(),
      payment_method: String(order.payment_method || ''),
      poin_estimasi: Number(order.poin) || 0,
      source: 'firestore'
    };
    if (order.shipping_method) dok.shipping_method = String(order.shipping_method);
    if (order.delivery_address) dok.delivery_address = order.delivery_address;
    return dok;
  }

  async function createOrder(order, fetchImpl) {
    var dok = dokumen(order);
    var fields = {};
    Object.keys(dok).forEach(function (k) { fields[k] = nilai(dok[k]); });
    var doFetch = fetchImpl || global.fetch;
    var url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID +
      '/databases/(default)/documents/orders?documentId=' + encodeURIComponent(dok.id);
    var res = await doFetch(url, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: fields }) });
    if (!res.ok) throw new Error('Firestore orders HTTP ' + res.status);
    return { success: true, id: dok.id, source: 'firestore' };
  }

  // Saklar mati -> GAS langsung. Nyala -> Firestore, gagal fallback GAS
  // (id sama; GAS idempoten per order_id di sisi sheet).
  async function withFallback(order, gasFn, fetchImpl) {
    if (!saklarNyala()) return gasFn(order);
    try { return await createOrder(order, fetchImpl); }
    catch (e) { return gasFn(order); }
  }

  var api = { saklarNyala: saklarNyala, validasi: validasi, dokumen: dokumen,
    createOrder: createOrder, withFallback: withFallback, STATUS_AWAL: STATUS_AWAL };
  global.FirestoreOrders = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
