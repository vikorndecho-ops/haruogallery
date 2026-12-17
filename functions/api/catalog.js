// ข้อมูลสาธารณะ: ส่งเฉพาะรูปที่เจ้าของติ๊ก "แสดง" และตัวละครที่เปิดไว้เท่านั้น
import { json, loadCatalog } from '../../lib/util.js';

export async function onRequestGet({ env }) {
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
