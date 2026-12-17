// ทดสอบ Functions ด้วย R2 จำลองในหน่วยความจำ: node test/api.test.js
import assert from 'node:assert/strict';
import * as login from '../functions/api/admin/login.js';
import * as admCat from '../functions/api/admin/catalog.js';
import * as upload from '../functions/api/admin/upload.js';
import * as file from '../functions/api/admin/file.js';
import * as pubCat from '../functions/api/catalog.js';
import * as img from '../functions/img/[[path]].js';

const mem = new Map();
const env = {
  ADMIN_PASSWORD: 'secret-pass',
  BUCKET: {
    async get(k) {
      if (!mem.has(k)) return null;
      const { buf, meta } = mem.get(k);
      return { body: buf, httpMetadata: meta.httpMetadata, json: async () => JSON.parse(Buffer.from(buf).toString()) };
    },
    async put(k, v, meta = {}) {
      mem.set(k, { buf: typeof v === 'string' ? new TextEncoder().encode(v) : v, meta });
    },
    async delete(ks) {
      (Array.isArray(ks) ? ks : [ks]).forEach((k) => mem.delete(k));
    },
  },
};
const U = 'http://x.test';
const call = (mod, fn, path, init = {}, params = {}) => mod[fn]({ request: new Request(U + path, init), env, params });

// ล็อกอินผิด/ถูก
let r = await call(login, 'onRequestPost', '/api/admin/login', { method: 'POST', body: JSON.stringify({ password: 'wrong' }) });
assert.equal(r.status, 401);
r = await call(login, 'onRequestPost', '/api/admin/login', { method: 'POST', body: JSON.stringify({ password: 'secret-pass' }) });
assert.equal(r.status, 200);
const { token } = await r.json();
const auth = { Authorization: 'Bearer ' + token };

// ไม่มี token ต้องถูกปฏิเสธ
assert.equal((await call(admCat, 'onRequestGet', '/api/admin/catalog')).status, 401);
assert.equal((await call(upload, 'onRequestPut', '/api/admin/upload?key=pub/abcd1234.webp', { method: 'PUT', body: 'x' })).status, 401);
assert.equal((await call(admCat, 'onRequestGet', '/api/admin/catalog', { headers: { Authorization: 'Bearer ' + token.slice(0, -2) + 'zz' } })).status, 401);

// แคตตาล็อกเริ่มต้น
r = await call(admCat, 'onRequestGet', '/api/admin/catalog', { headers: auth });
const cat = await r.json();
assert.equal(cat.images.length, 0);

// อัปโหลดไฟล์ (key ผิดต้องถูกปฏิเสธ)
const put = (key, body, type) => call(upload, 'onRequestPut', '/api/admin/upload?key=' + encodeURIComponent(key), { method: 'PUT', headers: { ...auth, 'Content-Type': type }, body });
assert.equal((await put('../etc/passwd', 'x', 'image/webp')).status, 400);
assert.equal((await put('data/catalog.json', 'x', 'image/webp')).status, 400);
for (const [k, t] of [['pub/img00001.webp', 'image/webp'], ['thumb/img00001.webp', 'image/webp'], ['private/img00001.jpg', 'image/jpeg'], ['pub/img00002.webp', 'image/webp']])
  assert.equal((await put(k, new Uint8Array([1, 2, 3, 4]), t)).status, 200);

// บันทึกแคตตาล็อก: 1 รูปแสดง, 1 รูปซ่อน, ตัวละคร 1 ซ่อน
cat.characters.push({ id: 'c1', name: 'A', visible: true }, { id: 'c2', name: 'B', visible: false });
cat.images.push(
  { id: 'img00001', cat: 'nsfw', tags: ['เมด', 'เมด'], artist: 'X', artistUrl: 'javascript:alert(1)', characterIds: ['c1'], visible: true, w: 600, h: 800 },
  { id: 'img00002', cat: 'weird', tags: [], visible: false, w: 1, h: 1 },
  { id: '../bad', visible: true }
);
r = await call(admCat, 'onRequestPut', '/api/admin/catalog', { method: 'PUT', headers: auth, body: JSON.stringify(cat) });
assert.equal(r.status, 200);

// ข้อมูลสาธารณะ: เห็นเฉพาะรูป/ตัวละครที่เปิดแสดง, ไม่มี src/ฟิลด์ภายใน, ลิงก์อันตรายถูกล้าง
r = await call(pubCat, 'onRequestGet', '/api/catalog');
const pub = await r.json();
assert.equal(pub.images.length, 1);
assert.equal(pub.images[0].id, 'img00001');
assert.equal(pub.images[0].cat, 'nsfw');
assert.deepEqual(pub.images[0].tags, ['เมด']);
assert.equal(pub.images[0].artistUrl, '');
assert.equal(pub.characters.length, 1);
assert.ok(!('src' in pub.images[0]) && !('visible' in pub.images[0]));

// เสิร์ฟรูปสาธารณะ: pub/thumb ได้, private ไม่ได้
assert.equal((await call(img, 'onRequestGet', '/img/pub/img00001.webp', {}, { path: ['pub', 'img00001.webp'] })).status, 200);
assert.equal((await call(img, 'onRequestGet', '/img/thumb/img00001.webp', {}, { path: ['thumb', 'img00001.webp'] })).status, 200);
assert.equal((await call(img, 'onRequestGet', '/img/private/img00001.jpg', {}, { path: ['private', 'img00001.jpg'] })).status, 404);
assert.equal((await call(img, 'onRequestGet', '/img/data/catalog.json', {}, { path: ['data', 'catalog.json'] })).status, 404);

// ต้นฉบับย่อ: เฉพาะแอดมิน
assert.equal((await call(file, 'onRequestGet', '/api/admin/file?key=private/img00001.jpg')).status, 401);
assert.equal((await call(file, 'onRequestGet', '/api/admin/file?key=private/img00001.jpg', { headers: auth })).status, 200);

// ลบรูป
assert.equal((await call(upload, 'onRequestDelete', '/api/admin/upload?id=img00001', { method: 'DELETE', headers: auth })).status, 200);
assert.ok(!mem.has('pub/img00001.webp') && !mem.has('thumb/img00001.webp') && !mem.has('private/img00001.jpg'));

console.log('ผ่านทั้งหมด ✓');
