// Reads the PDF on this device with pdf.js. Nothing here sends anything anywhere.
import { RosterError } from '../core/roster.js';

// It's half a megabyte, so it loads behind the page instead of keeping the page blank
const loading = import('../../vendor/pdf.min.mjs').then(pdfjs => {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdf.worker.min.mjs', import.meta.url).href;
  return pdfjs;
});
loading.catch(() => {});   // reported when a file is chosen

const SCALE = 4;   // dots for each point, so the small print stays sharp on a phone
const BIGGEST = 20_000_000;

export async function openPdf(file) {
  if (file.size > BIGGEST) throw new RosterError('That file is too big to be a roster.');
  const pdfjs = await loading.catch(() => { throw new RosterError('The PDF reader hasn’t loaded. Check your connection, then reload the page.'); });
  const opening = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 });
  let pdf;
  try {
    pdf = await opening.promise;
  } catch (error) {
    throw new RosterError(error?.name === 'PasswordException'
      ? 'This PDF needs a password, so I can’t open it.'
      : 'I can’t open that file. Check it’s the roster PDF.');
  }
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const { items } = await (await pdf.getPage(number)).getTextContent();
    pages.push({ number, items: items.filter(i => 'str' in i).map(i => ({ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width })) });
  }
  return { pages, pictures: row => pictures(pdf, row), close: () => opening.destroy() };
}

// The person's own row, cut out of the page a week at a time with the dates above it, so the
// codes can be compared with the real thing. Nobody else's row is shown.
async function pictures(pdf, { page: number, y, area }) {
  const page = await pdf.getPage(number);
  const header = await strip(page, area.bottom - 2.8, area.top + 6.8);
  const own = await strip(page, y - 2.2, y + 6.4);
  const cut = (from, to, withHeader) => {
    const x = Math.round(from * SCALE);
    const width = Math.round((to - from) * SCALE);
    const parts = withHeader ? [header, own] : [own];
    const canvas = Object.assign(document.createElement('canvas'), { width, height: parts.reduce((sum, p) => sum + p.height, 0) });
    const ctx = canvas.getContext('2d');
    let top = 0;
    for (const part of parts) { ctx.drawImage(part, x, 0, width, part.height, 0, top, width, part.height); top += part.height; }
    return canvas;
  };
  const edge = i => area.columns[0] + area.pitch * (i - 0.5);
  const weeks = [];
  for (let i = 0; i < area.columns.length; i += 7) weeks.push(cut(edge(i), edge(Math.min(i + 7, area.columns.length)), true));
  return { name: cut(area.left - 1.5, area.nameRight - 3, false), weeks };
}

async function strip(page, bottom, top) {
  const full = page.getViewport({ scale: SCALE });
  const viewport = page.getViewport({ scale: SCALE, offsetY: -full.convertToViewportPoint(0, top)[1] });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(full.width), height: Math.round((top - bottom) * SCALE) });
  await page.render({ canvas, viewport }).promise;
  return canvas;
}
