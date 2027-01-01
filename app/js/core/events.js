// Calendar events: what a day turns into, how it compares with what's already in the
// calendar, and whether what was saved is what was meant.
import { timesOf } from './codes.js';
import { addDays, clockTime, dayAndDate } from './dates.js';
import { asker } from './questions.js';
import { list } from './words.js';

export const TIMEZONE = 'Australia/Sydney';
export const REMINDER = 30;   // minutes

// One event for each date, always with the same id. Google refuses a second event with an
// id it already has, so saving twice can't make a double.
const PREFIX = 'rl';
export const eventId = date => PREFIX + date.replaceAll('-', '');
const dateOf = id => {
  const [, y, m, d] = id.match(/^rl(\d{4})(\d\d)(\d\d)$/) ?? [];
  return y ? `${y}-${m}-${d}` : null;
};

export function eventFor(day, location = '') {
  const event = {
    id: eventId(day.date), status: 'confirmed', summary: day.title,
    description: `${day.title}${day.requested ? ' (requested)' : ''}\nOn the roster: ${day.code}`,
  };
  if (day.kind === 'allDay') {
    return { ...event, start: { date: day.date }, end: { date: addDays(day.date, 1) }, reminders: { useDefault: false, overrides: [] } };
  }
  const { start, end } = timesOf(day);
  const at = (date, time) => ({ dateTime: `${date}T${time}:00`, timeZone: TIMEZONE });
  return {
    ...event, ...(location && { location }),
    start: at(day.date, start), end: at(end <= start ? addDays(day.date, 1) : day.date, end),
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: REMINDER }] },
  };
}

export const plan = (days, location) => days.filter(d => d.kind === 'shift' || d.kind === 'allDay').map(d => eventFor(d, location));

// Google is asked for Sydney times, so the first 16 characters are the time on the clock
const clock = when => (when?.date ?? when?.dateTime?.slice(0, 16) ?? '');
const same = (a, b) => a.summary === b.summary && clock(a.start) === clock(b.start) && clock(a.end) === clock(b.end);

export function describe(event) {
  if (!event.start) return event.summary ?? 'an event';
  const start = clock(event.start);
  const time = text => clockTime(text.slice(11));
  const when = event.start.date ? 'all day' : `${time(start)} to ${time(clock(event.end))}`;
  return `${event.summary || 'Untitled'}, ${dayAndDate(start.slice(0, 10))}, ${when}`;
}

// Compares the plan with the calendar. Swaps get made in the calendar by hand, so anything
// that differs is asked about and nothing there is changed without an answer.
export function compare(planned, existing, dates, answers = {}) {
  const { questions, ask } = asker(answers);
  const states = new Map();
  const actions = [];
  const final = new Map(existing.filter(e => e.status !== 'cancelled').map(e => [e.id, e]));
  const found = new Map(existing.map(e => [e.id, e]));
  const wanted = [];

  for (const event of planned) {
    const date = dateOf(event.id);
    const there = found.get(event.id);
    if (!there) wanted.push({ event, how: 'insert' });
    else if (there.status === 'cancelled') {
      const answer = ask({
        id: `deleted-${event.id}`, date, title: `You deleted ${describe(event)}`, text: 'It’s still on the roster.',
        options: [{ value: 'leave', label: 'Leave it out' }, { value: 'add', label: 'Add it again' }],
      });
      if (answer === 'add') wanted.push({ event, how: 'update' });
      else states.set(date, answer ? 'left' : 'ask');
    } else if (same(event, there)) states.set(date, 'same');
    else {
      const answer = ask({
        id: `changed-${event.id}`, date, title: `Your calendar has ${describe(there)}`, text: `The roster has ${describe(event)}.`,
        options: [{ value: 'keep', label: 'Keep my calendar' }, { value: 'roster', label: 'Use the roster' }],
      });
      if (answer === 'roster') { final.delete(event.id); wanted.push({ event, how: 'update' }); }
      else states.set(date, answer ? 'left' : 'ask');
    }
  }

  const plannedIds = new Set(planned.map(e => e.id));
  for (const event of [...final.values()]) {
    const date = dateOf(event.id);
    if (!date || !dates.includes(date) || plannedIds.has(event.id)) continue;
    const answer = ask({
      id: `extra-${event.id}`, date, title: `Your calendar has ${describe(event)}`, text: 'It isn’t on this roster.',
      options: [{ value: 'keep', label: 'Keep it' }, { value: 'remove', label: 'Remove it' }],
    });
    if (answer === 'remove') { final.delete(event.id); actions.push({ how: 'delete', id: event.id, title: describe(event) }); }
    states.set(date, answer ? (answer === 'remove' ? 'remove' : 'left') : 'ask');
  }

  for (const { event, how } of wanted) {
    const date = dateOf(event.id);
    // An all-day event, like sick leave added by hand, is in the way of a shift that starts that day
    const clashes = !event.start.dateTime ? [] : [...final.values()].filter(e => e.id !== event.id && e.start && (e.start.date
      ? e.start.date <= date && date < e.end.date
      : clock(e.start) < clock(event.end) && clock(event.start) < clock(e.end)));
    if (clashes.length) {
      const answer = ask({
        id: `overlap-${event.id}-${clashes.map(e => e.id).join('-')}`, date, title: `${describe(event)} overlaps something in your calendar`,
        text: `That’s ${list(clashes.map(describe))}.`,
        options: [{ value: 'leave', label: 'Leave it out' }, { value: 'add', label: 'Add it anyway' }],
      });
      if (answer !== 'add') { states.set(date, answer ? 'left' : 'ask'); continue; }
    }
    actions.push({ how, id: event.id, event, title: describe(event) });
    states.set(date, how === 'insert' ? 'new' : 'update');
  }
  return { questions, states, actions, ready: questions.every(q => q.answer) };
}

// What's wrong after saving, going by what the calendar itself says. Empty when it all matches.
export function verify(actions, existing) {
  const found = new Map(existing.map(e => [e.id, e]));
  return actions.filter(({ how, id, event }) => {
    const there = found.get(id);
    const live = there && there.status !== 'cancelled';
    if (how === 'delete') return live;
    const wants = event.reminders.overrides.map(r => r.minutes).join();
    const has = (there?.reminders?.overrides ?? []).map(r => r.minutes).join();
    return !live || !same(event, there) || wants !== has;
  });
}
