// Opens the leopard version with some shifts already on it
const TIMES = ['D 07:00-19:30', 'N 19:00-07:30', 'D 10:00-14:00'];
export const DAY = { kind: 'shift', code: 'D', shift: 'day', title: 'Day shift', times: { start: '07:00', end: '19:30' } };
export const NIGHT = { kind: 'shift', code: 'N', shift: 'night', title: 'Night shift', times: { start: '19:00', end: '07:30' } };
export const OFF = { kind: 'none', code: '' };
export const CODE = '482913';

// The clock is stopped near Saturday 26 December 2026, 5:30 pm. days is what's already saved.
export async function openLeopard(browser, { days = {}, times = TIMES, ...options } = {}) {
  const app = await browser.open({ link: 'leopard.html', ward: null, ...options });
  const { page } = app;
  if (days) { await page.evaluate(data => localStorage.setItem('my-roster', JSON.stringify({ v: 1, data })), { days, times }); await page.reload(); await page.waitForSelector('#app[data-busy]'); }
  return {
    ...app,
    add: async file => { await page.setInputFiles('#file', file); await page.waitForSelector('#roster-title, #problem'); },
    save: async () => { await page.click('#go'); await page.waitForSelector('#said, #problem'); },
    kept: () => page.evaluate(() => JSON.parse(localStorage.getItem('my-roster'))),
    label: date => page.getAttribute(`#day-${date}`, 'aria-label'),
    press: name => page.getByRole('button', { name, exact: true }).click(),
    next: () => page.innerText('#headline').then(t => t.replace(/\s+/g, ' ').trim()),
  };
}
export async function lockIt({ page, press }) {
  await page.click('#settings');
  await page.fill('#new-passcode', CODE); await page.fill('#again', CODE);
  await press('Turn the passcode on');
  await page.waitForSelector('#said');
}
