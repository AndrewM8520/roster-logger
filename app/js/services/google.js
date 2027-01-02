// Google sign-in and the calendar. The access lasts an hour, is kept in memory only, and
// covers calendars this app made plus the names of the others.
import { GOOGLE_CLIENT_ID } from '../config.js';
import { TIMEZONE } from '../core/events.js';
import { addDays } from '../core/dates.js';
import { list } from '../core/words.js';

const API = 'https://www.googleapis.com/calendar/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',           // make a calendar, and change events on it
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly', // find that calendar again next time
];
const NAME = 'Work shifts';
const MARK = '[roster-logger]';   // in the calendar's description, so it can be renamed and still be found
const TRIES = 4;

export class GoogleError extends Error {}
export const isSetUp = () => Boolean(GOOGLE_CLIENT_ID);

let token = null;
export const signedIn = () => token !== null;

export function signIn() {
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google?.accounts?.oauth2;
    if (!oauth) { reject(new GoogleError('Google’s sign-in hasn’t loaded. Check your connection, then reload the page.')); return; }
    oauth.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES.join(' '),
      callback(reply) {
        if (reply.error) reject(new GoogleError('Google didn’t give access, so nothing has been saved.'));
        else if (!oauth.hasGrantedAllScopes(reply, ...SCOPES)) reject(new GoogleError('The app needs both permissions. Connect again and tick both boxes.'));
        else { token = reply.access_token; resolve(); }
      },
      error_callback(error) {
        reject(new GoogleError(error.type === 'popup_failed_to_open'
          ? 'The Google window was blocked. Allow pop-ups for this page, then try again.'
          : 'The Google window was closed before it finished. Nothing has been saved.'));
      },
    }).requestAccessToken();
  });
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Requests are sent again if there's no answer. That's safe for events, because each has a fixed
// id. It isn't for making a calendar, so that says once.
async function call(method, path, { query, body, once = false } = {}) {
  const url = `${API}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
  for (let attempt = 1; ; attempt++) {
    let response = null;
    try {
      response = await fetch(url, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000),
      });
    } catch { /* no connection, or no answer in time */ }
    if (response?.ok) return response.status === 204 ? null : response.json();
    if (response?.status === 401) { token = null; throw new GoogleError('Google has signed you out. Connect again to carry on.'); }

    const reason = response ? (await response.json().catch(() => null))?.error?.errors?.[0]?.reason : null;
    const refused = response?.status === 429 || /rateLimitExceeded/i.test(reason ?? '');   // so it wasn't done
    const unsure = !response || response.status >= 500;
    if (!(refused || (unsure && !once)) || attempt === TRIES) {
      const error = new GoogleError(response ? `Google Calendar refused that (${response.status}${reason ? `, ${reason}` : ''}).` : 'I can’t reach Google Calendar. Check your connection.');
      error.status = response?.status ?? 0;
      throw error;
    }
    await pause(400 * 2 ** attempt + Math.random() * 200);
  }
}

async function listAll(path, query) {
  const items = [];
  let pageToken;
  do {
    const page = await call('GET', path, { query: { ...query, ...(pageToken && { pageToken }) } });
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

// null if there isn't one yet
export async function findCalendar() {
  const mine = (await listAll('/users/me/calendarList', { maxResults: 250, showHidden: true }))
    .filter(c => c.accessRole === 'owner' && c.description?.includes(MARK));
  if (mine.length > 1) {
    // They can have the same name, so what's on each one is how to tell them apart
    const each = await Promise.all(mine.map(async c => {
      const shifts = (await listAll(events(c), { singleEvents: true, maxResults: 2500 })).length;
      return `“${c.summaryOverride ?? c.summary}” with ${shifts || 'no'} ${shifts === 1 ? 'shift' : 'shifts'}`;
    }));
    throw new GoogleError(`You have ${mine.length} calendars made by this app: ${list(each)}. In Google Calendar, delete the one you don’t use, or unsubscribe from it if it’s someone else’s. Then try again.`);
  }
  return mine[0] ? { id: mine[0].id, name: mine[0].summaryOverride ?? mine[0].summary, location: mine[0].location ?? '' } : null;
}

export async function makeCalendar(location) {
  try {
    const made = await call('POST', '/calendars', {
      once: true, body: { summary: NAME, timeZone: TIMEZONE, description: `Shifts added from the roster. ${MARK}`, ...(location && { location }) },
    });
    return { id: made.id, name: made.summary, location };
  } catch (error) {
    if (!token || (error.status > 0 && error.status < 500)) throw error;
    // Google could have made it and the answer got lost. Making another would mean two.
    await pause(1500);
    const there = await findCalendar();
    if (there) return there;
    throw new GoogleError('Google didn’t answer when I asked for a new calendar, so nothing has been saved. Wait a minute, then connect again.');
  }
}

const events = calendar => `/calendars/${encodeURIComponent(calendar.id)}/events`;

// Reaches well past the roster, so a shift that was moved to another week is still found
export const listEvents = (calendar, dates) => listAll(events(calendar), {
  timeMin: `${addDays(dates[0], -366)}T00:00:00Z`, timeMax: `${addDays(dates.at(-1), 366)}T00:00:00Z`,
  timeZone: TIMEZONE, singleEvents: true, showDeleted: true, maxResults: 2500,
});

// Carries on past a failure. What worked is decided afterwards by reading the calendar back.
export async function save(calendar, actions, onProgress) {
  let done = 0;
  for (const { how, id, event } of actions) {
    try {
      if (how === 'insert') await call('POST', events(calendar), { body: event });
      if (how === 'update') await call('PUT', `${events(calendar)}/${id}`, { body: event });
      if (how === 'delete') await call('DELETE', `${events(calendar)}/${id}`);
    } catch (error) {
      if (!token) throw error;
      console.warn(`Couldn’t ${how} ${id}: ${error.message}`);
    }
    onProgress(++done);
  }
}
