// The name and location are kept on this device. They can also come from a personal link, with
// #name=WATTLE%20K.&work=Ward%201 on the end of the address. Browsers never send the part after
// the # to a website, so the details stay out of this public code and off the server. An iPhone
// can clear what a page has saved after a week without a visit, but a bookmarked link still works.
const KEY = 'roster-logger';

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}

export function loadSettings() {
  const { name = '', location = '', link = '' } = read();
  const saved = { name: String(name), location: String(location), link: String(link) };
  const { hash } = globalThis.location;
  const details = new URLSearchParams(hash.slice(1));
  // A link counts the first time it's used. After that, anything changed by hand is kept.
  if (!details.has('name') || hash === saved.link) return saved;
  return { name: details.get('name'), location: details.get('work') ?? saved.location, link: hash };
}
export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private browsing: type it again next time */ }
}
