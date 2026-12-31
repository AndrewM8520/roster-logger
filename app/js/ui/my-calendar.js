// The Employee Online version: a calendar of one person's shifts that stays on their phone.
// Screenshots add dates to it. There's no sign-in and nothing is sent anywhere.
import { addDays, clockTime, dateRange, dayAndDate, daysBetween, monthName } from '../core/dates.js';
import { overnight, runsInto, timeRange } from '../core/codes.js';
import { addMonths, compareDays, dayTitle, dayWords, empty, entryByHand, nextShift, savedUpTo, usualTimes, weeksOf } from '../core/my-roster.js';
import { readScreenshot, reviewScreenshot } from '../core/screen-review.js';
import { RosterError } from '../core/roster.js';
import * as store from '../services/store.js';
import { h } from './dom.js';
import { count, footnotes, inDoubt, picture, questionList, rightNow, rosterTable, shiftLine, sticker, stickerFor, summary, withJump } from './parts.js';

const app = document.getElementById('app');
const headline = document.getElementById('headline');
const status = document.getElementById('status');
const AWAY = 60_000;   // how long it can be left before it asks for the passcode again
const DIGITS = 6;

const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

const noRoster = { roster: null, pictures: null, answers: {}, mine: {} };
const showing = date => ({ day: date, month: date.slice(0, 7), edit: null });
const opened = store.open();
let data = opened.data ?? null;   // null while it's locked
let today = rightNow().date;      // as last shown, to notice when it's become another day
let state = { screen: opened.broken ? 'broken' : 'calendar', busy: '', problem: '', said: '', sure: '', backup: null, ...showing(today), ...noRoster };

function set(change) {
  state = { ...state, ...change };
  render();
}
function announce(words) {
  status.textContent = '';
  requestAnimationFrame(() => { status.textContent = words; });
}

// Shows one thing happening at a time, and turns any failure into words on the page
async function during(busy, work) {
  if (state.busy) return;
  set({ busy, problem: '', said: '' });
  try { await work(); } catch (error) {
    const known = error instanceof RosterError || error instanceof store.StoreError;
    if (!known) console.error(error);
    state.problem = known ? error.message : 'Something went wrong, and nothing has changed. Close the app, open it and try again.';
  }
  set({ busy: '' });
  if (state.problem) document.getElementById('problem')?.focus();
}
const goTo = (screen, change = {}) => {
  set({ screen, problem: '', said: '', sure: '', backup: null, edit: null, ...change });
  window.scrollTo(0, 0);
  document.querySelector('h2')?.focus({ preventScroll: true });
};

// Nothing on the page changes until it's really been kept
async function keep(next) {
  await store.save(next);
  data = next;
}

// ------------------------------------------------------------------ what the buttons do

const chooseFile = file => during('Reading your screenshot', async () => {
  const { openScreen } = await import('../services/screen.js').catch(() => { throw new RosterError('The part that reads screenshots hasn’t loaded. Check your connection, then try again.'); });
  const { weeks, ...read } = await openScreen(file);
  Object.assign(state, noRoster, { roster: readScreenshot(read), pictures: weeks, answers: {}, mine: {}, screen: 'check' });
}).then(() => { if (state.screen === 'check') { window.scrollTo(0, 0); document.querySelector('h2')?.focus({ preventScroll: true }); } });

const currentReview = () => reviewScreenshot(state.roster, state.answers, rightNow().date, data.times);
const currentComparison = checked => (checked.ready ? compareDays(checked.days, data.days, state.mine) : null);

const saveRoster = () => {
  const checked = currentReview();
  const comparison = currentComparison(checked);
  if (!comparison?.ready) return undefined;
  const confirmed = Object.entries(state.answers).filter(([id, answer]) => id.startsWith('times-') && answer === 'same').map(([id]) => id.slice('times-'.length));
  return during('Saving', async () => {
    await keep({ days: { ...data.days, ...comparison.changes }, times: [...new Set([...data.times, ...confirmed])] });
    const { dates } = state.roster;
    const first = checked.days.find(d => d.kind === 'shift' && d.date >= today)?.date ?? dates.find(d => d >= today) ?? dates[0];
    Object.assign(state, noRoster, { screen: 'calendar', said: `${summary(checked.days)} saved, for ${dateRange(dates[0], dates.at(-1))}.` }, showing(first));
  }).then(() => { if (state.said) { window.scrollTo(0, 0); document.getElementById('said')?.focus({ preventScroll: true }); } });
};

const TITLES = { day: 'Day shift', night: 'Night shift' };
function startEdit() {
  const day = data.days[state.day];
  const what = !day || day.kind === 'unknown' ? '' : day.kind !== 'shift' ? day.kind : Object.keys(TITLES).find(k => TITLES[k] === day.title) ?? 'other';
  set({ edit: { what, title: day?.title, ...(day?.times ?? { start: '', end: '' }) }, problem: '', said: '' });
  document.getElementById('edit')?.focus({ preventScroll: true });
}
function pickKind(what) {
  const times = what === 'day' || what === 'night' ? usualTimes(data.days, what) : { start: state.edit.start, end: state.edit.end };
  set({ edit: { ...state.edit, what, ...times }, problem: '' });
}
const saveEdit = () => {
  const { what, title, start, end } = state.edit;
  const date = state.day;
  const shift = ['day', 'night', 'other'].includes(what);
  const wrong = !what ? 'Choose what’s on this day.'
    : shift && (!start || !end) ? 'Put in when the shift starts and finishes.'
      : shift && start === end ? 'The start and finish are the same time.'
        : what === 'day' && overnight({ start, end }) ? 'A day shift can’t finish before it starts. Check the times.' : '';
  if (wrong) { set({ problem: wrong }); document.getElementById('problem')?.focus(); return undefined; }
  return during('Saving', async () => {
    const days = { ...data.days };
    if (what === 'forget') delete days[date];
    else days[date] = entryByHand({ kind: shift ? 'shift' : what, shift: TITLES[what] && what, title: TITLES[what] ?? (Object.values(TITLES).includes(title) || !title ? 'Shift' : title), start, end });
    await keep({ ...data, days });
    state.edit = null;
  }).then(() => {
    if (state.edit) return;
    document.getElementById('change')?.focus({ preventScroll: true });
    announce(`Saved. ${dayAndDate(date)}: ${data.days[date] ? dayWords(data.days[date]) : 'not known yet'}`);
  });
};

// ------------------------------------------------------------------------ locking it

function lockNow() {
  if (!data || !store.hasPasscode()) return;
  store.forgetKey();
  data = null;
  set({ edit: null, sure: '', problem: '', said: '', busy: '' });
}
const tryPasscode = event => {
  event.preventDefault();
  const passcode = document.getElementById('passcode').value;
  during('Opening', async () => {
    const found = store.waitLeft() ? null : await store.unlock(passcode);
    if (found) { data = found; return; }
    const wait = store.waitLeft();
    throw new store.StoreError(wait ? `That’s too many wrong tries. Wait ${count(wait, 'minute')}, then try again.` : 'That isn’t the passcode.');
  }).then(() => { if (data) document.querySelector('h2')?.focus({ preventScroll: true }); });
};

const setPasscode = event => {
  event.preventDefault();
  const [passcode, again] = ['new-passcode', 'again'].map(id => document.getElementById(id).value);
  during('Locking', async () => {
    if (!new RegExp(`^\\d{${DIGITS}}$`).test(passcode)) throw new store.StoreError(`Use ${DIGITS} digits.`);
    if (/^(\d)\1+$/.test(passcode) || '01234567890'.includes(passcode) || '09876543210'.includes(passcode)) throw new store.StoreError('That one’s too easy to guess. Choose another.');
    if (passcode !== again) throw new store.StoreError('Those two don’t match. Type the same one twice.');
    await store.setPasscode(passcode, data);
    state.said = 'The passcode is on. The app asks for it when you open it, and after a minute away.';
  }).then(() => { if (state.said) document.getElementById('said')?.focus(); });
};
const removePasscode = event => {
  event.preventDefault();
  const passcode = document.getElementById('old-passcode').value;
  during('Checking', async () => {
    if (!store.waitLeft() && await store.removePasscode(passcode)) { state.said = 'The passcode is off.'; return; }
    const wait = store.waitLeft();
    throw new store.StoreError(wait ? `That’s too many wrong tries. Wait ${count(wait, 'minute')}, then try again.` : 'That isn’t the passcode.');
  }).then(() => { if (state.said) document.getElementById('said')?.focus(); });
};

const deleteAll = () => {
  store.deleteAll();
  data = empty();
  goTo('calendar', { ...showing(rightNow().date), ...noRoster, said: 'Everything on this phone has been deleted.' });
};

// ------------------------------------------------------------------------------ backups

// A phone's own share sheet can put it in Files. Everywhere else it's a normal download.
const saveBackup = () => during('Making a backup', async () => {
  const file = new File([store.backup()], `roster-backup-${rightNow().date}.txt`, { type: 'text/plain' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (error) { if (error.name === 'AbortError') return; throw error; }
  } else {
    const link = h('a', { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
  state.said = 'Backup made. Keep it somewhere only you can open.';
});
const chooseBackup = file => during('Opening the backup', async () => {
  const text = file.size <= store.BIGGEST_BACKUP ? await file.text() : '';
  state.backup = { text, name: file.name, ...store.readBackup(text) };
});
const openLocked = event => {
  event.preventDefault();
  const passcode = document.getElementById('backup-passcode').value;
  during('Opening the backup', async () => {
    const found = await store.openBackup(state.backup.text, passcode);
    if (!found) throw new store.StoreError('That isn’t the passcode the backup was made with.');
    state.backup = { ...state.backup, locked: false, data: found };
  });
};
const restore = () => during('Restoring', async () => {
  await keep(state.backup.data);
  Object.assign(state, { screen: 'calendar', backup: null, said: 'Your backup is back.' }, showing(rightNow().date));
}).then(() => { if (state.screen === 'calendar') window.scrollTo(0, 0); });

// ------------------------------------------------------------------------------- screens

const SCREENS = { calendar: calendarScreen, check: checkScreen, settings: settingsScreen, broken: brokenScreen };

function render() {
  const focused = document.activeElement?.id;
  today = rightNow().date;
  const locked = !data && state.screen !== 'broken';
  document.body.dataset.screen = locked ? 'locked' : state.screen;
  headline.replaceChildren(...[!locked && state.screen === 'calendar' ? nextUp() : null].filter(Boolean));
  document.querySelector('h1').className = headline.childElementCount ? 'hidden-text' : '';
  app.replaceChildren(...[locked ? lockScreen() : SCREENS[state.screen]()].flat(Infinity).filter(Boolean));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  status.textContent = state.busy;
  app.dataset.busy = state.busy;
}

const problemBox = () => state.problem && h('div', { class: 'problem', id: 'problem', tabindex: '-1' }, h('p', {}, state.problem));
const saidBox = () => state.said && h('p', { class: 'said', id: 'said', tabindex: '-1' }, state.said);
const button = (label, onclick, props = {}) => h('button', { type: 'button', disabled: Boolean(state.busy), onclick, ...props }, label);

// The first thing to see: the shift that's on, or the next one
function nextUp() {
  const { date: now, time } = rightNow();
  const next = nextShift(data.days, { date: now, time });
  if (!next) return Object.keys(data.days).length ? h('p', { class: 'next' }, h('b', {}, 'No more shifts'), h('span', {}, 'in what you’ve added')) : null;
  const { date, day, on, missing } = next;
  const { start, end } = day.times;
  const away = daysBetween(now, date);
  const when = away === 0 ? (start >= '17:00' ? 'Tonight' : 'Today') : away === 1 ? 'Tomorrow' : dayAndDate(date);
  const [label, big, small] = on
    ? ['On now', `Until ${clockTime(end)}`, `${day.title}, since ${clockTime(start)}`]
    : [missing ? 'Next one saved' : away > 1 ? `Next shift, in ${away} days` : 'Next shift', `${when}, ${clockTime(start)}`, `${day.title}, until ${clockTime(end)}`];
  return button([h('span', {}, label), ' ', h('b', {}, big), ' ', h('span', {}, small), missing && !on && h('span', { class: 'gap' }, ` ${missing === now ? 'Today' : dayAndDate(missing)} isn’t filled in`)],
    () => { set(showing(date)); document.getElementById('day')?.scrollIntoView({ block: 'nearest' }); }, { class: 'next', id: 'next' });
}

function calendarScreen() {
  const blank = !Object.keys(data.days).length;
  return [
    saidBox(),
    iphone && !installed && installCard(blank),
    blank && [h('section', { class: 'card start' }, h('h2', { tabindex: '-1' }, 'Add your first roster'), howTo(), addButton())],
    monthSection(),
    !blank && h('section', { class: 'add' }, addButton(), h('p', { class: 'hint' }, savedWords()),
      h('details', {}, h('summary', {}, 'How to take the screenshot'), howTo())),
    h('p', { class: 'more' }, button('Passcode, backup and settings', () => goTo('settings'), { id: 'settings' })),
  ];
}
const savedWords = () => {
  const last = savedUpTo(data.days);
  return last ? `Your roster is saved up to ${dayAndDate(last)}.` : '';
};

const howTo = () => h('p', { class: 'hint' }, 'In Employee Online, open View Roster and scroll until you can see the month and every week. Take a screenshot, then add it here. It’s read on this phone and isn’t uploaded.');
const addButton = () => [
  h('label', { class: `file${state.busy ? ' waiting' : ''}` },
    h('input', { id: 'file', type: 'file', accept: 'image/*', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseFile(file); } }),
    h('span', {}, state.busy || 'Add a screenshot')),
  !state.edit && problemBox(),
];

// Safari clears what a page keeps after a week without a visit. An app on the Home Screen is
// counted by itself, so that's where the calendar belongs.
const installCard = blank => h('section', { class: 'card install' },
  h('h2', {}, blank ? 'First, put it on your Home Screen' : 'This isn’t on your Home Screen'),
  h('p', {}, blank ? 'Then it opens like an app, works without internet, and keeps your shifts. Safari can clear them after a week without a visit.'
    : 'Safari can clear your shifts after a week without a visit. Save a backup in settings, add the app to your Home Screen, then restore the backup there.'),
  h('ol', {}, h('li', {}, 'Tap Share in Safari. On newer iPhones it’s behind the ••• button.'), h('li', {}, 'Choose Add to Home Screen, and leave Open as Web App on.'), h('li', {}, 'Open Roster Logger from your Home Screen.')));

function monthSection() {
  const { month, day: chosen } = state;
  const now = rightNow().date;
  const weeks = weeksOf(month);
  const shown = weeks.flat();
  const move = by => { const to = addMonths(month, by); set({ month: to, day: now.startsWith(to) ? now : `${to}-01`, edit: null, problem: '', said: '' }); announce(monthName(to)); };
  const choose = date => set({ day: date, edit: null, problem: '', said: '' });
  // One stop for the Tab key, then arrows, like other calendars
  const onkeydown = event => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!by) return;
    event.preventDefault();
    set(showing(addDays(state.day, by)));
    document.getElementById(`day-${state.day}`)?.focus();
  };
  return h('section', { class: 'month', 'aria-labelledby': 'month-title' },
    h('div', { class: 'month-bar' },
      h('h2', { id: 'month-title', tabindex: '-1' }, monthName(month)),
      month !== now.slice(0, 7) && button('Today', () => set({ ...showing(now), said: '' }), { id: 'today' }),
      button('‹', () => move(-1), { id: 'earlier', class: 'turn', 'aria-label': 'Month before' }),
      button('›', () => move(1), { id: 'later', class: 'turn', 'aria-label': 'Month after' })),
    h('div', { class: 'card' },
      h('div', { class: 'print' }, h('table', { class: 'days', role: 'grid', 'aria-labelledby': 'month-title', onkeydown },
        h('thead', {}, h('tr', {}, weeks[0].map(date => h('th', { scope: 'col' }, dayAndDate(date).slice(0, 3))))),
        h('tbody', {}, weeks.map(week => h('tr', {}, week.map(date => {
          const day = data.days[date];
          const looks = [day ? day.kind : 'unsaid', date.slice(0, 7) !== month && 'outside', date === now && 'now'].filter(Boolean).join(' ');
          return h('td', { class: looks, 'data-cell': date, 'aria-selected': String(date === chosen) },
            h('button', {
              id: `day-${date}`, type: 'button', tabindex: date === chosen ? '0' : '-1', 'aria-current': date === now && 'date',
              'aria-label': `${dayAndDate(date)}, ${day ? dayWords(day) : 'no roster yet'}`, onclick: () => choose(date),
            }, h('span', { class: 'date' }, String(Number(date.slice(8)))),
            day && day.kind !== 'none' && sticker(stickerFor(day)),
            day?.kind === 'shift' && h('span', { class: 'at' }, clockTime(day.times.start)),
            day?.kind === 'allDay' && h('span', { class: 'at' }, 'Leave')));
        })))))),
      shown.some(date => !data.days[date]) && h('p', { class: 'key' }, h('span', { class: 'print', 'aria-hidden': 'true' }), 'No roster yet'),
      dayPanel()));
}

function dayPanel() {
  const date = state.day;
  const day = data.days[date];
  const title = h('h3', {}, dayAndDate(date));
  if (state.edit) return editForm(title);
  const doubt = day?.kind === 'unknown';
  const clash = runsInto(data.days[addDays(date, -1)], day) ? `The night shift before it finishes at ${clockTime(data.days[addDays(date, -1)].times.end)}, after this one starts.`
    : runsInto(day, data.days[addDays(date, 1)]) ? 'It’s still going when the next day’s shift starts.' : '';
  const more = !day ? 'You haven’t added a roster for this day.'
    : doubt ? 'This wasn’t clear on your screenshot. Check it in Employee Online, then fill it in.'
      : day.kind === 'shift' ? `${timeRange(day.times)}${overnight(day.times) ? ` on ${dayAndDate(addDays(date, 1))}` : ''}` : '';
  return h('div', { class: `picked${doubt || clash ? ' doubt' : ''}`, id: 'day', 'aria-live': 'polite' },
    day && day.kind !== 'none' && sticker(stickerFor(day)),
    h('div', {}, title, h('p', {}, h('b', {}, day ? dayTitle(day) : 'No roster yet')), more && h('p', {}, more), clash && h('p', {}, clash), day?.byHand && h('p', { class: 'small' }, 'You set this one yourself.')),
    button(day && !doubt ? 'Change' : 'Fill in', startEdit, { id: 'change', 'aria-label': `${day && !doubt ? 'Change' : 'Fill in'} ${dayAndDate(date)}` }));
}

function editForm(title) {
  const { what, start, end } = state.edit;
  const choices = [['day', 'Day shift'], ['night', 'Night shift'], ['other', 'Other shift'], ['allDay', 'Leave'], ['none', 'No shift'], ...(data.days[state.day] ? [['forget', 'Not known yet']] : [])];
  const time = (key, label) => h('div', { class: 'field' }, h('label', { for: key }, label),
    h('input', { id: key, type: 'time', value: state.edit[key], required: true, oninput: event => { state.edit[key] = event.target.value; } }));
  return h('form', { class: 'picked edit', id: 'edit', tabindex: '-1', 'aria-label': `Change ${dayAndDate(state.day)}`, novalidate: true, onsubmit: event => { event.preventDefault(); saveEdit(); } },
    title,
    h('div', { class: 'options pairs', role: 'radiogroup', 'aria-label': 'What’s on this day' }, choices.map(([value, label]) => h('label', { for: `is-${value}` },
      h('input', { id: `is-${value}`, type: 'radio', name: 'is', value, checked: what === value, onchange: () => pickKind(value) }), label))),
    ['day', 'night', 'other'].includes(what) && h('div', { class: 'both' }, time('start', 'Starts'), time('end', 'Finishes')),
    start && end && what === 'night' && overnight({ start, end }) && h('p', { class: 'hint' }, `Finishes on ${dayAndDate(addDays(state.day, 1))}.`),
    problemBox(),
    h('div', { class: 'both' }, h('button', { type: 'submit', class: 'main', disabled: Boolean(state.busy) }, state.busy || 'Save'), button('Cancel', () => { set({ edit: null, problem: '' }); document.getElementById('change')?.focus(); })));
}

// ----------------------------------------------------- checking a screenshot before it's saved

const STATES = { new: 'New', update: 'Changed', same: 'Already saved', left: 'Left as it was', ask: 'Check' };

function checkScreen() {
  const checked = currentReview();
  const comparison = currentComparison(checked);
  const { dates } = state.roster;
  const left = [...checked.questions, ...(comparison?.questions ?? [])].filter(q => !q.answer).length;
  const ready = checked.ready && comparison.ready;
  // Days off aren't listed, unless there was something there before
  const listed = checked.days.filter(d => d.kind !== 'none' || comparison?.before.has(d.date) || comparison?.states.get(d.date) === 'ask');
  const changed = comparison ? [...comparison.states].filter(([, how]) => how === 'new' || how === 'update').length : 0;
  return [
    h('section', { 'aria-labelledby': 'roster-title' },
      h('h2', { id: 'roster-title', tabindex: '-1' }, dateRange(dates[0], dates.at(-1))),
      withJump(summary(checked.days), left),
      h('div', { class: 'card' },
        rosterTable(checked.days, comparison),
        h('figure', { class: 'row-picture' },
          h('figcaption', {}, 'Your screenshot, to compare'),
          state.pictures.map((canvas, i) => picture(canvas, `Week ${i + 1} of your screenshot`))))),
    questionList(checked.questions, 'Check before saving', (id, value) => set({ answers: { ...state.answers, [id]: value }, mine: {} })),
    comparison && questionList(comparison.questions, 'Your calendar is different', (id, value) => set({ mine: { ...state.mine, [id]: value } })),
    listed.length > 0 && h('section', { 'aria-labelledby': 'shifts-title' },
      h('h2', { id: 'shifts-title' }, ready ? 'Ready to save' : 'What I read'),
      h('ul', { class: 'shifts card' }, listed.map(day => {
        const was = comparison?.before.get(day.date);
        const how = comparison?.states.get(day.date);
        return shiftLine(day.missed ? { ...day, title: dayTitle(was ?? { kind: 'unknown' }) } : day, how === 'update' && was ? `Was ${dayTitle(was).toLowerCase()}` : STATES[how], inDoubt(day, comparison));
      }))),
    footnotes(checked),
    h('section', { class: 'save', 'aria-label': 'Save' },
      problemBox(),
      ready ? h('p', {}, changed ? 'This goes on your calendar, on this phone.' : 'Your calendar already has all of this.') : withJump('Answer everything marked in yellow first.', left),
      button(state.busy || (ready && !changed ? 'Done' : 'Save to my calendar'), saveRoster, { id: 'go', class: 'main', disabled: Boolean(!ready || state.busy) }),
      button('Cancel', () => goTo('calendar', noRoster))),
  ];
}

// ------------------------------------------------------------------- settings, and the lock

const passcodeField = (id, label, kind) => h('div', { class: 'field' }, h('label', { for: id }, label),
  h('input', { id, type: 'password', inputmode: 'numeric', autocomplete: kind, maxlength: DIGITS, enterkeyhint: 'done' }));
const go = label => h('button', { type: 'submit', class: 'main', disabled: Boolean(state.busy) }, state.busy || label);

function settingsScreen() {
  const locks = store.hasPasscode();
  const { backup } = state;
  return [
    button('Back to my calendar', () => goTo('calendar'), { id: 'back' }),
    saidBox(), problemBox(),
    h('section', {}, h('h2', { tabindex: '-1' }, locks ? 'The passcode is on' : 'Add a passcode'),
      h('form', { class: 'card start', novalidate: true, onsubmit: locks ? removePasscode : setPasscode },
        locks ? [h('p', {}, 'The app asks for it when you open it, and after a minute away.'), passcodeField('old-passcode', 'Your passcode', 'current-password'), go('Turn the passcode off')]
          : [h('p', {}, 'Your phone’s own lock already keeps strangers out. This is for someone who’s holding your phone while it’s unlocked.'),
            passcodeField('new-passcode', `Choose ${DIGITS} digits`, 'new-password'), passcodeField('again', 'The same again', 'new-password'),
            h('p', { class: 'hint' }, 'No one can reset it. If you forget it, you’d delete what’s here and add your screenshots again.'), go('Turn the passcode on')])),
    h('section', {}, h('h2', {}, 'Backup'),
      h('div', { class: 'card start' },
        h('p', {}, `Your shifts are only on this phone. A backup is a file you can restore if you change phones. ${locks ? 'It needs your passcode to open.' : 'Anyone who has the file can read your shifts.'}`),
        button('Save a backup', saveBackup, { disabled: Boolean(state.busy || !Object.keys(data.days).length) }),
        h('label', { class: 'file again' }, h('input', { id: 'backup', type: 'file', accept: '.txt,text/plain', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseBackup(file); } }), h('span', {}, 'Restore a backup')),
        backup?.locked && h('form', { class: 'start', novalidate: true, onsubmit: openLocked }, passcodeField('backup-passcode', 'The passcode it was made with', 'off'), go('Open it')),
        backup?.data && h('div', { class: 'sure' },
          h('p', {}, h('b', {}, `${count(Object.keys(backup.data.days).length, 'day')} in ${backup.name}.`), ' This replaces everything on your calendar now.'),
          h('div', { class: 'both' }, button('Replace', restore, { class: 'main' }), button('Cancel', () => set({ backup: null })))))),
    h('section', {}, h('h2', {}, 'Delete everything'),
      h('div', { class: 'card start' }, state.sure === 'delete' ? sureDelete() : [h('p', {}, 'Takes your shifts and passcode off this phone.'), button('Delete everything', () => { set({ sure: 'delete' }); document.getElementById('no')?.focus(); })])),
  ];
}
const sureDelete = () => h('div', { class: 'sure' }, h('p', {}, h('b', {}, 'Delete it all?'), ' It can’t be undone, unless you have a backup.'),
  h('div', { class: 'both' }, button('Delete', deleteAll, { class: 'main' }), button('Keep it', () => set({ sure: '' }), { id: 'no' })));

function lockScreen() {
  return h('section', { class: 'locked' },
    h('span', { class: 'big-cat asleep', 'aria-hidden': 'true' }),
    h('h2', { tabindex: '-1' }, 'Your calendar is locked'),
    h('form', { class: 'card start', novalidate: true, onsubmit: tryPasscode }, passcodeField('passcode', 'Passcode', 'current-password'), problemBox(), go('Open')),
    state.sure === 'delete' ? sureDelete() : button('I’ve forgotten it', () => { set({ sure: 'delete', problem: '' }); document.getElementById('no')?.focus(); }),
    state.sure === 'delete' && h('p', { class: 'hint' }, 'It can’t be opened without the passcode. You can delete it, then add your screenshots again.'));
}

function brokenScreen() {
  return h('section', { class: 'locked' }, h('h2', { tabindex: '-1' }, 'What’s saved here can’t be read'),
    h('p', {}, 'It’s damaged, or a newer version of the app saved it. Close the app and open it again first. If that doesn’t help, delete it and add your screenshots again.'),
    state.sure === 'delete' ? sureDelete() : button('Delete it', () => set({ sure: 'delete' })));
}

// ------------------------------------------------------------------------- the phone itself

let left = 0;
document.addEventListener('visibilitychange', () => {
  // Covered as soon as it's left, so it isn't in the pictures the phone shows of open apps
  document.body.classList.toggle('away', document.hidden && store.hasPasscode());
  if (document.hidden) { left = Date.now(); return; }
  const gone = Date.now() - left;
  if (gone > AWAY || gone < 0) lockNow();
  // It can sit open for days, so what's next and what's today are worked out again
  if (data && !state.busy && !state.edit) set(rightNow().date === today || state.screen !== 'calendar' ? {} : showing(rightNow().date));
});
setInterval(() => { if (!document.hidden && data && state.screen === 'calendar' && !state.busy && !state.edit) render(); }, 60_000);
// Another tab changed what's saved
window.addEventListener('storage', () => { if (store.changedElsewhere() && state.screen !== 'check' && !state.edit) window.location.reload(); });

// A file dropped anywhere on the page works too
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file && data && state.screen === 'calendar') chooseFile(file);
});

render();
// Keeps a copy of the page on the phone, so it opens without internet
navigator.serviceWorker?.register('leopard-sw.js', { scope: './leopard' }).catch(() => {});
