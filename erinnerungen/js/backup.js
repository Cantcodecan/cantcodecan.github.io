// Datei: "ERINNER1" | uint32 Länge | JSON {kids, pics:[{…, size, thumbSize}]} | Bilddaten hintereinander.
// Ein geteiltes Buch ist ein PDF, in dem derselbe Block als Objekt am Dateianfang steckt, dort verschlüsselt (crypt.js).
// So muss beim Einlesen nie die ganze Datei in den Speicher.
import * as store from './store.js';
import { MAGIC as LOCKED } from './crypt.js';
const MAGIC = 'ERINNER1';

export async function create(kidId) {
  const kids = (await store.kids()).filter((k) => !kidId || k.id === kidId), pics = await store.pics(kidId), blobs = [], meta = [];
  for (const { thumb, ...p } of pics) {
    const blob = await store.full(p.id);
    blobs.push(blob, thumb);
    meta.push({ ...p, size: blob.size, thumbSize: thumb.size });
  }
  const json = new TextEncoder().encode(JSON.stringify({ kids, pics: meta }));
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, json.length);
  return new Blob([MAGIC, len, json, ...blobs], { type: 'application/octet-stream' });
}

// Sucht den Datenblock (in Sicherung oder PDF) und sagt, ob er einen Code braucht
export async function find(file) {
  const head = await file.slice(0, 1024).text(), a = head.indexOf(MAGIC), b = head.indexOf(LOCKED);
  if (a < 0 && b < 0) throw new Error('Diese Datei enthält kein Buch und keine Sicherung.');
  return { data: file.slice(b < 0 ? a : b), locked: b >= 0 };
}

const str = (v, max) => typeof v === 'string' && v.length <= max;
const isId = (v) => str(v, 40) && /^[0-9a-f]+$/.test(v);

export async function restore(file) {
  const bad = () => new Error('Die Datei ist beschädigt.');
  if (await file.slice(0, 8).text() !== MAGIC) throw bad();
  const len = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0);
  let data; try { data = JSON.parse(await file.slice(12, 12 + len).text()); } catch { throw bad(); }
  let pos = 12 + len;
  const ids = new Set(Array.isArray(data.kids) ? data.kids.map((k) => k.id) : []);
  if (!Array.isArray(data.kids) || !Array.isArray(data.pics)
    || !data.kids.every((k) => isId(k.id) && str(k.name, 30) && /^#[0-9a-f]{6}$/.test(k.color))
    || !data.pics.every((p) => isId(p.id) && ids.has(p.kid) && /^\d{4}-\d\d-\d\d$/.test(p.date) && str(p.text, 120) && Number.isInteger(p.size) && p.size > 0 && Number.isInteger(p.thumbSize) && p.thumbSize > 0)
    || pos + data.pics.reduce((s, p) => s + p.size + p.thumbSize, 0) > file.size) throw bad();
  // Fehlendes kommt dazu, bei Vorhandenem gilt die jüngere Änderung. Gelöscht wird nie.
  const time = (o) => Math.min(Date.now(), Number(o.changed) || Number(o.created) || 0);
  const haveK = new Map((await store.kids()).map((k) => [k.id, k])), haveP = new Map((await store.pics()).map((p) => [p.id, p]));
  const newer = (have, o) => !have.has(o.id) || time(o) > time(have.get(o.id));
  for (const k of data.kids) if (newer(haveK, k)) await store.saveKid(k);
  let added = 0, updated = 0;
  for (const { size, thumbSize, ...p } of data.pics) {
    if (newer(haveP, p)) {
      const copy = async (a, n) => new Blob([await file.slice(a, a + n).arrayBuffer()], { type: 'image/jpeg' });
      await store.savePic({ ...p, thumb: await copy(pos + size, thumbSize) }, await copy(pos, size));
      haveP.has(p.id) ? updated++ : added++;
    }
    pos += size + thumbSize;
  }
  return { added, updated, kids: data.kids };
}
