// Works out the dates and shifts from what was read off a screenshot of Employee Online, and
// what has to be asked first. The answer has the same shape as review.js, which does this for a PDF.
import { MONTHS, addDays, clockTime, dayAndDate, isoDate, weekday } from './dates.js';
import { CHECKED, asker, leftOutOf } from './questions.js';
import { timeRange } from './codes.js';
import { DIFFERENT, apart, isGreen, isGrey } from './screen.js';
import { RosterError } from './roster.js';

const SURE = 70;    // out of 100. Clean words come out at 80 or more

// What the codes mean. Anything else is asked about, never guessed. The times are printed, so
// they always come from the screenshot.
const CODES = {
  D: { kind: 'shift', shift: 'day', title: 'Day shift', looks: isGreen, colour: 'green' },
  N: { kind: 'shift', shift: 'night', title: 'Night shift', looks: isGreen, colour: 'green' },
  DO: { kind: 'none', looks: isGrey, colour: 'grey' },
};

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const overnight = ({ start, end }) => minutes(end) <= minutes(start);
export const timesKey = ({ code, times }) => `${code} ${times.start}-${times.end}`;
const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// How many characters have to be added, taken away or changed to turn one into the other
function slips(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row.at(-1);
}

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

// seen: the shift times this person has already said are right, on this device. Two readings of a
// blurry picture can make the same mistake, so times that are new get checked by a person.
export function reviewScreenshot({ dates, cells }, answers = {}, today = dates[0], seen = []) {
  const { questions, ask } = asker(answers);
  const notes = [];
  const clear = cells.flat().filter(box => box.clear);
  // Asked once for each kind of thing, not once for each day
  const on = test => list(dates.filter((_, i) => cells[i].length === 1 && cells[i][0].clear && test(cells[i][0])).map(dayAndDate));
  const missed = [];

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
        text: several ? 'I can only add one for each day. Choose one, and add the other to your calendar yourself.' : 'Look at your screenshot and choose what it says.',
        options: [...known.map(b => ({ value: named(b), label: named(b) })), { value: 'none', label: known.length ? 'Something else, so leave it out' : 'Leave it out' }],
      });
      if (!answer) return { date, code: '', kind: 'unknown' };
      if (answer === 'none') { missed.push(date); return { date, code: '', kind: 'none' }; }
      box = known.find(b => named(b) === answer);
    }
    return { date, ...meaning(box) };
  });

  function meaning(box) {
    const { code, times, paper } = box;
    const known = Object.hasOwn(CODES, code) ? CODES[code] : null;
    const id = `${code}-${times ? `${times.start}-${times.end}` : ''}`;
    const unknown = { code, kind: 'unknown' };
    const out = { code, kind: 'none' };
    if (!known || Boolean(times) !== (known.kind === 'shift')) {
      const answer = ask({
        id: `code-${id}`, title: `“${named(box)}” on ${on(b => named(b) === named(box)) || 'one day'}`,
        text: 'I don’t know this abbreviation, so check Employee Online and choose what it is.',
        options: [times && { value: 'shift', label: 'A shift' }, { value: 'leave', label: 'Leave, all day' }, { value: 'none', label: 'Leave it out' }].filter(Boolean),
      });
      if (!answer) return unknown;
      if (answer === 'none') return out;
      return answer === 'leave' ? { code, kind: 'allDay', title: 'Leave' } : { code, kind: 'shift', shift: overnight(times) ? 'night' : 'day', times, title: `${code} shift` };
    }
    const day = { code, kind: known.kind, ...(known.kind === 'shift' && { shift: known.shift, times, title: known.title }) };
    if (!known.looks(paper)) {
      const answer = ask({
        id: `colour-${id}-${paper.join('-')}`, title: `${named(box)} isn’t ${known.colour} on ${on(b => named(b) === named(box) && !known.looks(b.paper)) || 'one day'}`,
        text: 'It usually is. It could be cancelled, or not definite yet, so check it on Employee Online.',
        options: [{ value: 'same', label: 'It’s right' }, { value: 'none', label: 'Leave it out' }],
      });
      if (answer !== 'same') return answer ? out : unknown;
    }
    if (times && !seen.includes(timesKey(box))) {
      const answer = ask({
        id: `times-${timesKey(box)}`, title: `${known.title}, ${timeRange(times)}`,
        text: `I haven’t seen these times from you before. Check them on your screenshot: ${on(b => named(b) === named(box)) || 'the day you just answered'}.`,
        options: [{ value: 'same', label: 'They’re right' }, { value: 'none', label: 'They’re wrong, so leave it out' }],
      });
      if (answer === 'none') return out;   // until it's answered the shift is shown, but can't be saved
    }
    return day;
  }

  days.forEach((day, i) => {
    const next = days[i + 1];
    if (day.kind !== 'shift' || next?.kind !== 'shift' || !overnight(day.times) || minutes(day.times.end) <= minutes(next.times.start)) return;
    ask({
      id: `clash-${day.date}-${named(day)}-${named(next)}`, date: next.date, options: CHECKED, title: 'Two shifts that overlap',
      text: `The one on ${dayAndDate(day.date)} ends at ${clockTime(day.times.end)} on ${dayAndDate(next.date)}, and the next starts at ${clockTime(next.times.start)}.`,
    });
  });

  if (missed.length) notes.push(`You left out ${list(missed.map(dayAndDate))}. If there’s a shift there, add it to your calendar yourself.`);
  if (addDays(dates.at(-1), 1) < today) notes.push(`This roster finished on ${dayAndDate(dates.at(-1))}.`);

  // The same question can come up on several days
  const asked = questions.filter((q, i) => questions.findIndex(other => other.id === q.id) === i);
  return { days, questions: asked, notes, leftOut: leftOutOf(days), otherWard: false, ready: asked.every(q => q.answer) };
}
