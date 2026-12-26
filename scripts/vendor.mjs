// Copies the PDF reader and the typeface out of their packages into app/vendor: `npm run build`.
// The versions are fixed by package-lock.json, and the page never loads them from another site.
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}app/vendor/`;
const PDF = 'pdfjs-dist';
const FONT = '@fontsource/atkinson-hyperlegible-next';
const FILES = {
  [`${PDF}/legacy/build/pdf.min.mjs`]: 'pdf.min.mjs',   // legacy: the build that also runs on older iPhones
  [`${PDF}/legacy/build/pdf.worker.min.mjs`]: 'pdf.worker.min.mjs',
  [`${PDF}/LICENSE`]: 'pdfjs-LICENSE.txt',
  [`${FONT}/files/atkinson-hyperlegible-next-latin-400-normal.woff2`]: 'atkinson-400.woff2',
  [`${FONT}/files/atkinson-hyperlegible-next-latin-700-normal.woff2`]: 'atkinson-700.woff2',
  [`${FONT}/LICENSE`]: 'atkinson-LICENSE.txt',
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Promise.all(Object.entries(FILES).map(([from, to]) => cp(`${root}node_modules/${from}`, out + to)));
console.log(`Copied ${Object.keys(FILES).length} files to app/vendor`);
