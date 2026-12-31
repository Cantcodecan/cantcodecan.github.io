// IndexedDB: kids {id,name,color,title}, pics {id,kid,date,text,created,thumb}, full {id,blob}
let db;
const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open() {
  const r = indexedDB.open('erinnerungsbuch', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('kids', { keyPath: 'id' });
    r.result.createObjectStore('pics', { keyPath: 'id' }).createIndex('kid', 'kid');
    r.result.createObjectStore('full', { keyPath: 'id' });
  };
  db = await wrap(r);
}
function write(stores, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(stores, 'readwrite');
    t.oncomplete = () => ok();
    t.onabort = () => no(t.error);
    fn(...stores.map((s) => t.objectStore(s)));
  });
}
const os = (s) => db.transaction(s).objectStore(s);
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
export const kids = async () => (await wrap(os('kids').getAll())).sort((a, b) => a.created - b.created);
export const saveKid = (k) => write(['kids'], (s) => s.put(k));
export const pics = async (kid) => (await wrap(kid ? os('pics').index('kid').getAll(kid) : os('pics').getAll()))
  .sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
export const full = async (id) => (await wrap(os('full').get(id))).blob;
// Metadaten und Bild in einer Transaktion, damit nie eines ohne das andere bleibt
export const savePic = (p, blob) => write(['pics', 'full'], (a, b) => { a.put(p); if (blob) b.put({ id: p.id, blob }); });
export const deletePic = (id) => write(['pics', 'full'], (a, b) => { a.delete(id); b.delete(id); });
export async function deleteKid(id) {
  const list = await pics(id);
  await write(['kids', 'pics', 'full'], (k, a, b) => { k.delete(id); for (const p of list) { a.delete(p.id); b.delete(p.id); } });
}
