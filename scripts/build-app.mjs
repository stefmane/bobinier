// Construit la version téléphone dans www/ (lue par Capacitor pour fabriquer l'appli Android).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const www = join(racine, 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

await build({ entryPoints: [join(racine, 'app/main.js')], bundle: true, format: 'iife', platform: 'browser',
  target: ['chrome100'], minify: true, outfile: join(www, 'app.js'), logLevel: 'warning' });
copyFileSync(join(racine, 'node_modules/sql.js/dist/sql-wasm-browser.wasm'), join(www, 'sql-wasm-browser.wasm'));
copyFileSync(join(racine, 'public/logo.svg'), join(www, 'logo.svg'));

let html = readFileSync(join(racine, 'public/index.html'), 'utf8');
html = html.replace(/<link rel="preconnect"[^>]*>\s*/, '').replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>\s*/, '')   // hors ligne : police du système
  .replace(/<link rel="manifest"[^>]*>\s*/, '')
  .replace('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">')
  .replace('html,body{margin:0}', 'html,body{margin:0}body{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}');
const i = html.lastIndexOf('<script>\n{');
if (i < 0) throw new Error("Script principal introuvable dans public/index.html");
html = html.slice(0, i) + '<script src="app.js"></script>\n' + html.slice(i);
writeFileSync(join(www, 'index.html'), html);
console.log('Version téléphone prête dans www/');
