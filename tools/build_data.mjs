// Génère data/commune.js à partir de data/commune.json.
// commune.js permet d'ouvrir index.html directement (file://), où fetch() est bloqué.
// Usage : node tools/build_data.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = JSON.parse(readFileSync(join(root, 'data/commune.json'), 'utf8'));
const out = '// Fichier généré par tools/build_data.mjs — ne pas modifier à la main.\n' +
  'window.COMMUNE_DATA = ' + JSON.stringify(json) + ';\n';
writeFileSync(join(root, 'data/commune.js'), out);
console.log('data/commune.js écrit (' + out.length + ' octets)');
