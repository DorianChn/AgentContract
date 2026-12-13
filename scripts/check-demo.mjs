import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { demoOrigin, storeOrigin, json } from '../lib/files.mjs';
import { withChrome, tab } from '../lib/browser.mjs';

await mkdir('runs', { recursive: true });
export const dir = await mkdtemp('runs/ui-');
console.log('Screenshots and downloads', dir);
await withChrome([demoOrigin, storeOrigin], async (cdp, browser) => {
  const requests = [];
  cdp.onEvent(({ method, params }) => {
    if (method === 'Network.requestWillBeSent') {
      const { url, method: verb } = params.request;
      if (url.startsWith('http')) requests.push({ origin: new URL(url).origin, verb });
    }
  });
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: resolve(dir) });
  await tab(cdp, demoOrigin, async (evaluate, send) => {
    const wait = async test => {
      for (let i = 0; i < 180; i++) {
        if (await evaluate(test)) return;
        await delay(100);
      }
      throw Error('Page timeout ' + await evaluate('document.body.innerText'));
    };
    const screenshot = async (width, name) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 920, deviceScaleFactor: 1, mobile: false });
      await delay(460);
      assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(dir + '/' + name + '.png', Buffer.from(data, 'base64'));
    };
    const click = async selector => {
      const { x, y } = await evaluate('(() => {const b=document.querySelector(' + JSON.stringify(selector) +
        '); b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect();' +
        'return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    };
    const source = 'document.querySelector("#source").textContent';
    await wait(source + ' === "Recorded CLI example"');
    await screenshot(1440, 'recorded');
    const ids = new Set();
    const cases = [];
    for (const [variant, verdict] of [['normal','PASS'], ['equivalent','PASS'], ['shifted','FAIL']]) {
      await click('[data-variant=' + variant + ']');
      await wait('!document.querySelector("[data-variant]").disabled');
      const view = await evaluate('document.body.innerText');
      assert.equal(await evaluate(source), 'Live browser run', view);
      await wait('!document.querySelector("#official").hidden');
      const saved = await evaluate('document.querySelector("#partner-result").textContent');
      assert(saved.includes('/' + variant + '/store'));
      assert.equal(await evaluate('document.querySelector("#check-status").textContent'), 'Recorded · exits 0 / 0');
      const reads = await evaluate('Array.from(document.querySelectorAll("#receipts details pre"), node => JSON.parse(node.textContent))');
      const displayed = await evaluate('Array.from(document.querySelectorAll(".pair pre"), node => JSON.parse(node.textContent))');
      assert.deepEqual(displayed, reads.flatMap(row => Object.values(row.reads).map(r => r.receipt.result)));
      assert.equal(reads.length, 2);
      for (const row of reads) {
        assert.equal(row.comparison.verdict, verdict);
        cases.push({ variant, verdict, delta: row.comparison.deltaCents ?? row.comparison.deltaMs,
          unit: row.comparison.deltaCents === undefined ? 'ms' : 'cent' });
        for (const [side, read] of Object.entries(row.reads)) {
          assert.equal(read.target, storeOrigin + '/' + (side === 'baseline' ? 'baseline' : variant) + '/store');
          assert.equal(read.caller, demoOrigin);
          assert.equal(read.effect, 'read');
          assert(read.receipt.requestId);
          assert.equal(read.receipt.status, 'succeeded');
          ids.add(read.receipt.requestId);
        }
      }
      assert.equal(reads[0].comparison.deltaHours, variant === 'shifted' ? 8 : 0);
      assert.equal(reads[1].comparison.deltaCents, variant === 'shifted' ? '148401' : '0');
      await click('#download');
      await evaluate('scrollTo(0,0)');
      await screenshot(1440, variant);
      let download;
      for (let i = 0; i < 60; i++) {
        try { download = JSON.parse(await readFile(dir + '/agentcontract-' + variant + '.json')); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; await delay(100); }
      }
      assert(download, 'JSON download timed out');
      assert.equal(download.source, 'Live browser run');
      assert.equal(download.mode, 'browser-mock');
      assert(await evaluate('document.querySelector("#description").textContent.includes("Simulated model")'));
      assert.equal(download.variant, variant);
      assert.deepEqual(download.reports.map(item => ({
        input: item.contract.args, comparison: item.comparison, reads: item.reads
      })), reads);
      console.log(variant, verdict, 'downloaded receipts match rendered details');
    }
    assert.equal(ids.size, 12);
    await screenshot(768, 'tablet');
    await screenshot(390, 'mobile');
    await send('Network.setBlockedURLs', { urls: [storeOrigin + '/*'] });
    await click('[data-variant=equivalent]');
    await wait(source + ' === "Execution error"');
    assert(await evaluate('document.querySelector("#download").disabled && !document.querySelector(".result")'));
    console.log('12 distinct receipt IDs. Blocked peer clears old results.');
    const origins = [...new Set(requests.map(r => r.origin))].sort();
    assert.deepEqual(origins, [demoOrigin, storeOrigin]);
    assert(requests.every(r => r.verb === 'GET'));
    await writeFile(dir + '/checks.json', json({ browser, origins, httpMethod: 'GET', cases,
      receipts: [...ids], blockedPeer: 'Execution error' }));
  });
});
