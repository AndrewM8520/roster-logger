// Dates as 'YYYY-MM-DD' text, worked out in UTC so a clock change can't move a day.
const DAY = 86_400_000;
export const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const utc = iso => new Date(`${iso}T00:00:00Z`);
const capital = word => word[0] + word.slice(1).toLowerCase();

// null for a day that doesn't exist, such as 30 February
export function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCMonth() === month && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}
export const addDays = (iso, days) => new Date(utc(iso).getTime() + days * DAY).toISOString().slice(0, 10);
export const weekday = iso => WEEKDAYS[utc(iso).getUTCDay()];
export const shortDate = iso => `${utc(iso).getUTCDate()} ${capital(MONTHS[utc(iso).getUTCMonth()])}`;
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// '19:30' is '7:30 pm'
export function clockTime(time) {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
}
// '18 to 31 January', or '28 December to 10 January'
export function dateRange(from, to) {
  const [a, b] = [from, to].map(iso => ({ day: utc(iso).getUTCDate(), month: LONG_MONTHS[utc(iso).getUTCMonth()] }));
  return `${a.day}${a.month === b.month ? '' : ` ${a.month}`} to ${b.day} ${b.month}`;
}
export const dayName = iso => capital(weekday(iso));
export const dayAndDate = iso => `${capital(weekday(iso))} ${shortDate(iso)}`;
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
// '2027-01' is 'January 2027'
export const monthName = month => `${LONG_MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
