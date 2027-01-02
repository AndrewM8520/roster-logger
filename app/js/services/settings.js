// The name and location are kept on this device, and whether the shift times are right for this
// person ('yes', 'no', or '' if they haven't said). The name and location can also come from a personal link, with
// #name=WATTLE%20K.&work=Ward%201 on the end of the address. Browsers never send the part after
// the # to a website, so the details stay out of this public code and off the server. An iPhone
// can clear what a page has saved after a week without a visit, but a bookmarked link still works.
const KEY = 'roster-logger';

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}

export function loadSettings() {
  const { name = '', location = '', link = '', ward = '' } = read();
  const saved = { name: String(name), location: String(location), link: String(link), ward: String(ward) };
  const { hash } = globalThis.location;
  const details = new URLSearchParams(hash.slice(1));
  // A link counts the first time it's used. After that, anything changed by hand is kept.
  if (!details.has('name') || hash === saved.link) return saved;
  // Anyone can write a link, and the workplace goes on every shift, so it can't be a web address
  const address = /[:/]{2}|www\.|\.\w+\/|\w{3}\.[a-z]{2}/i;
  if ([...details.values()].some(text => text.length > 60) || address.test(details.get('work') ?? '')) return saved;
  return { name: details.get('name'), location: details.get('work') ?? saved.location, link: hash, ward: '' };
}
export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private browsing: type it again next time */ }
}
