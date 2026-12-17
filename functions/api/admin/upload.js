import { checkToken, unauthorized, json } from '../../../lib/util.js';

const KEY_RE = /^((pub|thumb)\/[a-z0-9_-]{4,40}\.webp|private\/[a-z0-9_-]{4,40}\.jpg)$/i;
const ID_RE = /^[a-z0-9_-]{4,40}$/i;

// อัปโหลดไฟล์ภาพที่ประมวลผลแล้ว (pub/thumb มีลายน้ำ, private คือต้นฉบับย่อสำหรับทำลายน้ำใหม่)
export async function onRequestPut({ request, env }) {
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
export async function onRequestDelete({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return json({ error: 'id ไม่ถูกต้อง' }, 400);
  await env.BUCKET.delete([`pub/${id}.webp`, `thumb/${id}.webp`, `private/${id}.jpg`]);
  return json({ ok: true });
}
