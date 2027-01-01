// Pieces of the page that both versions use
import { timeRange, timesOf } from '../core/codes.js';
import { clockTime, dayAndDate, dayName, shortDate } from '../core/dates.js';
import { h } from './dom.js';

const two = n => String(n).padStart(2, '0');
// The date and time on this device's clock
export function rightNow() {
  const now = new Date();
  return { date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, time: `${two(now.getHours())}:${two(now.getMinutes())}` };
}
export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// On a small phone the next question can be a long way off the screen. This goes to it, or to
// the save button if there's nothing left to answer.
export function showNext() {
  const question = document.querySelector('.question:not(.answered)');
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  (question ?? document.getElementById('go'))?.scrollIntoView({ behavior, block: question ? 'start' : 'center' });
  question?.querySelector('input').focus({ preventScroll: true });
}

export const sticker = kind => h('span', { class: `sticker ${kind}`, 'aria-hidden': 'true' }, kind === 'unknown' && '?');
export const stickerFor = day => (day.kind === 'shift' ? day.shift : day.kind === 'allDay' ? 'leave' : day.kind);

export const withJump = (words, left) => h('div', { class: 'jump' },
  h('p', {}, words), left > 0 && h('button', { type: 'button', onclick: showNext }, `${left} to check`));

export function summary(days) {
  const shifts = days.filter(d => d.kind === 'shift').length;
  const leave = days.filter(d => d.kind === 'allDay').length;
  return [shifts && count(shifts, 'shift'), leave && `${count(leave, 'day')} of leave`].filter(Boolean).join(' and ') || 'No shifts';
}

export function picture(canvas, label) {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  return canvas;
}

// off: while something is being saved or looked up, an answer can't change underneath it.
// pictureOf can give each question a picture of what it's about.
export function questionList(questions, heading, onAnswer, { off = false, pictureOf } = {}) {
  if (!questions.length) return null;
  const left = questions.filter(q => !q.answer).length;
  return h('section', { class: 'questions' },
    h('h2', {}, left ? `${heading}: ${count(left, 'thing')}` : `${heading}: all done`),
    questions.map(q => h('fieldset', { class: q.answer ? 'question answered' : 'question', 'data-question': q.id },
      h('legend', {}, q.title),
      h('p', {}, q.text),
      pictureOf?.(q),
      h('div', { class: q.options.length > 2 ? 'options pairs' : 'options' }, q.options.map(option => {
        const id = `${q.id}-${option.value}`;
        const only = q.options.length === 1;
        return h('label', { for: id }, h('input', {
          id, type: only ? 'checkbox' : 'radio', name: q.id, value: option.value, checked: q.answer === option.value, disabled: off,
          onchange: event => onAnswer(q.id, event.target.checked ? option.value : null),
        }), option.label);
      })))));
}

export const inDoubt = (day, comparison) => day.kind === 'unknown' || comparison?.states.get(day.date) === 'ask';

// Every date with its code from the roster underneath, laid out like the printed row so the
// two can be compared. Codes that aren't put in the calendar have no sticker.
export function rosterTable(days, comparison) {
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return h('table', { class: 'calendar', 'aria-labelledby': 'roster-title' },
    h('thead', {}, h('tr', {}, weeks[0].map(day => h('th', { scope: 'col' }, dayName(day.date))))),
    h('tbody', {}, weeks.map(week => h('tr', {}, week.map(day => h('td', { class: inDoubt(day, comparison) ? `${day.kind} doubt` : day.kind, 'data-cell': day.date },
      h('span', { class: 'date' }, String(Number(day.date.slice(8)))),
      day.kind !== 'none' && sticker(stickerFor(day)),
      day.title && h('span', { class: 'hidden-text' }, day.code ? `${day.title}, printed as ` : day.title),
      day.code && h('span', { class: 'code' }, day.code),
      day.times && h('span', { class: 'code' }, clockTime(day.times.start))))))));
}

export function shiftLine(day, note, doubt, more) {
  const times = day.kind === 'shift' ? timeRange(timesOf(day)) : day.kind === 'allDay' ? 'All day' : '';
  const what = day.title ?? (day.kind !== 'unknown' ? 'Not on this roster' : day.code ? `Not sure what ${day.code} is` : 'I can’t read this one');
  return h('li', { class: doubt && 'doubt', 'data-date': day.date },
    sticker(doubt ? 'unknown' : stickerFor(day)),
    h('span', { class: 'what' }, h('b', {}, what), times && h('span', { class: 'times' }, times), more && h('span', { class: 'times' }, more)),
    h('span', { class: 'when' }, h('b', {}, dayAndDate(day.date)), note && h('span', { class: 'note' }, note)));
}

export function footnotes({ leftOut, notes }) {
  const lines = [
    ...leftOut.map(({ code, dates }) => `${code} isn’t put in the calendar (${dates.map(shortDate).join(', ')}).`),
    ...notes,
  ];
  return lines.length > 0 && h('ul', { class: 'notes' }, lines.map(line => h('li', {}, line)));
}
