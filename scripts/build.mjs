// Reproduzierbarer Build: erzeugt aus src/ eine einzige, vollständig eigenständige HTML-Datei.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { embedJson, PLACEHOLDER } from '../src/participant/template.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

async function bundle(entry) {
  const r = await build({ entryPoints: [join(root, entry)], bundle: true, format: 'iife', minify: true, write: false, target: ['es2021', 'safari15.4', 'chrome100', 'firefox100'], charset: 'utf8', legalComments: 'none' });
  const code = r.outputFiles[0].text;
  // Im Skript darf keine schließende oder öffnende Skriptmarke stehen
  return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}
async function css(files) {
  const font = readFileSync(join(root, 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2')).toString('base64');
  const source = files.map((f) => read(`src/design/${f}`)).join('\n').replace('__FONT__', `data:font/woff2;base64,${font}`);
  const r = await build({ stdin: { contents: source, loader: 'css' }, minify: true, write: false, target: ['safari15.4', 'chrome100', 'firefox100'] });
  return r.outputFiles[0].text;
}
// Die Richtlinie verbietet dem Dokument technisch jede Netzwerkverbindung.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const page = ({ title, style, body, script }) => `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no">
<meta name="theme-color" content="#20172F">
<title>${title}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='8' y='6' width='34' height='50' rx='7' fill='%238062D4'/%3E%3Crect x='28' y='10' width='30' height='46' rx='7' fill='%23FFC857'/%3E%3C/svg%3E">
<style>${style}</style>
</head>
<body>
<noscript><p style="padding:2rem;font:1.1rem/1.5 sans-serif">Diese Datei braucht JavaScript. Wahrscheinlich siehst du nur eine Vorschau: Speichere die Datei auf deinem Gerät und öffne sie in einem Browser.</p></noscript>
<div id="app"></div>
${body}
<script>${script}</script>
</body>
</html>
`;

const participant = page({
  title: 'ANDERS ALS GEDACHT · Fragebogen', style: await css(['base.css', 'participant.css']),
  body: `<script type="application/json" id="aag-package">${PLACEHOLDER}</script>`, script: await bundle('src/participant/main.js'),
});
const main = page({
  title: 'ANDERS ALS GEDACHT', style: await css(['base.css', 'participant.css', 'host.css', 'game.css']),
  body: `<script type="application/json" id="aag-participant-template">${embedJson(participant)}</script>`, script: await bundle('src/host/main.js'),
});
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/ANDERS_ALS_GEDACHT.html'), main);
copyFileSync(join(root, 'docs/manual.md'), join(root, 'dist/BENUTZERANLEITUNG.md'));
mkdirSync(join(root, 'tests/output'), { recursive: true });
writeFileSync(join(root, 'tests/output/participant-template.html'), participant);
console.log(`Hauptdatei ${(main.length / 1024).toFixed(0)} KB, Teilnehmervorlage ${(participant.length / 1024).toFixed(0)} KB`);
