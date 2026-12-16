const fs=require('fs'),assert=require('assert');
// 3 gambar banner di-hosting di domain sendiri agar admin (hanya terima
// URL http/https) bisa memasangnya. PNG binary tidak bisa di-push lewat
// connector GitHub (snapshot UTF-8 saja), jadi PNG persis sama dibungkus
// data-URI di file SVG teks; tampil identik sebagai gambar.
const files=[
 'assets/img/banner/banner-1-gratis-ongkir.svg',
 'assets/img/banner/banner-2-bayar-fleksibel.svg',
 'assets/img/banner/banner-3-jam-buka.svg',
];
for(const f of files){
 const s=fs.readFileSync(f,'utf8');
 assert(s.startsWith('<svg '),f+' SVG valid');
 assert(s.includes('width="1695" height="800"'),f+' dimensi 1695x800');
 const m=s.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);
 assert(m,f+' memuat PNG data-URI');
 const b=Buffer.from(m[1],'base64');
 assert.strictEqual(b.toString('hex',0,8),'89504e470d0a1a0a',f+' PNG di dalam valid');
 assert.strictEqual(b.readUInt32BE(16),1695,f+' lebar PNG 1695');
 assert.strictEqual(b.readUInt32BE(20),800,f+' tinggi PNG 800');
}
// Build Cloudflare tidak memblokir assets/img/banner
const build=fs.readFileSync('scripts/build-cloudflare.mjs','utf8');
assert(!build.includes("'banner'"),'folder banner tidak ter-exclude build');
assert(build.includes("'catalogs'"),'blokir catalogs tetap ada');
// Cache aset + CSP img-src self agar gambar domain sendiri tampil
const headers=fs.readFileSync('_headers','utf8');
assert(headers.includes('/assets/*'),'cache header assets ada');
assert(/img-src 'self'/.test(headers),'CSP img-src self');
console.log('banner_hosting_test ok');
