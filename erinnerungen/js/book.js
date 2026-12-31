import { load, toJpeg } from './image.js';
import { full } from './store.js';

const FONT = 'ui-rounded,"SF Pro Rounded",system-ui,Roboto,sans-serif';
export const longDate = (d) => new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

function lines(x, text, max, limit) {
  const out = [''];
  for (let word of text.split(/\s+/)) {
    const joined = (out.at(-1) + ' ' + word).trim();
    if (x.measureText(joined).width <= max) { out[out.length - 1] = joined; continue; }
    if (out.at(-1)) out.push('');
    while (x.measureText(word).width > max) { // überlanges Wort trennen
      let n = word.length; while (n > 1 && x.measureText(word.slice(0, n)).width > max) n--;
      out[out.length - 1] = word.slice(0, n); word = word.slice(n); out.push('');
    }
    out[out.length - 1] = word;
  }
  if (out.length > limit) { out.length = limit; out[limit - 1] = out[limit - 1].slice(0, -1) + '…'; }
  return out;
}

// Zeichnet eine A4-Seite in Einheiten von 210 × 297. Vorschau und PDF nutzen dieselbe Funktion.
export async function drawPage(page, width) {
  if (page.help) return drawHelp(page, width);
  const pic = page.pic && await load(await full(page.pic.id));
  const c = document.createElement('canvas');
  c.width = width; c.height = Math.round(width * 297 / 210);
  const x = c.getContext('2d');
  x.scale(width / 210, width / 210);
  x.fillStyle = page.cover ? page.color : '#fff'; x.fillRect(0, 0, 210, 297);
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const put = (bx, by, bw, bh, frame) => {
    const s = Math.min(bw / pic.naturalWidth, bh / pic.naturalHeight), w = pic.naturalWidth * s, h = pic.naturalHeight * s;
    const px = bx + (bw - w) / 2, py = by + (bh - h) / 2;
    if (frame) { x.fillStyle = '#fff'; x.fillRect(px - frame, py - frame, w + 2 * frame, h + 2 * frame); }
    x.drawImage(pic, px, py, w, h);
  };
  if (page.cover) {
    if (pic) put(35, 35, 140, 140, 4);
    x.fillStyle = '#fff'; x.font = `700 15px ${FONT}`;
    const l = lines(x, page.title, 170, 3);
    l.forEach((t, i) => x.fillText(t, 105, 212 + i * 18));
    x.font = `400 8px ${FONT}`; x.fillText(page.years, 105, 212 + l.length * 18);
  } else {
    put(15, 15, 180, 222);
    x.fillStyle = '#1d2b36'; x.font = `600 7px ${FONT}`;
    const l = page.pic.text ? lines(x, page.pic.text, 176, 2) : [];
    l.forEach((t, i) => x.fillText(t, 105, 252 + i * 9));
    x.fillStyle = '#5a6a75'; x.font = `400 5px ${FONT}`;
    x.fillText(longDate(page.pic.date), 105, 253 + l.length * 9);
    x.fillText(String(page.no), 105, 287);
  }
  return c;
}

// Einzige sichtbare Seite einer geteilten Datei: Anleitung ohne Namen und Bilder
function drawHelp(page, width) {
  const c = document.createElement('canvas');
  c.width = width; c.height = Math.round(width * 297 / 210);
  const x = c.getContext('2d');
  x.scale(width / 210, width / 210);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 210, 297);
  x.textAlign = 'center'; x.fillStyle = '#1d2b36'; x.font = `700 11px ${FONT}`;
  x.fillText('Ein Erinnerungsbuch für dich', 105, 95);
  x.font = `400 6.5px ${FONT}`;
  let y = 118;
  for (const t of ['1. Diese PDF-Datei auf dem Handy speichern.', `2. ${page.url} öffnen.`, '3. „Geteiltes Buch öffnen“ wählen, diese Datei auswählen und den Code eingeben.', '4. Bilder ergänzen und das Buch genauso zurückschicken.']) {
    for (const l of lines(x, t, 170, 3)) { x.fillText(l, 105, y); y += 9; }
    y += 5;
  }
  return c;
}

export function buildPages(kid, pics) {
  const a = pics[0].date.slice(0, 4), b = pics.at(-1).date.slice(0, 4);
  return [{ cover: true, title: kid.title || `Erinnerungen von ${kid.name}`, years: a === b ? a : `${a} – ${b}`, color: kid.color, pic: pics[0] },
    ...pics.map((pic, i) => ({ pic, no: i + 1 }))];
}

// Minimaler PDF-Schreiber: je Seite ein JPEG (200 dpi).
// payload: Buchdaten zum Weiterarbeiten, als eigenes Objekt gleich am Anfang der Datei
export async function makePdf(pages, onProgress, payload) {
  const enc = new TextEncoder(), parts = [], offs = [];
  let pos = 0;
  const add = (p) => { const d = typeof p === 'string' ? enc.encode(p) : p; parts.push(d); pos += d.size ?? d.length; };
  const obj = (n, ...body) => { offs[n] = pos; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  if (payload) obj(3 + pages.length * 3, `<</Type/EmbeddedFile/Length ${payload.size}>>\nstream\n`, payload, '\nendstream');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  const W = 1654, H = Math.round(W * 297 / 210);
  for (let i = 0; i < pages.length; i++) {
    onProgress(i + 1, pages.length);
    const jpg = await toJpeg(await drawPage(pages[i], W), 0.85), n = 3 + i * 3, cmd = `q 595.28 0 0 841.89 0 0 cm /I Do Q`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    obj(n + 1, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.size}>>\nstream\n`, jpg, '\nendstream');
    obj(n + 2, `<</Length ${cmd.length}>>\nstream\n${cmd}\nendstream`);
  }
  const start = pos;
  add(`xref\n0 ${offs.length}\n0000000000 65535 f \n${offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${offs.length}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
