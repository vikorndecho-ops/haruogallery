import { checkPassword, makeToken, json } from '../../../lib/util.js';

export async function onRequestPost({ request, env }) {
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
