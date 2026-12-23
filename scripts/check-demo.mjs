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
      await send('Emulation.setDeviceMetricsOverride', { width, height: 920, deviceScaleFactor: 1, mobile: width <= 390 });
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
    await click('[data-variant=shifted]');
    await wait(source + ' === "Execution error"');
    assert(await evaluate('document.querySelector("#download").disabled && !document.querySelector(".result, #receipts pre, .request-id")'));
    await send('Network.setBlockedURLs', { urls: [] });
    const pickupCases = [];
    const downloaded = async name => {
      for (let i = 0; i < 60; i++) {
        try { return JSON.parse(await readFile(dir + '/agentcontract-pickup-' + name + '.json')); }
        catch (error) { if (error.code !== 'ENOENT') throw error; await delay(100); }
      }
      throw Error('Missing download for ' + name);
    };
    const select = async variant => {
      const index = await evaluate('Array.from(document.querySelector("#version").options).findIndex(o => o.value === ' +
        JSON.stringify(variant) + ')');
      assert(index >= 0);
      await evaluate('document.querySelector("#version").focus()');
      for (const key of ['Home', ...Array(index).fill('ArrowDown')]) {
        for (const type of ['keyDown', 'keyUp'])
          await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: key === 'Home' ? 36 : 40 });
      }
      assert.equal(await evaluate('document.querySelector("#version").value'), variant);
      assert(await evaluate('document.querySelector("#download").disabled && document.querySelector("#save-error").hidden' +
        ' && !document.querySelector(".result, .request-id, #receipts pre, #barcode rect")'));
    };
    const finished = async () => {
      await wait('!document.querySelector("#run-pickup").disabled');
      assert(await evaluate('document.querySelector("#official").hidden && !document.querySelector("#partner-result").textContent'));
    };
    await click('#pickup');
    await wait('!document.querySelector("#pickup-controls").hidden');
    assert.equal(await evaluate('document.querySelector("#version").value'), 'missing');
    for (const variant of ['missing', 'normal', 'equivalent', 'empty', 'null', 'blank']) {
      const mobile = ['empty', 'blank', 'null'].includes(variant);
      await send('Emulation.setDeviceMetricsOverride', {
        width: mobile ? 390 : 1440, height: mobile ? 844 : 920, deviceScaleFactor: 1, mobile
      });
      if (variant !== 'missing') await select(variant);
      await click('#run-pickup');
      await finished();
      const view = await evaluate('document.body.innerText');
      assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
      if (mobile) {
        await click('#view-results');
        await wait('location.hash === "#comparison" && document.querySelector("#comparison").getBoundingClientRect().top < 100');
      }
      if (variant === 'null') {
        assert.equal(await evaluate(source), 'Execution error', view);
        assert(await evaluate('document.querySelector("#download").disabled && !document.querySelector(".result")'));
        await click('#save-error');
        const failed = await downloaded('error-null');
        assert.equal(failed.exit, 2);
        assert.equal(failed.error.stage, 'candidate');
        assert.equal(failed.failedReceipt.action, storeOrigin + '/pickup-null/store#get_pickup');
        assert(failed.failedReceipt.requestId && view.includes(failed.failedReceipt.requestId));
        assert.match(failed.error.message, /Invalid result\.pickupLocation/);
        assert.equal(failed.reads.baseline.receipt.status, 'succeeded');
        assert(!failed.reads.candidate && !failed.comparison);
        assert.deepEqual(failed, await evaluate('JSON.parse(document.querySelector("#receipts pre").textContent)'));
        await evaluate('scrollTo(0,0)');
        await screenshot(390, 'pickup-null');
        console.log('pickup null ERROR', failed.error.message);
        continue;
      }
      assert.equal(await evaluate(source), 'Live browser run', view);
      const [proof] = await evaluate('Array.from(document.querySelectorAll("#receipts details pre"), n => JSON.parse(n.textContent))');
      const displayed = await evaluate('Array.from(document.querySelectorAll(".pair pre"), n => JSON.parse(n.textContent))');
      const state = ['normal', 'equivalent'].includes(variant) ? 'present' : variant;
      const verdict = state === 'present' ? 'PASS' : 'FAIL';
      assert.equal(proof.comparison.expected, 'nonblank string');
      assert.equal(proof.comparison.actual.state, state);
      assert.equal(proof.comparison.verdict, verdict);
      assert(view.includes('Nonblank') && view.includes(verdict) && view.includes(
        { present: 'North desk', empty: 'Empty string', missing: 'Field missing', blank: 'Whitespace' }[state]));
      assert.deepEqual(displayed, Object.values(proof.reads).map(r => r.receipt.result));
      for (const [side, read] of Object.entries(proof.reads)) {
        assert.equal(read.caller, demoOrigin);
        assert.equal(read.target, storeOrigin + '/pickup-' + (side === 'baseline' ? 'baseline' : variant) + '/store');
        assert.equal(read.receipt.action, read.target + '#get_pickup');
        assert.equal(read.receipt.status, 'succeeded');
        assert.equal(read.effect, 'read');
        assert.deepEqual(read.execution.agents, ['reader', 'store_reader']);
        assert.equal(read.execution.router, 'browser://mock');
        assert.equal(read.execution.calls.length, 4);
        assert.deepEqual(read.execution.peerFields, []);
        assert(read.receipt.requestId && view.includes(read.receipt.requestId));
        ids.add(read.receipt.requestId);
      }
      await click('#download');
      const saved = await downloaded(variant);
      assert.equal(saved.source, 'Live browser run');
      assert.equal(saved.mode, 'browser-mock');
      assert.equal(saved.variant, variant);
      assert.equal(saved.reports.length, 1);
      const [report] = saved.reports;
      assert.deepEqual({ input: report.contract.args, comparison: report.comparison, reads: report.reads }, proof);
      pickupCases.push({ variant, verdict, state });
      await evaluate('scrollTo(0,0)');
      await screenshot(mobile ? 390 : 1440, 'pickup-' + variant);
      console.log('pickup', variant, verdict, 'two live request IDs and download match');
    }
    assert.equal(ids.size, 22);
    await send('Network.setBlockedURLs', { urls: [storeOrigin + '/*'] });
    assert.equal(await evaluate('document.querySelector("#version").value'), 'blank');
    await click('#run-pickup');
    await finished();
    assert.equal(await evaluate(source), 'Execution error');
    assert(await evaluate('!document.querySelector(".result, .request-id, #barcode rect") && document.querySelector("#download").disabled'));
    await click('#save-error');
    const blocked = await downloaded('error-blank');
    assert.equal(blocked.exit, 2);
    assert.equal(blocked.error.stage, 'baseline');
    assert.deepEqual(blocked.reads, {});
    assert(!blocked.failedReceipt && !blocked.comparison);
    await click('#terms');
    await wait('!document.querySelector(".controls").hidden');
    assert(await evaluate('document.querySelector("#save-error").hidden && !document.querySelector("#receipts pre")'));
    console.log('22 distinct successful comparison IDs. Both scopes clear old results on disconnect.');
    const origins = [...new Set(requests.map(r => r.origin))].sort();
    assert.deepEqual(origins, [demoOrigin, storeOrigin]);
    assert(requests.every(r => r.verb === 'GET'));
    await writeFile(dir + '/checks.json', json({ browser, origins, httpMethod: 'GET', cases, pickupCases,
      receipts: [...ids], blockedPeer: 'Execution error' }));
  });
});
