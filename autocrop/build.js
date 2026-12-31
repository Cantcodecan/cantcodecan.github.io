// Baut alles in eine einzige HTML-Datei: node build.js <ziel.html>
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = read('index.html').replace(/<script src="([^"]+)"><\/script>/g, (_, f) => '<script>\n' + read(f).replace(/<\/script/gi, '<\\/script') + '\n</script>');
fs.writeFileSync(process.argv[2], html);
