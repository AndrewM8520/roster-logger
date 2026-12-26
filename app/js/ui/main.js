import { findRow, readRoster, RosterError } from '../core/roster.js';
import { review } from '../core/review.js';
import { compare, plan, verify, REMINDER } from '../core/events.js';
import { TIMES } from '../core/codes.js';
import { dayAndDate, shortDate } from '../core/dates.js';
import { openPdf } from '../services/pdf.js';
import * as google from '../services/google.js';
import { loadSettings, saveSettings } from '../services/settings.js';
import { h } from './dom.js';

const app = document.getElementById('app');
const status = document.getElementById('status');

const settings = loadSettings();
const fresh = () => ({
  busy: '', problem: '', suggestions: [],
  fileName: '', pages: null, pdf: null, roster: null, row: null, pictures: null, answers: {},
  calendar: null, existing: null, calendarAnswers: {}, result: null,
});
let state = fresh();

function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}
const clockTime = text => {
  const [hour, minute] = text.split(':').map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
};
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function set(change) {
  state = { ...state, ...change };
  render();
}

// Shows one thing happening at a time, and turns any failure into words on the page
async function during(busy, work) {
  if (state.busy) return;
  set({ busy, problem: '', suggestions: [] });
  try { await work(); } catch (error) {
    if (!(error instanceof RosterError || error instanceof google.GoogleError)) console.error(error);
    const known = error instanceof RosterError || error instanceof google.GoogleError;
    state.problem = known ? error.message : 'Something went wrong, and nothing more has been saved. Reload the page and try again.';
  }
  set({ busy: '' });
  if (state.problem) document.getElementById('problem')?.focus();
}

// ------------------------------------------------------------------ what the buttons do

const chooseFile = file => during('Reading the roster', async () => {
  state.pdf?.close();
  state = { ...fresh(), busy: state.busy };
  const pdf = await openPdf(file);
  state.pdf = pdf;
  state.fileName = file.name;
  state.roster = readRoster(pdf.pages, today());
  await useName();
});

async function useName() {
  const { row, problem, suggestions } = findRow(state.roster, settings.name);
  if (!row) { Object.assign(state, { row: null, problem, suggestions }); return; }
  saveSettings(settings);
  Object.assign(state, { row, answers: {}, calendarAnswers: {}, pictures: await state.pdf.pictures(row) });
}
const tryName = () => during('Finding your row', useName);

const look = async () => {
  state.calendar = await google.findCalendar();
  if (state.calendar && !settings.location) settings.location = state.calendar.location;
  state.existing = state.calendar ? await google.listEvents(state.calendar, state.roster.dates) : [];
  state.calendarAnswers = {};
};
// Google's window only opens straight from a tap, so signing in comes before anything else
const connect = () => {
  const signedIn = google.signIn();
  return during('Looking at your calendar', async () => { await signedIn; await look(); });
};

const save = () => {
  const { days } = currentReview();
  const { actions, ready } = currentComparison(days);
  if (!ready || !actions.length) return undefined;
  return during('Saving', async () => {
    try {
      state.calendar ??= await google.makeCalendar(settings.location);
      await google.save(state.calendar, actions, done => { status.textContent = `Saved ${done} of ${actions.length}`; });
      const missing = await readBack(actions);
      Object.assign(state, { result: { actions, missing } });
    } catch (error) {
      if (!google.signedIn()) state.existing = null;   // so the button offers to connect again
      throw error;
    }
  });
};

// Google can take a moment to show a change, so a mismatch gets a second and third look
async function readBack(actions) {
  let missing;
  for (const wait of [0, 1000, 2500]) {
    await new Promise(resolve => setTimeout(resolve, wait));
    state.existing = await google.listEvents(state.calendar, state.roster.dates);
    missing = verify(actions, state.existing);
    if (!missing.length) break;
  }
  return missing;
}

const tryAgain = () => during('Looking at your calendar', async () => { state.result = null; await look(); });
const startAgain = () => { state.pdf?.close(); state = fresh(); render(); window.scrollTo(0, 0); };

// ------------------------------------------------------------------------------- screens

const currentReview = () => review(state.roster, state.row, state.answers, today());
const currentComparison = days => compare(plan(days, settings.location.trim()), state.existing, state.roster.dates, state.calendarAnswers);

function render() {
  const focused = document.activeElement?.id;
  app.replaceChildren(...[state.result ? resultScreen() : [startForm(), state.row && reviewScreen()]].flat(Infinity).filter(Boolean));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  status.textContent = state.busy;
}

const problemBox = () => state.problem && h('div', { class: 'problem', id: 'problem', tabindex: '-1' },
  h('p', {}, state.problem),
  state.suggestions.length > 0 && h('p', {}, 'Did you mean ', state.suggestions.map(name =>
    h('button', { class: 'small', type: 'button', onclick: () => { settings.name = name; tryName(); } }, name))));

function startForm() {
  const field = (key, label, hint, props) => h('div', { class: 'field' },
    h('label', { for: key }, label),
    h('input', {
      id: key, type: 'text', value: settings[key], autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-describedby': `${key}-hint`,
      oninput: event => { settings[key] = event.target.value; }, ...props,
    }),
    h('p', { class: 'hint', id: `${key}-hint` }, hint));

  return h('section', { class: 'start', 'aria-label': 'Your roster' },
    field('name', 'Your name on the roster', 'Surname, then initial, like WATTLE K.', { onchange: () => { if (state.roster) tryName(); } }),
    field('location', 'Where you work', 'Optional. It goes on each shift.', { autocapitalize: 'words', onchange: () => saveSettings(settings) }),
    h('label', { class: `file${state.busy ? ' waiting' : ''}${state.row ? ' again' : ''}` },
      h('input', { id: 'file', type: 'file', accept: 'application/pdf,.pdf', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseFile(file); } }),
      h('span', {}, state.busy === 'Reading the roster' ? 'Reading the roster' : state.fileName ? 'Choose a different roster' : 'Choose the roster PDF')),
    state.fileName && h('p', { class: 'hint' }, state.fileName),
    !state.row && problemBox(),
    !state.fileName && h('p', { class: 'hint' }, 'The roster is read on this device and isn’t uploaded. You’ll see your shifts before anything goes in your calendar.'));
}

function reviewScreen() {
  const checked = review(state.roster, state.row, state.answers, today());
  const comparison = checked.ready && state.existing ? currentComparison(checked.days) : null;
  const { dates } = state.roster;
  return [
    h('section', { 'aria-labelledby': 'roster-title' },
      h('h2', { id: 'roster-title' }, `${dayAndDate(dates[0])} to ${dayAndDate(dates.at(-1))}`),
      h('figure', { class: 'row-picture' },
        picture(state.pictures.name, `The name on the row: ${state.row.name}`),
        state.pictures.weeks.map((canvas, i) => picture(canvas, `Week ${i + 1} of your row, as printed`)),
        h('figcaption', {}, `Your row on page ${state.row.page}, as printed`))),
    questionList(checked.questions, 'Check before saving', (id, value) => set({ answers: { ...state.answers, [id]: value }, calendarAnswers: {} })),
    comparison && questionList(comparison.questions, 'Your calendar is different', (id, value) => set({ calendarAnswers: { ...state.calendarAnswers, [id]: value } })),
    fortnight(checked.days, comparison),
    footnotes(checked),
    saveBar(checked, comparison),
  ];
}

function picture(canvas, label) {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  return canvas;
}

function questionList(questions, heading, onAnswer) {
  if (!questions.length) return null;
  const left = questions.filter(q => !q.answer).length;
  return h('section', { class: 'questions' },
    h('h2', {}, left ? `${heading}: ${count(left, 'thing')}` : `${heading}: all done`),
    questions.map(q => h('fieldset', { class: q.answer ? 'question answered' : 'question', 'data-question': q.id },
      h('legend', {}, q.title),
      h('p', {}, q.text),
      h('div', { class: 'options' }, q.options.map(option => {
        const id = `${q.id}-${option.value}`;
        const only = q.options.length === 1;
        return h('label', { for: id }, h('input', {
          id, type: only ? 'checkbox' : 'radio', name: q.id, value: option.value, checked: q.answer === option.value,
          onchange: event => onAnswer(q.id, event.target.checked ? option.value : null),
        }), option.label);
      })))));
}

const STATES = { new: 'To add', update: 'To change', remove: 'To remove', same: 'In calendar', left: 'Left as is', ask: 'Check' };

// One line for each date, with a bar from midnight to midnight. A night shift carries over
// onto the next line, the way it does in real life.
function fortnight(days, comparison) {
  return h('section', { class: 'fortnight', 'aria-labelledby': 'shifts-title' },
    h('h2', { id: 'shifts-title' }, 'What I read'),
    h('div', { class: 'scale', 'aria-hidden': 'true' }, h('span', {}, 'midnight'), h('span', {}, 'midday'), h('span', {}, 'midnight')),
    h('ol', {}, days.map((day, i) => {
      const before = days[i - 1];
      const note = comparison?.states.get(day.date);
      const times = day.kind === 'shift' ? `${clockTime(TIMES[day.shift].start)} to ${clockTime(TIMES[day.shift].end)}` : day.kind === 'allDay' ? 'All day' : '';
      const what = day.title ?? (day.kind === 'unknown' ? 'Not sure' : day.code ? 'Left out' : '');
      return h('li', { class: `${day.kind}${note === 'ask' ? ' unknown' : ''}`, 'data-date': day.date },
        h('span', { class: 'date' }, dayAndDate(day.date)),
        h('span', { class: 'bar', 'aria-hidden': 'true' },
          before?.kind === 'shift' && before.shift === 'night' && h('i', { class: 'night morning' }),
          day.kind === 'shift' && h('i', { class: day.shift }),
          day.kind === 'allDay' && h('i', { class: 'leave' })),
        h('span', { class: 'what' }, what && h('b', {}, what), times && ` ${times}`),
        day.code && h('span', { class: 'code' }, h('span', { class: 'hidden-text' }, 'on the roster: '), day.code),
        note && h('span', { class: 'note' }, STATES[note]));
    })));
}

function footnotes({ leftOut, notes }) {
  const lines = [
    ...leftOut.map(({ code, dates }) => `${code} isn’t put in the calendar (${dates.map(shortDate).join(', ')}).`),
    ...notes,
  ];
  return lines.length > 0 && h('ul', { class: 'notes' }, lines.map(line => h('li', {}, line)));
}

function saveBar(checked, comparison) {
  const shifts = checked.days.filter(d => d.kind === 'shift').length;
  const leave = checked.days.filter(d => d.kind === 'allDay').length;
  const summary = [shifts && count(shifts, 'shift'), leave && `${count(leave, 'day')} of leave`].filter(Boolean).join(' and ') || 'No shifts';
  const button = (label, onclick, off) => h('button', { id: 'go', class: 'main', type: 'button', disabled: Boolean(off || state.busy), onclick }, state.busy || label);

  let content;
  if (!checked.ready) content = [h('p', {}, 'Answer everything marked in yellow first.'), button('Connect Google Calendar', null, true)];
  else if (!google.isSetUp()) content = [h('p', {}, 'Google Calendar isn’t set up for this site yet, so shifts can be checked but not saved.')];
  else if (!comparison) content = [h('p', {}, `${summary}. Nothing is saved until the next step.`), button('Connect Google Calendar', connect)];
  else if (!comparison.ready) content = [h('p', {}, 'Answer the questions about your calendar first.'), button('Save to calendar', null, true)];
  else if (!comparison.actions.length) content = [h('p', {}, 'There’s nothing to add. Your calendar already has this roster.'), h('button', { type: 'button', onclick: startAgain }, 'Do another roster')];
  else {
    const doing = how => comparison.actions.filter(a => a.how === how).length;
    const words = [[doing('insert'), 'to add'], [doing('update'), 'to change'], [doing('delete'), 'to remove']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ');
    content = [h('p', {}, `${words}, in ${state.calendar ? `“${state.calendar.name}”` : 'a new calendar called “Work shifts”'}.`), button('Save to calendar', save)];
  }
  return h('section', { class: 'save', 'aria-label': 'Save' }, problemBox(), content);
}

function resultScreen() {
  const { actions, missing } = state.result;
  const good = actions.filter(a => !missing.includes(a));
  const items = list => h('ul', { class: 'saved' }, list.map(a => h('li', {}, a.how === 'delete' ? `Removed: ${a.title}` : a.title)));
  if (missing.length) {
    return [h('section', { class: 'result' },
      h('div', { class: 'problem', id: 'problem', tabindex: '-1' },
        h('h2', {}, `${count(missing.length, 'thing')} didn’t save`),
        h('p', {}, 'I read your calendar back and these don’t match the roster:'), items(missing)),
      good.length > 0 && [h('p', {}, 'These are fine:'), items(good)],
      problemBox(),
      h('button', { class: 'main', type: 'button', disabled: Boolean(state.busy), onclick: tryAgain }, state.busy || 'Try those again'))];
  }
  return [h('section', { class: 'result' },
    h('h2', {}, 'Saved and checked'),
    h('p', {}, `I read “${state.calendar.name}” back and it matches the roster. Shifts have a reminder ${REMINDER} minutes before.`),
    items(good),
    h('p', { class: 'hint' }, 'If you swap a shift, change it in Google Calendar. The app won’t undo it without asking.'),
    h('button', { type: 'button', onclick: startAgain }, 'Do another roster'))];
}

// A file dropped anywhere on the page works too
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file) chooseFile(file);
});

render();
