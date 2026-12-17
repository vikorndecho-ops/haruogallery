// เซิร์ฟเวอร์ทดลองในเครื่อง (ไม่ต้องใช้ Cloudflare): node test/dev-server.js
// ใช้โค้ด Functions ตัวจริง แต่เก็บไฟล์ในโฟลเดอร์ .dev-r2 แทน R2   รหัสแอดมิน: dev (ตั้งเองด้วย ADMIN_PASSWORD=...)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as catalog from '../functions/api/catalog.js';
import * as login from '../functions/api/admin/login.js';
import * as admCat from '../functions/api/admin/catalog.js';
import * as upload from '../functions/api/admin/upload.js';
import * as file from '../functions/api/admin/file.js';
import * as img from '../functions/img/[[path]].js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = path.join(root, '.dev-r2');
const PORT = Number(process.env.PORT) || 8788;
const env = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'dev',
  BUCKET: {
    async get(k) {
      try {
        const buf = await fs.readFile(path.join(store, k));
        let type = k.endsWith('.json') ? 'application/json' : k.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
        return { body: buf, httpMetadata: { contentType: type }, json: async () => JSON.parse(buf.toString()) };
      } catch {
        return null;
      }
    },
    async put(k, v) {
      const p = path.join(store, k);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, typeof v === 'string' ? v : Buffer.from(v));
    },
    async delete(ks) {
      for (const k of Array.isArray(ks) ? ks : [ks]) await fs.rm(path.join(store, k), { force: true });
    },
  },
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const routes = [
  ['/api/catalog', catalog], ['/api/admin/login', login], ['/api/admin/catalog', admCat],
  ['/api/admin/upload', upload], ['/api/admin/file', file],
];

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost:' + PORT);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const mk = (extra = {}) => ({
      request: new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }),
      env, params: extra,
    });
    let out;
    const route = routes.find(([p]) => url.pathname === p);
    if (route) {
      const fn = route[1]['onRequest' + req.method[0] + req.method.slice(1).toLowerCase()];
      out = fn ? await fn(mk()) : new Response('Method not allowed', { status: 405 });
    } else if (url.pathname.startsWith('/img/')) {
      out = await img.onRequestGet(mk({ path: url.pathname.slice(5).split('/') }));
    } else {
      let p = path.join(root, 'public', decodeURIComponent(url.pathname));
      if (url.pathname.endsWith('/')) p = path.join(p, 'index.html');
      try {
        const data = await fs.readFile(p);
        res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
        return res.end(data);
      } catch {
        res.writeHead(404);
        return res.end('Not found');
      }
    }
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
}).listen(PORT, () => console.log(`เปิดที่ http://localhost:${PORT}  (แอดมิน: /admin/  รหัส: ${env.ADMIN_PASSWORD})`));
