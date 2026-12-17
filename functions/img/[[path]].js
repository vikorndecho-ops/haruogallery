// ส่งรูปสาธารณะ (pub/ และ thumb/ เท่านั้น — private/ ไม่เคยถูกส่งออกจากที่นี่)
export async function onRequestGet({ params, env }) {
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
