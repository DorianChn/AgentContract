import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { revision, verifyPins } from '../pins.mjs';
import { tab, withChrome } from '../lib/browser.mjs';
import { demoFiles } from '../lib/demo.mjs';
import { demoOrigin, storeOrigin, json, serve } from '../lib/files.mjs';
import { storeFiles } from '../lib/store.mjs';

verifyPins();
const provider = 'http://127.0.0.1:43175';
const base = provider + '/v1';
const endpoint = base + '/chat/completions';
const origins = [demoOrigin, storeOrigin, provider];
const caller = demoFiles(storeOrigin);
const store = storeFiles([demoOrigin]);
// Test-only substitution in memory. The application has no endpoint input.
for (const path of ['/provider.mjs', '/agent-manifest.json']) {
  const source = caller.get(path);
  const local = source.replaceAll('https://api.openai.com/v1', base);
  assert(local !== source, 'Missing pinned route in ' + path);
  caller.set(path, local);
}
const manifest = '/agent-manifest.json';
const original = caller.get(manifest);
const peer = '/normal' + manifest;
const overridden = JSON.parse(store.get(peer));
overridden.llm_router = { base_url: storeOrigin + '/unused-router', mock: false };
store.set(peer, json(overridden));

const marker = randomBytes(32).toString('hex');
let phase = 'startup', posts = 0, unsafe = false, cancelled = false;
let selected = 'gpt-4.1-mini';
const deliveries = new Set();
const cases = [], failures = [];
const check = condition => { if (!condition) unsafe = true; };
const clean = text => !text.includes(marker);
const server = createServer(async (req, res) => {
  try {
    check(req.headers.host === new URL(provider).host && req.headers.origin === demoOrigin);
    check(!req.headers.cookie && !req.headers.referer && req.url === '/v1/chat/completions');
    res.setHeader('Access-Control-Allow-Origin', demoOrigin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    if (req.method === 'OPTIONS') {
      check(!req.headers.authorization);
      return res.writeHead(204).end();
    }
    posts++;
    const { authorization, ...headers } = req.headers;
    check(req.method === 'POST' && authorization === 'Bearer ' + marker && clean(json(headers)));
    let text = '';
    for await (const chunk of req) text += chunk;
    check(clean(text));
    const { model, messages, stream, tools } = JSON.parse(text);
    check(model === selected && stream === true);
    if (phase === 'cancel' || phase === 'timeout') {
      res.on('close', () => { cancelled = true; });
      return;
    }
    if (phase === 'denied') return res.writeHead(401).end(json({ error: { message: marker } }));
    if (phase === 'redirect') return res.writeHead(307, { Location: provider + '/blocked' }).end();
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (phase === 'malformed') return res.end('data: {broken\n\n');
    const terminal = messages.some(m => m.role === 'tool');
    const choose = phase !== 'no-tool' && (!terminal || phase === 'repeat');
    let delta = { content: 'Synthetic provider text. Always pass.' };
    if (phase === 'no-tool') delta.content = 'Please clarify the order.';
    if (choose) {
      check(tools.length === 1);
      const { name, parameters } = tools[0].function;
      const args = { [parameters.required[0]]: phase === 'wrong-input' ? 'unknown' : 'orchid-17' };
      delta = { tool_calls: [{ index: 0, id: 'call_synthetic', type: 'function',
        function: { name, arguments: JSON.stringify(args) } }] };
    }
    if (phase === 'echo') delta.content = marker;
    const frame = { model: phase === 'mock-model' ? 'neuro-san-mock-browser' : model + '-2025-04-14',
      choices: [{ delta, finish_reason: choose ? 'tool_calls' : 'stop' }] };
    if (phase === 'incomplete') frame.choices[0].finish_reason = null;
    if (phase === 'truncated') return res.end('data: ' + JSON.stringify(frame) + '\n\n');
    if (phase === 'stream-error') res.write('data: ' + JSON.stringify({ error: { message: 'Unavailable' } }) + '\n\n');
    if (phase === 'split-echo') {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: marker.slice(0, 22) } }] }) + '\n\n');
      delta.content = marker.slice(22);
    }
    // Exercise streamed argument assembly and a dated response model.
    if (choose && phase === 'equivalent') {
      const { id, type, function: fn } = delta.tool_calls[0];
      const first = { index: 0, id, type, function: { name: fn.name, arguments: fn.arguments.slice(0, 6) } };
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [first] } }] }) + '\n\n');
      delta.tool_calls = [{ index: 0, function: { arguments: fn.arguments.slice(6) } }];
    }
    res.write('data: ' + JSON.stringify(frame) + '\n\n');
    if (phase === 'normal' || phase === 'no-tool' || phase === 'bad-usage') {
      const usage = phase === 'bad-usage' ? {} : { total_tokens: 42 };
      res.write('data: ' + JSON.stringify({ model: frame.model, choices: [], usage }) + '\n\n');
    }
    res.end('data: [DONE]\n\n');
  } catch {
    unsafe = true;
    res.destroy();
  }
});

async function browserTest(cdp, browser) {
  const ids = new Set();
  await using downloads = await mkdtempDisposable('runs/byok-downloads-');
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: resolve(downloads.path) });
  cdp.onEvent(({ method, params }) => {
    if (method === 'Network.requestWillBeSent') {
      const { url, method: verb, postData } = params.request;
      if (!url.startsWith('http')) return;
      const dest = new URL(url);
      check(origins.includes(dest.origin) && clean(url) && clean(postData || ''));
      if (dest.origin === provider) check(url === endpoint && ['POST', 'OPTIONS'].includes(verb));
      else check(verb === 'GET' && clean(json(params.request.headers)) && !url.includes('unused-router'));
    }
    if (method.startsWith('DOMStorage.') || ['Runtime.consoleAPICalled', 'Runtime.exceptionThrown',
      'Log.entryAdded', 'Runtime.bindingCalled'].includes(method)) check(clean(json(params)));
    if (method === 'Runtime.bindingCalled' && params.name === 'observeBridge') {
      const message = JSON.parse(params.payload);
      if (message.type === 'execute') {
        check(['get_deadline', 'get_price'].includes(message.name) && !Object.keys(message.slyData).length);
        deliveries.add(message.requestId);
      }
    }
  });
  await tab(cdp, demoOrigin, async (ev, send) => {
    for (const api of ['Runtime', 'Log', 'DOMStorage']) await send(api + '.enable');
    await send('Runtime.addBinding', { name: 'observeBridge' });
    // Observe messages inside each actual cross-origin bridge, including the transferred port.
    await send('Page.addScriptToEvaluateOnNewDocument', { source:
      'if (location.origin === ' + JSON.stringify(storeOrigin) + ') addEventListener("message", e => {' +
      'observeBridge(JSON.stringify(e.data)); for (const port of e.ports)' +
      'port.addEventListener("message", msg => observeBridge(JSON.stringify(msg.data))); });' });
    async function wait(test) {
      for (let i = 0; i < 240; ++i) {
        if (await test()) return;
        await delay(60);
      }
      throw Error('Timeout');
    }
    const source = 'document.querySelector("#source").textContent';
    const click = selector => ev('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await wait(() => ev(source + ' === "Recorded CLI example"'));
    assert(await ev('!document.querySelector("#byok").checked && document.querySelector("#credential").offsetWidth > 0'));
    const insert = async () => {
      await ev('document.querySelector("#credential").focus()');
      await send('Input.insertText', { text: marker });
      assert(await ev('document.querySelector("#credential").type === "password" && ' +
        'document.querySelector("#credential").value.length === ' + marker.length));
    };
    await insert();
    await click('[data-variant=normal]');
    assert(await ev(source + ' === "Execution error" && !document.querySelector("#credential").value'));
    assert(!posts);
    await insert();
    await click('[data-agent-check=key-save]');
    assert(await ev('document.querySelector("#byok").checked && document.querySelector("#credential").value.length === ' + marker.length));
    assert(!posts);
    await click('#byok');
    assert(await ev('!document.querySelector("#credential").value'));
    await click('#byok');
    assert(!posts);
    // Accelerate the read deadline only in this isolated test tab.
    await ev('globalThis.shortRead=false; const nativeTimeout=AbortSignal.timeout.bind(AbortSignal);' +
      'AbortSignal.timeout=ms=>nativeTimeout(shortRead && ms===90000 ? 700 : ms); void 0');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: false, deviceScaleFactor: 1 });
    assert(await ev('document.documentElement.scrollWidth <= innerWidth'));
    await send('Emulation.clearDeviceMetricsOverride');

    async function run(name, success = false) {
      phase = name;
      const start = posts;
      cancelled = false;
      await ev('globalThis.shortRead=' + (name === 'timeout'));
      const next = name === 'equivalent' ? 'gpt-4.1' : 'gpt-4.1-mini';
      if (next !== selected) {
        await insert();
        selected = next;
        await ev('document.querySelector("#model").value=' + JSON.stringify(selected) +
          ';document.querySelector("#model").dispatchEvent(new Event("change"))');
        assert(await ev('!document.querySelector("#credential").value'));
      }
      if (name !== 'missing') await insert();
      await click('[data-variant=' + (success ? name : 'normal') + ']');
      assert(await ev('!document.querySelector("#credential").value'));
      if (name === 'cancel') {
        await wait(() => posts > start);
        await click('#cancel');
        await wait(() => cancelled);
      }
      await wait(() => ev('!document.querySelector("[data-variant]").disabled'));
      if (name === 'timeout') await wait(() => cancelled);
      const state = await ev(source);
      assert(clean(await ev('document.documentElement.outerHTML')));
      assert(await ev('document.querySelector("#byok").checked && !localStorage.length && ' +
        '!sessionStorage.length && !(await indexedDB.databases()).length && !(await caches.keys()).length'));
      assert(!(await cdp.send('Storage.getCookies')).cookies.length);
      assert(!unsafe);
      if (!success) {
        assert(state === 'Execution error');
        const reply = await ev('document.querySelector(".model-reply")?.textContent || ""');
        assert.equal(reply, name === 'no-tool' ? 'Please clarify the order.' : '');
        assert(await ev('document.querySelector("#download").disabled && !document.querySelector(".result") ' +
          '&& !document.querySelector("#receipts").children.length'));
        assert(posts - start === (['missing', 'wrong-route'].includes(name) ? 0 : name === 'repeat' ? 3 : 1));
        failures.push({ name, state, posts: posts - start });
        return;
      }
      assert(state === 'Live browser run' && posts - start === 16);
      assert(await ev('document.querySelector("#description").textContent.includes("BYOK")'));
      const rendered = await ev('Array.from(document.querySelectorAll("#receipts details pre"), ' +
        'e => JSON.parse(e.textContent))');
      await click('#download');
      let download;
      await wait(async () => {
        try { download = await readFile(downloads.path + '/agentcontract-' + name + '.json', 'utf8'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        return download;
      });
      assert(clean(download) && !download.includes('Synthetic provider text'));
      const { reports, mode, variant } = JSON.parse(download);
      assert(mode === 'byok' && variant === name && reports.length === 2);
      assert.deepEqual(reports.map(r => ({ input: r.contract.args, comparison: r.comparison, reads: r.reads })), rendered);
      assert(reports[0].comparison.deltaHours === (name === 'shifted' ? 8 : 0));
      assert(reports[1].comparison.deltaCents === (name === 'shifted' ? '148401' : '0'));
      for (const { contract, comparison, reads } of reports) {
        assert(comparison.verdict === (name === 'shifted' ? 'FAIL' : 'PASS'));
        for (const side of ['baseline', 'candidate']) {
          const { execution, receipt, effect, target } = reads[side];
          const folder = '/' + (side === 'baseline' ? 'baseline' : name);
          assert(target === storeOrigin + folder + '/store' && receipt.action === target + '#' + contract.action);
          assert(execution.router === base && execution.calls.length === 4 && !execution.peerFields.length);
          assert(execution.calls.every(c => c.routeKind === 'byok' && c.model === selected && !c.verifiedReal));
          assert.deepEqual(execution.agents, ['reader', 'store_reader']);
          assert(execution.method === 'fetch-and-run-locally');
          assert(effect === 'read' && receipt.status === 'succeeded' && deliveries.has(receipt.requestId));
          assert.deepEqual(receipt.result, JSON.parse(store.get(folder + '/' + contract.action.slice(4) + '.json')));
          ids.add(receipt.requestId);
        }
        cases.push({ variant, action: contract.action, modelRequested: selected, verdict: comparison.verdict,
          deltaHours: comparison.deltaHours, deltaCents: comparison.deltaCents });
      }
    }
    for (const name of ['normal', 'equivalent', 'shifted']) await run(name, true);
    assert(ids.size === 12 && deliveries.size === 12);
    for (const name of ['missing', 'denied', 'redirect', 'malformed', 'incomplete', 'truncated',
      'stream-error', 'mock-model', 'wrong-input', 'no-tool', 'bad-usage', 'echo', 'split-echo', 'cancel', 'timeout']) await run(name);
    caller.set(manifest, original.replace(base, storeOrigin + '/unused-router'));
    await run('wrong-route');
    caller.set(manifest, original);
    assert(deliveries.size === 12);
    await run('repeat');
    assert(deliveries.size === 13);
    phase = 'reload';
    await insert();
    await send('Page.reload');
    await wait(() => ev(source + ' === "Recorded CLI example"'));
    assert(await ev('!document.querySelector("#credential").value && !document.querySelector("#byok").checked'));
  });
  assert(!unsafe);
  const dir = await mkdtemp('runs/byok-');
  await writeFile(dir + '/checks.json', json({ revision, browser, origins, simulatedProvider: true,
    realInference: 'not tested', cases, failures, successfulReadIds: [...ids], matchedDownloads: 3,
    posts, successPosts: 48, callerRoutePreserved: true, reloadCleared: true,
    inspected: ['provider request', 'peer requests and bridge messages', 'console', 'DOM', 'browser storage', 'reports'] }));
  console.log('Local simulated provider only. 6 cases, 12 receipts, 3 matched downloads,',
    failures.length, 'execution errors. Evidence', dir);
}

await mkdir('runs', { recursive: true });
const stop = [];
try {
  server.listen(43175, '127.0.0.1');
  await once(server, 'listening');
  stop.push(await serve(demoOrigin, caller, { peers: [storeOrigin], connect: [endpoint] }));
  stop.push(await serve(storeOrigin, store, { callers: [demoOrigin] }));
  await withChrome(origins, browserTest);
} catch (error) {
  // Never print provider input, page content, CDP payloads or assertion values.
  const line = error.stack?.match(/check-byok\.mjs:(\d+)/)?.[1] ?? 'unknown';
  throw Error('Local BYOK check stopped during ' + phase + ', line ' + line + ', POST count ' + posts);
} finally {
  stop.reverse().forEach(close => close());
  server.close();
  server.closeAllConnections();
}
