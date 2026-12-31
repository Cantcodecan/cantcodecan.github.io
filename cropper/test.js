// Prüft die gebaute Datei im echten Browser: node test.js <Zuschneiden.html> <Ordner mit Testdateien> <Ausgabe> [chrome]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
(async () => {
  const [, , page0, src, out, exe] = process.argv;
  const b = await chromium.launch(exe ? { executablePath: exe } : {});
  const p = await b.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
  const net = []; p.on('request', r => { if (!/^(file|blob|data):/.test(r.url())) net.push(r.url()); });
  p.on('console', m => ['error', 'warning'].includes(m.type()) && console.log('KONSOLE', m.text())); p.on('pageerror', e => console.log('FEHLER', e.message));
  const saves = []; p.on('download', d => saves.push(d.saveAs(path.join(out, d.suggestedFilename()))));
  await p.goto('file://' + path.resolve(page0));
  await p.setInputFiles('#pick', fs.readdirSync(src).map(f => path.join(src, f)));
  await p.waitForFunction(() => files.every(f => f.state !== 'probe'));
  await p.fill('input[data-k=l]', '20'); await p.fill('input[data-k=r]', '20'); await p.fill('#speed', '0.5');
  await p.check('#fx');
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(out, 'ansicht.png') });
  await p.click('#go');
  await p.waitForFunction(() => !running && files.some(f => f.state === 'done'), null, { timeout: 280000 });
  await p.waitForTimeout(500); await Promise.all(saves);
  console.log(await p.evaluate(() => files.map(f => `${f.file.name}: ${f.state}, ${f.text}${held(f) ? ' [zurückgehalten]' : ''}`).join('\n') + '\n' + $('msg').textContent));
  console.log('Netzwerkzugriffe:', net.length);
  await b.close();
})();
