import * as store from './store.js';
import { today, load, prepare, photoDate } from './image.js';
import { buildPages, drawPage, makePdf, longDate } from './book.js';
import * as backup from './backup.js';
import { newCode, encrypt, decrypt } from './crypt.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#1f6f8b', '#b23a48', '#3f7d4e', '#a85b12', '#6b4fa0', '#a83f7c', '#3b5ba5'];
let kids = [], kid = null, pics = [], view = 'pics', urls = [];

const el = (tag, props = {}, ...kidsEl) => { const e = Object.assign(document.createElement(tag), props); e.append(...kidsEl); return e; };
let toastT;
// Offene Dialoge liegen über der Seite, daher die Meldung in den obersten hängen
function toast(msg) { ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append($('toast')); $('toast').textContent = msg; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 3500); }
const fail = (e) => { console.warn(e); toast(e?.name === 'QuotaExceededError' ? 'Der Speicher des Geräts ist voll.' : e?.message || 'Das hat nicht geklappt.'); };
const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { fail(e); } };

// ---------- Anzeige ----------
async function refresh() {
  kids = await store.kids();
  kid = kids.find((k) => k.id === localStorage.getItem('erinnerungen.kind')) || kids[0] || null;
  pics = kid ? await store.pics(kid.id) : [];
  document.documentElement.style.setProperty('--kid', kid?.color || COLORS[0]);
  $('kids').replaceChildren(...kids.map((k) => {
    const b = el('button', { textContent: k.name, className: k === kid ? 'on' : '', onclick: run(() => { localStorage.setItem('erinnerungen.kind', k.id); return refresh(); }) });
    b.setAttribute('aria-pressed', k === kid); return b;
  }), el('button', { textContent: '+ Kind', onclick: () => editKid() }));
  $('nav').hidden = !kid;
  $('viewPics').hidden = view !== 'pics'; $('viewBook').hidden = view !== 'book' || !pics.length;
  $('tabPics').setAttribute('aria-pressed', view === 'pics'); $('tabBook').setAttribute('aria-pressed', view === 'book');
  if (view === 'book' && pics.length) showBook();
  else { $('viewPics').hidden = false; showPics(); }
}

function empty(head, text, btn, fn) {
  return el('div', { className: 'empty' }, el('h2', { textContent: head }), el('p', { textContent: text }), el('button', { className: 'primary', textContent: btn, onclick: fn }));
}
function showPics() {
  urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
  const out = [];
  if (!kid) out.push(empty('Für wen ist das Buch?', 'Lege ein Kind an. Danach landet jedes abfotografierte Bild mit Datum in seinem Buch.', 'Kind anlegen', () => editKid()), el('p', { className: 'center' }, el('button', { textContent: 'Geteiltes Buch öffnen', onclick: pickFile })));
  else if (!pics.length) out.push(empty(`Noch keine Bilder von ${kid.name}`, 'Fotografiere das erste Bild ab. Das Datum kommt automatisch dazu.', 'Bild abfotografieren', openCamera));
  let month, grid;
  for (const p of [...pics].reverse()) {
    if (p.date.slice(0, 7) !== month) {
      month = p.date.slice(0, 7); grid = el('div', { className: 'grid' });
      out.push(el('h2', { className: 'month', textContent: new Date(p.date + 'T12:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }), grid);
    }
    const url = URL.createObjectURL(p.thumb); urls.push(url);
    const txt = el('span', {}, ...(p.text ? [el('b', { textContent: p.text })] : []), el('small', { textContent: longDate(p.date) }));
    grid.append(el('button', { className: 'pic', onclick: run(() => editPic(p)) }, el('img', { src: url, alt: '', loading: 'lazy' }), txt));
  }
  $('viewPics').replaceChildren(...out);
}

// ---------- Buch ----------
let watcher, bookPages = [];
function showBook() {
  $('bookTitle').value = kid.title || ''; $('bookTitle').placeholder = `Erinnerungen von ${kid.name}`;
  const years = [...new Set(pics.map((p) => p.date.slice(0, 4)))], old = $('bookYear').value;
  $('bookYear').replaceChildren(el('option', { value: '', textContent: 'Alle Jahre' }), ...years.map((y) => el('option', { value: y, textContent: y })));
  $('bookYear').value = years.includes(old) ? old : '';
  showPages();
}
function showPages() {
  const y = $('bookYear').value;
  bookPages = buildPages(kid, pics.filter((p) => p.date.startsWith(y)));
  watcher?.disconnect();
  // Nur Seiten in der Nähe zeichnen, damit große Bücher den Handyspeicher nicht füllen
  watcher = new IntersectionObserver((es) => es.forEach(run(async ({ target: t, isIntersecting }) => {
    t.near = isIntersecting;
    if (!isIntersecting) return t.replaceChildren();
    const c = await drawPage(t.page, 800);
    if (t.near) t.replaceChildren(c);
  })), { root: $('pages'), rootMargin: '0px 120%' });
  $('pages').replaceChildren(...bookPages.map((p) => { const d = el('div', { className: 'page', page: p }); d.setAttribute('role', 'img'); d.setAttribute('aria-label', p.cover ? `Titelseite: ${p.title}` : `Seite ${p.no}: ${p.pic.text || 'Bild'}, ${longDate(p.pic.date)}`); return d; }));
  [...$('pages').children].forEach((d) => watcher.observe(d));
  $('pages').scrollLeft = 0; pageNo();
}
function pageNo() {
  const box = $('pages'), mid = box.scrollLeft + box.clientWidth / 2, list = [...box.children];
  let best = 0, dist = Infinity;
  list.forEach((d, i) => { const x = Math.abs(d.offsetLeft - box.offsetLeft + d.offsetWidth / 2 - mid); if (x < dist) { dist = x; best = i; } });
  $('pageNo').textContent = best ? `Seite ${best} von ${list.length - 1}` : 'Titelseite';
}
$('pages').onscroll = pageNo;
$('bookYear').onchange = showPages;
$('bookTitle').onchange = run(async () => { kid.title = $('bookTitle').value.trim(); kid.changed = Date.now(); await store.saveKid(kid); showPages(); });
$('pdfBtn').onclick = run(async () => {
  const b = $('pdfBtn'), name = kid.name; b.disabled = true;
  try {
    const blob = await makePdf(bookPages, (i, n) => { b.textContent = `Seite ${i} von ${n} …`; });
    offerFile(blob, `Erinnerungsbuch ${name}.pdf`, 'Dein Buch ist fertig');
  } finally { b.disabled = false; b.textContent = 'Als PDF speichern'; }
});

// Codes je Buch, neuester zuerst. Nur auf diesem Gerät, nie in Sicherungen oder geteilten Dateien.
const codes = () => JSON.parse(localStorage.getItem('erinnerungen.codes') || '{}');
function rememberCode(id, code) {
  const all = codes(); all[id] = [code, ...(all[id] || []).filter((c) => c !== code)];
  localStorage.setItem('erinnerungen.codes', JSON.stringify(all));
}

// Zum Weiterarbeiten: das ganze Buch verschlüsselt in einem PDF, das nur die Anleitung zeigt.
// PDF, weil Android andere Dateitypen im Browser nicht teilen lässt.
$('shareBtn').onclick = run(async () => {
  const b = $('shareBtn'), url = location.host + location.pathname.replace(/index\.html$/, ''), id = kid.id, code = codes()[id]?.[0] || newCode(); b.disabled = true; b.textContent = 'Wird verschlüsselt …';
  try {
    const blob = await makePdf([{ help: true, url }], () => {}, await encrypt(await backup.create(id), code));
    rememberCode(id, code);
    offerFile(blob, 'Erinnerungsbuch zum Weiterarbeiten.pdf', 'Buch teilen', code);
  } finally { b.disabled = false; b.textContent = 'Zum Weiterarbeiten teilen'; }
});

// Teilen braucht einen frischen Fingertipp, daher erst Datei bauen, dann anbieten
let fileUrl;
function offerFile(blob, name, head, code = '') {
  name = name.replace(/[\\/:*?"<>|]/g, '_');
  const file = new File([blob], name, { type: blob.type });
  URL.revokeObjectURL(fileUrl); fileUrl = URL.createObjectURL(file);
  $('fileHead').textContent = head; $('fileInfo').textContent = `${name} (${(blob.size / 1048576).toFixed(1).replace('.', ',')} MB)`; $('fileLock').hidden = !code; $('fileCode').textContent = code;
  $('fileSave').href = fileUrl; $('fileSave').download = name;
  $('fileShare').hidden = !navigator.canShare?.({ files: [file] });
  $('fileShare').onclick = () => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') fail(e); });
  $('fileDlg').showModal();
}

// ---------- Kamera ----------
let stream = null, camOpen = false, saved = 0;
async function openCamera() {
  camOpen = true; saved = 0;
  $('camera').hidden = false; $('camError').hidden = true; $('video').hidden = false; $('shutter').disabled = true;
  $('camKid').textContent = `Für ${kid.name}, ${longDate(today())}`;
  $('camClose').focus();
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (!camOpen) return s.getTracks().forEach((t) => t.stop());
    stopStream(); stream = s; $('video').srcObject = s; await $('video').play(); $('shutter').disabled = false;
  } catch (e) {
    if (!camOpen) return;
    console.warn(e); $('video').hidden = true; $('camError').hidden = false;
  }
}
function stopStream() { stream?.getTracks().forEach((t) => t.stop()); stream = null; $('video').srcObject = null; }
function closeCamera() { camOpen = false; stopStream(); $('camera').hidden = true; $('shootBtn').focus(); }
async function addPic(src, date) {
  const { blob, thumb } = await prepare(src);
  await store.savePic({ id: store.newId(), kid: kid.id, date, text: '', created: Date.now(), changed: Date.now(), thumb }, blob);
  navigator.storage?.persist?.().catch(() => {});
}
$('shootBtn').onclick = openCamera;
$('camClose').onclick = closeCamera;
$('shutter').onclick = run(async () => {
  $('shutter').disabled = true; $('camera').classList.add('flash');
  setTimeout(() => $('camera').classList.remove('flash'), 120);
  try {
    await addPic($('video'), today()); saved++;
    toast(saved === 1 ? `Gespeichert für ${kid.name}` : `${saved} Bilder gespeichert für ${kid.name}`);
    await refresh();
  } finally { $('shutter').disabled = false; }
});
$('camGallery').onclick = () => $('inGallery').click();
$('camNative').onclick = () => $('inCam').click();
document.addEventListener('visibilitychange', () => { if (camOpen) document.hidden ? stopStream() : openCamera(); });

const addFiles = (input, dateOf) => run(async () => {
  const files = [...input.files]; input.value = '';
  if (!files.length) return;
  closeCamera();
  let ok = 0;
  for (const f of files) {
    toast(`Bild ${ok + 1} von ${files.length} …`);
    try { await addPic(await load(f), await dateOf(f)); ok++; } catch (e) { if (e?.name === 'QuotaExceededError') { fail(e); await refresh(); return; } console.warn(e); }
  }
  await refresh();
  toast(ok === files.length ? `${ok === 1 ? 'Bild' : ok + ' Bilder'} gespeichert für ${kid.name}` : `${ok} von ${files.length} gespeichert, der Rest war nicht lesbar.`);
});
$('inGallery').onchange = addFiles($('inGallery'), photoDate);
$('inCam').onchange = addFiles($('inCam'), async () => today());

// ---------- Kind bearbeiten ----------
let editedKid;
function editKid(k) {
  editedKid = k;
  $('kidHead').textContent = k ? 'Kind bearbeiten' : 'Kind anlegen';
  $('kidName').value = k?.name || ''; $('kidDelete').hidden = !k;
  const cur = k?.color || COLORS[kids.length % COLORS.length];
  $('kidColors').replaceChildren(...COLORS.map((c, i) => { const r = el('input', { type: 'radio', name: 'color', value: c, checked: c === cur }); r.style.background = c; r.setAttribute('aria-label', `Farbe ${i + 1}`); return el('label', {}, r); }));
  $('kidDlg').showModal();
}
$('kidDlg').querySelector('form').onsubmit = run(async () => {
  const name = $('kidName').value.trim(); if (!name) throw new Error('Bitte einen Namen eingeben.');
  const k = { id: store.newId(), created: Date.now(), title: '', ...editedKid, changed: Date.now(), name, color: $('kidColors').querySelector(':checked').value };
  await store.saveKid(k);
  if (!editedKid) localStorage.setItem('erinnerungen.kind', k.id);
  await refresh(); if ($('setDlg').open) listKids();
});
$('kidDelete').onclick = run(async () => {
  const n = (await store.pics(editedKid.id)).length;
  if (!confirm(`${editedKid.name} und ${n === 1 ? '1 Bild' : n + ' Bilder'} endgültig löschen?`)) return;
  await store.deleteKid(editedKid.id); $('kidDlg').close(); await refresh(); listKids();
});

// ---------- Bild bearbeiten ----------
let editedPic, rotated, picUrl;
const showPic = (blob) => { URL.revokeObjectURL(picUrl); $('picImg').src = picUrl = URL.createObjectURL(blob); };
async function editPic(p) {
  editedPic = p; rotated = null; showPic(await store.full(p.id));
  $('picText').value = p.text; $('picDate').value = p.date;
  $('picKid').replaceChildren(...kids.map((k) => el('option', { value: k.id, textContent: k.name }))); $('picKid').value = p.kid;
  $('picDlg').showModal();
}
$('picRotate').onclick = run(async () => {
  $('picRotate').disabled = true;
  try { rotated = await prepare(await load(rotated?.blob || await store.full(editedPic.id)), true); showPic(rotated.blob); } finally { $('picRotate').disabled = false; }
});
$('picDlg').querySelector('form').onsubmit = run(async () => {
  await store.savePic({ ...editedPic, changed: Date.now(), text: $('picText').value.trim(), date: $('picDate').value, kid: $('picKid').value, thumb: rotated?.thumb || editedPic.thumb }, rotated?.blob);
  await refresh();
});
$('picDelete').onclick = run(async () => { if (!confirm('Dieses Bild endgültig löschen?')) return; await store.deletePic(editedPic.id); $('picDlg').close(); await refresh(); });

// ---------- Einstellungen ----------
function listKids() {
  $('kidList').replaceChildren(...kids.map((k) => { const d = el('span', { className: 'dot' }); d.style.background = k.color; return el('button', { onclick: () => editKid(k) }, d, k.name); }), el('button', { textContent: '+ Kind anlegen', onclick: () => editKid() }));
  const b = localStorage.getItem('erinnerungen.sicherung');
  $('lastBackup').textContent = b ? `Letzte Sicherung: ${longDate(b)}` : 'Noch keine Sicherung erstellt.';
}
$('settingsBtn').onclick = () => { listKids(); $('setDlg').showModal(); };
$('backupBtn').onclick = run(async () => {
  const blob = await backup.create(); localStorage.setItem('erinnerungen.sicherung', today()); listKids();
  offerFile(blob, `Erinnerungen ${today()}.erinnerungen`, 'Sicherung ist fertig');
});
function pickFile() { $('inBackup').click(); }
$('restoreBtn').onclick = $('openBtn').onclick = pickFile;
$('inBackup').onchange = run(async () => {
  const f = $('inBackup').files[0]; $('inBackup').value = ''; if (!f) return;
  const { data, locked } = await backup.find(f);
  if (!locked) return readBook(data);
  toast('Datei wird geöffnet …');
  for (const code of new Set(Object.values(codes()).flat())) {
    let open; try { open = await decrypt(data, code); } catch { continue; }
    return readBook(open, code);
  }
  lockedFile = data; $('codeInput').value = ''; $('codeDlg').showModal();
});
let lockedFile;
$('codeDlg').querySelector('form').onsubmit = run(async (e) => {
  e.preventDefault(); $('codeOk').disabled = true;
  const code = $('codeInput').value.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-');
  try { const data = await decrypt(lockedFile, code); $('codeDlg').close(); await readBook(data, code); } finally { $('codeOk').disabled = false; }
});
async function readBook(data, code) {
  toast('Datei wird eingelesen …');
  const r = await backup.restore(data);
  if (code) r.kids.forEach((k) => rememberCode(k.id, code));
  if (r.kids.length === 1) localStorage.setItem('erinnerungen.kind', r.kids[0].id);
  await refresh(); listKids();
  toast(`${r.added === 1 ? '1 Bild' : r.added + ' Bilder'} hinzugefügt${r.updated ? `, ${r.updated} aktualisiert` : ''}`);
}

document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('tabPics').onclick = run(() => { view = 'pics'; return refresh(); });
$('tabBook').onclick = run(() => { view = 'book'; return refresh(); });

run(async () => { await store.open(); await refresh(); })();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
