// What the codes on the roster mean. Anything that isn't listed here is never guessed:
// the app asks about it, and nothing can be saved until it's answered.

import { clockTime } from './dates.js';

export const TIMES = {
  day: { start: '07:00', end: '19:30' },
  night: { start: '19:00', end: '07:30' },
};

// hours: what the roster counts the code as in its HRS column. More than one if either is fine.
const CODES = {
  D: { kind: 'shift', shift: 'day', hours: [12] },
  N: { kind: 'shift', shift: 'night', hours: [12] },
  DR: { kind: 'shift', shift: 'day', requested: true, hours: [12] },
  NR: { kind: 'shift', shift: 'night', requested: true, hours: [12] },
  AL: { kind: 'allDay', title: 'Annual leave', hours: [12] },
  ADO: { kind: 'allDay', title: 'ADO', hours: [8, 12] },
  // Known, and left out of the calendar on purpose
  R: { kind: 'none', hours: [0] },
  OFF: { kind: 'none', hours: [0] },
  SND: { kind: 'none', hours: [0] },
  SNN: { kind: 'none', hours: [0] },
  PAT: { kind: 'none', hours: [0] },
  '4EHSTUDY': { kind: 'none', hours: [0] },
  EH4STUDY: { kind: 'none', hours: [0] },
};

// '7 am to 7:30 pm'
export const timeRange = ({ start, end }) => `${clockTime(start)} to ${clockTime(end)}`;
export const shiftTimes = shift => timeRange(TIMES[shift]);
// A screenshot has each shift's times printed on it. The PDF only says day or night.
export const timesOf = day => day.times ?? TIMES[day.shift];
export const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const overnight = ({ start, end }) => minutes(end) <= minutes(start);
// Whether a shift is still going when the next day's one starts
export const runsInto = (day, next) => day?.kind === 'shift' && next?.kind === 'shift'
  && overnight(timesOf(day)) && minutes(timesOf(day).end) > minutes(timesOf(next).start);
export const shiftTitle = (unit, shift) => `${unit} ${shift === 'day' ? 'Day' : 'Night'}`;

// null if the code isn't known
export function readCode(text) {
  const code = text.toUpperCase().replace(/\s+/g, '');
  const hdu = code.endsWith('^');
  const base = hdu ? code.slice(0, -1) : code;
  if (!Object.hasOwn(CODES, base)) return null;
  const meaning = CODES[base];
  if (meaning.kind !== 'shift') return hdu ? null : { ...meaning };   // ^ only means something on a shift
  const unit = hdu ? 'HDU' : 'ICU';
  return { ...meaning, unit, title: shiftTitle(unit, meaning.shift) };
}
