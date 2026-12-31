// Smoke-Test im Browser. Aufruf: node erinnerungen/test/smoke.js [Ordner für Screenshots]
const assert = require('assert'), fs = require('fs'), http = require('http'), path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../..'), shots = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(d); });
});
// JPEG mit EXIF-Aufnahmedatum
function withExif(jpg, date) {
  const t = Buffer.alloc(64); t.write('II'); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8); t.writeUInt16LE(0x8769, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(26, 18);
  t.writeUInt16LE(1, 26); t.writeUInt16LE(0x9003, 28); t.writeUInt16LE(2, 30); t.writeUInt32LE(20, 32); t.writeUInt32LE(44, 36); t.write(date, 44);
  const h = Buffer.from([0xff, 0xe1, 0, 0]); h.writeUInt16BE(2 + 6 + 64, 2);
  return Buffer.concat([jpg.subarray(0, 2), h, Buffer.from('Exif\0\0'), t, jpg.subarray(2)]);
}
(async () => {
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/erinnerungen/`;
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true };
  const errors = [];
  const fresh = async (opt) => {
    const ctx = await browser.newContext({ ...phone, ...opt }), p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(url); return p;
  };
  const shot = async (p, n) => shots && p.screenshot({ path: path.join(shots, n + '.png') });
  const page = await fresh({ permissions: ['camera'] });
  const addKid = async (n) => { await page.fill('#kidName', n); await page.click('#kidDlg .primary'); await page.waitForSelector(`#kids .on:text-is("${n}")`); };
  await page.click('text=Kind anlegen'); await addKid('Emma'); await shot(page, '1-leer');

  // Zwei Aufnahmen hintereinander, Datum heute
  await page.click('#shootBtn'); await page.waitForSelector('#shutter:enabled');
  await page.click('#shutter'); await page.waitForSelector('#shutter:enabled'); await page.click('#shutter');
  await page.waitForFunction(() => document.querySelectorAll('.pic').length === 2);
  await shot(page, '2-kamera'); await page.click('#camClose');
  const now = await page.evaluate(() => new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }));
  assert.strictEqual(await page.textContent('.pic small'), now);

  // Galerie: EXIF-Datum zählt
  const jpg = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#bfe3f5'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#e8b400'; x.beginPath(); x.arc(720, 130, 70, 0, 7); x.fill(); x.fillStyle = '#4b9b4b'; x.fillRect(0, 430, 900, 170); x.fillStyle = '#c0392b'; x.fillRect(250, 250, 260, 220); return c.toDataURL('image/jpeg'); })).split(',')[1], 'base64');
  await page.setInputFiles('#inGallery', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: withExif(jpg, '2025:06:03 10:00:00') });
  await page.waitForSelector('text=3. Juni 2025');

  // Bearbeiten: Text und Drehen
  await page.click('.pic >> nth=2'); await page.fill('#picText', 'Unser Haus im Sommer'); await shot(page, '3-bearbeiten');
  await page.click('#picRotate'); await page.waitForFunction(() => { const i = document.getElementById('picImg'); return i.naturalHeight > i.naturalWidth; });
  await page.click('#picDlg .primary'); await page.waitForSelector('.pic b'); await shot(page, '4-bilder');

  // Bilder bleiben beim eingestellten Kind
  await page.click('text=+ Kind'); await addKid('Lukas');
  assert.strictEqual(await page.locator('.pic').count(), 0);
  await page.click('#kids >> text=Emma'); await page.waitForSelector('.pic');

  // Buch und PDF
  await page.click('#tabBook'); await page.waitForSelector('.page canvas');
  assert.strictEqual(await page.locator('.page').count(), 4); await page.waitForTimeout(400); await shot(page, '5-buch');
  await page.locator('.page').nth(1).scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(page, '6-seite');
  await page.click('#pdfBtn'); await page.waitForSelector('#fileDlg[open]', { timeout: 60000 });
  const save = async (to) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click('#fileSave')]); await d.saveAs(to); await page.click('#fileDlg [data-close]'); return fs.readFileSync(to); };
  const tmp = shots || fs.mkdtempSync(path.join(require('os').tmpdir(), 'erinn-'));
  const pdf = await save(path.join(tmp, 'buch.pdf'));
  assert(pdf.toString('latin1').includes('/Count 4'));
  await page.selectOption('#bookYear', '2025'); assert.strictEqual(await page.locator('.page').count(), 2);

  // Sicherung auf "zweitem Handy" einlesen, doppelt einlesen ändert nichts
  await page.click('#settingsBtn'); await shot(page, '7-einstellungen'); await page.click('#backupBtn'); await page.waitForSelector('#fileDlg[open]');
  const file = path.join(tmp, 'x.erinnerungen'); await save(file);
  const p2 = await fresh();
  await p2.setInputFiles('#inBackup', file); await p2.waitForSelector('text=3 Bilder hinzugefügt');
  assert.strictEqual(await p2.locator('.pic').count(), 3);
  await p2.setInputFiles('#inBackup', file); await p2.waitForSelector('text=0 Bilder hinzugefügt');
  await p2.setInputFiles('#inBackup', { name: 'x', mimeType: '', buffer: Buffer.from('Quatsch') }); await p2.waitForSelector('text=enthält kein Buch');

  // Buch teilen: drittes Handy ergänzt und ändert, Rückweg führt ohne Dopplung zusammen
  const share = async (p, name) => {
    await p.click('#tabBook'); await p.click('#shareBtn'); await p.waitForSelector('#fileDlg[open]', { timeout: 60000 });
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#fileSave')]); const to = path.join(tmp, name); await d.saveAs(to);
    const code = await p.textContent('#fileCode'); assert(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(code));
    const raw = fs.readFileSync(to).toString('latin1'); assert(!raw.includes('Emma') && !raw.includes('ERINNER1') && raw.includes('/Count 1'), 'nichts im Klartext');
    await shot(p, '8-teilen'); await p.click('#fileDlg [data-close]'); await p.click('#tabPics'); return { to, code };
  };
  await page.click('#setDlg > .actions [data-close]');
  const sent = await share(page, 'geteilt.pdf');
  const p3 = await fresh(); await p3.waitForSelector('text=Geteiltes Buch öffnen'); await shot(p3, '9-empfaenger');
  await p3.setInputFiles('#inBackup', sent.to); await p3.fill('#codeInput', 'AAAA-AAAA-AAAA-AAAA'); await p3.click('#codeOk'); await p3.waitForSelector('text=Der Code passt nicht');
  await shot(p3, '9b-code'); await p3.fill('#codeInput', sent.code.toLowerCase().replace(/-/g, ' ')); await p3.click('#codeOk'); await p3.waitForSelector('text=3 Bilder hinzugefügt');
  assert.strictEqual(await p3.locator('#kids button').count(), 2, 'nur das geteilte Kind');
  await p3.setInputFiles('#inGallery', { name: 'b.jpg', mimeType: 'image/jpeg', buffer: withExif(jpg, '2024:02:01 10:00:00') }); await p3.waitForSelector('text=1. Februar 2024');
  await p3.click('.pic:has-text("Unser Haus")'); await p3.fill('#picText', 'Omas Haus'); await p3.click('#picDlg .primary'); await p3.waitForSelector('text=Omas Haus');
  // Währenddessen ändert auch der Absender ein anderes Bild
  await page.click('.pic >> nth=0'); await page.fill('#picText', 'Vom Absender'); await page.click('#picDlg .primary'); await page.waitForSelector('text=Vom Absender');
  const back = await share(p3, 'zurueck.pdf'); assert.strictEqual(back.code, sent.code, 'Code bleibt je Buch gleich');
  await page.setInputFiles('#inBackup', back.to); await page.waitForSelector('text=1 Bild hinzugefügt, 1 aktualisiert');
  assert.strictEqual(await page.locator('.pic').count(), 4);
  assert.deepStrictEqual((await page.locator('.pic b').allTextContents()).sort(), ['Omas Haus', 'Vom Absender']);

  // Auch nach Neustart ohne erneute Eingabe
  const again = await share(page, 'runde2.pdf'); await p3.reload(); await p3.waitForSelector('.pic');
  await p3.setInputFiles('#inBackup', again.to); await p3.waitForSelector('text=Vom Absender');
  assert.strictEqual(await p3.locator('#codeDlg[open]').count(), 0);

  // Offline und nach Neustart noch da
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
  await page.context().setOffline(true); server.close(); server.closeAllConnections();
  await page.reload(); await page.waitForSelector('.pic'); assert.strictEqual(await page.locator('.pic').count(), 4);

  // Ohne Kamera: Ausweichweg sichtbar
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('nein')); });
  await page.click('#shootBtn'); await page.waitForSelector('#camNative');
  assert.deepStrictEqual(errors, []);
  await browser.close(); console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
