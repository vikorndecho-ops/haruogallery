// สร้างอัตโนมัติจาก test/build-dragdrop.js — อย่าแก้ไฟล์นี้ตรง ๆ
// ตัวช่วยร่วมของ Functions: ตรวจสิทธิ์แอดมิน, โหลด/ตรวจแคตตาล็อก, ตอบ JSON
const enc = new TextEncoder();
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = (s) => b64u(enc.encode(s));
const fromB64uStr = (s) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const secretOf = (env) => env.SESSION_SECRET || env.ADMIN_PASSWORD;

async function checkPassword(env, given) {
  if (!env.ADMIN_PASSWORD) return false;
  return safeEq(await hmac('pw', env.ADMIN_PASSWORD), await hmac('pw', String(given || '')));
}
async function makeToken(env) {
  const p = b64uStr(JSON.stringify({ exp: Date.now() + 7 * 864e5 }));
  return p + '.' + (await hmac(secretOf(env), p));
}
async function checkToken(request, env) {
  if (!secretOf(env)) return false;
  const h = request.headers.get('Authorization') || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [p, s] = t.split('.');
  if (!p || !s) return false;
  if (!safeEq(await hmac(secretOf(env), p), s)) return false;
  try {
    return JSON.parse(fromB64uStr(p)).exp > Date.now();
  } catch {
    return false;
  }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
const unauthorized = () => json({ error: 'unauthorized' }, 401);

const CATALOG_KEY = 'data/catalog.json';
const defaultCatalog = () => ({
  settings: {
    siteName: 'Haruo',
    tagline: 'รวมตัวละครและภาพ commission',
    about: '',
    links: [],
    wmTemplate: '© {artist} · {site}',
    wmOpacity: 0.22,
    wmSize: 0.032,
    wmCorner: true,
    driveClientId: '',
  },
  characters: [],
  images: [],
});

async function loadCatalog(env) {
  const o = await env.BUCKET.get(CATALOG_KEY);
  if (!o) return defaultCatalog();
  return o.json();
}

const str = (v, n) => String(v ?? '').slice(0, n);
const idOk = (v) => /^[a-z0-9_-]{1,40}$/i.test(String(v));

// ทำความสะอาดข้อมูลที่แอดมินส่งมา ให้รูปแบบถูกต้องเสมอ
function sanitizeCatalog(input) {
  const base = defaultCatalog();
  const s = input?.settings || {};
  const settings = {
    siteName: str(s.siteName || base.settings.siteName, 80),
    tagline: str(s.tagline, 200),
    about: str(s.about, 5000),
    links: (Array.isArray(s.links) ? s.links : [])
      .slice(0, 20)
      .map((l) => ({ label: str(l?.label, 60), url: str(l?.url, 500) }))
      .filter((l) => l.label && /^https?:\/\//i.test(l.url)),
    wmTemplate: str(s.wmTemplate || base.settings.wmTemplate, 120),
    wmOpacity: Math.min(0.8, Math.max(0.05, Number(s.wmOpacity) || base.settings.wmOpacity)),
    wmSize: Math.min(0.08, Math.max(0.015, Number(s.wmSize) || base.settings.wmSize)),
    wmCorner: s.wmCorner !== false,
    driveClientId: str(s.driveClientId, 200),
  };
  const characters = (Array.isArray(input?.characters) ? input.characters : [])
    .slice(0, 1000)
    .filter((c) => idOk(c?.id))
    .map((c) => ({
      id: String(c.id),
      name: str(c.name, 80) || 'ไม่มีชื่อ',
      note: str(c.note, 500),
      coverId: idOk(c.coverId) ? String(c.coverId) : '',
      visible: c.visible !== false,
    }));
  const tags = (a) => [...new Set((Array.isArray(a) ? a : []).map((t) => str(t, 40).trim()).filter(Boolean))].slice(0, 30);
  const images = (Array.isArray(input?.images) ? input.images : [])
    .slice(0, 5000)
    .filter((i) => idOk(i?.id))
    .map((i) => ({
      id: String(i.id),
      src: str(i.src, 200),
      cat: i.cat === 'nsfw' ? 'nsfw' : 'normal',
      title: str(i.title, 120),
      tags: tags(i.tags),
      artist: str(i.artist, 80),
      artistUrl: /^https?:\/\//i.test(String(i.artistUrl || '')) ? str(i.artistUrl, 500) : '',
      characterIds: [...new Set((Array.isArray(i.characterIds) ? i.characterIds : []).filter(idOk).map(String))].slice(0, 20),
      visible: i.visible === true,
      w: Math.max(1, Math.round(Number(i.w) || 1)),
      h: Math.max(1, Math.round(Number(i.h) || 1)),
      v: Math.max(1, Math.round(Number(i.v) || 1)),
      wmArtist: str(i.wmArtist, 80),
      wmSig: str(i.wmSig, 80),
      createdAt: Math.round(Number(i.createdAt) || Date.now()),
    }));
  return { settings, characters, images };
}

const M_catalog = (() => {
// ข้อมูลสาธารณะ: ส่งเฉพาะรูปที่เจ้าของติ๊ก "แสดง" และตัวละครที่เปิดไว้เท่านั้น

async function onRequestGet({ env }) {
  const c = await loadCatalog(env);
  const characters = c.characters
    .filter((x) => x.visible !== false)
    .map(({ id, name, note, coverId }) => ({ id, name, note, coverId }));
  const images = c.images
    .filter((i) => i.visible)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ id, cat, title, tags, artist, artistUrl, characterIds, w, h, v }) => ({
      id, cat, title, tags, artist, artistUrl, characterIds, w, h, v,
    }));
  const { siteName, tagline, about, links } = c.settings;
  return json({ settings: { siteName, tagline, about, links }, characters, images }, 200, {
    'Cache-Control': 'public, max-age=30',
  });
}

return { onRequestGet };
})();
const M_login = (() => {

async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD) return json({ error: 'ยังไม่ได้ตั้งค่า ADMIN_PASSWORD บนเซิร์ฟเวอร์' }, 500);
  let body = {};
  try {
    body = await request.json();
  } catch {}
  if (!(await checkPassword(env, body.password))) {
    await new Promise((r) => setTimeout(r, 600)); // หน่วงเล็กน้อยกันการเดารหัส
    return json({ error: 'รหัสผ่านไม่ถูกต้อง' }, 401);
  }
  return json({ token: await makeToken(env) });
}

return { onRequestPost };
})();
const M_admCat = (() => {

async function onRequestGet({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  return json(await loadCatalog(env));
}

async function onRequestPut({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const text = await request.text();
  if (text.length > 8e6) return json({ error: 'ข้อมูลใหญ่เกินไป' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'JSON ไม่ถูกต้อง' }, 400);
  }
  const clean = sanitizeCatalog(body);
  await env.BUCKET.put(CATALOG_KEY, JSON.stringify(clean), { httpMetadata: { contentType: 'application/json' } });
  return json({ ok: true, images: clean.images.length, characters: clean.characters.length });
}

return { onRequestGet, onRequestPut };
})();
const M_upload = (() => {

const KEY_RE = /^((pub|thumb)\/[a-z0-9_-]{4,40}\.webp|private\/[a-z0-9_-]{4,40}\.jpg)$/i;
const ID_RE = /^[a-z0-9_-]{4,40}$/i;

// อัปโหลดไฟล์ภาพที่ประมวลผลแล้ว (pub/thumb มีลายน้ำ, private คือต้นฉบับย่อสำหรับทำลายน้ำใหม่)
async function onRequestPut({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!KEY_RE.test(key)) return json({ error: 'key ไม่ถูกต้อง' }, 400);
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > 15e6) return json({ error: 'ขนาดไฟล์ไม่เหมาะสม' }, 413);
  await env.BUCKET.put(key, buf, {
    httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream' },
  });
  return json({ ok: true });
}

// ลบรูปทั้ง 3 ขนาดตาม id
async function onRequestDelete({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return json({ error: 'id ไม่ถูกต้อง' }, 400);
  await env.BUCKET.delete([`pub/${id}.webp`, `thumb/${id}.webp`, `private/${id}.jpg`]);
  return json({ ok: true });
}

return { onRequestPut, onRequestDelete };
})();
const M_file = (() => {

// แอดมินดึงต้นฉบับย่อ (private) กลับมาเพื่อทำลายน้ำใหม่ — ไม่เปิดสาธารณะ
async function onRequestGet({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!/^private\/[a-z0-9_-]{4,40}\.jpg$/i.test(key)) return json({ error: 'key ไม่ถูกต้อง' }, 400);
  const o = await env.BUCKET.get(key);
  if (!o) return json({ error: 'ไม่พบไฟล์' }, 404);
  return new Response(o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
}

return { onRequestGet };
})();
const M_img = (() => {
// ส่งรูปสาธารณะ (pub/ และ thumb/ เท่านั้น — private/ ไม่เคยถูกส่งออกจากที่นี่)
async function onRequestGet({ params, env }) {
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  const key = parts.join('/');
  if (!/^(pub|thumb)\/[a-z0-9_-]{4,40}\.webp$/i.test(key)) return new Response('Not found', { status: 404 });
  const o = await env.BUCKET.get(key);
  if (!o) return new Response('Not found', { status: 404 });
  return new Response(o.body, {
    headers: {
      'Content-Type': o.httpMetadata?.contentType || 'image/webp',
      // ลิงก์มี ?v=เลขเวอร์ชัน จึงแคชยาวได้ปลอดภัย
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

return { onRequestGet };
})();

const ROUTES = {
  '/api/catalog': M_catalog,
  '/api/admin/login': M_login,
  '/api/admin/catalog': M_admCat,
  '/api/admin/upload': M_upload,
  '/api/admin/file': M_file,
};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const mod = ROUTES[url.pathname];
    const call = (m, params) => {
      const fn = m['onRequest' + request.method[0] + request.method.slice(1).toLowerCase()];
      return fn ? fn({ request, env, params }) : new Response('Method not allowed', { status: 405 });
    };
    if (mod) return call(mod, {});
    if (url.pathname.startsWith('/img/')) return call(M_img, { path: url.pathname.slice(5).split('/') });
    return env.ASSETS.fetch(request);
  },
};
