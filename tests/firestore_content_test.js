'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

(async () => {
  const FC = require(path.join(root, 'assets/js/firestore-content.js'));
  // Cutover: saklar bawaan NYALA; rollback eksplisit mati -> GAS
  assert.strictEqual(FC.saklarNyala(), true);
  globalThis.PAKET_FIRESTORE_CONTENT = false;
  let gas = 0;
  const hasilMati = await FC.denganFallback('blog', async () => { gas++; return [{ id: 'gas' }]; });
  assert.strictEqual(gas, 1);
  assert.strictEqual(hasilMati[0].id, 'gas');
  assert.strictEqual(FC.saklarNyala(), false);

  // Saklar nyala -> query status persis aturan
  globalThis.PAKET_FIRESTORE_CONTENT = true;
  const bodies = [];
  const fetchMock = async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return { ok: true, json: async () => [{ document: {
      name: 'projects/p/databases/(default)/documents/blog_posts/post_1',
      fields: { title: { stringValue: 'Halo' }, status: { stringValue: 'published' } }
    } }] };
  };
  const posts = await FC.denganFallback('blog', async () => [{ id: 'gas' }], fetchMock);
  assert.strictEqual(posts[0].title, 'Halo');
  assert.strictEqual(bodies[0].structuredQuery.from[0].collectionId, 'blog_posts');
  assert.strictEqual(
    bodies[0].structuredQuery.where.fieldFilter.value.stringValue, 'published');
  await FC.fetchNotifications(fetchMock);
  assert.strictEqual(bodies[1].structuredQuery.from[0].collectionId, 'notifications');
  assert.strictEqual(
    bodies[1].structuredQuery.where.fieldFilter.value.stringValue, 'Published');

  // Firestore gagal/kosong -> fallback GAS
  const gagal = await FC.denganFallback('blog', async () => [{ id: 'gas' }],
    async () => ({ ok: false, status: 403, json: async () => ({}) }));
  assert.strictEqual(gagal[0].id, 'gas');
  const kosong = await FC.denganFallback('notifikasi', async () => [{ id: 'gas' }],
    async () => ({ ok: true, json: async () => [] }));
  assert.strictEqual(kosong[0].id, 'gas');
  delete globalThis.PAKET_FIRESTORE_CONTENT;

  // Pemasangan halaman + admin
  const blog = fs.readFileSync(path.join(root, 'blog.html'), 'utf8');
  assert.ok(blog.includes('firestore-content.js'));
  assert.ok(blog.includes("denganFallback('blog'"));
  const notif = fs.readFileSync(path.join(root, 'assets/js/notifikasi.js'), 'utf8');
  assert.ok(notif.includes("denganFallback('notifikasi'"));
  const admin = fs.readFileSync(path.join(root, 'admin/js/firestore-admin.js'), 'utf8');
  assert.ok(admin.includes("blog_posts: 'blog_posts'"));
  assert.ok(admin.includes("notifications: 'notifications'"));
  assert.ok(admin.includes('SHEET_KONTEN'));
  const bm = fs.readFileSync(path.join(root, 'admin/blog-manager.html'), 'utf8');
  assert.ok(bm.includes('firestore-admin.js'));
  console.log('firestore_content_test OK');
})().catch((e) => { console.error(e); process.exit(1); });
