// The name and location are typed in once and kept on this device
const KEY = 'roster-logger';

export function loadSettings() {
  try {
    const { name = '', location = '' } = JSON.parse(localStorage.getItem(KEY)) ?? {};
    return { name: String(name), location: String(location) };
  } catch { return { name: '', location: '' }; }
}
export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private browsing: type it again next time */ }
}
