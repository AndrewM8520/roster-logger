import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startBrowser } from './open-app.mjs';
import { cellsFrom } from '../make-roster.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
after(() => browser.close());

test('no accessibility problems in light or dark, on a phone or a laptop', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const options of [{ colorScheme: 'light' }, { colorScheme: 'dark' }, { viewport: { width: 1280, height: 800 } }]) {
    const { page, choose, pick, connect } = await browser.open({ bypassCSP: true, ...options });
    const scan = async where => {
      const { violations } = await page.evaluate(() => globalThis.axe.run());
      assert.deepEqual(violations.map(v => `${v.id}: ${v.nodes[0].html}`), [], `${where} ${JSON.stringify(options)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${where} scrolls sideways`);
    };
    await page.evaluate(axe);
    await scan('start');
    await choose({ cells: cellsFrom('D|D?|AL|ADO| | |R| | |N|N| | | '), mine: { hours: '99' } });
    await scan('questions');
    await pick('code-', 'ICU Day'); await pick('hours', 'checked it');
    await connect();
    await scan('ready to save');
  }
});
