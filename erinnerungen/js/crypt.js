// Verschlüsselung geteilter Bücher: PBKDF2 → AES-256-GCM in Blöcken, damit große Bücher nicht am Stück im Speicher liegen.
// Aufbau: "ERINNCR1" | 16 Byte Salz | uint64 Klartextlänge | Blöcke (je CHUNK + 16 Byte Prüfwert).
// Das Salz (und damit der Schlüssel) ist je Datei neu, daher darf die IV der Blockzähler sein.
export const MAGIC = 'ERINNCR1';
const CHUNK = 4 * 1024 * 1024, HEAD = 32, ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 Zeichen, ohne I O 0 1

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHABET[b % 32]).join('').match(/.{4}/g).join('-');

async function keyFrom(code, salt) {
  const raw = new TextEncoder().encode(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// Der Kopf wird mitgeprüft: gekürzte oder veränderte Dateien fallen auf
const params = (i, head) => { const iv = new Uint8Array(12); new DataView(iv.buffer).setUint32(8, i); return { name: 'AES-GCM', iv, additionalData: head }; };

export async function encrypt(blob, code) {
  const head = new Uint8Array(HEAD);
  head.set(new TextEncoder().encode(MAGIC)); crypto.getRandomValues(head.subarray(8, 24));
  new DataView(head.buffer).setBigUint64(24, BigInt(blob.size));
  const key = await keyFrom(code, head.slice(8, 24)), out = [head];
  for (let i = 0; i * CHUNK < blob.size; i++) out.push(new Blob([await crypto.subtle.encrypt(params(i, head), key, await blob.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer())]));
  return new Blob(out);
}

export async function decrypt(file, code) {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const size = Number(new DataView(head.buffer).getBigUint64(24)), key = await keyFrom(code, head.slice(8, 24)), out = [];
  if (HEAD + size > file.size) throw new Error('Die Datei ist unvollständig.');
  for (let i = 0, pos = HEAD; i * CHUNK < size; i++) {
    const n = Math.min(CHUNK, size - i * CHUNK) + 16;
    try { out.push(new Blob([await crypto.subtle.decrypt(params(i, head), key, await file.slice(pos, pos + n).arrayBuffer())])); }
    catch { throw new Error(i ? 'Die Datei ist beschädigt.' : 'Der Code passt nicht zu dieser Datei.'); }
    pos += n;
  }
  return new Blob(out);
}
