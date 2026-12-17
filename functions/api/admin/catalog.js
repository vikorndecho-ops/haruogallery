import { checkToken, unauthorized, json, loadCatalog, sanitizeCatalog, CATALOG_KEY } from '../../../lib/util.js';

export async function onRequestGet({ request, env }) {
  if (!(await checkToken(request, env))) return unauthorized();
  return json(await loadCatalog(env));
}

export async function onRequestPut({ request, env }) {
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
