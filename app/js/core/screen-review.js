// Works out the dates and shifts from what was read off a screenshot of Employee Online, and
// what has to be asked first. The answer has the same shape as review.js, which does this for a PDF.
// A day marked missed has something on it that wasn't read, so it can't be shown as a day off.
import { MONTHS, addDays, clockTime, dayAndDate, isoDate, monthName, weekday } from './dates.js';
import { CHECKED, asker, leftOutOf } from './questions.js';
import { overnight, runsInto, timeRange } from './codes.js';
import { DIFFERENT, apart, isGreen, isGrey } from './screen.js';
import { RosterError } from './roster.js';
import { list, slips } from './words.js';

const SURE = 70;    // out of 100. Clean words come out at 80 or more

// What the codes mean. Anything else is asked about, never guessed. The times are printed, so
// they always come from the screenshot.
const CODES = {
  D: { kind: 'shift', shift: 'day', title: 'Day shift', looks: isGreen, colour: 'green' },
  N: { kind: 'shift', shift: 'night', title: 'Night shift', looks: isGreen, colour: 'green' },
  DO: { kind: 'none', looks: isGrey, colour: 'grey' },
};

export const timesKey = ({ code, times }) => `${code} ${times.start}-${times.end}`;

export function readScreenshot({ title, numbers, cells }) {
  const roster = { dates: datesOf(title, numbers), cells: cells.map(boxes => boxes.map(readBox)) };
  const open = roster.cells.flat().filter(box => !box.covered);
  if (open.length > 2 && open.filter(box => box.clear).length < open.length / 2) {
    throw new RosterError('I can’t read most of the shifts in this picture. Turn your phone sideways so the calendar is bigger, then take another.');
  }
  return roster;
}

// The months are printed above the calendar, and the day numbers in it. Only one Monday in those
// months fits the numbers, so this proves the dates, the year and the weekdays. Each week has
// its seven numbers run together, read twice, like ['28293031123', '28293031123']. A digit or two
// can be misread, because the wrong week would differ in far more than that.
function datesOf(title, numbers) {
  const months = [...title.matchAll(/([a-z]{3,9})\.?\s+(20\d\d)/gi)]
    .map(([, name, year]) => ({ year: Number(year), month: MONTHS.indexOf(name.slice(0, 3).toUpperCase()) })).filter(m => m.month >= 0);
  if (!months.length) throw new RosterError('I can’t read the month above the calendar. Take the screenshot with the month and year showing.');
  const [from, to] = [months[0], months.at(-1)];
  const within = (iso, { year, month }) => iso.slice(0, 7) === `${year}-${String(month + 1).padStart(2, '0')}`;
  for (let day = 1; day <= 31; day++) {
    const first = isoDate(from.year, from.month, day);
    if (!first || weekday(first) !== 'MON') continue;
    const dates = Array.from({ length: numbers.length * 7 }, (_, i) => addDays(first, i));
    const fits = numbers.every((tries, week) => {
      const expected = dates.slice(week * 7, week * 7 + 7).map(iso => Number(iso.slice(8))).join('');
      return tries.some(read => slips(read, expected) <= 2);
    });
    if (fits && within(dates.at(-1), to)) return dates;
  }
  throw new RosterError('The day numbers don’t fit the month above the calendar, so I can’t tell which day a shift is on. Take the screenshot again.');
}

function readBox({ text, sure, again, paper, covered }) {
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
  if (covered || sure < SURE) box.clear = false;
  return box;
}

const named = ({ code, times }) => (times ? `${code}, ${timeRange(times)}` : code);

// seen: what this person has already said, on this device: shift times that are right, and what an
// unknown code is. Two readings of a blurry picture can make the same mistake, so times that are
// new get checked by a person.
export function reviewScreenshot({ dates, cells }, answers = {}, today = dates[0], seen = []) {
  const { questions, ask } = asker(answers);
  const notes = [];
  const clear = cells.flat().filter(box => box.clear);
  // Asked once for each kind of thing, not once for each day
  const on = test => list(dates.filter((_, i) => cells[i].length === 1 && cells[i][0].clear && test(cells[i][0])).map(dayAndDate));
  const missed = [];
  const remembered = new Map();
  const LATER = { value: 'later', label: 'I’ll fill it in later' };
  const later = { code: '', kind: 'none', missed: true };

  // Some years have the same weekdays, so a misread year can fit the day numbers too
  if (dates.at(-1) < addDays(today, -60) || dates[0] > addDays(today, 200)) {
    ask({
      id: `year-${dates[0]}`, title: `This is for ${monthName(dates[0])}`, options: CHECKED,
      text: 'That’s a long way from today, so check the month and year on your screenshot.',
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
    const known = Object.hasOwn(CODES, code) ? CODES[code] : null;
    const id = `${code}-${times ? `${times.start}-${times.end}` : ''}`;
    const unknown = { code, kind: 'unknown' };
    const out = { code, kind: 'none' };
    if (!known || Boolean(times) !== (known.kind === 'shift')) {
      // What an unknown code is only has to be said once, for that code at those times
      const said = !known && ['shift', 'leave', 'none'].find(a => seen.includes(`code-${id}=${a}`));
      if (said) remembered.set(`code-${id}`, `${named(box)} counts as ${{ shift: 'a shift', leave: 'leave', none: 'no shift' }[said]}, because you said so before.`);
      const answer = said || ask({
        id: `code-${id}`, date, remember: !known, title: `“${named(box)}” on ${on(b => named(b) === named(box)) || 'one day'}`,
        text: known?.kind === 'shift' ? 'I can’t see when it starts and finishes, so check Employee Online.' : 'I don’t know this abbreviation, so check Employee Online and choose what it is.',
        options: [times && { value: 'shift', label: 'A shift' }, known?.kind !== 'shift' && { value: 'leave', label: 'Leave, all day' }, { value: 'none', label: 'Not a shift' }, LATER].filter(Boolean),
      });
      if (!answer) return unknown;
      if (answer === 'later') return later;
      if (answer === 'none') return out;
      return answer === 'leave' ? { code, kind: 'allDay', title: 'Leave' } : { code, kind: 'shift', shift: overnight(times) ? 'night' : 'day', times, title: `${code} shift` };
    }
    const day = { code, kind: known.kind, ...(known.kind === 'shift' && { shift: known.shift, times, title: known.title }) };
    if (!known.looks(paper)) {
      const answer = ask({
        id: `colour-${id}-${paper.join('-')}`, date, title: `${named(box)} isn’t ${known.colour} on ${on(b => named(b) === named(box) && !known.looks(b.paper)) || 'one day'}`,
        text: 'It usually is. It could be cancelled, or not definite yet, so check it on Employee Online.',
        options: [{ value: 'same', label: 'It’s right' }, { value: 'none', label: 'It’s not on any more' }, LATER],
      });
      if (answer === 'later') return later;
      if (answer !== 'same') return answer ? out : unknown;
    }
    if (times && !seen.includes(timesKey(box))) {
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
