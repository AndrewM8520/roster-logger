// Works out the dates and shifts from what was read off a screenshot of Employee Online, and
// what has to be asked first. The answer has the same shape as review.js, which does this for a PDF.
// A day marked missed has something on it that wasn't read, so it can't be shown as a day off.
import { MONTHS, addDays, clockTime, dayAndDate, daysBetween, isoDate, monthName, weekday } from './dates.js';
import { CHECKED, asker, leftOutOf } from './questions.js';
import { overnight, runsInto, timeRange } from './codes.js';
import { DIFFERENT, apart, isBrown, isGreen, isGrey } from './screen.js';
import { RosterError } from './roster.js';
import { list, slips } from './words.js';

const SURE = 70;    // out of 100. Clean words come out at 80 or more

// What the codes mean. Anything else is asked about, never guessed. The times are printed, so
// they always come from the screenshot. timed: whether it has them. Sick leave can, for the part of
// the day it covers, but there's no shift on it. fits: which times it's known for. On some wards A is
// an afternoon shift, so one that starts later than the morning is asked about.
const CODES = {
  D: { kind: 'shift', timed: [true], shift: 'day', title: 'Day shift', looks: isGreen, colour: 'green' },
  N: { kind: 'shift', timed: [true], shift: 'night', title: 'Night shift', looks: isGreen, colour: 'green' },
  A: { kind: 'shift', timed: [true], fits: ({ start }) => start < '12:00', shift: 'day', title: 'Education day', looks: isGreen, colour: 'green' },
  DO: { kind: 'none', timed: [false], looks: isGrey, colour: 'grey' },
  ANNUAL: { kind: 'allDay', timed: [false], title: 'Annual leave', looks: isBrown, colour: 'light brown' },
  SICK: { kind: 'allDay', timed: [true, false], title: 'Sick leave', looks: isBrown, colour: 'light brown' },
};

export const timesKey = ({ code, times }) => `${code} ${times.start}-${times.end}`;

export function readScreenshot({ title, picked = '', numbers, cells }) {
  const roster = { ...datesOf(title, picked, numbers), cells: cells.map(boxes => boxes.map(readBox)) };
  const open = roster.cells.flat().filter(box => !box.covered);
  if (open.length > 2 && open.filter(box => box.clear).length < open.length / 2) {
    throw new RosterError('I can’t read most of the shifts in this picture. Zoom in until the calendar fills the width of your screen, then take another.');
  }
  return roster;
}

// The months are printed above the calendar, and the day numbers in it. Only one Monday fits both, so
// this proves the dates, the year and the weekdays. Each week has its seven numbers run together,
// read twice, like ['28293031123', '28293031123']. A digit or two can be misread, because the wrong
// week would nearly always differ in far more than that, and the one that fits best is used.
// A long ward name can be printed over the months, so one or both can't be read. Then it's the date
// picked at the top, which is one of the days showing.
// unsure: why the month still has to be checked by a person, or nothing if it's proved.
function datesOf(title, picked, numbers) {
  const months = [...title.matchAll(/([a-z]{3,9})\.?\s+(20\d\d)/gi)]
    .map(([, name, year]) => monthOf(name, year)).filter(Boolean);
  const [, day, name, year] = picked.match(/^(\d\d?) ([a-z]{3}) (20\d\d)$/i) ?? [];
  const on = day && monthOf(name, year) ? isoDate(Number(year), monthOf(name, year).month, Number(day)) : null;
  if (!months.length && !on) throw new RosterError('I can’t read the month above the calendar. Take the screenshot with the date, the month and the year showing.');

  const length = numbers.length * 7;
  const within = (iso, { year: y, month }) => iso.slice(0, 7) === `${y}-${String(month + 1).padStart(2, '0')}`;
  const slipsIn = dates => numbers.map((tries, week) => {
    const expected = dates.slice(week * 7, week * 7 + 7).map(iso => Number(iso.slice(8))).join('');
    return Math.min(Infinity, ...tries.map(read => slips(read, expected)));
  });
  // The dates from the Monday that fits the numbers best, out of the days from one date to another
  const best = (from, to, right) => {
    let found = { dates: null, wrong: Infinity };
    for (let first = from; first <= to; first = addDays(first, 1)) {
      if (weekday(first) !== 'MON') continue;
      const dates = Array.from({ length }, (_, i) => addDays(first, i));
      const wrong = slipsIn(dates);
      const total = wrong.reduce((a, b) => a + b, 0);
      if (right(dates) && Math.max(...wrong) <= 2 && total < found.wrong) found = { dates, wrong: total };
    }
    return found.dates;
  };

  if (months.length) {
    const [from, to] = [months[0], months.at(-1)];
    const start = isoDate(from.year, from.month, 1);
    const dates = best(addDays(start, 1 - length), addDays(start, 30), days => (months.length > 1 ? within(days[0], from) && within(days.at(-1), to) : days.some(iso => within(iso, from))));
    if (dates) return { dates, unsure: on && !dates.includes(on) ? 'The date at the top isn’t one of these days' : '' };
  } else {
    const around = date => best(addDays(date, 1 - length), date, () => true);
    const dates = around(on);
    // Some months have the same day numbers, like February and March 2027, so a misread one would fit
    // too. The end of the month's name can often still be seen, and rules most of them out. The ones
    // further away are asked about in any case.
    const end = days => monthName(days.at(-1)).slice(-'ry 2027'.length).toLowerCase();
    const seen = dates && title.replace(/\s+/g, ' ').toLowerCase().includes(end(dates));
    const others = MONTHS.map((_, month) => isoDate(Number(year), month, Number(day)))
      .filter(other => other && other !== on && Math.abs(daysBetween(on, other)) < 260).map(around).filter(Boolean);
    if (dates) return { dates, unsure: others.some(other => !seen || end(other) === end(dates)) ? 'The ward’s name covers the month' : '' };
  }
  throw new RosterError('The day numbers don’t fit the month above the calendar, so I can’t tell which day a shift is on. Take the screenshot again.');
}
function monthOf(name, year) {
  const month = MONTHS.indexOf(name.slice(0, 3).toUpperCase());
  return month < 0 ? null : { month, year: Number(year) };
}

function readBox({ text, sure, again, paper, covered, long = false }) {
  const box = { paper, covered, code: '', times: null, clear: false };
  const words = text.replace(/[–—]/g, '-').replace(/\s+/g, ' ').toUpperCase();
  // In small print a colon can look like a dot or a dash. Only the digits have to be right, twice.
  const timed = words.match(/^([A-Z0-9][A-Z0-9+/^-]{0,9}) ([01]\d|2[0-3])[:;.,-]{0,2}([0-5]\d) ?- ?([01]\d|2[0-3])[:;.,-]{0,2}([0-5]\d)$/);
  const plain = words.match(/^[A-Z][A-Z0-9 +/^-]{0,11}$/);
  if (timed && again.replace(/\D/g, '') === timed.slice(2).join('')) {
    const [, code, h1, m1, h2, m2] = timed;
    Object.assign(box, { code, times: { start: `${h1}:${m1}`, end: `${h2}:${m2}` }, clear: true });
  }
  else if (plain && !again) Object.assign(box, { code: words, clear: true });
  // Times on a bar over several days could be for the first day, or the last
  if (covered || sure < SURE || (long && box.times)) box.clear = false;
  return box;
}

const named = ({ code, times }) => (times ? `${code}, ${timeRange(times)}` : code);

// seen: what this person has already said, on this device: shift times that are right, and what an
// unknown code is. Two readings of a blurry picture can make the same mistake, so times that are
// new get checked by a person.
export function reviewScreenshot({ dates, cells, unsure = '' }, answers = {}, today = dates[0], seen = []) {
  const { questions, ask } = asker(answers);
  const notes = [];
  const clear = cells.flat().filter(box => box.clear);
  // Asked once for each kind of thing, not once for each day
  const on = test => list(dates.filter((_, i) => cells[i].length === 1 && cells[i][0].clear && test(cells[i][0])).map(dayAndDate));
  const missed = [];
  const remembered = new Map();
  const LATER = { value: 'later', label: 'I’ll fill it in later' };
  const later = { code: '', kind: 'none', missed: true };

  // Some years have the same weekdays, and some months, so a misread one can fit the day numbers too
  const far = dates.at(-1) < addDays(today, -60) || dates[0] > addDays(today, 200);
  if (far || unsure) {
    ask({
      id: `year-${dates[0]}`, title: `This is for ${monthName(dates[0])}`, options: CHECKED,
      text: `${far ? 'That’s a long way from today' : unsure}, so check the month and year on your screenshot.`,
    });
  }

  // They come two or four weeks at a time. Something open on top can hide exactly the last one.
  const weeks = dates.length / 7;
  if (weeks % 2) {
    ask({
      id: `weeks-${dates[0]}-${weeks}`, title: `I can only see ${weeks} week${weeks > 1 ? 's' : ''}, up to ${dayAndDate(dates.at(-1))}`, options: CHECKED,
      text: 'Rosters usually come two or four weeks at a time, so check that none is missing from your screenshot.',
    });
  }

  const days = dates.map((date, i) => {
    const boxes = cells[i];
    if (!boxes.length) return { date, code: '', kind: 'none' };
    let [box] = boxes;
    if (boxes.length > 1 || !box.clear) {
      const several = boxes.length > 1;
      // Only what's elsewhere on this screenshot in the same colour is offered
      const known = (several ? boxes.filter(b => b.clear) : clear.filter(b => apart(b.paper, box.paper) <= DIFFERENT))
        .filter((b, at, all) => all.findIndex(other => named(other) === named(b)) === at);
      const answer = ask({
        id: `read-${date}`, date,
        title: several ? `There are ${boxes.length} things on ${dayAndDate(date)}` : box.covered ? `A holiday’s name covers part of ${dayAndDate(date)}` : `I can’t read ${dayAndDate(date)}`,
        text: several ? 'Your calendar has room for one each day, so choose which.' : 'Look at your screenshot and choose what it says.',
        options: [...known.map(b => ({ value: named(b), label: named(b) })), { value: 'none', label: known.length ? 'Something else' : 'I’ll fill it in later' }],
      });
      if (!answer) return { date, code: '', kind: 'unknown' };
      if (answer === 'none') { missed.push(date); return { date, code: '', kind: 'none', missed: true }; }
      box = known.find(b => named(b) === answer);
    }
    const day = { date, ...meaning(box, date) };
    if (day.missed) missed.push(date);
    return day;
  });

  function meaning(box, date) {
    const { code, times, paper } = box;
    const listed = Object.hasOwn(CODES, code) ? CODES[code] : null;
    const known = listed?.fits && times && !listed.fits(times) ? null : listed;
    const id = `${code}-${times ? `${times.start}-${times.end}` : ''}`;
    const unknown = { code, kind: 'unknown' };
    const out = { code, kind: 'none' };
    if (!known || !known.timed.includes(Boolean(times))) {
      // What an unknown code is only has to be said once, for that code at those times
      const said = !known && ['shift', 'leave', 'none'].find(a => seen.includes(`code-${id}=${a}`));
      if (said) remembered.set(`code-${id}`, `${named(box)} counts as ${{ shift: 'a shift', leave: 'leave', none: 'no shift' }[said]}, because you said so before.`);
      const answer = said || ask({
        id: `code-${id}`, date, remember: !known, title: `“${named(box)}” on ${on(b => named(b) === named(box)) || 'one day'}`,
        text: known?.kind === 'shift' ? 'I can’t see when it starts and finishes, so check Employee Online.' : known ? 'It doesn’t usually have times, so check Employee Online and choose what it is.' : 'I don’t know this abbreviation. Tap that day in Employee Online to see what it stands for, then choose what it is.',
        options: [times && { value: 'shift', label: 'A shift' }, known?.kind !== 'shift' && { value: 'leave', label: 'Leave, all day' }, { value: 'none', label: 'Not a shift' }, LATER].filter(Boolean),
      });
      if (!answer) return unknown;
      if (answer === 'later') return later;
      if (answer === 'none') return out;
      return answer === 'leave' ? { code, kind: 'allDay', title: 'Leave' } : { code, kind: 'shift', shift: overnight(times) ? 'night' : 'day', times, title: `${code} shift` };
    }
    const day = { code, kind: known.kind, ...(known.title && { title: known.title }), ...(known.kind === 'shift' && { shift: known.shift, times }) };
    if (!known.looks(paper)) {
      const answer = ask({
        id: `colour-${id}-${paper.join('-')}`, date, title: `${named(box)} isn’t ${known.colour} on ${on(b => named(b) === named(box) && !known.looks(b.paper)) || 'one day'}`,
        text: 'It usually is. It could be cancelled, or not definite yet, so check it on Employee Online.',
        options: [{ value: 'same', label: 'It’s right' }, { value: 'none', label: 'It’s not on any more' }, LATER],
      });
      if (answer === 'later') return later;
      if (answer !== 'same') return answer ? out : unknown;
    }
    if (known.kind === 'shift' && !seen.includes(timesKey(box))) {
      const answer = ask({
        id: `times-${timesKey(box)}`, date, title: `${known.title}, ${timeRange(times)}`,
        text: `I haven’t seen these times from you before. Check them on your screenshot: ${on(b => named(b) === named(box)) || 'the day you just answered'}.`,
        options: [{ value: 'same', label: 'They’re right' }, { value: 'none', label: 'They’re wrong' }],
      });
      if (answer === 'none') return later;   // until it's answered the shift is shown, but can't be saved
    }
    return day;
  }

  days.forEach((day, i) => {
    const next = days[i + 1];
    if (!runsInto(day, next)) return;
    ask({
      id: `clash-${day.date}-${named(day)}-${named(next)}`, date: next.date, options: CHECKED, title: 'Two shifts that overlap',
      text: `The one on ${dayAndDate(day.date)} ends at ${clockTime(day.times.end)} on ${dayAndDate(next.date)}, and the next starts at ${clockTime(next.times.start)}.`,
    });
  });

  if (missed.length) notes.push(`${list(missed.map(dayAndDate))} will have a question mark until you fill ${missed.length > 1 ? 'them' : 'it'} in on your calendar.`);
  if (addDays(dates.at(-1), 1) < today) notes.push(`This roster finished on ${dayAndDate(dates.at(-1))}.`);

  // The same question can come up on several days
  const asked = questions.filter((q, i) => questions.findIndex(other => other.id === q.id) === i);
  return { days, questions: asked, notes, remembered, leftOut: leftOutOf(days), otherWard: false, ready: asked.every(q => q.answer) };
}
