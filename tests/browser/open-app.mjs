// Starts the app on a fixed day, in the Chrome that's already installed. With BROWSER=webkit
// it's Safari's engine instead, which is what every browser on an iPhone uses.
import { chromium, webkit } from 'playwright-core';
import { serve } from '../../scripts/serve.mjs';
import { fakeGoogle } from './fake-google.mjs';
import { ME, rosterPages, sampleStaff, toPdf } from '../make-roster.mjs';
import { takeScreenshot } from '../make-screen.mjs';

const launch = () => (process.env.BROWSER === 'webkit' ? webkit.launch() : chromium.launch({ channel: 'chrome' }));

// An iPhone mini, with Safari's bars showing
export const PHONE = { width: 375, height: 629 };

export async function startBrowser() {
  const [server, browser] = await Promise.all([serve(), launch()]);
  return {
    url: server.url,
    closePages: () => Promise.all(browser.contexts().map(c => c.close())),
    close: async () => { await browser.close(); server.close(); },
    screenshot: options => takeScreenshot(browser, options),
    async open({ google = fakeGoogle(), link = '', ward = 'yes', times = [], viewport = PHONE, ...options } = {}) {
      const context = await browser.newContext({ viewport, timezoneId: 'Australia/Sydney', locale: 'en-AU', ...options });
      context.setDefaultTimeout(15_000);   // the first PDF can be slow to open on a busy computer
      await google.attach(context);
      // Someone who has used it before, unless a test says otherwise
      await context.addInitScript(said => {
        try { if (said && !localStorage.getItem('roster-logger')) localStorage.setItem('roster-logger', JSON.stringify(said)); } catch { /* about:blank has no storage */ }
      }, ward && { ward, times });
      const page = await context.newPage();
      const problems = [];
      const contacted = [];
      page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
      page.on('pageerror', e => problems.push(String(e)));
      page.on('request', r => contacted.push({ url: r.url(), body: r.postData() ?? '' }));
      await page.clock.install({ time: new Date('2026-12-26T17:30:00+11:00') });
      await page.goto(server.url + link);
      await page.waitForSelector('#file', { state: 'attached' });
      const chooseFile = async file => {
        if (await page.isVisible('#change')) await page.click('#change');
        await page.setInputFiles('#file', file);
        await page.waitForSelector('#app[data-busy=""]');
      };
      return {
        page, google, problems, contacted, chooseFile,
        async choose({ name = ME, cells, mine, change, first, pdf } = {}) {
          if (await page.isVisible('#change')) await page.click('#change');
          if (name !== null) await page.fill('#name', name);
          const buffer = pdf ?? toPdf(rosterPages({ staff: sampleStaff(cells, mine), change, first }));
          await chooseFile({ name: 'roster.pdf', mimeType: 'application/pdf', buffer });
        },
        async connect() { await page.click('#go'); await page.waitForSelector('#go:has-text("Save to calendar"), .save:has-text("nothing to add"), .problem'); },
        async save() { await page.click('#go'); await page.waitForSelector('.result, .problem'); },
        day: date => page.locator(`li[data-date="${date}"]`).innerText().then(t => t.replace(/\s+/g, ' ')),
        // The fortnight as shown: date, sticker and printed code
        cells: () => page.$$eval('.calendar td', list => list.map(td => {
          const text = selector => td.querySelector(selector)?.textContent ?? '';
          return `${td.dataset.cell.slice(8)} ${td.querySelector('.sticker')?.classList[1] ?? '-'} ${text('.code')}`.trim();
        })),
        pick: (question, option) => page.locator(`[data-question^="${question}"]`).getByLabel(option).check(),
        goOff: () => page.isDisabled('#go'),
      };
    },
  };
}
