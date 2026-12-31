'use strict';
const $ = id => document.getElementById(id);
const M = Mediabunny;
const MIN = 0.02;                  // kleinster sichtbarer Anteil je Achse
const files = [];                  // {file,kind,w,h,state,text,progress,ok}
let current = null, url = null, dir = null, running = false, cancel = false;
let probing = Promise.resolve();

/* ---------- Einstellungen ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('zuschneiden.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('zuschneiden.' + k, JSON.stringify(v)); } catch {} },
};
// Zuschnitt als Anteil, der je Seite wegfällt; aspect = Seitenverhältnis, an dem er eingestellt wurde.
const DEFAULTS = { l: 0, t: 0, r: 0, b: 0, speed: 0.5, mute: false, fx: false, den: 0.4, sharp: 0.3, con: 0.25, bright: 0, aspect: null };
let S = { ...DEFAULTS, ...store.get('current', {}) };
let profiles = store.get('profiles', {});
const hasCrop = s => s.l + s.t + s.r + s.b > 0;
const num = (n, d = 2) => n.toLocaleString('de-DE', { maximumFractionDigits: d });

function changed(cropTouched) {
  if (cropTouched) S.aspect = current && current.w ? current.w / current.h : null;
  $('profiles').value = '';
  store.set('current', S);
  draw();
}

/* ---------- Pixel ---------- */
// Rundet immer nach innen, damit vom Weggeschnittenen kein Pixel stehen bleibt.
function rect(s, W, H, even) {
  const x = Math.ceil(s.l * W - 1e-6), y = Math.ceil(s.t * H - 1e-6);
  let w = Math.floor((1 - s.r) * W + 1e-6) - x, h = Math.floor((1 - s.b) * H + 1e-6) - y;
  if (even) { w -= w % 2; h -= h % 2; }
  return { x, y, w, h };
}

/* ---------- Anzeige ---------- */
function draw() {
  const st = $('box').style, sh = $('shade').firstElementChild.style;
  for (const s of [st, sh]) { s.left = S.l * 100 + '%'; s.top = S.t * 100 + '%'; s.right = S.r * 100 + '%'; s.bottom = S.b * 100 + '%'; }
  for (const i of $('nums').querySelectorAll('input')) if (i !== document.activeElement) i.value = +(S[i.dataset.k] * 100).toFixed(1);
  for (const b of $('speeds').children) b.setAttribute('aria-pressed', +b.dataset.v === S.speed);
  if ($('speed') !== document.activeElement) $('speed').value = S.speed;
  $('speedtxt').textContent = S.speed === 1 ? 'unverändert' : S.speed < 1 ? `${num(1 / S.speed)}× so lang` : `${num(S.speed)}× so schnell`;
  $('mute').checked = S.mute;
  $('fx').checked = S.fx;
  for (const i of $('fxs').querySelectorAll('input')) { i.value = S[i.dataset.f]; i.disabled = !S.fx; }
  after();
  $('vid').playbackRate = Math.min(8, Math.max(0.1, S.speed));
  $('vid').muted = S.mute;
  if (current && current.w) {
    const r = rect(S, current.w, current.h, current.kind === 'video');
    $('dims').textContent = `${current.w} × ${current.h} wird ${r.w} × ${r.h} Pixel`;
  } else $('dims').textContent = '';
  drawList();
}

const deviates = f => hasCrop(S) && S.aspect && f.w && Math.abs(f.w / f.h / S.aspect - 1) > 0.01;
const held = f => f.state === 'wait' && !f.ok && deviates(f);

function drawList() {
  $('count').textContent = files.length ? `Dateien (${files.length})` : 'Dateien';
  $('listhint').hidden = !files.length;
  $('list').replaceChildren(...files.map(f => {
    const li = document.createElement('li');
    li.setAttribute('aria-current', f === current);
    const name = Object.assign(document.createElement('button'), { className: 'name', textContent: f.file.name });
    name.onclick = () => show(f);
    const acts = Object.assign(document.createElement('div'), { className: 'row' });
    const btn = (t, fn) => acts.append(Object.assign(document.createElement('button'), { className: 's', textContent: t, onclick: fn }));
    const st = Object.assign(document.createElement('div'), { className: 'st', textContent: f.text });
    if (held(f)) {
      st.textContent = 'Anderes Seitenverhältnis als beim Einstellen. Der Zuschnitt könnte hier falsch sitzen: bitte ansehen.';
      st.classList.add('warn');
      btn('Passt so', () => { f.ok = true; drawList(); if ($('auto').checked) run(); });
    }
    if (f.state === 'error') st.classList.add('bad');
    if (f.state === 'done') st.classList.add('good');
    if (f.state !== 'work') btn('Entfernen', () => { files.splice(files.indexOf(f), 1); if (f === current) show(files[0] || null); drawList(); });
    li.append(name, acts, st);
    if (f.state === 'work') { f.bar = Object.assign(document.createElement('progress'), { max: 1, value: f.progress || 0 }); li.append(f.bar); }
    return li;
  }));
  const open = files.some(f => f.state === 'wait');
  $('go').disabled = running || !files.length;
  $('go').textContent = files.length && !open && !running ? 'Alle erneut verarbeiten' : 'Alle verarbeiten';
  $('stop').hidden = !running;
}

function show(f) {
  current = f;
  if (url) URL.revokeObjectURL(url);
  const v = $('vid'), i = $('img');
  v.pause(); v.removeAttribute('src'); v.load(); i.removeAttribute('src'); url = null;
  $('empty').hidden = !!f; $('wrap').hidden = !f;
  v.hidden = !f || f.kind !== 'video'; i.hidden = !f || f.kind !== 'image';
  $('player').hidden = v.hidden;
  if (f) { url = URL.createObjectURL(f.file); (f.kind === 'video' ? v : i).src = url; }
  draw();
}

// Vorschau der Bildverbesserung über Bild oder Video.
let fx = null;
function after() {
  const c = $('after'), src = current && (current.kind === 'video' ? $('vid') : $('img'));
  const w = src && (src.videoWidth || src.naturalWidth), h = src && (src.videoHeight || src.naturalHeight);
  c.hidden = true;
  if (!S.fx || !w || (current.kind === 'video' && src.readyState < 2)) return;
  try {
    fx ??= new Fx();
    fx.render(src, w, h, S);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(fx.canvas, 0, 0);
    c.hidden = false;
  } catch (e) { fx = null; msg(e.message, 'warn'); }
}
$('img').onload = after;
(function frame() { $('vid').requestVideoFrameCallback?.(() => { after(); frame(); }); })();
$('fx').onchange = e => { S.fx = e.target.checked; changed(); };
$('fxs').oninput = e => { S[e.target.dataset.f] = +e.target.value; changed(); };

/* ---------- Zuschnitt mit Maus/Finger ---------- */
for (const [k, x, y] of [['lt', 0, 0], ['t', 50, 0], ['rt', 100, 0], ['r', 100, 50], ['rb', 100, 100], ['b', 50, 100], ['lb', 0, 100], ['l', 0, 50]]) {
  const h = document.createElement('b');
  h.dataset.k = k; h.style.left = x + '%'; h.style.top = y + '%';
  h.style.cursor = { lt: 'nwse', rb: 'nwse', rt: 'nesw', lb: 'nesw', t: 'ns', b: 'ns', l: 'ew', r: 'ew' }[k] + '-resize';
  $('box').append(h);
}
$('box').onpointerdown = e => {
  e.preventDefault();
  const k = e.target.dataset.k || 'move', o = { ...S }, a = $('wrap').getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
  const lim = (v, hi) => Math.min(Math.max(v, 0), hi);
  $('box').setPointerCapture(e.pointerId);
  $('box').onpointermove = m => {
    const dx = (m.clientX - x0) / a.width, dy = (m.clientY - y0) / a.height;
    if (k === 'move') {
      const mx = Math.min(Math.max(dx, -o.l), o.r), my = Math.min(Math.max(dy, -o.t), o.b);
      S.l = o.l + mx; S.r = o.r - mx; S.t = o.t + my; S.b = o.b - my;
    } else {
      if (k.includes('l')) S.l = lim(o.l + dx, 1 - o.r - MIN);
      if (k.includes('r')) S.r = lim(o.r - dx, 1 - o.l - MIN);
      if (k.includes('t')) S.t = lim(o.t + dy, 1 - o.b - MIN);
      if (k.includes('b')) S.b = lim(o.b - dy, 1 - o.t - MIN);
    }
    changed(true);
  };
  $('box').onpointerup = $('box').onpointercancel = () => { $('box').onpointermove = null; };
};
$('nums').oninput = e => {
  const k = e.target.dataset.k, other = { l: 'r', r: 'l', t: 'b', b: 't' }[k];
  S[k] = Math.min(Math.max((parseFloat(e.target.value) || 0) / 100, 0), 1 - S[other] - MIN);
  changed(true);
};
$('nums').addEventListener('focusout', () => setTimeout(draw));
$('reset').onclick = () => { S.l = S.t = S.r = S.b = 0; changed(true); };

/* ---------- Tempo, Vorschau ---------- */
for (const v of [0.25, 0.5, 0.75, 1, 1.5, 2]) {
  const b = Object.assign(document.createElement('button'), { textContent: num(v) + '×', onclick: () => { S.speed = v; changed(); } });
  b.dataset.v = v; $('speeds').append(b);
}
$('speed').oninput = e => { const v = parseFloat(e.target.value); if (v >= 0.1 && v <= 8) { S.speed = v; changed(); } };
$('speed').onblur = () => setTimeout(draw);
$('mute').onchange = e => { S.mute = e.target.checked; changed(); };
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const vid = $('vid');
vid.onloadedmetadata = () => { vid.playbackRate = Math.min(8, Math.max(0.1, S.speed)); $('seek').max = vid.duration || 1; vid.ontimeupdate(); };
vid.ontimeupdate = () => { $('seek').value = vid.currentTime; $('time').textContent = `${clock(vid.currentTime)} / ${clock(vid.duration || 0)}`; };
vid.onplay = vid.onpause = () => { $('play').textContent = vid.paused ? 'Abspielen' : 'Anhalten'; };
$('play').onclick = () => vid.paused ? vid.play().catch(() => {}) : vid.pause();
$('seek').oninput = e => { vid.currentTime = +e.target.value; };

/* ---------- Vorlagen ---------- */
function drawProfiles(sel = '') {
  $('profiles').replaceChildren(new Option('Vorlage wählen', ''), ...Object.keys(profiles).sort().map(n => new Option(n, n)));
  $('profiles').value = sel;
}
$('profiles').onchange = e => { const n = e.target.value; if (!n) return; S = { ...DEFAULTS, ...profiles[n] }; store.set('current', S); $('pname').value = n; draw(); };
$('savep').onclick = () => {
  const n = $('pname').value.trim();
  if (!n) { msg('Bitte einen Namen für die Vorlage eingeben.', 'warn'); $('pname').focus(); return; }
  profiles = { ...profiles, [n]: { ...S } }; store.set('profiles', profiles); drawProfiles(n); msg(`Vorlage „${n}“ gespeichert.`);
};
$('delp').onclick = () => { const n = $('profiles').value; if (!n) return; delete profiles[n]; store.set('profiles', profiles); drawProfiles(); msg(`Vorlage „${n}“ gelöscht.`); };

/* ---------- Dateien annehmen ---------- */
function msg(t, c = '') { $('msg').textContent = t; $('msg').className = c; }
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ts|avi|wmv|mpe?g|3gp)$/i, IMAGE = /\.(jpe?g|png|webp|avif|bmp|gif|heic|heif)$/i;

function add(listed) {
  const fresh = [];
  for (const file of listed) {
    const kind = file.type.startsWith('video/') || VIDEO.test(file.name) ? 'video' : file.type.startsWith('image/') || IMAGE.test(file.name) ? 'image' : null;
    if (!kind) { msg(`„${file.name}“ ist weder Video noch Bild.`, 'warn'); continue; }
    fresh.push({ file, kind, state: 'probe', text: 'Wird gelesen …' });
  }
  if (!fresh.length) return;
  files.push(...fresh);
  if (!current) show(fresh[0]); else drawList();
  probing = probing.then(async () => {
    for (const f of fresh) {
      try { await probe(f); f.state = 'wait'; f.text = `${f.w} × ${f.h}, wartet`; }
      catch (e) { f.state = 'error'; f.text = e.message; }
      draw();
    }
    if ($('auto').checked) run();
  });
}

const openInput = file => new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
async function probe(f) {
  if (f.kind === 'image') {
    const b = await createImageBitmap(f.file).catch(() => { throw new Error('Dieses Bildformat kann der Browser nicht lesen.'); });
    f.w = b.width; f.h = b.height; b.close(); return;
  }
  if (!('VideoEncoder' in window)) throw new Error('Dieser Browser kann keine Videos umwandeln. Bitte aktuelles Chrome oder Edge benutzen.');
  const input = openInput(f.file);
  try {
    const t = await input.getPrimaryVideoTrack().catch(() => { throw new Error('Dieses Videoformat wird nicht unterstützt (möglich sind MP4, MOV, WebM, MKV, TS).'); });
    if (!t) throw new Error('Die Datei enthält kein Video.');
    if (!await t.canDecode()) throw new Error(`Der Browser kann den Videotyp „${t.codec || 'unbekannt'}“ hier nicht lesen.` + (t.codec === 'hevc' ? ' Unter Windows hilft die App „HEVC-Videoerweiterungen“ aus dem Microsoft Store.' : ''));
    f.w = await t.getDisplayWidth(); f.h = await t.getDisplayHeight();
  } finally { input.dispose(); }
}

/* ---------- Ausgabe ---------- */
const used = new Set();
async function outName(file, ext) {
  const base = file.name.replace(/\.[^.]*$/, '') + '_cropped';
  for (let n = 1; ; n++) {
    const name = `${base}${n > 1 ? ` (${n})` : ''}.${ext}`;
    if (used.has(name.toLowerCase())) continue;
    if (dir && await dir.getFileHandle(name).then(() => true, e => { if (e.name === 'NotFoundError') return false; if (e.name === 'TypeMismatchError') return true; throw e; })) continue;
    used.add(name.toLowerCase());
    return name;
  }
}
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function doImage(f, s) {
  if (!hasCrop(s) && !s.fx) throw new Error('Kein Zuschnitt eingestellt, Bild übersprungen.');
  const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/png', bmp: 'image/png' }[f.file.name.split('.').pop().toLowerCase()] || 'image/jpeg';
  const bmp = await createImageBitmap(f.file), r = rect(s, bmp.width, bmp.height);
  if (r.w < 1 || r.h < 1) throw new Error('Der Ausschnitt ist zu klein.');
  const c = Object.assign(document.createElement('canvas'), { width: r.w, height: r.h }), g = c.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, r.w, r.h); }
  g.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); bmp.close();
  if (s.fx) { const x = new Fx(); try { x.render(c, r.w, r.h, s); g.clearRect(0, 0, r.w, r.h); g.drawImage(x.canvas, 0, 0); } finally { x.free(); } }
  const blob = await new Promise(ok => c.toBlob(ok, type, 0.95));
  if (!blob) throw new Error('Das Bild ist zu groß für den Browser.');
  // Browser ohne WebP-Ausgabe liefern PNG: Endung nach dem tatsächlichen Typ.
  const old = f.file.name.split('.').pop();
  const ext = blob.type === type && /^(jpe?g|png|webp)$/i.test(old) ? old : { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[blob.type];
  const name = await outName(f.file, ext);
  if (dir) {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close();
  } else download(blob, name);
  return name;
}

class Cancelled extends Error {}

async function doVideo(f, s, onProgress) {
  const input = openInput(f.file);
  let output, handle, name, writable, x = null;
  try {
    const vt = await input.getPrimaryVideoTrack();
    const W = await vt.getDisplayWidth(), H = await vt.getDisplayHeight(), r = rect(s, W, H, true);
    if (r.w < 16 || r.h < 16) throw new Error('Der Ausschnitt ist zu klein.');
    const t0 = Math.max(0, await vt.getFirstTimestamp()), end = await vt.computeDuration();
    const at = s.mute ? null : await input.getPrimaryAudioTrack();
    if (at && !await at.canDecode()) throw new Error('Der Ton lässt sich hier nicht lesen. Mit „Ton entfernen“ klappt es.');

    const codec = await M.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: r.w, height: r.h, quality: M.QUALITY_HIGH });
    if (!codec) throw new Error('Der Browser kann in dieser Größe kein Video schreiben.');
    const canvas = Object.assign(document.createElement('canvas'), { width: r.w, height: r.h });
    const g = canvas.getContext('2d', { alpha: false });
    if (s.fx) x = new Fx();
    const vs = new M.CanvasSource(canvas, { codec, quality: M.QUALITY_HIGH });

    let as = null;
    if (at) {
      const o = { numberOfChannels: Math.min(2, at.numberOfChannels), sampleRate: at.sampleRate, quality: M.QUALITY_HIGH };
      const ac = await M.getFirstEncodableAudioCodec(['aac', 'opus'], o);
      if (!ac) throw new Error('Der Browser kann den Ton nicht schreiben. Mit „Ton entfernen“ klappt es.');
      as = new M.AudioSampleSource({ codec: ac, quality: M.QUALITY_HIGH });
    }

    name = await outName(f.file, 'mp4');
    let target;
    if (dir) {
      handle = await dir.getFileHandle(name, { create: true });
      writable = await handle.createWritable();
      target = new M.StreamTarget(writable, { chunked: true });
    } else target = new M.BufferTarget();
    // Es werden keine Metadaten (Ort, Gerät, Datum) aus dem Original übernommen.
    output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target });
    output.addVideoTrack(vs);
    if (as) output.addAudioTrack(as);
    await output.start();

    let failed = false;
    const guard = p => p.catch(e => { failed = true; throw e; });
    const check = () => { if (cancel) throw new Cancelled(); if (failed) throw new Error('Abgebrochen'); };

    const video = async () => {
      let last = -1;
      for await (const v of new M.VideoSampleSink(vt).samples()) {
        try {
          check();
          if (v.timestamp + v.duration <= t0) continue;
          const ts = Math.max(0, v.timestamp - t0) / s.speed;
          if (last >= 0 && ts - last < 1 / 61) continue;      // höchstens 60 Bilder/s beim Beschleunigen
          const q = rect(s, v.displayWidth, v.displayHeight, true);
          v.draw(g, q.x, q.y, q.w, q.h, 0, 0, r.w, r.h);
          if (x) g.drawImage(x.render(canvas, r.w, r.h, s), 0, 0);
          await vs.add(ts, v.duration / s.speed);
          last = ts;
          onProgress((v.timestamp - t0) / Math.max(0.001, end - t0));
        } finally { v.close(); }
      }
      vs.close();
    };
    const audio = async () => {
      const ch = Math.min(2, at.numberOfChannels), rate = at.sampleRate;
      const st = new Stretch(ch, rate, s.speed), limit = Math.round((end - t0) * rate);
      let inPos = 0, outPos = 0;
      const emit = async parts => {
        const n = parts[0].length; if (!n) return;
        const data = new Float32Array(n * ch); parts.forEach((p, i) => data.set(p, i * n));
        const a = new M.AudioSample({ data, format: 'f32-planar', numberOfChannels: ch, sampleRate: rate, timestamp: outPos / rate });
        outPos += n;
        try { await as.add(a); } finally { a.close(); }
      };
      for await (const a of new M.AudioSampleSink(at).samples()) {
        try {
          check();
          let pos = Math.round((a.timestamp - t0) * rate), from = 0;
          // Lücken mit Stille füllen, Überstand vor dem ersten Bild und nach dem letzten weglassen.
          while (pos > inPos + rate / 50 && inPos < limit) {
            const n = Math.min(pos - inPos, rate, limit - inPos);
            await emit(st.push(Array.from({ length: ch }, () => new Float32Array(n)))); inPos += n;
          }
          if (pos < inPos - rate / 50) from = inPos - pos;
          const to = Math.min(a.numberOfFrames, from + limit - inPos);
          if (to <= from) continue;
          await emit(st.push(planes(a, ch).map(p => p.subarray(from, to)))); inPos += to - from;
        } finally { a.close(); }
      }
      await emit(st.finish());
      as.close();
    };
    const res = await Promise.allSettled([guard(video()), ...(as ? [guard(audio())] : [])]);
    const errs = res.filter(x => x.status === 'rejected').map(x => x.reason);
    if (errs.length) throw errs.find(e => e instanceof Cancelled) || errs.find(e => e.message !== 'Abgebrochen') || errs[0];
    await output.finalize();
    if (!dir) download(new Blob([target.buffer], { type: 'video/mp4' }), name);
    return name;
  } catch (e) {
    try { if (output) await output.cancel(); } catch {}
    try { if (writable) await writable.abort(); } catch {}
    if (handle) await dir.removeEntry(name).catch(() => {});   // nur die selbst angelegte Datei
    if (name) used.delete(name.toLowerCase());
    throw e;
  } finally { input.dispose(); x?.free(); }
}

// Kanäle als Float32; Mehrkanalton wird auf Stereo gemischt (Mitte und Rest anteilig).
function planes(a, ch) {
  const all = Array.from({ length: a.numberOfChannels }, (_, i) => {
    const d = new Float32Array(a.numberOfFrames); a.copyTo(d, { planeIndex: i, format: 'f32-planar' }); return d;
  });
  if (all.length <= 2) return all;
  const out = all.slice(0, ch);
  for (let c = 2; c < all.length; c++) for (const o of out) for (let i = 0; i < o.length; i++) o[i] += all[c][i] * 0.5;
  for (const o of out) for (let i = 0; i < o.length; i++) o[i] = Math.max(-1, Math.min(1, o[i] * 0.6));
  return out;
}

// Ändert das Tempo ohne die Tonhöhe zu ändern (WSOLA).
class Stretch {
  constructor(ch, rate, speed) {
    this.ch = ch; this.speed = speed;
    this.H = Math.round(rate * 0.02); this.N = this.H * 2; this.tol = Math.round(rate * 0.01);
    this.win = Float32Array.from({ length: this.N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.N));
    this.buf = Array.from({ length: ch }, () => new Float32Array(0));
    this.tail = Array.from({ length: ch }, () => new Float32Array(this.H));
    this.base = 0; this.k = 0; this.prev = 0; this.total = 0; this.out = 0;
  }
  push(p) {
    if (this.speed === 1) return p;
    this.total += p[0].length;
    this.append(p);
    return this.work();
  }
  append(p) { this.buf = this.buf.map((b, c) => { const n = new Float32Array(b.length + p[c].length); n.set(b); n.set(p[c], b.length); return n; }); }
  finish() {
    if (this.speed === 1 || !this.total) return Array.from({ length: this.ch }, () => new Float32Array(0));
    const want = Math.round(this.total / this.speed) - this.out;
    this.append(Array.from({ length: this.ch }, () => new Float32Array(this.N * 4 + this.tol * 2 + Math.ceil(this.H * this.speed) * 3)));
    return this.work().map(p => p.slice(0, Math.max(0, want)));
  }
  work() {
    const { H, N, tol, ch, win } = this, frames = [];
    for (;;) {
      const goal = Math.round(this.k * H * this.speed), cont = this.prev + H;
      if (Math.max(goal + tol, cont) + N > this.base + this.buf[0].length) break;
      const pos = this.k ? this.best(goal, cont) : 0;
      frames.push(this.buf.map((b, c) => {
        const o = new Float32Array(H), t = this.tail[c], p = pos - this.base;
        for (let i = 0; i < H; i++) { o[i] = this.k ? t[i] + b[p + i] * win[i] : b[p + i]; t[i] = b[p + H + i] * win[H + i]; }
        return o;
      }));
      this.prev = pos; this.k++;
    }
    // Verbrauchtes vorn abschneiden.
    const keep = Math.max(this.base, Math.min(this.prev + H, Math.round(this.k * H * this.speed) - tol));
    const cut = Math.min(keep - this.base, this.buf[0].length);
    if (cut > 0) { this.buf = this.buf.map(b => b.slice(cut)); this.base += cut; }
    this.out += frames.length * H;
    return Array.from({ length: ch }, (_, c) => { const o = new Float32Array(frames.length * H); frames.forEach((f, i) => o.set(f[c], i * H)); return o; });
  }
  best(goal, cont) {
    const { tol, H } = this, b = this.buf[0], q = cont - this.base;
    const score = p => { let x = 0, e = 1e-9; for (let i = 0; i < H; i += 3) { const v = b[p + i]; x += v * b[q + i]; e += v * v; } return x / Math.sqrt(e); };
    const lo = Math.max(0, goal - tol - this.base), hi = goal + tol - this.base;
    let at = Math.max(lo, goal - this.base), top = score(at);
    const scan = (a, z, step) => { for (let p = a; p <= z; p += step) { const v = score(p); if (v > top) { top = v; at = p; } } };
    scan(lo, hi, 4); scan(Math.max(lo, at - 3), Math.min(hi, at + 3), 1);
    return at + this.base;
  }
}

/* ---------- Stapel ---------- */
async function run() {
  if (running) return;
  if (!hasCrop(S) && S.speed === 1 && !S.mute && !S.fx) return msg('Stelle zuerst Zuschnitt, Tempo oder Bildverbesserung ein.', 'warn');
  running = true; cancel = false; msg('');
  let done = 0, bad = 0, f, lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  drawList();
  while (!cancel && (f = files.find(x => x.state === 'wait' && !held(x)))) {
    const s = { ...S };
    f.state = 'work'; f.progress = 0; f.text = 'Wird verarbeitet …'; drawList();
    try {
      const name = f.kind === 'image' ? await doImage(f, s) : await doVideo(f, s, p => { f.progress = p; if (f.bar) f.bar.value = p; });
      f.state = 'done'; f.text = `Fertig: ${name}`; done++;
    } catch (e) {
      if (e instanceof Cancelled) { f.state = 'wait'; f.text = 'Abgebrochen, wartet'; }
      else { console.error(e); f.state = 'error'; f.text = e.message || 'Unbekannter Fehler'; bad++; }
    }
    drawList();
  }
  running = false; lock?.release().catch(() => {});
  const rest = files.filter(held).length;
  msg([`${done} fertig`, bad && `${bad} fehlgeschlagen`, rest && `${rest} bitte prüfen`, cancel && 'abgebrochen'].filter(Boolean).join(', ') + '.', bad || rest || cancel ? 'warn' : 'good');
  drawList();
}
$('go').onclick = () => {
  if (!files.some(f => f.state === 'wait')) for (const f of files) if (f.w) { f.state = 'wait'; f.text = 'wartet'; }
  run();
};
$('stop').onclick = () => { cancel = true; };
$('clear').onclick = () => { for (let i = files.length; i--;) if (files[i].state !== 'work') files.splice(i, 1); if (!files.includes(current)) show(files[0] || null); drawList(); };
$('auto').checked = store.get('auto', false);
$('auto').onchange = e => { store.set('auto', e.target.checked); if (e.target.checked) msg('Neue Dateien werden ab jetzt sofort verarbeitet.'); };

if ('showDirectoryPicker' in window) $('folder').onclick = async () => {
  try { dir = await showDirectoryPicker({ id: 'zuschneiden', mode: 'readwrite' }); $('foldertxt').textContent = `Ziel: ${dir.name}`; }
  catch (e) { if (e.name !== 'AbortError') msg('Der Ordner ließ sich nicht öffnen.', 'bad'); }
}; else $('folder').hidden = true;

$('empty').onclick = $('add').onclick = () => $('pick').click();
$('pick').onchange = e => { add([...e.target.files]); e.target.value = ''; };
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('over'); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('over'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; document.body.classList.remove('over'); add([...e.dataTransfer.files]); });
addEventListener('beforeunload', e => { if (running) e.preventDefault(); });

drawProfiles(); draw();
