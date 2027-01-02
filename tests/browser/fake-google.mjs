// A stand-in for Google's sign-in and calendar. It keeps events in memory, answers the way
// the real one does (times come back with an offset, a used id is refused), and can be told
// to go wrong.
const SIGN_IN = `globalThis.google = { accounts: { oauth2: {
  initTokenClient: options => ({ requestAccessToken: () => setTimeout(() => {
    const how = globalThis.fakeSignIn;
    if (how === 'closed') options.error_callback({ type: 'popup_closed' });
    else if (how === 'denied') options.callback({ error: 'access_denied' });
    else options.callback({ access_token: 'fake-token', scope: how === 'partial' ? options.scope.split(' ')[0] : options.scope });
  }, 10) }),
  hasGrantedAllScopes: (reply, ...scopes) => scopes.every(s => reply.scope.split(' ').includes(s)),
} } };`;

export function fakeGoogle() {
  const calendars = [{ id: 'her-own', summary: 'Personal', accessRole: 'owner' }];
  const events = new Map();   // for each calendar, id to event
  const requests = [];
  const fake = {
    calendars, requests, failWhen: null, signIn: 'ok',
    loseAnswer: null,   // for requests that work, but the reply never arrives
    wait: null,         // a promise to wait for before each answer
    addList: id => events.set(id, new Map()),
    events: () => [...(events.get('work') ?? new Map()).values()],
    put(event) { events.get('work').set(event.id, event); },
    remove(id) { events.delete(id); calendars.splice(calendars.findIndex(c => c.id === id), 1); },
    writes: () => requests.filter(r => r.method !== 'GET'),
    async attach(context) {
      await context.addInitScript(how => { globalThis.fakeSignIn = how; }, fake.signIn);
      await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: SIGN_IN }));
      await context.route('**/js/config.js', route => route.fulfill({ contentType: 'text/javascript', body: 'export const GOOGLE_CLIENT_ID = "fake";' }));
      await context.route('https://www.googleapis.com/calendar/v3/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        const seen = { method: request.method(), path: decodeURIComponent(url.pathname.replace('/calendar/v3', '')), body: request.postDataJSON(), auth: request.headers().authorization };
        requests.push(seen);
        await fake.wait;
        const status = fake.failWhen?.(seen);
        if (!status && fake.loseAnswer?.(seen)) { answer(seen); return route.abort(); }
        const [code, body] = status ? [status, { error: { errors: [{ reason: 'fake' }] } }] : answer(seen);
        return route.fulfill({ status: code, contentType: 'application/json', body: code === 204 ? '' : JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
      });
    },
  };

  const offset = when => (when.dateTime ? { ...when, dateTime: `${when.dateTime}+11:00` } : when);
  function answer({ method, path, body }) {
    if (path === '/users/me/calendarList') return [200, { items: calendars }];
    if (path === '/calendars' && method === 'POST') {
      calendars.push({ id: 'work', accessRole: 'owner', ...body });
      events.set('work', new Map());
      return [200, { id: 'work', ...body }];
    }
    const [, calendar, , id] = path.split('/').slice(1).length >= 3 ? ['', ...path.split('/').slice(2)] : [];
    const list = events.get(calendar);
    if (!list) return [404, {}];
    if (method === 'GET') return [200, { items: [...list.values()] }];
    if (method === 'DELETE') { list.set(id, { ...list.get(id), status: 'cancelled' }); return [204]; }
    if (method === 'POST' && list.has(body.id)) return [409, { error: { errors: [{ reason: 'duplicate' }] } }];
    const event = { ...body, start: offset(body.start), end: offset(body.end) };
    list.set(event.id, event);
    return [200, event];
  }
  return fake;
}
