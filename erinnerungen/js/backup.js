// Datei: "ERINNER1" | uint32 Länge | JSON {kids, pics:[{…, size, thumbSize}]} | Bilddaten hintereinander.
// So muss beim Einlesen nie die ganze Datei in den Speicher.
import * as store from './store.js';
const MAGIC = 'ERINNER1';

export async function create() {
  const kids = await store.kids(), pics = await store.pics(), blobs = [], meta = [];
  for (const { thumb, ...p } of pics) {
    const blob = await store.full(p.id);
    blobs.push(blob, thumb);
    meta.push({ ...p, size: blob.size, thumbSize: thumb.size });
  }
  const json = new TextEncoder().encode(JSON.stringify({ kids, pics: meta }));
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, json.length);
  return new Blob([MAGIC, len, json, ...blobs], { type: 'application/octet-stream' });
}

const str = (v, max) => typeof v === 'string' && v.length <= max;
const isId = (v) => str(v, 40) && /^[0-9a-f]+$/.test(v);

export async function restore(file) {
  const bad = () => new Error('Das ist keine gültige Sicherung.');
  if (await file.slice(0, 8).text() !== MAGIC) throw bad();
  const len = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0);
  let data; try { data = JSON.parse(await file.slice(12, 12 + len).text()); } catch { throw bad(); }
  let pos = 12 + len;
  if (!Array.isArray(data.kids) || !Array.isArray(data.pics)
    || !data.kids.every((k) => isId(k.id) && str(k.name, 30) && /^#[0-9a-f]{6}$/.test(k.color))
    || !data.pics.every((p) => isId(p.id) && isId(p.kid) && /^\d{4}-\d\d-\d\d$/.test(p.date) && str(p.text, 120) && p.size > 0 && p.thumbSize > 0)
    || pos + data.pics.reduce((s, p) => s + p.size + p.thumbSize, 0) !== file.size) throw bad();
  // Vorhandenes bleibt unverändert, nur Fehlendes kommt dazu
  const haveK = new Set((await store.kids()).map((k) => k.id)), haveP = new Set((await store.pics()).map((p) => p.id));
  for (const k of data.kids) if (!haveK.has(k.id)) await store.saveKid(k);
  let added = 0;
  for (const { size, thumbSize, ...p } of data.pics) {
    if (!haveP.has(p.id)) {
      const copy = async (a, n) => new Blob([await file.slice(a, a + n).arrayBuffer()], { type: 'image/jpeg' });
      await store.savePic({ ...p, thumb: await copy(pos + size, thumbSize) }, await copy(pos, size));
      added++;
    }
    pos += size + thumbSize;
  }
  return added;
}
