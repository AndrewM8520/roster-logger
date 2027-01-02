// The Employee Online version: a calendar of one person's shifts that stays on their phone.
// Screenshots add dates to it. There's no sign-in and nothing is sent anywhere.
import { addDays, clockTime, dateRange, dayAndDate, daysBetween, monthName, shortDate } from '../core/dates.js';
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

const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

const noRoster = { roster: null, pictures: null, answers: {}, mine: {}, again: [] };   // again: codes to be asked about again
const showing = date => ({ day: date, month: date.slice(0, 7), edit: null });
const opened = store.open();
let data = opened.data ?? null;   // null while it's locked
let today = rightNow().date;      // as last shown, to notice when it's become another day
let wiped = 0;                    // goes up when everything is deleted, to drop a screenshot that was still being read
const state = {
  screen: opened.broken ? 'broken' : 'calendar', busy: '', problem: '', said: '', told: '', sure: '', backup: null,
  how: false, anyway: false, ...showing(today), ...noRoster,   // how: the instructions are open. anyway: using it in Safari
};

function set(change) {
  Object.assign(state, change);   // the same object, so work that's under way isn't left holding an old one
  render();
}
function announce(words) {
  status.textContent = '';
  requestAnimationFrame(() => { status.textContent = words; });
}

// Shows one thing happening at a time, and turns any failure into words on the page
async function during(busy, work) {
  if (state.busy) return;
  set({ busy, problem: '', said: '', told: '' });
  try { await work(); } catch (error) {
    const known = error instanceof RosterError || error instanceof store.StoreError;
    if (!known) console.error(error);
    state.problem = known ? error.message : 'Something went wrong, and nothing has changed. Close the app, open it and try again.';
  }
  set({ busy: '' });
  if (state.problem) document.getElementById('problem')?.focus();
}
const goTo = (screen, change = {}) => {
  if (store.changedElsewhere()) { window.location.reload(); return; }   // another tab saved something
  set({ screen, problem: '', said: '', told: '', sure: '', backup: null, edit: null, ...change });
  window.scrollTo(0, 0);
  document.querySelector('h2')?.focus({ preventScroll: true });
};

// Nothing on the page changes until it's really been kept
async function keep(next) {
  await store.save(next);
  if (data) data = next;   // unless it was locked while it was saving
}

// ------------------------------------------------------------------ what the buttons do

const chooseFile = file => during('Reading your screenshot', async () => {
  const started = wiped;
  state.edit = null;
  const { openScreen } = await import('../services/screen.js').catch(() => { throw new RosterError('The part that reads screenshots hasn’t loaded. Check your connection, then try again.'); });
  const { weeks, ...read } = await openScreen(file);
  if (started !== wiped) return;
  Object.assign(state, noRoster, { roster: readScreenshot(read), pictures: weeks, screen: 'check' });
}).then(() => { if (state.screen === 'check') { window.scrollTo(0, 0); document.querySelector('h2')?.focus({ preventScroll: true }); } });

const remembered = () => data.times.filter(t => !state.again.some(id => t.startsWith(`${id}=`)));
const currentReview = () => reviewScreenshot(state.roster, state.answers, rightNow().date, remembered());
const currentComparison = checked => (checked.ready ? compareDays(checked.days, data.days, state.mine) : null);

const saveRoster = () => {
  const checked = currentReview();
  const comparison = currentComparison(checked);
  if (!comparison?.ready) return undefined;
  // Only answers to questions that are still there. Changing one can take away another.
  const said = checked.questions.flatMap(({ id, answer, remember }) => (id.startsWith('times-') && answer === 'same' ? [id.slice('times-'.length)]
    : remember && answer !== 'later' ? [`${id}=${answer}`] : []));
  return during('Saving', async () => {
    await keep({ days: { ...data.days, ...comparison.changes }, times: [...new Set([...remembered(), ...said])] });
    const { dates } = state.roster;
    const kept = whatIsKept(checked, comparison);
    const [changed, missed] = [kept.filter(d => d.how === 'update' && !d.missed).length, kept.filter(d => d.missed).length];
    const words = [`Saved. ${summary(kept)}, ${dateRange(dates[0], dates.at(-1))}.`, changed && `${count(changed, 'day')} changed.`, missed && `${count(missed, 'day')} still to fill in, marked with a question mark.`].filter(Boolean).join(' ');
    const first = checked.days.find(d => d.kind === 'shift' && d.date >= today)?.date ?? dates.find(d => d >= today) ?? dates[0];
    Object.assign(state, noRoster, { screen: 'calendar', said: words }, showing(first));
  }).then(() => { if (state.said) { window.scrollTo(0, 0); document.getElementById('said')?.focus({ preventScroll: true }); } });
};

const TITLES = { day: 'Day shift', night: 'Night shift' };
// On a small phone what was just opened can be below the edge of the screen
const bringIn = id => document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
function startEdit() {
  const day = data.days[state.day];
  const what = !day || day.kind === 'unknown' ? '' : day.kind !== 'shift' ? day.kind : Object.keys(TITLES).find(k => TITLES[k] === day.title) ?? 'other';
  set({ edit: { what, title: day?.kind === 'shift' ? day.title : '', ...(day?.times ?? { start: '', end: '' }) }, problem: '', said: '' });
  document.getElementById('edit')?.focus({ preventScroll: true });
  bringIn('edit');
}
function pickKind(what) {
  const times = TITLES[what] ? usualTimes(data.days, what, TITLES[what]) : { start: state.edit.start, end: state.edit.end };
  set({ edit: { ...state.edit, what, ...times }, problem: '' });
  bringIn('edit');
}
const saveEdit = () => {
  const { what, title, start, end } = state.edit;
  const date = state.day;
  const shift = ['day', 'night', 'other'].includes(what);
  const wrong = !what ? 'Choose what’s on this day.'
    : shift && (!start || !end) ? 'Put in when the shift starts and finishes.'
      : shift && start === end ? 'The start and finish are the same time.'
        : what === 'day' && overnight({ start, end }) ? 'A day shift can’t finish before it starts. Check the times.'
          : what === 'night' && !overnight({ start, end }) && start >= '05:00' && start < '12:00' ? 'That starts in the morning, so it isn’t a night shift. Check am and pm.' : '';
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
  if (!data || !(store.unlocked() || store.hasPasscode())) return;
  store.forgetKey();
  data = null;
  set({ edit: null, sure: '', problem: '', said: '', told: '', backup: null, busy: '' });
}
const wrongPasscode = () => {
  const wait = store.waitLeft();
  return wait ? `That’s too many wrong tries. Wait ${count(wait, 'minute')}, then try again.` : 'That isn’t the passcode.';
};
// The page isn't drawn again until it's right, or the phone's keyboard would close after each try
let opening = false;
async function tryPasscode() {
  if (opening) return;
  const [box, wrong, open] = ['passcode', 'wrong', 'open'].map(id => document.getElementById(id));
  [opening, wrong.textContent, open.textContent] = [true, '', 'Opening'];
  let found = null;
  let words = '';
  try {
    found = store.waitLeft() ? null : await store.unlock(box.value);
    if (!found) words = wrongPasscode();
  } catch (error) { words = error instanceof store.StoreError ? error.message : 'Something went wrong. Close the app, open it and try again.'; }
  opening = false;
  if (!found) { [box.value, wrong.textContent, open.textContent] = ['', words, 'Open']; box.focus(); return; }
  data = found;
  set(state.screen === 'calendar' && rightNow().date !== today ? showing(rightNow().date) : {});
  document.querySelector('h2')?.focus({ preventScroll: true });
}

const setPasscode = event => {
  event.preventDefault();
  const [passcode, again] = ['new-passcode', 'again'].map(id => document.getElementById(id).value);
  during('Locking', async () => {
    const problem = store.whyNot(passcode);
    if (problem) throw new store.StoreError(problem);
    if (passcode !== again) throw new store.StoreError('Those two don’t match. Type the same one twice.');
    await store.setPasscode(passcode, data);
    state.said = 'The passcode is on. Backups you made before this still open without it, so delete them, and any roster screenshots you don’t need in your photos.';
  }).then(() => { if (state.said) document.getElementById('said')?.focus(); });
};
const removePasscode = event => {
  event.preventDefault();
  const passcode = document.getElementById('old-passcode').value;
  during('Checking', async () => {
    if (!store.waitLeft() && await store.removePasscode(passcode)) { state.said = 'The passcode is off.'; return; }
    throw new store.StoreError(wrongPasscode());
  }).then(() => { if (state.said) document.getElementById('said')?.focus(); });
};

const deleteAll = () => {
  store.deleteAll();
  data = empty();
  wiped++;
  goTo('calendar', { ...showing(rightNow().date), ...noRoster, busy: '', said: 'Your shifts and passcode have been deleted from this app.' });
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
  state.told = 'Backup made. Keep it somewhere only you can open.';
}).then(() => { if (state.told) announce(state.told); });
const chooseBackup = file => during('Opening the backup', async () => {
  state.backup = null;
  const text = file.size <= store.BIGGEST_BACKUP ? await file.text() : '';
  state.backup = { text, name: file.name, ...store.readBackup(text) };
});
const openLocked = event => {
  event.preventDefault();
  const passcode = document.getElementById('backup-passcode').value;
  during('Opening the backup', async () => {
    const found = await store.openBackup(state.backup.text, passcode);
    if (!found) throw new store.StoreError('That isn’t the passcode the backup was made with.');
    state.backup = { ...state.backup, locked: false, data: found, passcode };
  });
};
const restore = () => during('Restoring', async () => {
  const { data: found, passcode } = state.backup;
  // A locked backup stays locked. Someone who had a passcode shouldn't lose it without being told.
  const locks = passcode && !store.hasPasscode();
  if (locks) { await store.setPasscode(passcode, found); data = found; } else await keep(found);
  Object.assign(state, { screen: 'calendar', backup: null, said: `Your backup is back${locks ? ', with its passcode on' : ''}. If you don’t need the file any more, delete it.` }, showing(rightNow().date));
}).then(() => { if (state.said) { window.scrollTo(0, 0); document.getElementById('said')?.focus({ preventScroll: true }); } });

// ------------------------------------------------------------------------------- screens

const SCREENS = { calendar: calendarScreen, check: checkScreen, settings: settingsScreen, broken: brokenScreen };

function render() {
  const focused = document.activeElement?.id;
  const locked = !data && state.screen !== 'broken';
  if (!locked) today = rightNow().date;
  document.body.dataset.screen = locked ? 'locked' : state.screen;
  showHeadline();
  app.replaceChildren(...[locked ? lockScreen() : SCREENS[state.screen]()].flat(Infinity).filter(Boolean));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  status.textContent = state.busy;
  app.dataset.busy = state.busy;
}

function showHeadline() {
  const focused = document.activeElement?.id;
  const box = data && state.screen === 'calendar' ? nextUp() : null;
  headline.replaceChildren(...[box].filter(Boolean));
  document.querySelector('h1').className = box ? 'hidden-text' : '';
  if (focused === 'next') document.getElementById('next')?.focus({ preventScroll: true });
}

const problemBox = () => state.problem && h('div', { class: 'problem', id: 'problem', tabindex: '-1' }, h('p', {}, state.problem));
const saidBox = () => state.said && h('p', { class: 'said', id: 'said', tabindex: '-1' }, state.said);
const button = (label, onclick, props = {}) => h('button', { type: 'button', disabled: Boolean(state.busy), onclick, ...props }, label);

// For what can't be undone. It appears where another button just was, so the second half of a double
// tap would land on it. That's why it's off for a moment.
const forGood = (label, onclick) => {
  const it = button(label, onclick, { class: 'main', disabled: true });
  if (!state.busy) setTimeout(() => { it.disabled = false; }, 700);
  return it;
};

// The first thing to see: the shift that's on, or the next one. It never says there's nothing
// coming up unless every day up to the end of the roster is known, and today is one of them.
function nextUp() {
  if (!Object.keys(data.days).length) return null;
  const { date: now, time } = rightNow();
  const next = nextShift(data.days, { date: now, time });
  const last = savedUpTo(data.days);
  const goToDay = date => () => { set(showing(date)); bringIn('day'); };
  const box = (label, big, small, more, onclick) => h(onclick ? 'button' : 'p', { class: 'next', id: 'next', ...(onclick && { type: 'button', onclick, disabled: Boolean(state.busy) }) },
    h('span', {}, label), ' ', h('b', {}, big), ' ', h('span', {}, small), more && ' ', more);
  const yellow = words => h('span', { class: 'gap' }, words);
  const notFilled = date => yellow(`${date === now ? 'Today' : dayAndDate(date)} isn’t filled in`);
  const when = (date, start) => {
    const away = daysBetween(now, date);
    return `${away === 0 ? (start >= '17:00' ? 'Tonight' : 'Today') : away === 1 ? 'Tomorrow' : dayAndDate(date)}, ${clockTime(start)}`;
  };

  if (!next?.day) {
    if (!last || last < now) return box(last ? 'Your roster has run out' : 'No roster yet', last ? 'Add your next roster' : 'Add your roster', last ? `Saved up to ${dayAndDate(last)}` : '', notFilled(now), () => document.getElementById('file')?.click());
    if (next) return box('Next shift', 'Not sure yet', '', notFilled(next.missing), goToDay(next.missing));
    return box('Your roster', 'No more shifts', `up to ${dayAndDate(last)}, the last day saved`);
  }
  const { date, day, on, missing, also } = next;
  const { start, end } = day.times;
  if (on) {
    const then = nextShift(data.days, { date: overnight(day.times) ? addDays(date, 1) : date, time: end });
    return box('On now', `Until ${clockTime(end)}`, `${day.title}, since ${clockTime(start)}`,
      also ? yellow(`${also.title} from ${clockTime(also.times.start)} overlaps it`) : then?.day && !then.missing && h('span', {}, `Then ${when(then.date, then.day.times.start)}`), goToDay(date));
  }
  const away = daysBetween(now, date);
  return box(missing ? 'Next one saved' : away > 1 ? `Next shift, in ${away} days` : 'Next shift', when(date, start), `${day.title}, until ${clockTime(end)}`, missing && notFilled(missing), goToDay(date));
}

function calendarScreen() {
  const blank = !Object.keys(data.days).length;
  const safari = iphone && !installed;
  return [
    saidBox(),
    safari && installCard(blank),
    blank && (!safari || state.anyway) && h('section', { class: 'card start' }, h('h2', { tabindex: '-1' }, 'Add your first roster'), howTo(), addButton()),
    monthSection(),
    !blank && h('section', { class: 'add' }, addButton(), h('p', { class: 'hint' }, savedWords()),
      h('details', { open: state.how, ontoggle: event => { state.how = event.target.open; } }, h('summary', {}, 'How to take the screenshot'), howTo())),
    h('p', { class: 'more' }, button('Passcode, backup and settings', () => goTo('settings'), { id: 'settings' })),
  ];
}
const savedWords = () => {
  const last = savedUpTo(data.days);
  return last ? `Your roster is saved up to ${dayAndDate(last)}.` : '';
};

const howTo = () => h('p', { class: 'hint' }, 'In Employee Online, open View Roster and move the page until you can see the date at the top, all seven days and every week. Take a screenshot, then add it here. It’s read on this phone and isn’t uploaded.');
const addButton = () => [
  h('label', { class: `file${state.busy ? ' waiting' : ''}` },
    h('input', { id: 'file', type: 'file', accept: 'image/*', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseFile(file); } }),
    h('span', {}, state.busy || 'Add a screenshot')),
  !state.edit && problemBox(),
];

// Safari clears what a page keeps after a week without a visit. An app on the Home Screen is
// counted by itself, so that's where the calendar belongs, and it may not see what Safari has.
function installCard(blank) {
  const steps = h('ol', {}, h('li', {}, 'Tap Share in Safari. On newer iPhones it’s behind the ••• button.'), h('li', {}, 'Choose Add to Home Screen, and leave Open as Web App on.'),
    h('li', {}, 'Open Roster Logger from your Home Screen', blank ? ', and add your roster there.' : ', then restore the backup there. After that, delete the backup and what’s in Safari.'));
  if (!blank) {
    return h('details', { class: 'card install' }, h('summary', {}, 'This isn’t on your Home Screen yet'),
      h('p', {}, 'Safari can clear your shifts after a week without a visit. Save a backup in settings first, because the Home Screen app starts empty.'), steps);
  }
  return h('section', { class: 'card install' }, h('h2', { tabindex: '-1' }, 'First, put it on your Home Screen'),
    h('p', {}, 'Then it opens like an app, works without internet, and keeps your shifts. Safari can clear them after a week without a visit, and what you add in Safari may not show up in the app.'), steps,
    !state.anyway && button('Use it in Safari anyway', () => { set({ anyway: true }); document.querySelector('.start h2')?.focus(); }));
}

function monthSection() {
  const { month, day: chosen } = state;
  const now = rightNow().date;
  const weeks = weeksOf(month);
  const shown = weeks.flat();
  const move = by => { const to = addMonths(month, by); set({ month: to, day: now.startsWith(to) ? now : `${to}-01`, edit: null, problem: '', said: '' }); announce(monthName(to)); };
  const choose = date => { set({ day: date, edit: null, problem: '', said: '' }); bringIn('day'); };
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
              'aria-label': `${dayAndDate(date)}, ${wordsOn(date)}`, onclick: () => choose(date),
            }, h('span', { class: 'date' }, String(Number(date.slice(8)))),
            day && day.kind !== 'none' && sticker(stickerFor(day)),
            day?.kind === 'shift' && h('span', { class: 'at' }, clockTime(day.times.start)),
            day?.kind === 'allDay' && h('span', { class: 'at' }, 'Leave')));
        })))))),
      shown.some(date => !data.days[date]) && h('p', { class: 'key' }, h('span', { class: 'print', 'aria-hidden': 'true' }), 'No roster yet'),
      dayPanel()));
}

// The time last night's shift finishes, if it runs into this day
const finishing = date => { const before = data.days[addDays(date, -1)]; return before?.kind === 'shift' && overnight(before.times) ? clockTime(before.times.end) : null; };
function wordsOn(date) {
  const day = data.days[date];
  if (!day) return 'no roster yet';
  return day.kind === 'none' && finishing(date) ? `No shift starts, last night’s finishes at ${finishing(date)}` : dayWords(day);
}

function dayPanel() {
  const date = state.day;
  const day = data.days[date];
  const title = h('h3', {}, dayAndDate(date));
  if (state.edit) return editForm(title);
  const doubt = day?.kind === 'unknown';
  const clash = runsInto(data.days[addDays(date, -1)], day) ? `The night shift before it finishes at ${clockTime(data.days[addDays(date, -1)].times.end)}, after this one starts.`
    : runsInto(day, data.days[addDays(date, 1)]) ? 'It’s still going when the next day’s shift starts.' : '';
  const morning = !clash && day?.kind !== 'shift' && finishing(date);
  const more = !day ? 'You haven’t added a roster for this day.'
    : doubt ? 'This wasn’t clear on your screenshot. Check it in Employee Online, then fill it in.'
      : day.kind === 'shift' ? `${timeRange(day.times)}${overnight(day.times) ? ` on ${dayAndDate(addDays(date, 1))}` : ''}` : '';
  return h('div', { class: `picked${doubt || clash ? ' doubt' : ''}`, id: 'day', 'aria-live': 'polite' },
    day && day.kind !== 'none' && sticker(stickerFor(day)),
    h('div', {}, title, h('p', {}, h('b', {}, !day ? 'No roster yet' : day.kind === 'none' && morning ? 'No shift starts' : dayTitle(day))), more && h('p', {}, more), morning && h('p', {}, `Last night’s shift finishes at ${morning}.`), clash && h('p', {}, clash), day?.byHand && h('p', { class: 'small' }, 'You set this one yourself.')),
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

const STATES = { new: 'New', update: 'Changed', same: 'Already saved', left: 'Your change', ask: 'Check' };

// What the calendar will have on each day once it's saved, which isn't always what was read
const whatIsKept = (checked, comparison) => checked.days.map(day => {
  const how = comparison.states.get(day.date);
  if (how === 'left') return { ...comparison.before.get(day.date), date: day.date, how };
  return { ...day, ...(day.missed && { kind: 'unknown' }), how };
});
// 'Was 10 am to 2 pm', or the whole of it if more than the time is different
const wasWords = (was, day) => {
  const words = was.kind === 'shift' && day.kind === 'shift' && was.title === day.title ? timeRange(was.times) : dayWords(was);
  return `Was ${words[0].toLowerCase()}${words.slice(1)}`;
};

// The day a question is about, cut out of the screenshot and made bigger
function closeUp({ date }) {
  const at = state.roster.dates.indexOf(date);
  if (at < 0) return null;
  const week = state.pictures[Math.floor(at / 7)];
  const wide = week.width / 7;
  const canvas = h('canvas', { class: 'close-up', width: Math.round(wide), height: week.height });
  canvas.getContext('2d').drawImage(week, (at % 7) * wide, 0, wide, week.height, 0, 0, canvas.width, week.height);
  return picture(canvas, `${dayAndDate(date)} on your screenshot`);
}

function checkScreen() {
  const checked = currentReview();
  const comparison = currentComparison(checked);
  const { dates } = state.roster;
  const left = [...checked.questions, ...(comparison?.questions ?? [])].filter(q => !q.answer).length;
  const ready = checked.ready && comparison.ready;
  const kept = comparison ? whatIsKept(checked, comparison) : checked.days.map(day => ({ ...day, ...(day.missed && { kind: 'unknown' }) }));
  const changed = kept.filter(d => d.how === 'update');
  // Days off aren't listed, unless something there is changing
  const rest = kept.filter(d => d.how !== 'update' && (d.kind !== 'none' || d.how === 'left' || d.how === 'ask'));
  const line = day => {
    const was = comparison?.before.get(day.date);
    const title = day.missed ? 'Fill this in later' : day.kind === 'none' ? (day.how === 'update' ? 'No shift now' : dayTitle(day)) : day.title;
    return shiftLine({ ...day, title }, STATES[day.how], day.missed || inDoubt(day, comparison), day.how === 'update' && was && wasWords(was, day));
  };
  const notes = checked.leftOut.map(({ code, dates: on }) => `${code} is saved as ${code === 'DO' ? 'a day off' : 'no shift'} (${on.map(shortDate).join(', ')}).`);
  const nothingNew = ready && kept.every(d => d.how === 'same' || d.how === 'left');
  return [
    h('section', { 'aria-labelledby': 'roster-title' },
      h('h2', { id: 'roster-title', tabindex: '-1' }, `${dateRange(dates[0], dates.at(-1))} ${dates.at(-1).slice(0, 4)}`),
      withJump(summary(checked.days), left),
      h('div', { class: 'card' },
        rosterTable(checked.days.map(day => (day.missed ? { ...day, kind: 'unknown', title: 'Fill this in later' } : day)), comparison),
        h('figure', { class: 'row-picture' },
          h('figcaption', {}, 'Your screenshot, to compare'),
          state.pictures.map((canvas, i) => picture(canvas, `Week ${i + 1} of your screenshot`))))),
    questionList(checked.questions, 'Check before saving', (id, value) => set({ answers: { ...state.answers, [id]: value }, mine: {} }), { off: Boolean(state.busy), pictureOf: closeUp }),
    comparison && questionList(comparison.questions, 'Your calendar is different', (id, value) => set({ mine: { ...state.mine, [id]: value } }), { off: Boolean(state.busy), pictureOf: closeUp }),
    changed.length > 0 && h('section', { class: 'changes', 'aria-labelledby': 'changes-title' },
      h('h2', { id: 'changes-title' }, changed.length === 1 ? '1 day changes' : `${changed.length} days change`),
      h('ul', { class: 'shifts card' }, changed.map(line))),
    rest.length > 0 && h('section', { 'aria-labelledby': 'shifts-title' },
      h('h2', { id: 'shifts-title' }, !ready ? 'What I read' : changed.length ? 'Everything else' : 'Ready to save'),
      h('ul', { class: 'shifts card' }, rest.map(line))),
    footnotes({ leftOut: [], notes: [...notes, ...checked.notes] }),
    checked.remembered.size > 0 && h('ul', { class: 'notes' }, [...checked.remembered].map(([id, words]) => h('li', {}, words, ' ',
      h('button', { type: 'button', class: 'link', onclick: () => set({ again: [...state.again, id], mine: {} }) }, 'Ask me again')))),
    h('section', { class: 'save', 'aria-label': 'Save' },
      problemBox(),
      ready ? h('p', {}, nothingNew ? 'Your calendar already has all of this.' : 'This goes on your calendar, on this phone.') : withJump('Answer everything marked in yellow first.', left),
      button(state.busy || (nothingNew ? 'Done' : 'Save to my calendar'), saveRoster, { id: 'go', class: 'main', disabled: Boolean(!ready || state.busy) }),
      button('Cancel', () => goTo('calendar', noRoster))),
  ];
}

// ------------------------------------------------------------------- settings, and the lock

const DIGITS = store.DIGITS;
const passcodeField = (id, label, kind, more) => h('div', { class: 'field' }, h('label', { for: id }, label),
  h('input', { id, type: 'password', inputmode: 'numeric', autocomplete: kind, maxlength: DIGITS, enterkeyhint: 'done',
    ...(kind === 'new-password' && { passwordrules: `minlength: ${DIGITS}; maxlength: ${DIGITS}; allowed: digit;` }), ...more }));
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
        state.told && h('p', { class: 'said' }, state.told),
        h('label', { class: 'file again' }, h('input', { id: 'backup', type: 'file', accept: '.txt,text/plain', disabled: Boolean(state.busy), onchange: event => { const [file] = event.target.files; if (file) chooseBackup(file); } }), h('span', {}, 'Restore a backup')),
        backup?.locked && h('form', { class: 'start', novalidate: true, onsubmit: openLocked }, passcodeField('backup-passcode', 'The passcode it was made with', 'off'), go('Open it')),
        backup?.data && h('div', { class: 'sure' },
          h('p', {}, h('b', {}, `${count(Object.keys(backup.data.days).length, 'day')} in ${backup.name}.`), ' This replaces everything on your calendar now.'),
          h('div', { class: 'both' }, forGood('Replace', restore), button('Cancel', () => set({ backup: null })))))),
    h('section', {}, h('h2', {}, 'Delete everything'),
      h('div', { class: 'card start' }, state.sure === 'delete' ? sureDelete() : [h('p', {}, 'Takes your shifts and passcode out of this app. Backups you’ve made are files, so delete those yourself.'), button('Delete everything', () => { set({ sure: 'delete' }); document.getElementById('no')?.focus(); })])),
  ];
}
const sureDelete = () => h('div', { class: 'sure' }, h('p', {}, h('b', {}, 'Delete it all?'), ' It can’t be undone, unless you have a backup.'),
  h('div', { class: 'both' }, forGood('Delete', deleteAll), button('Keep it', () => set({ sure: '' }), { id: 'no' })));

function lockScreen() {
  return h('section', { class: 'locked' },
    h('span', { class: 'big-cat asleep', 'aria-hidden': 'true' }),
    h('h2', { tabindex: '-1' }, 'Your calendar is locked'),
    h('form', { class: 'card start', novalidate: true, onsubmit: event => { event.preventDefault(); tryPasscode(); } },
      passcodeField('passcode', 'Passcode', 'current-password', { oninput: event => { if (event.target.value.length === DIGITS) tryPasscode(); } }),
      h('button', { type: 'submit', id: 'open', class: 'main' }, 'Open'),
      h('p', { id: 'wrong', class: 'problem', role: 'alert' })),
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
let timer = 0;
document.addEventListener('visibilitychange', () => {
  // Covered as soon as it's left, so it isn't in the pictures the phone shows of open apps
  document.body.classList.toggle('away', document.hidden && (store.unlocked() || store.hasPasscode()));
  clearTimeout(timer);
  // Both, because a phone stops timers in apps it isn't showing, and its clock can be changed
  if (document.hidden) { left = Date.now(); timer = setTimeout(lockNow, AWAY); return; }
  const gone = Date.now() - left;
  if (gone > AWAY || gone < 0) lockNow();
  catchUp(true);
  // Opening the page looks for a new version by itself, but an app left open might not be opened for weeks
  navigator.serviceWorker?.getRegistration().then(kept => kept?.update()).catch(() => {});
});
setInterval(() => { if (!document.hidden) catchUp(false); }, 60_000);

// It can sit open for days, so what's next is worked out again. The rest is only drawn again when
// it's become another day, because that would wipe out whatever is being typed or read.
function catchUp(back) {
  if (!data || state.busy || state.screen !== 'calendar') return;
  const now = rightNow().date;
  if (now === today || state.edit) showHeadline();
  else set(back || state.day === today ? showing(now) : {});
}

// Another tab changed what's saved. Half-finished work stays, unless the passcode has changed too,
// because then this page could be showing something that's meant to be locked or deleted.
window.addEventListener('storage', () => {
  if (!store.changedElsewhere()) return;
  if ((state.screen === 'check' || state.edit) && store.unlocked() === store.hasPasscode()) return;
  window.location.reload();
});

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
