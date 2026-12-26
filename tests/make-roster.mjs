// Made-up rosters for the tests and screenshots, laid out like a real one: the same columns
// and spacing, with names of plants. Gives the text with its positions, and a PDF of it.
import { addDays, weekday } from '../app/js/core/dates.js';

const SIZE = 5;
const CHAR = SIZE * 0.6;   // every Courier character is this wide, so centring is exact
const PITCH = 26.5;
const FIRST = 171;
const LEFT = 52;
const ROLE = 117;
const HOURS = 541;
export const PAGE = { width: 595, height: 842 };

const HOURS_OF = { D: 12, N: 12, DR: 12, NR: 12, AL: 12, ML: 12, ADO: 8 };
const hoursOf = cells => cells.reduce((sum, code) => sum + (HOURS_OF[code.replace('^', '')] ?? 0), 0);
export const cellsFrom = text => text.split('|').map(code => code.trim());

export const ME = 'WATTLE K.';
export const MY_CELLS = cellsFrom('off|off| | |D^|D^|D^| | | |N^|N^|N^| ');
const PATTERNS = [
  'D|D|N| | | | |D|N|N| | | | ', 'N^|N^| | |D^|D^| | | |N^|N^| |R|R', 'AL|AL|AL| | |R|R| |D|D|N| | | ',
  ' | |D^|D^|N^|N^| | | | |D^|DR^| |N^', 'ML|ML|ML|ML|ML| | |ML|ML|ML|ML|ML| | ', 'R|R| |N|N|N| | | |D|D|D| | ',
  ' |D|D|D| | |N|N|N| | | |R|R', 'D^| | |N^|N^| |SND| |D^|D^| | |N^| ',
];
const NAMES = [
  ['BANKSIA J.', 'BORONIA. M', 'CORREA L.', 'GREVILLEA. S', 'HAKEA P.', 'KANGAROO-PAW. E', 'LILLY-PILLY R.', 'MELALEUCA. T'],
  ['ACACIA B.', 'BOTTLEBRUSH. C', 'EUCALYPT. D', 'FLANNEL-FLOWER H.', 'GEEBUNG, O', 'PAPERBARK. A', 'SHEOAK. N', 'TEA-TREE V.', 'WARATAH. M'],
];

export function sampleStaff(cells = MY_CELLS, mine = {}) {
  const row = (name, i) => ({ name, role: i % 3 ? 'RN' : 'CNS', cells: cellsFrom(PATTERNS[i % PATTERNS.length]) });
  return [
    [{ name: 'IRONBARK W.', role: 'NUM', cells: cellsFrom('D|D|D|D|D| | |D|D|D|D|D| | ') }, { name: 'LOMANDRA. F', role: 'CNE', cells: cellsFrom('AL|AL|AL|AL|AL| | |AL|AL|AL|AL|AL| | ') }],
    NAMES[0].map(row),
    [...NAMES[1].map((name, i) => row(name, i + 3)), { name: ME, role: 'NG', cells, ...mine }],
  ];
}

// changes: what to get wrong on purpose. shiftDates, dayNames, totals(day, night), extra text
export function rosterPages({ first = '2027-01-18', staff = sampleStaff(), change = {} } = {}) {
  const dates = staff[0][0].cells.map((_, i) => addDays(first, i));
  const month = iso => new Intl.DateTimeFormat('en-AU', { month: 'short', timeZone: 'UTC' }).format(new Date(iso)).slice(0, 3);
  const count = letters => dates.map((_, i) => staff.slice(1).flat().filter(r => letters.includes(r.cells[i].replace('^', ''))).length);
  const totals = { day: count(['D', 'DR']), night: count(['N', 'NR']) };
  change.totals?.(totals);

  return staff.map((rows, p) => {
    const items = [];
    const boxes = [];
    const put = (text, mid, y, colour) => text && items.push({ text, x: mid - text.length * CHAR / 2, y, width: text.length * CHAR, colour });
    const from = (text, x, y) => put(text, x + text.length * CHAR / 2, y);
    const column = i => FIRST + PITCH * i;
    put('OFFICIAL: Sensitive', PAGE.width / 2, 813, 'red');
    let y = 781;
    if (p === 0 && !change.noTotals) {
      for (const [label, counts] of [['12HR DAY', totals.day], ['12HR NIGHT', totals.night], ['12HR DAY + PM', totals.day]]) {
        from(label, LEFT, y);
        counts.forEach((n, i) => put(String(n), column(i), y));
        y -= 9.4;
      }
    }
    if (!change.noHeader?.includes(p + 1)) {
      boxes.push({ x: LEFT - 1, y: y - 12, width: HOURS - LEFT + 3, height: 19, colour: 'green' });
      put('NAME', 80, y - 5, 'white'); put('DES.', ROLE, y - 5, 'white'); put('EMP NO.', 141, y - 5, 'white');
      dates.forEach((iso, i) => {
        put(change.dayNames?.[i] ?? weekday(iso), column(i), y, 'white');
        put(`${Number(iso.slice(8))}-${month(iso)}`, column(i), y - 9.4, 'white');
      });
      put('HRS', HOURS - 6, y - 5, 'white');
    }
    y -= 20;
    for (const row of rows) {
      boxes.push({ x: LEFT - 1, y: y - 2.5, width: HOURS - LEFT + 3, height: 9.4 });
      from(row.name, LEFT, y); put(row.role, ROLE, y); put(row.beside ?? '', 141, y);
      row.cells.forEach((code, i) => {
        if (/^SN/.test(code)) boxes.push({ x: column(i) - PITCH / 2, y: y - 2.5, width: PITCH, height: 9.4, colour: 'yellow' });
        put(code, column(i) + (row.nudge?.[i] ?? 0), y);
      });
      const hours = row.hours === undefined ? String(hoursOf(row.cells)) : row.hours;
      if (hours !== null) put(hours, HOURS - hours.length * CHAR / 2, y);
      for (const [text, x, dy = 0] of row.extra ?? []) put(text, x, y + dy);
      y -= 9.4;
    }
    return { number: p + 1, items, boxes };
  });
}

const COLOURS = { white: '1 1 1', red: '0.9 0.1 0.1', green: '0.1 0.42 0.14', yellow: '1 1 0' };

export function toPdf(pages) {
  const text = s => s.replace(/[\\()]/g, '\\$&');
  const draw = page => [
    ...page.boxes.map(b => (b.colour
      ? `${COLOURS[b.colour]} rg ${b.x} ${b.y} ${b.width} ${b.height} re f`
      : `0 0 0 RG 0.4 w ${b.x} ${b.y} ${b.width} ${b.height} re S`)),
    ...page.items.map(i => `BT ${COLOURS[i.colour] ?? '0 0 0'} rg /F1 ${SIZE} Tf ${i.x.toFixed(2)} ${i.y.toFixed(2)} Td (${text(i.text)}) Tj ET`),
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    ...pages.flatMap((page, i) => {
      const content = draw(page);
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
