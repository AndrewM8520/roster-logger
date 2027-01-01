import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startBrowser } from './open-app.mjs';
import { cellsFrom } from '../make-roster.mjs';
import { D, N } from '../make-screen.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
after(() => browser.close());

// 320 wide is an iPhone mini set to Larger Text
const SCREENS = [{ colorScheme: 'light' }, { colorScheme: 'dark' }, { viewport: { width: 320, height: 550 } }, { viewport: { width: 1280, height: 800 } }];

// Apple's smallest comfortable size for a fingertip is 44 points
const tooSmall = () => [...document.querySelectorAll('button, summary, input:not([type=radio], [type=checkbox]), .options label')]
  .filter(e => { const { width, height } = e.getBoundingClientRect(); return width < 44 || height < 44; }).map(e => e.outerHTML);

test('no accessibility problems in light or dark, on a small phone or a laptop', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  await Promise.all(SCREENS.map(async options => {
    const { page, choose, chooseFile, pick, connect, save } = await browser.open({ bypassCSP: true, ...options });
    const scan = async where => {
      const { violations } = await page.evaluate(() => globalThis.axe.run());
      assert.deepEqual(violations.map(v => `${v.id}: ${v.nodes[0].html}`), [], `${where} ${JSON.stringify(options)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${where} scrolls sideways`);
      assert.deepEqual(await page.evaluate(tooSmall), [], `${where} has something too small to tap`);
    };
    await page.evaluate(axe);
    await scan('start');
    await choose({ cells: cellsFrom('D|D?|AL|ADO| | |R| | |N|N| | | '), mine: { hours: '99' } });
    await scan('questions');
    await pick('code-', 'ICU Day'); await pick('hours', 'checked it');
    await connect();
    await scan('ready to save');
    await save();
    await scan('saved');
    await page.goto(`${browser.url}leopard.html`);
    await page.evaluate(axe);
    await scan('leopard start');
    await chooseFile(await browser.screenshot({ cells: `${D}|${N}| | | |${N}| `, first: '2026-12-21', holidays: { '2026-12-26': 'Made Up Public Holiday' } }));
    await scan('leopard questions');
    for (const id of ['read-', 'times-D', 'times-N']) await page.locator(`[data-question^="${id}"] input`).last().check();
    await page.click('#go');
    await page.waitForSelector('#said');
    await scan('leopard calendar');
    await page.click('#day-2026-12-26');
    await scan('leopard question mark');
    await page.click('#change');
    await page.check('#is-night');
    await scan('leopard changing a day');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.click('#settings');
    await scan('leopard settings');
    await page.fill('#new-passcode', '482913'); await page.fill('#again', '482913');
    await page.getByRole('button', { name: 'Turn the passcode on' }).click();
    await page.waitForSelector('#said');
    await page.reload();
    await page.waitForSelector('#passcode');
    await page.evaluate(axe);
    await scan('leopard locked');
    await page.goto(`${browser.url}privacy.html`);
    await page.evaluate(axe);
    await scan('privacy');
  }));
});
