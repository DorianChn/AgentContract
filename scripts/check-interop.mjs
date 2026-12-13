import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { verifyPins, revision } from '../pins.mjs';
import { demoOrigin, storeOrigin, serve, json } from '../lib/files.mjs';
import { demoFiles } from '../lib/demo.mjs';
import { storeFiles } from '../lib/store.mjs';
import { tab, withChrome } from '../lib/browser.mjs';

verifyPins();
const caller = demoFiles(storeOrigin);
const store = storeFiles([demoOrigin]);
await mkdir('runs', { recursive: true });
const dir = await mkdtemp('runs/interop-');
console.log('Browser evidence', dir);
const stop = [await serve(demoOrigin, caller, { peers: [storeOrigin] })];
const save = (name, data) => writeFile(dir + '/' + name + '.json', json(data), { flag: 'wx' });
const paths = [];
const original = { caller: new Map(caller), store: new Map(store) };
const edit = (files, path, change) => {
  const data = JSON.parse(files.get(path));
  change(data);
  files.set(path, json(data));
};
try {
  stop.push(await serve(storeOrigin, store, { callers: [demoOrigin] }));
  await withChrome([demoOrigin, storeOrigin], async (cdp, browser) => {
    cdp.onEvent(({ method, params }) => {
      if (method !== 'Network.requestWillBeSent' || !params.request.url.startsWith('http')) return;
      const { url, method: verb } = params.request;
      paths.push({ url, verb });
    });
    const cases = [];
    async function run(label, failure) {
      paths.length = 0;
      await tab(cdp, demoOrigin, async (ev, send) => {
        const wait = async expr => {
          for (let i = 0; i < 250; i++) { if (await ev(expr)) return; await sleep(80); }
          throw Error('Timeout ' + await ev('document.body.innerText.slice(0, 700)'));
        };
        const source = 'document.querySelector("#source").textContent';
        await wait(source + '==="Recorded CLI example"');
        await sleep(400);
        assert(!paths.some(e => e.url.startsWith(storeOrigin)), 'peer contacted before click');
        await send('Profiler.enable');
        // V8 async coverage counts resumptions too. Use it for presence only.
        await send('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
        const [x, y] = await ev('(()=>{const b=document.querySelector("[data-variant=shifted]");b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()');
        for (const type of ['mousePressed', 'mouseReleased'])
          await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        await wait(source + '!=="Recorded CLI example" && !document.querySelector("[data-variant]").disabled');
        const { result } = await send('Profiler.takePreciseCoverage');
        await send('Profiler.stopPreciseCoverage');
        const coverage = {};
        for (const [file, names] of Object.entries({
          'engine.js': ['loadTop', 'resolveRemote', 'run', 'runTurn', 'invoke'],
          'runner.js': ['runAgent', 'runAgentManual'], 'llm.js': ['chat', 'browserMockCompletion'],
          'actions.js': ['execute']
        })) for (const name of names) {
          const hits = result.find(m => m.url === demoOrigin + '/runtime/' + file)?.functions.filter(f => f.functionName === name);
          coverage[name] = hits?.some(f => f.ranges[0].count > 0) ?? false;
        }
        const state = await ev(source);
        const rows = await ev('Array.from(document.querySelectorAll("#receipts details pre"), el=>JSON.parse(el.textContent))');
        const error = failure && await ev('document.querySelector("#rows").innerText');
        await save(label, { revision, browser, state, error, coverage, paths, rows });
        console.log(label, state, error || JSON.stringify(coverage));
        assert(paths.every(e => [demoOrigin, storeOrigin].includes(new URL(e.url).origin) && e.verb === 'GET'));
        if (failure) {
          assert.equal(state, 'Execution error');
          assert.match(error, failure);
          assert.equal(rows.length, 0);
          assert(await ev('document.querySelector("#download").disabled'));
          assert.equal(coverage.execute, false);
          if (label === 'denied') assert(!paths.some(e => e.url.startsWith(storeOrigin)));
        } else {
          assert.equal(state, 'Live browser run');
          assert.equal(rows[0].comparison.deltaHours, 8);
          assert.equal(rows[1].comparison.deltaCents, '148401');
          assert.equal(coverage.execute, true);
          const reads = rows.flatMap(row => Object.values(row.reads));
          assert.equal(new Set(reads.map(r => r.receipt.requestId)).size, 4);
          assert(reads.every(r => r.effect === 'read' && r.receipt.status === 'succeeded'));
          for (const name of ['invoke', 'runAgent', 'browserMockCompletion', 'chat', 'runTurn'])
            assert.equal(coverage[name], true, name);
          for (const { execution } of reads) {
            assert.deepEqual(execution.agents, ['reader', 'store_reader']);
            assert.deepEqual(execution.steps, ['agent', 'tool', 'approved', 'remote_fetch', 'remote_call', 'agent', 'tool']);
            assert.equal(execution.method, 'fetch-and-run-locally');
            assert.deepEqual(execution.peerFields, []);
            assert.equal(execution.router, 'browser://mock');
            assert.equal(execution.calls.length, 4);
            assert(execution.calls.every(c => c.routeKind === 'browser-mock' &&
              c.model === 'local-script' && c.respModel === 'neuro-san-mock-browser' && c.verifiedReal === false));
          }
          // On this separate, local-only probe, let the publisher suggest its
          // own endpoint. It must not take over the caller's default router.
          edit(store, '/normal/agent-manifest.json', d => {
            d.llm_router = { base_url: storeOrigin + '/unused-router', mock: false };
          });
          const probe = await ev(`await (async()=>{
            const {agentRead}=await import('/lib/probe.mjs');
            const {contracts,publisher}=await (await fetch('/config.json')).json();
            return agentRead(contracts[0].rule,publisher+'/normal/store',{privateMarker:'unshared-synthetic-value'});
          })()`);
          assert.deepEqual(probe.execution.peerFields, []);
          assert.equal(probe.execution.router, 'browser://mock');
          assert(probe.execution.calls.every(c => c.routeKind === 'browser-mock'));
          assert(!paths.some(p => p.url.includes('unused-router') || p.verb !== 'GET'));
          assert(!JSON.stringify(probe).includes('unshared-synthetic-value'));
          await save('context', probe);
        }
        cases.push({ label, state, error, coverage });
      });
    }
    await run('shifted');
    const bad = async (name, files, path, change, expected) => {
      edit(files, path, change);
      try { await run(name, expected); }
      finally { files.set(path, (files === store ? original.store : original.caller).get(path)); }
    };
    await bad('missing', store, '/baseline/agent-manifest.json', d => { d.networks[0].name = 'other'; }, /No published network named/);
    await bad('invalid', store, '/baseline/store.network.json', d => { d.tools = []; }, /validation|no agents|front.man/i);
    await bad('denied', caller, '/agent-manifest.json', d => { d.allowed_peers = []; }, /allowed_peers/);
    await bad('cycle', store, '/baseline/store.network.json', d => { d.tools[0].tools.push(demoOrigin + '/probe'); }, /cycle/i);
    await bad('budget', caller, '/probe.network.json', d => { d.max_steps = 1; }, /budget/i);
    await save('summary', { browser, revision, cases });
  });
} finally { stop.reverse().forEach(close => close()); }
