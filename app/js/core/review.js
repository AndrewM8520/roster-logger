// Works out what each day on one row means, and what has to be asked before any of it can
// go in a calendar. Called again after every answer, so there's no half-answered state.
import { addDays, clockTime, dayAndDate, shortDate } from './dates.js';
import { TIMES, readCode, shiftTimes, shiftTitle } from './codes.js';
import { CHECKED, asker, leftOutOf } from './questions.js';
import { list } from './words.js';

const CHOICES = {
  'icu-day': { kind: 'shift', unit: 'ICU', shift: 'day' },
  'icu-night': { kind: 'shift', unit: 'ICU', shift: 'night' },
  'hdu-day': { kind: 'shift', unit: 'HDU', shift: 'day' },
  'hdu-night': { kind: 'shift', unit: 'HDU', shift: 'night' },
  none: { kind: 'none' },
};
const CODE_OPTIONS = [
  ...Object.entries(CHOICES).filter(([, c]) => c.kind === 'shift').map(([value, c]) => ({ value, label: shiftTitle(c.unit, c.shift) })),
  { value: 'none', label: 'Leave it out' },
];
// The codes and times came from one ward. Another ward's D could start at a different time and
// still add up to the same hours, so nothing else here would notice.
const WARD = [{ value: 'yes', label: 'Yes, they’re right' }, { value: 'no', label: 'No, mine are different' }];

const sums = lists => lists.reduce((totals, hours) => [...new Set(totals.flatMap(t => hours.map(h => t + h)))], [0]);

// newPerson: nobody has said yet, on this device, that the shift times are right for them
export function review(roster, row, answers = {}, today = roster.dates[0], newPerson = false) {
  const { questions, ask } = asker(answers);
  const notes = [];

  const ward = newPerson ? ask({
    id: 'ward', options: WARD, title: 'Are these your shift times?',
    text: `D is ${shiftTimes('day')}, N is ${shiftTimes('night')}, and ^ means HDU instead of ICU. They’re from one ward, and yours could be different.`,
  }) : 'yes';

  const read = row.cells.map(cell => (cell.text ? readCode(cell.text) : { kind: 'none', hours: [0] }));
  const known = sums(read.filter(Boolean).map(meaning => meaning.hours));
  const unknown = read.filter(meaning => !meaning).length;

  const days = roster.dates.map((date, i) => {
    const code = row.cells[i].text;
    if (read[i]) return { date, code, ...read[i] };
    const left = row.hours === null ? null : row.hours - known[0];
    const hint = unknown === 1 && known.length === 1 && left >= 0 && left <= 12
      ? ` Your printed total of ${row.hours} hours counts it as ${left}.` : '';
    const answer = ask({
      id: `code-${date}`, date, options: CODE_OPTIONS,
      title: `“${code}” on ${dayAndDate(date)}`,
      text: `I don’t know this abbreviation, so check the roster and choose what it is.${hint}`,
    });
    if (!answer) return { date, code, kind: 'unknown' };
    const choice = CHOICES[answer];
    return { date, code, ...choice, ...(choice.kind === 'shift' && { title: shiftTitle(choice.unit, choice.shift) }) };
  });

  row.cells.forEach((cell, i) => {
    if (cell.offCentre) {
      ask({
        id: `place-${roster.dates[i]}`, date: roster.dates[i], options: CHECKED,
        title: `“${cell.text}” isn’t squarely under one date`,
        text: `I’ve read it as ${dayAndDate(roster.dates[i])}. Check that’s the right day.`,
      });
    }
  });
  if (row.strays.length) {
    ask({
      id: 'strays', options: CHECKED, title: `There’s something extra by your row: ${list(row.strays.map(s => `“${s}”`))}`,
      text: 'It isn’t under a date, so I haven’t used it.',
    });
  }

  const besideIsCode = Boolean(row.beside && readCode(row.beside));
  if (besideIsCode) {
    ask({
      id: 'beside', options: CHECKED, title: `“${row.beside}” is before the first date on your row`,
      text: `It could be a shift, so I haven’t used it. Check that the roster starts on ${dayAndDate(roster.dates[0])}.`,
    });
  }
  if (row.emptyTwin) {
    ask({
      id: 'twin', options: CHECKED, title: `${row.name} is on this roster twice`,
      text: `The row on page ${row.emptyTwin} is empty, so I’ve used the one on page ${row.page}. Check it’s you, and not someone with the same name.`,
    });
  }
  if (row.hours === null) {
    ask({ id: 'hours', options: CHECKED, title: 'There’s no total for your hours', text: 'I normally add your shifts up and compare. Check each one yourself this time.' });
  } else if (!days.some(day => day.kind === 'unknown')) {
    // An answered code counts as the shift it was said to be. One that was left out could have
    // been worth anything up to a shift, so the total only has to be within reach.
    const answered = days.filter((_, i) => !read[i]);
    const total = known[0] + 12 * answered.filter(day => day.kind === 'shift').length;
    const slack = 12 * answered.filter(day => day.kind === 'none').length;
    const adds = known.some(sum => {
      const over = row.hours - (sum - known[0] + total);
      return over >= 0 && over <= slack;
    });
    if (!adds) {
      ask({
        // The totals are in the id, so a different mismatch is a different question
        id: `hours-${total}-${row.hours}`, options: CHECKED, title: `Your hours don’t add up: ${total}, but the roster says ${row.hours}`,
        text: 'Either I’ve misread a day or the roster has a mistake in it. Check each day.',
      });
    }
  }

  const wrong = roster.totals ? wrongTotals(roster) : [];
  if (wrong.length) {
    ask({
      id: 'totals', options: CHECKED, title: `The staff numbers don’t match on ${list(wrong.map(w => shortDate(w.date)))}`,
      text: `${wrong.map(w => `On ${shortDate(w.date)} the roster says ${w.printed} ${w.shift} shifts and I count ${w.counted}.`).join(' ')} It may be the roster’s mistake, but check your own days.`,
    });
  }
  if (!roster.totals) notes.push('This roster has no staff numbers at the top, so I couldn’t use them as a second check.');
  if (roster.skippedPages.length) {
    ask({
      id: 'pages', options: CHECKED, title: `I couldn’t read page ${list(roster.skippedPages.map(String))}`,
      text: 'It has no dates along the top. Check there’s nothing on it for you.',
    });
  }

  days.forEach((day, i) => {
    const next = days[i + 1];
    if (day.kind === 'shift' && day.shift === 'night' && next?.kind === 'shift' && next.shift === 'day') {
      ask({
        id: `clash-${day.date}-${day.code}-${next.code}`, date: next.date, options: CHECKED,
        title: `A day shift straight after a night shift`,
        text: `The night on ${dayAndDate(day.date)} ends at ${clockTime(TIMES.night.end)} on ${dayAndDate(next.date)}, and that day shift starts at ${clockTime(TIMES.day.start)}.`,
      });
    }
  });

  if (roster.blankPages.length) notes.push(`There’s nothing I can read on page ${list(roster.blankPages.map(String))}. If it isn’t blank on paper, check it for your name.`);
  if (row.beside && !besideIsCode) notes.push(`“${row.beside}” is written beside your name.`);
  if (addDays(roster.dates.at(-1), 1) < today) notes.push(`This roster finished on ${dayAndDate(roster.dates.at(-1))}.`);

  return {
    days, questions, notes, leftOut: leftOutOf(days),
    otherWard: ward === 'no',
    ready: ward === 'yes' && questions.every(q => q.answer),
  };
}

// Counts everyone's shifts and compares them with the numbers at the top of the roster. If a
// column had been read as the wrong date, this would show it. The senior staff on the page
// with the numbers aren't part of them.
export function wrongTotals({ dates, rows, totals }) {
  const staff = rows.filter(row => row.page !== totals.page);
  return dates.flatMap((date, i) => ['day', 'night'].flatMap(shift => {
    const counted = staff.filter(row => row.cells[i].text && readCode(row.cells[i].text)?.shift === shift).length;
    const printed = totals[shift][i];
    return counted === printed ? [] : [{ date, shift, printed, counted }];
  }));
}
