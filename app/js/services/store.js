// Keeps the schedule on this device, and nowhere else. With a passcode on, what's kept is
// encrypted, so the lock isn't only a screen in front of it.
//
// What a passcode is good for: someone who picks up the phone while it's unlocked. Six digits
// can be worked through by a computer that has a copy of the encrypted text, so it isn't a
// reason to post a backup somewhere public.
import { cleanData, empty } from '../core/my-roster.js';

const KEY = 'my-roster';
const TRIES = 'my-roster-tries';
const VERSION = 1;
const ROUNDS = 600_000;   // OWASP's number for PBKDF2 with SHA-256
const MOST_ROUNDS = 2_000_000;
const FREE_TRIES = 5;
export const DIGITS = 6;
const MINUTE = 60_000;
export const BIGGEST_BACKUP = 1_000_000;

export class StoreError extends Error {}

let lock = null;   // { key, salt, rounds } while it's unlocked and there's a passcode
let last = null;   // what was there when this page last looked, to notice another tab changing it

const toText = bytes => btoa(Array.from(new Uint8Array(bytes), b => String.fromCharCode(b)).join(''));
const toBytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function read() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
function write(text) {
  try { localStorage.setItem(KEY, text); } catch { /* checked below, because it can also fail quietly */ }
  if (read() !== text) throw new StoreError('This browser isn’t letting the app save, so nothing has been kept. Private browsing can cause that.');
  last = text;
}

// { data }, { locked: true }, or null if it isn't something this app wrote
function parse(text) {
  try {
    const found = JSON.parse(text);
    if (found?.v !== VERSION) return null;
    if (typeof found.locked === 'string') {
      const { locked, salt, iv, rounds } = found;
      const right = [salt, iv].every(t => typeof t === 'string') && Number.isInteger(rounds) && rounds > 0 && rounds <= MOST_ROUNDS;
      return right ? { locked, salt, iv, rounds } : null;
    }
    const data = cleanData(found.data);
    return data && { data };
  } catch { return null; }
}

async function keyFrom(passcode, salt, rounds) {
  const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  // It can be used from here, but not read out again
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: toBytes(salt), iterations: rounds }, typed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// null for the wrong passcode
async function decrypt({ locked, iv }, key) {
  let text;
  try { text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(iv) }, key, toBytes(locked)); } catch { return null; }
  return cleanData(JSON.parse(new TextDecoder().decode(text)));
}
async function encrypt(data, { key, salt, rounds }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));   // never the same one twice
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ v: VERSION, salt, iv: toText(iv), rounds, locked: toText(locked) });
}

// What's here: { data }, { locked: true } or { broken: true }
export function open() {
  last = read();
  if (last === null) return { data: empty() };
  const found = parse(last);
  if (!found) return { broken: true };
  return found.data ? { data: found.data } : { locked: true };
}
export const hasPasscode = () => Boolean(parse(read())?.locked);
export const changedElsewhere = () => read() !== last;
// Whether this page has the passcode's key. What's kept can be deleted from another tab, so asking
// storage whether there's a passcode isn't enough to decide whether to lock.
export const unlocked = () => lock !== null;

export async function save(data) {
  if (changedElsewhere()) throw new StoreError('Your calendar was changed in another tab, so this wasn’t saved. Reload the page and try again.');
  const text = lock ? await encrypt(data, lock) : JSON.stringify({ v: VERSION, data });
  if (!lock && hasPasscode()) throw new StoreError('It’s locked. Put in your passcode, then try again.');
  write(text);
  // The phone can clear what a page keeps when it's short of room, unless it agrees not to
  navigator.storage?.persist?.().catch(() => {});
}

// ---------------------------------------------------------------------------- the passcode

const tries = () => { try { return JSON.parse(localStorage.getItem(TRIES)) ?? {}; } catch { return {}; } };

// How many minutes until another try is allowed
export function waitLeft(now = Date.now()) {
  const { until = 0 } = tries();
  return Math.min(60, Math.max(0, Math.ceil((until - now) / MINUTE)));
}

// The data, or null for the wrong passcode
export async function unlock(passcode) {
  if (waitLeft()) return null;
  const text = read();
  const found = parse(text);
  if (!found?.locked) throw new StoreError('There’s nothing locked here. Reload the page.');
  const key = await keyFrom(passcode, found.salt, found.rounds);
  const data = await decrypt(found, key);
  if (!data) {
    const wrong = (tries().wrong ?? 0) + 1;
    // 1 minute after the fifth, then 2, 4, 8, up to an hour
    const until = wrong < FREE_TRIES ? 0 : Date.now() + Math.min(60, 2 ** (wrong - FREE_TRIES)) * MINUTE;
    localStorage.setItem(TRIES, JSON.stringify({ wrong, until }));
    return null;
  }
  localStorage.removeItem(TRIES);
  lock = { key, salt: found.salt, rounds: found.rounds };
  last = text;
  return data;
}
export const forgetKey = () => { lock = null; };

// Someone gets five tries before they have to wait, so the first five they'd think of are refused
const COMMON = ['112233', '123321', '111222', '102030', '159753', '147258', '258456', '123654', '789456', '654123'];
export function whyNot(passcode) {
  if (!new RegExp(`^\\d{${DIGITS}}$`).test(passcode)) return `Use ${DIGITS} digits.`;
  const easy = /^(\d{1,3})\1+$/.test(passcode) || '01234567890'.includes(passcode) || '09876543210'.includes(passcode) || COMMON.includes(passcode);
  return easy ? 'That one’s too easy to guess. Choose another.' : '';
}

export async function setPasscode(passcode, data) {
  const salt = toText(crypto.getRandomValues(new Uint8Array(16)));
  const next = { key: await keyFrom(passcode, salt, ROUNDS), salt, rounds: ROUNDS };
  if (changedElsewhere()) throw new StoreError('Your calendar was changed in another tab, so the passcode wasn’t set. Reload the page and try again.');
  write(await encrypt(data, next));
  lock = next;
}
// Whoever turns it off has to know it, even if the app is already open
export async function removePasscode(passcode) {
  const data = await unlock(passcode);
  if (!data) return false;
  write(JSON.stringify({ v: VERSION, data }));
  lock = null;
  return true;
}

export function deleteAll() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(TRIES); } catch { /* nothing was kept */ }
  lock = null;
  last = read();
}

// ------------------------------------------------------------------------------- backups

// Exactly what's kept, so a locked calendar makes a locked backup
export function backup() {
  const text = read();
  if (!text) throw new StoreError('There’s nothing saved on this phone to back up.');
  return text;
}

// { data }, or { locked: true } if it needs its passcode. null data from openBackup is a wrong one.
export function readBackup(text) {
  const found = text.length <= BIGGEST_BACKUP ? parse(text) : null;
  if (!found) throw new StoreError('That isn’t a backup from this app, or it’s damaged. Nothing has changed.');
  return found.data ? { data: found.data } : { locked: true };
}
export async function openBackup(text, passcode) {
  const found = parse(text);
  return decrypt(found, await keyFrom(passcode, found.salt, found.rounds));
}
