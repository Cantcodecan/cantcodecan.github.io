export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function load(blob) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('Bild nicht lesbar')); };
    img.src = url;
  });
}
export const toJpeg = (canvas, q = 0.88) => new Promise((ok, no) => canvas.toBlob((b) => {
  canvas.width = canvas.height = 0; // iOS gibt Canvas-Speicher sonst erst spät frei
  b ? ok(b) : no(new Error('Bild nicht speicherbar'));
}, 'image/jpeg', q));

function draw(src, w, h, max, turn = false) {
  const s = Math.min(1, max / Math.max(w, h));
  const dw = Math.round(w * s), dh = Math.round(h * s);
  const c = document.createElement('canvas');
  c.width = turn ? dh : dw; c.height = turn ? dw : dh;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (turn) { x.translate(dh, 0); x.rotate(Math.PI / 2); }
  x.drawImage(src, 0, 0, dw, dh);
  return c;
}
// Quelle: <video>, <img>; Ergebnis: Vollbild (max. 2600 px) und Vorschau
export async function prepare(src, turn = false) {
  const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
  if (!w || !h) throw new Error('Kein Bild');
  const big = draw(src, w, h, 2600, turn);
  const thumb = await toJpeg(draw(big, big.width, big.height, 480), 0.8);
  return { blob: await toJpeg(big), thumb };
}

// Aufnahmedatum: EXIF, sonst Dateidatum, sonst heute
export async function photoDate(file) {
  try {
    const d = exifDate(new DataView(await file.slice(0, 262144).arrayBuffer()));
    if (d && d <= today()) return d;
  } catch { /* kein lesbares EXIF */ }
  return today(file.lastModified ? new Date(file.lastModified) : undefined);
}
export function exifDate(v) {
  if (v.getUint16(0) !== 0xffd8) return null;
  for (let p = 2; p + 4 < v.byteLength;) {
    const mark = v.getUint16(p), len = v.getUint16(p + 2);
    if (mark === 0xffe1 && v.getUint32(p + 4) === 0x45786966) return tiff(v, p + 10);
    if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return null;
    p += 2 + len;
  }
  return null;
}
function tiff(v, base) {
  const le = v.getUint16(base) === 0x4949;
  const find = (ifd, tag) => {
    const n = v.getUint16(base + ifd, le);
    for (let i = 0; i < n; i++) { const e = base + ifd + 2 + i * 12; if (v.getUint16(e, le) === tag) return v.getUint32(e + 8, le); }
    return 0;
  };
  const ifd = find(v.getUint32(base + 4, le), 0x8769);
  const at = ifd && find(ifd, 0x9003);
  if (!at) return null;
  let s = '';
  for (let i = 0; i < 10; i++) s += String.fromCharCode(v.getUint8(base + at + i));
  const m = /^(\d{4}):(\d\d):(\d\d)$/.exec(s);
  return m && +m[1] > 1900 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
