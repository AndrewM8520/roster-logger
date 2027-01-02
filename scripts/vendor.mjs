// Copies the PDF reader, the screenshot reader and the typefaces out of their packages into app/vendor: `npm run build`.
// The versions are fixed by package-lock.json, and the page never loads them from another site.
// Then lists what leopard.html needs, for the copy its phone keeps.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}app/vendor/`;
const PDF = 'pdfjs-dist';
const OCR = 'tesseract.js';
const [MALI, NUNITO] = ['@fontsource/mali', '@fontsource/nunito'];
const FILES = {
  [`${PDF}/legacy/build/pdf.min.mjs`]: 'pdf.min.mjs',   // legacy: the build that also runs on older iPhones
  [`${PDF}/legacy/build/pdf.worker.min.mjs`]: 'pdf.worker.min.mjs',
  [`${PDF}/LICENSE`]: 'pdfjs-LICENSE.txt',
  [`${OCR}/dist/tesseract.esm.min.js`]: 'tesseract.esm.min.js',
  [`${OCR}/dist/worker.min.js`]: 'tesseract-worker.min.js',
  [`${OCR}/LICENSE.md`]: 'tesseract-LICENSE.txt',
  // The page picks the fastest of these three that the phone can run
  ...Object.fromEntries(['relaxedsimd-lstm', 'simd-lstm', 'lstm'].map(kind => [`${OCR}-core/tesseract-core-${kind}.wasm.js`, `tesseract-core/tesseract-core-${kind}.wasm.js`])),
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz': 'tesseract-core/eng.traineddata.gz',
  [`${MALI}/files/mali-latin-700-normal.woff2`]: 'mali-700.woff2',
  [`${MALI}/LICENSE`]: 'mali-LICENSE.txt',
  [`${NUNITO}/files/nunito-latin-500-normal.woff2`]: 'nunito-500.woff2',
  [`${NUNITO}/files/nunito-latin-700-normal.woff2`]: 'nunito-700.woff2',
  [`${NUNITO}/LICENSE`]: 'nunito-LICENSE.txt',
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Promise.all(Object.entries(FILES).map(([from, to]) => cp(`${root}node_modules/${from}`, out + to)));
console.log(`Copied ${Object.keys(FILES).length} files to app/vendor`);

// Every script the page uses, found by following its imports, so a new one can't be forgotten
const scripts = new Set();
async function follow(file) {
  if (scripts.has(file) || file.startsWith('vendor/')) return;
  scripts.add(file);
  const code = await readFile(`${root}app/${file}`, 'utf8');
  for (const [, to] of code.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) await follow(posix.join(posix.dirname(file), to));
}
await follow('js/ui/my-calendar.js');
const files = ['leopard.html', 'leopard.webmanifest', 'css/style.css', 'icon-leopard.svg', 'icon-leopard-180.png', ...[...scripts].sort(),
  ...(await readdir(`${root}app/art/leopard`)).sort().map(name => `art/leopard/${name}`), ...['mali-700', 'nunito-500', 'nunito-700'].map(name => `vendor/${name}.woff2`)];
// The version changes when any of them does, and that's what makes a phone fetch them again. The
// headers are kept with them, so they count too.
const hash = createHash('sha256');
for (const file of [...files, 'leopard-sw.js', '_headers']) hash.update(file).update(await readFile(`${root}app/${file}`));
await writeFile(`${out}leopard-files.js`, `self.FILES = ${JSON.stringify({ version: hash.digest('hex').slice(0, 16), files })};\n`);
console.log(`Listed ${files.length} files for leopard.html to keep`);
