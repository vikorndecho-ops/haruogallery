import { checkToken, unauthorized, json } from '../../../lib/util.js';

// แอดมินดึงต้นฉบับย่อ (private) กลับมาเพื่อทำลายน้ำใหม่ — ไม่เปิดสาธารณะ
export async function onRequestGet({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!/^private\/[a-z0-9_-]{4,40}\.jpg$/i.test(key)) return json({ error: 'key ไม่ถูกต้อง' }, 400);
  const o = await env.BUCKET.get(key);
  if (!o) return json({ error: 'ไม่พบไฟล์' }, 404);
  return new Response(o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
}
