import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startBrowser } from './open-app.mjs';
import { cellsFrom } from '../make-roster.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
after(() => browser.close());

// 320 wide is an iPhone mini set to Larger Text
const SCREENS = [{ colorScheme: 'light' }, { colorScheme: 'dark' }, { viewport: { width: 320, height: 550 } }, { viewport: { width: 1280, height: 800 } }];

// Apple's smallest comfortable size for a fingertip is 44 points
const tooSmall = () => [...document.querySelectorAll('button, input:not([type=radio], [type=checkbox]), .options label')]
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
    await chooseFile(await browser.screenshot({ holidays: { '2027-01-23': 'Made Up Public Holiday' } }));
    await scan('leopard questions');
    await page.goto(`${browser.url}privacy.html`);
    await page.evaluate(axe);
    await scan('privacy');
  }));
});
