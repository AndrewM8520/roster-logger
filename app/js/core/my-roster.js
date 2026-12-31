// The schedule the Employee Online version keeps: a day for each date it knows about. A date
// that isn't there means nobody has said, which is never shown as a day off.
import { TIMES, overnight, runsInto, timeRange, timesOf } from './codes.js';
import { addDays, clockTime, dayAndDate, isoDate, weekday } from './dates.js';
import { CHECKED, asker } from './questions.js';

export const empty = () => ({ days: {}, times: [] });
const KINDS = ['shift', 'allDay', 'none', 'unknown'];
const MOST_DAYS = 4000;   // about ten years

export const dayTitle = day => (day.kind === 'unknown' ? 'Not sure yet' : day.kind === 'none' ? (day.code === 'DO' ? 'Day off' : 'No shift') : day.title);
export const dayWords = day => (day.kind === 'shift' ? `${day.title}, ${timeRange(day.times)}` : dayTitle(day));

// What's kept for a day that was read off a screenshot
export function entryFor({ kind, code, shift, times, title, missed }) {
  if (missed) return { kind: 'unknown', code: '' };
  if (kind === 'shift') return { kind, code, shift, title, times: { start: times.start, end: times.end } };
  return kind === 'allDay' ? { kind, code, title } : { kind, code };
}

// What's kept for a day that was set by hand
export function entryByHand({ kind, shift, title, start, end }) {
  if (kind !== 'shift') return { kind, code: '', ...(kind === 'allDay' && { title: 'Leave' }), byHand: true };
  const times = { start, end };
  return { kind, code: '', shift: shift ?? (overnight(times) ? 'night' : 'day'), title, times, byHand: true };
}

const same = (a, b) => a.kind === b.kind && (a.kind === 'none' || a.title === b.title)
  && (a.kind !== 'shift' || timeRange(a.times) === timeRange(b.times));

// Compares a new screenshot with what's saved. Rosters get reissued, so a day that came from an
// older screenshot is changed, and listed. A day set by hand is a swap, so it's asked about.
// A day that couldn't be read this time is a question mark, whatever was there: it may have changed.
export function compareDays(days, saved, answers = {}) {
  const { questions, ask } = asker(answers);
  const states = new Map();
  const before = new Map();
  const changes = {};
  for (const day of days) {
    const { date } = day;
    const wanted = entryFor(day);
    const there = saved[date];
    if (!there) { changes[date] = wanted; states.set(date, 'new'); }
    else if (same(wanted, there)) { changes[date] = wanted; states.set(date, 'same'); }
    else if (there.byHand) {
      const answer = ask({
        id: `mine-${date}`, date, title: `You changed ${dayAndDate(date)} to: ${dayWords(there)}`, text: day.missed ? 'I couldn’t read that day on this screenshot.' : `The screenshot has: ${dayWords(wanted)}.`,
        options: [{ value: 'keep', label: 'Keep my change' }, { value: 'roster', label: day.missed ? 'Show a question mark' : 'Use the screenshot' }],
      });
      if (answer === 'roster') changes[date] = wanted;
      if (answer) before.set(date, there);
      states.set(date, answer ? (answer === 'roster' ? 'update' : 'left') : 'ask');
    } else { changes[date] = wanted; states.set(date, 'update'); before.set(date, there); }
  }

  // Two shifts that overlap where this roster meets what was there. Inside one screenshot, the
  // reading asks about it.
  const after = { ...saved, ...changes };
  const read = new Set(days.filter(d => states.get(d.date) !== 'left' && states.get(d.date) !== 'ask').map(d => d.date));
  for (const date of [addDays(days[0].date, -1), ...days.map(d => d.date)]) {
    const next = addDays(date, 1);
    if (!runsInto(after[date], after[next]) || (read.has(date) && read.has(next))) continue;
    ask({
      id: `meets-${date}-${dayWords(after[date])}-${dayWords(after[next])}`, date: next, options: CHECKED, title: 'Two shifts that overlap',
      text: `The one on ${dayAndDate(date)} ends at ${clockTime(after[date].times.end)} on ${dayAndDate(next)}, and the next starts at ${clockTime(after[next].times.start)}.`,
    });
  }
  return { questions, states, before, changes, ready: questions.every(q => q.answer) };
}

// The shift that's on now, or the next one. missing is the first day before it that nobody has
// said anything about, because then there could be an earlier one. With no shift to come, it's only
// missing, or null if every day up to the end is known. also is a shift that starts before it ends.
export function nextShift(days, { date: today, time }) {
  const now = `${today} ${time}`;
  let missing = null;
  const last = Object.keys(days).sort().at(-1) ?? '';
  for (let date = addDays(today, -1); date <= last; date = addDays(date, 1)) {
    const day = days[date];
    if ((!day || day.kind === 'unknown') && date >= today) missing ??= date;
    if (day?.kind !== 'shift') continue;
    const { start, end } = timesOf(day);
    if (`${overnight(day.times) ? addDays(date, 1) : date} ${end}` > now) return { date, day, on: `${date} ${start}` <= now, missing, also: runsInto(day, days[addDays(date, 1)]) ? days[addDays(date, 1)] : null };
  }
  return missing ? { missing } : null;
}

// The last date the rosters reach, for saying when the next screenshot is needed. A day set by hand
// months ahead doesn't count, because nobody has said anything about the days before it.
export function savedUpTo(days) {
  const known = date => date && days[date] && days[date].kind !== 'unknown';
  let last = Object.keys(days).filter(date => known(date) && !days[date].byHand).sort().at(-1) ?? null;
  while (last && known(addDays(last, 1))) last = addDays(last, 1);
  return last;
}

// The times this person's day or night shifts usually have, for filling in one by hand
export function usualTimes(days, shift, title) {
  const found = new Map();
  for (const date of Object.keys(days).sort()) {
    const day = days[date];
    if (day.kind === 'shift' && day.title === title) found.set(timeRange(day.times), { times: day.times, n: (found.get(timeRange(day.times))?.n ?? 0) + 1 });
  }
  return [...found.values()].sort((a, b) => b.n - a.n)[0]?.times ?? TIMES[shift];
}

// The weeks to show for a month like '2027-01', from Monday to Sunday
export function weeksOf(month) {
  let date = `${month}-01`;
  while (weekday(date) !== 'MON') date = addDays(date, -1);
  const weeks = [];
  while (!weeks.length || date.slice(0, 7) === month) weeks.push(Array.from({ length: 7 }, () => { const day = date; date = addDays(date, 1); return day; }));
  return weeks;
}
export const addMonths = (month, n) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);

const isTime = text => typeof text === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
const isDate = text => /^20\d\d-\d\d-\d\d$/.test(text) && isoDate(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8))) === text;
const words = (text, most) => typeof text === 'string' && text.length <= most;

// A backup is a file, so it could have anything in it. Only what this app would have written gets
// through, copied piece by piece. null if any of it is wrong, because half a roster is worse than none.
export function cleanData(raw) {
  if (!raw || typeof raw !== 'object' || !raw.days || typeof raw.days !== 'object' || Array.isArray(raw.days) || !Array.isArray(raw.times)) return null;
  const dates = Object.keys(raw.days);
  if (dates.length > MOST_DAYS || raw.times.length > 200 || !raw.times.every(t => words(t, 40))) return null;
  const days = {};
  for (const date of dates) {
    const day = raw.days[date];
    if (!isDate(date) || !day || !KINDS.includes(day.kind) || !words(day.code, 20)) return null;
    const clean = { kind: day.kind, code: day.code };
    if (day.kind === 'shift' || day.kind === 'allDay') {
      if (!words(day.title, 40) || !day.title) return null;
      clean.title = day.title;
    }
    if (day.kind === 'shift') {
      if (!isTime(day.times?.start) || !isTime(day.times?.end) || !['day', 'night'].includes(day.shift)) return null;
      Object.assign(clean, { shift: day.shift, times: { start: day.times.start, end: day.times.end } });
    }
    if (day.byHand === true) clean.byHand = true;
    days[date] = clean;
  }
  return { days, times: [...raw.times] };
}
