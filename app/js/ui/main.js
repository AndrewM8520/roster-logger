import { findRow, readRoster, RosterError } from '../core/roster.js';
import { review } from '../core/review.js';
import { compare, eventId, plan, verify, REMINDER } from '../core/events.js';
import { dateRange } from '../core/dates.js';
import * as google from '../services/google.js';
import { loadSettings, saveSettings } from '../services/settings.js';
import { h } from './dom.js';
import { count, footnotes, inDoubt, picture, questionList, rightNow, rosterTable, shiftLine, showNext, summary, withJump } from './parts.js';

const app = document.getElementById('app');
const status = document.getElementById('status');

const reading = import('../services/pdf.js');
reading.catch(() => {});   // reported when a file is chosen

const settings = loadSettings();
const newPerson = settings.ward !== 'yes';   // decided once, so the question doesn't vanish as it's answered
const fresh = () => ({
  busy: '', problem: '', suggestions: [], changing: false,
  fileName: '', pages: null, pdf: null, roster: null, row: null, pictures: null, answers: {},
  calendar: null, newCalendar: false, existing: null, calendarAnswers: {}, result: null,
});
let state = fresh();

const say = words => {
  status.textContent = words;
  const button = document.getElementById('go');
  if (button) button.textContent = words;
};

function set(change) {
  Object.assign(state, change);   // the same object, so work that's under way isn't left holding an old one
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
  else if (document.activeElement === document.body) document.querySelector('h2')?.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ what the buttons do

const chooseFile = file => during('Reading the roster', async () => {
  state.pdf?.close();
  state = { ...fresh(), busy: state.busy };
  const { openPdf } = await reading;
  const pdf = await openPdf(file);
  state.pdf = pdf;
  state.fileName = file.name;
  state.roster = readRoster(pdf.pages, rightNow().date);
  await useName();
});

async function useName() {
  const { row, problem, suggestions } = findRow(state.roster, settings.name);
  if (!row) { Object.assign(state, { row: null, problem, suggestions }); return; }
  saveSettings(settings);
  Object.assign(state, { row, changing: false, answers: {}, calendarAnswers: {}, pictures: await state.pdf.pictures(row) });
}
const tryName = () => during('Finding your row', useName);

const look = async () => {
  state.existing = null;   // if this fails, what was there before doesn't count any more
  state.calendar = await google.findCalendar();
  if (state.calendar && !settings.location) settings.location = state.calendar.location;
  state.existing = state.calendar ? await google.listEvents(state.calendar, state.roster.dates) : [];
  state.calendarAnswers = {};
};
const lookAfter = first => during('Looking at your calendar', async () => { await first; state.result = null; await look(); })
  .then(() => { if (!state.problem) showNext(); });
// Google's window only opens straight from a tap, so signing in comes before anything else
const connect = () => lookAfter(google.signIn());
const tryAgain = () => lookAfter();

const save = () => {
  if (state.busy) return undefined;
  const { days } = currentReview();
  const agreed = currentComparison(days);
  if (!agreed.ready || !agreed.actions.length) return undefined;
  return during('Saving', async () => {
    try {
      if (!state.calendar) {
        // Another tab or phone could have made one since, and two would mean every shift twice
        await look();
        const now = state.calendar && currentComparison(days);
        if (now && (!now.ready || now.actions.length !== agreed.actions.length)) return;   // it isn't what was agreed to, so show it first
      }
      if (!state.calendar) Object.assign(state, { calendar: await google.makeCalendar(settings.location), existing: [], newCalendar: true });
      const { actions, states } = currentComparison(days);
      const left = [...states.values()].filter(how => how === 'left').length;
      await google.save(state.calendar, actions, done => say(`Saving ${done} of ${actions.length}`));
      say('Checking your calendar');
      const missing = await readBack(actions);
      Object.assign(state, { result: { actions, missing, days, left } });
    } catch (error) {
      // Some of it could have been saved, so the calendar has to be looked at again before anything else
      state.existing = null;
      throw error;
    }
  }).then(() => { if (state.result) window.scrollTo(0, 0); else if (!state.problem) showNext(); });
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

const startAgain = () => { state.pdf?.close(); state = fresh(); render(); window.scrollTo(0, 0); };

// ------------------------------------------------------------------------------- screens

const currentReview = () => review(state.roster, state.row, { ...state.answers, ward: settings.ward }, rightNow().date, newPerson);
const currentComparison = days => compare(plan(days, settings.location.trim()), state.existing, state.roster.dates, state.calendarAnswers);

function render() {
  const focused = document.activeElement?.id;
  app.replaceChildren(...[state.result ? resultScreen() : [state.row && !state.changing ? chosen() : startForm(), state.row && reviewScreen()]].flat(Infinity).filter(Boolean));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  status.textContent = state.busy;
  app.dataset.busy = state.busy;
  document.body.classList.toggle('open', Boolean(state.row));
}

const problemBox = () => state.problem && h('div', { class: 'problem', id: 'problem', tabindex: '-1' },
  h('p', {}, state.problem),
  state.suggestions.length > 0 && h('p', {}, 'Did you mean ', state.suggestions.map(name =>
    h('button', { type: 'button', onclick: () => { settings.name = name; tryName(); } }, name))));

// Once a roster is open the form folds down to one line, so the shifts are at the top
const chosen = () => h('section', { class: 'chosen', 'aria-label': 'Your roster' },
  h('p', {}, h('b', {}, state.row.name), h('span', { class: 'hint' }, [settings.location.trim(), state.fileName].filter(Boolean).join(', '))),
  // Not straight into a box, or a phone's keyboard would cover the button for choosing another file
  h('button', { id: 'change', type: 'button', disabled: Boolean(state.busy), onclick: () => { set({ changing: true }); document.getElementById('details').focus(); } }, 'Change'));

function startForm() {
  const field = (key, label, hint, props) => h('div', { class: 'field' },
    h('label', { for: key }, label),
    h('input', {
      id: key, type: 'text', value: settings[key], autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': `${key}-hint`,
      onkeydown: event => { if (event.key === 'Enter') event.target.blur(); },   // puts a phone's keyboard away
      oninput: event => { settings[key] = event.target.value; }, ...props,
    }),
    h('p', { class: 'hint', id: `${key}-hint` }, hint));

  return h('section', { id: 'details', class: 'start card', 'aria-label': 'Your roster', tabindex: '-1' },
    field('name', 'Your name on the roster', 'Surname, then initial, like WATTLE K.', { disabled: Boolean(state.busy), onchange: () => { if (state.roster) tryName(); } }),
    field('location', 'Where you work', 'Optional. It goes on each shift.', { autocapitalize: 'words', onchange: () => saveSettings(settings) }),
    h('label', { class: `file${state.busy ? ' waiting' : ''}${state.row ? ' again' : ''}` },
      h('input', { id: 'file', type: 'file', accept: 'application/pdf,.pdf', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseFile(file); } }),
      h('span', {}, state.busy === 'Reading the roster' ? 'Reading the roster' : state.fileName ? 'Choose a different roster' : 'Choose the roster PDF')),
    state.fileName && h('p', { class: 'hint' }, state.fileName),
    state.changing && h('button', { type: 'button', onclick: () => set({ changing: false }) }, 'Done'),
    !state.row && problemBox(),
    state.roster && !state.row && !state.busy && h('button', { type: 'button', onclick: tryName }, 'Find my shifts'),
    !state.fileName && h('p', { class: 'hint' }, 'The roster is read on this device and isn’t uploaded. You’ll see your shifts before anything goes in your calendar.'));
}

function reviewScreen() {
  const checked = currentReview();
  const comparison = checked.ready && state.existing ? currentComparison(checked.days) : null;
  const { dates } = state.roster;
  const left = [...checked.questions, ...(comparison?.questions ?? [])].filter(q => !q.answer).length;
  return [
    h('section', { 'aria-labelledby': 'roster-title' },
      h('h2', { id: 'roster-title', tabindex: '-1' }, dateRange(dates[0], dates.at(-1))),
      withJump(summary(checked.days), left),
      h('div', { class: 'card' },
        rosterTable(checked.days, comparison),
        h('figure', { class: 'row-picture named' },
          h('figcaption', {}, `Your row on page ${state.row.page}, as printed`),
          picture(state.pictures.name, `The name on the row: ${state.row.name}`),
          state.pictures.weeks.map((canvas, i) => picture(canvas, `Week ${i + 1} of your row, as printed`))))),
    questionList(checked.questions, 'Check before saving', (id, value) => {
      if (state.busy) return;
      if (id === 'ward') { settings.ward = value; saveSettings(settings); }
      set({ answers: { ...state.answers, [id]: value }, calendarAnswers: {} });
    }, { off: Boolean(state.busy) }),
    comparison && questionList(comparison.questions, 'Your calendar is different', (id, value) => { if (!state.busy) set({ calendarAnswers: { ...state.calendarAnswers, [id]: value } }); }, { off: Boolean(state.busy) }),
    shiftList(checked, comparison),
    footnotes(checked),
    saveBar(checked, comparison, left),
  ];
}

const STATES = { new: 'To add', update: 'To change', remove: 'To remove', same: 'In calendar', left: 'Left as is', ask: 'Check' };

// What goes in the calendar, and anything that's in doubt
function shiftList(checked, comparison) {
  const shown = checked.days.filter(day => day.kind !== 'none' || comparison?.states.has(day.date));
  const ready = checked.ready && (!comparison || comparison.ready);
  const heading = !ready ? 'What I read' : comparison && !comparison.actions.length ? 'Already in your calendar' : 'Ready to save';
  return shown.length > 0 && h('section', { 'aria-labelledby': 'shifts-title' },
    h('h2', { id: 'shifts-title' }, heading),
    h('ul', { class: 'shifts card' }, shown.map(day => {
      const note = comparison?.states.get(day.date);
      return shiftLine(day, STATES[note], inDoubt(day, comparison));
    })));
}

function saveBar(checked, comparison, left) {
  const button = (label, onclick, off) => h('button', { id: 'go', class: 'main', type: 'button', disabled: Boolean(off || state.busy), onclick }, state.busy || label);

  let content;
  if (checked.otherWard) content = [h('p', {}, 'The app only knows one ward’s shifts so far, so it can’t save yours. Ask whoever shared it with you to add your ward.'), button('Connect Google Calendar', null, true)];
  else if (!checked.ready) content = [withJump('Answer everything marked in yellow first.', left), button('Connect Google Calendar', null, true)];
  else if (!google.isSetUp()) content = [h('p', {}, 'Google Calendar isn’t set up for this site yet, so shifts can be checked but not saved.')];
  else if (!comparison && state.calendar) content = [h('p', {}, 'Some of this may already be in your calendar, so I’ll look again before saving anything.'),
    google.signedIn() ? button('Look at my calendar again', tryAgain) : button('Connect Google Calendar', connect)];
  else if (!comparison) content = [h('p', {}, `${summary(checked.days)}. Nothing is saved until the next step.`), button('Connect Google Calendar', connect),
    h('p', { class: 'hint' }, 'Google may say it hasn’t verified this app. If it does, choose Continue, or Advanced and then Go to Roster Logger. Then tick both boxes.')];
  else if (!comparison.ready) content = [withJump('Answer the questions about your calendar first.', left), button('Save to calendar', null, true)];
  else if (!comparison.actions.length) content = [h('p', {}, 'There’s nothing to add. Your calendar already has this roster.'), h('button', { type: 'button', onclick: startAgain }, 'Do another roster')];
  else {
    const doing = how => comparison.actions.filter(a => a.how === how).length;
    const words = [[doing('insert'), 'to add'], [doing('update'), 'to change'], [doing('delete'), 'to remove']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ');
    content = [h('p', {}, `${words}, in ${state.calendar ? `“${state.calendar.name}”` : 'a new calendar called “Work shifts”'}.`), button('Save to calendar', save)];
  }
  return h('section', { class: 'save', 'aria-label': 'Save' }, problemBox(), content);
}

function resultScreen() {
  const { actions, missing, days, left } = state.result;   // as they were when they were sent
  const good = actions.filter(a => !missing.includes(a));
  const items = list => h('ul', { class: 'saved' }, list.map(a => h('li', {}, a.title)));
  const done = list => h('ul', { class: 'saved shifts card' }, list.map(a => (a.how === 'delete'
    ? h('li', {}, `Removed: ${a.title}`)
    : shiftLine(days.find(day => eventId(day.date) === a.id)))));
  if (missing.length) {
    return [h('section', { class: 'result' },
      h('div', { class: 'problem', id: 'problem', tabindex: '-1' },
        h('h2', {}, `${count(missing.length, 'thing')} didn’t save`),
        h('p', {}, 'I read your calendar back and these don’t match the roster:'), items(missing)),
      good.length > 0 && [h('p', {}, 'These are fine:'), done(good)],
      problemBox(),
      h('button', { class: 'main', type: 'button', disabled: Boolean(state.busy), onclick: tryAgain }, state.busy || 'Try those again'))];
  }
  return [h('section', { class: 'result' },
    h('span', { class: 'big-cat', 'aria-hidden': 'true' }),
    h('h2', { tabindex: '-1' }, 'Saved and checked'),
    h('p', {}, `I read “${state.calendar.name}” back and ${left ? `this is all there. I left ${count(left, 'other day')} the way you said` : 'it matches the roster'}. Shifts have a reminder ${REMINDER} minutes before.`),
    done(good),
    state.newCalendar && h('p', { class: 'hint' }, `“${state.calendar.name}” is a new calendar. If you can’t see it in the Google Calendar app, tick it in the app’s menu.`),
    h('p', { class: 'hint' }, 'If you swap a shift, change it in Google Calendar. The app won’t undo it without asking.'),
    h('button', { type: 'button', onclick: startAgain }, 'Do another roster'))];
}

// Opening a personal link while the page is already open only changes the end of the address
window.addEventListener('hashchange', () => window.location.reload());

// A file dropped anywhere on the page works too
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file) chooseFile(file);
});

render();
