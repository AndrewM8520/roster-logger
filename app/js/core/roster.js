// Turns the text on a roster's pages into rows and dates, using where each piece of text
// sits. It only accepts a layout it fully understands. Anything else is an error or gets
// marked on the row, so that review.js can ask about it.
import { MONTHS, WEEKDAYS, addDays, isoDate, weekday } from './dates.js';
import { slips } from './words.js';

export class RosterError extends Error {}

const SAME_LINE = 1.5;   // points. Text in one row is within 0.3, and rows are at least 7.6 apart
const NEAR_LINE = 5;     // close enough to a row to be worth asking about
const HEADING = 10;      // the days and dates are within 5.1 of “DES.”, and the first row is at least 12.8 below it
const OFF_CENTRE = 0.25; // of a column's width. Codes are centred under their date

const isDay = text => WEEKDAYS.includes(text.toUpperCase());
const DATE = /^(\d{1,2})-([a-z]{3})[a-z]?$/i;
// The security marking at the top and bottom of each page. Its # is a separate piece of text, and
// one anywhere else could be by somebody's shift.
const MARKING = /^OFFICIAL\b/i;
const isMarking = (item, items) => MARKING.test(item.text)
  || (item.text === '#' && items.some(other => MARKING.test(other.text) && Math.abs(other.y - item.y) < SAME_LINE));
const byX = (a, b) => a.x - b.x;

export function readRoster(pages, today) {
  const read = pages.map(page => ({
    number: page.number,
    items: page.items
      .map(item => ({ ...item, text: item.text.trim() }))
      .filter((item, _, items) => item.text && !isMarking(item, items))
      .map(item => ({ ...item, right: item.x + item.width, mid: item.x + item.width / 2 })),
  }));
  if (!read.some(page => page.items.length)) {
    throw new RosterError('There’s no text in this PDF, so it’s probably a scan or a photo. Use the original PDF of the roster.');
  }

  const withHeader = read.map(page => ({ ...page, header: findHeader(page, today) }));
  const rosterPages = withHeader.filter(page => page.header);
  if (!rosterPages.length) throw new RosterError('This doesn’t look like a roster. There are no days and dates along the top.');
  const { dates } = rosterPages[0].header;
  if (rosterPages.some(page => page.header.dates.join() !== dates.join())) {
    throw new RosterError('The pages of this PDF have different dates on them. Use a PDF with one roster in it.');
  }

  const totalsPage = rosterPages.find(page => page.items.some(item => item.text === '12HR DAY'));
  return {
    dates,
    rows: rosterPages.flatMap(readRows),
    totals: totalsPage ? readTotals(totalsPage) : null,
    skippedPages: withHeader.filter(page => !page.header && page.items.length).map(page => page.number),
    blankPages: withHeader.filter(page => !page.items.length).map(page => page.number),   // or a picture of a page
  };
}

function findHeader({ number, items }, today) {
  const role = items.find(item => item.text === 'DES.');
  const hours = items.find(item => item.text === 'HRS');
  // Somebody's surname can be Sun, and a footer can have a date in it
  const inHeading = item => !role || (item.x > role.x && Math.abs(item.y - role.y) < HEADING);
  const named = items.filter(item => isDay(item.text) || DATE.test(item.text));
  const heading = named.filter(inHeading).sort(byX);
  const days = heading.filter(item => isDay(item.text));
  const dates = heading.filter(item => DATE.test(item.text));
  if (role ? !named.length : named.length < 7) return null;

  const problem = new RosterError(`I can’t match up the days and dates along the top of page ${number}, so I can’t tell which day a shift is on.`);
  const second = named.length - heading.length >= 7;   // another set of dates further down the page
  if (!role || !hours || second || dates.length < 7 || days.length !== dates.length) throw problem;

  const pitch = (dates.at(-1).mid - dates[0].mid) / (dates.length - 1);
  const straight = dates.every((date, i) =>
    Math.abs(date.y - dates[0].y) < SAME_LINE && Math.abs(days[i].y - days[0].y) < SAME_LINE
    && Math.abs(date.mid - days[i].mid) < pitch * OFF_CENTRE
    && Math.abs(date.mid - (dates[0].mid + pitch * i)) < pitch * OFF_CENTRE);
  if (!straight) throw problem;

  return {
    dates: withYear(dates.map(date => date.text), days.map(day => day.text.toUpperCase()), today),
    columns: dates.map(date => date.mid), pitch, role, hours,
    top: days[0].y, bottom: dates[0].y,
  };
}

// The roster doesn't print the year. Within a year either side of today, only one can put
// every date on the right weekday, so this also proves that the days and dates agree.
function withYear(dates, days, today) {
  const [, day, month] = dates[0].match(DATE);
  const thisYear = Number(today.slice(0, 4));
  for (const year of [thisYear, thisYear + 1, thisYear - 1]) {
    const first = isoDate(year, MONTHS.indexOf(month.toUpperCase()), Number(day));
    if (!first) continue;
    const run = dates.map((_, i) => addDays(first, i));
    const fits = run.every((iso, i) => {
      const [, d, m] = dates[i].match(DATE);
      return Number(iso.slice(8)) === Number(d) && MONTHS[Number(iso.slice(5, 7)) - 1] === m.toUpperCase() && weekday(iso) === days[i];
    });
    if (fits) return run;
  }
  throw new RosterError(`The days and dates don’t agree. The roster starts on ${days[0]} ${dates[0]}, and that isn’t right for any year near this one, or a date is missing.`);
}

function columnOf(item, { columns, pitch }) {
  const index = Math.round((item.mid - columns[0]) / pitch);
  return index >= 0 && index < columns.length ? index : null;
}

function readRows({ number, items, header }) {
  const { role, hours, columns, pitch, top, bottom } = header;
  const rows = [];
  const body = items.filter(item => item.y < bottom - SAME_LINE);
  const isName = item => item.x < role.x - 12 && item.mid < role.x - 3;

  for (const item of body.filter(isName).sort(byX)) {
    const row = rows.find(r => Math.abs(r.y - item.y) < SAME_LINE);
    if (row) row.name += ` ${item.text}`;
    else {
      rows.push({
        page: number, name: item.text, y: item.y, role: '', beside: '', hours: null, strays: [],
        cells: columns.map(() => ({ text: '', offCentre: false })),
        area: { left: item.x, nameRight: role.x, top, bottom, columns, pitch },
      });
    }
  }

  for (const item of body.filter(i => !isName(i)).sort(byX)) {
    const row = rows.reduce((best, r) => (!best || Math.abs(r.y - item.y) < Math.abs(best.y - item.y) ? r : best), null);
    const distance = row ? Math.abs(row.y - item.y) : Infinity;
    if (distance > NEAR_LINE) continue;   // a row with no name
    if (distance > SAME_LINE) { row.strays.push(item.text); continue; }

    const column = columnOf(item, header);
    if (column !== null) {
      const cell = row.cells[column];
      cell.text += (cell.text ? ' ' : '') + item.text;
      if (Math.abs(item.mid - columns[column]) > pitch * OFF_CENTRE || item.width > pitch * 1.5) cell.offCentre = true;
    } else if (item.mid > columns.at(-1)) {
      const underHours = item.right > hours.x - 8 && item.x < hours.right + 8;
      if (underHours && row.hours === null && /^\d+(\.\d+)?$/.test(item.text)) row.hours = Number(item.text);
      else row.strays.push(item.text);
    } else if (item.x < role.right && item.right > role.x) row.role = item.text;
    else row.beside += (row.beside ? ' ' : '') + item.text;
  }
  return rows;
}

// The staffing counts printed above the first page: how many day and night shifts each date has
function readTotals({ number, items, header }) {
  const line = label => {
    const at = items.find(item => item.text === label);
    const counts = header.columns.map(() => null);
    for (const item of items) {
      if (!at || Math.abs(item.y - at.y) > SAME_LINE * 2 || !/^\d+$/.test(item.text)) continue;
      const column = columnOf(item, header);
      if (column !== null) counts[column] = Number(item.text);
    }
    return counts.includes(null) ? null : counts;
  };
  const day = line('12HR DAY');
  const night = line('12HR NIGHT');
  return day && night ? { page: number, day, night } : null;
}

const plain = name => name.toUpperCase().replace(/[^\p{L}]/gu, '');
const surname = name => plain(name.trim().split(/[\s.,]+/)[0]);
// ASHE isn't ASH E.
const sameLetters = (a, b) => plain(a) !== '' && plain(a) === plain(b);
const sameName = (a, b) => sameLetters(a, b) && surname(a) === surname(b);

// The one row with this name. A near miss is never used, only suggested.
export function findRow(roster, name) {
  const matches = roster.rows.filter(row => sameName(row.name, name));
  const filled = matches.filter(row => row.cells.some(cell => cell.text));
  if (filled.length > 1) {
    return { problem: `${filled[0].name} is on this roster ${filled.length} times (pages ${filled.map(r => r.page).join(' and ')}), so I can’t tell which row to use. Add this one by hand.`, suggestions: [] };
  }
  if (matches.length) {
    const row = filled[0] ?? matches.find(other => other.hours !== null) ?? matches[0];
    if (!filled.length && row.hours === null) {
      return { problem: `There’s nothing I can read next to ${row.name} on page ${row.page}, not even a total. The name could be split over two lines. Check the roster, and add your shifts by hand this time.`, suggestions: [] };
    }
    const twin = matches.find(other => other !== row);
    return { row: twin ? { ...row, emptyTwin: twin.page } : row };
  }
  const close = [...new Set(roster.rows.filter(row => sameLetters(row.name, name) || couldBe(name, surname(row.name))).map(row => row.name))].slice(0, 6);
  return {
    problem: !plain(name) ? 'Type your name the way the roster prints it.'
      : `“${name.trim()}” isn’t on this roster.${close.length ? '' : ' Type it the way the PDF prints it, surname first, like WATTLE K.'}`,
    suggestions: close,
  };
}

// Whether any of the words typed is this surname, or a slip away from it. People often put their
// first name first. Only for suggesting: a row is never used without the whole name matching.
function couldBe(typed, name) {
  return typed.split(/[\s.,]+/).map(plain).filter(word => word.length > 1).some(word =>
    word === name || (word.length > 3 && (name.startsWith(word) || slips(word, name) <= (word.length > 6 ? 2 : 1))));
}
