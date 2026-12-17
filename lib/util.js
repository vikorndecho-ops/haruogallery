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

export async function checkPassword(env, given) {
  if (!env.ADMIN_PASSWORD) return false;
  return safeEq(await hmac('pw', env.ADMIN_PASSWORD), await hmac('pw', String(given || '')));
}
export async function makeToken(env) {
  const p = b64uStr(JSON.stringify({ exp: Date.now() + 7 * 864e5 }));
  return p + '.' + (await hmac(secretOf(env), p));
}
export async function checkToken(request, env) {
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

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
export const unauthorized = () => json({ error: 'unauthorized' }, 401);

export const CATALOG_KEY = 'data/catalog.json';
export const defaultCatalog = () => ({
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

export async function loadCatalog(env) {
  const o = await env.BUCKET.get(CATALOG_KEY);
  if (!o) return defaultCatalog();
  return o.json();
}

const str = (v, n) => String(v ?? '').slice(0, n);
const idOk = (v) => /^[a-z0-9_-]{1,40}$/i.test(String(v));

// ทำความสะอาดข้อมูลที่แอดมินส่งมา ให้รูปแบบถูกต้องเสมอ
export function sanitizeCatalog(input) {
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
