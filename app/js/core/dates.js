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
export const dayAndDate = iso => `${capital(weekday(iso))} ${shortDate(iso)}`;
