import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { runContract, maxConcurrency } from 'agentcontract';
import { serve, cliOrigin, json } from '../lib/files.mjs';
import { monitor, site } from './fixtures/browser-run.mjs';

mkdirSync('runs', { recursive: true });
const dir = mkdtempSync('runs/parallel-');
console.log(dir);
const { debug, sample, verify, tmp } = monitor(dir);
const ids = new Set();
async function batch(cases) {
  const sites = [];
  const before = debug.size;
  try {
    for (const name of Object.keys(cases)) sites.push(await site(name));
    const start = performance.now();
    const tasks = sites.map(async ({ name, contract, options, callers, requests }) => {
      if (name === 'cancel') options.signal.addEventListener('abort', event => event.stopImmediatePropagation(), { once: true });
      const report = await runContract(contract, options);
      const ms = Math.round(performance.now() - start);
      writeFileSync(dir + '/' + name + '.json', json({ report, ms, requests }));
      console.log(name, report.caller, report.status, report.exit, ms, 'ms', report.error?.message ?? '');
      assert.equal(report.exit, cases[name]);
      assert.deepEqual(callers, []);
      assert.notEqual(report.caller, cliOrigin);
      assert.equal(report.baseline, options.baseline);
      assert.equal(report.candidate, options.candidate);
      assert.ok(!ids.has(report.runId));
      ids.add(report.runId);
      for (const [side, { receipt }] of Object.entries(report.reads)) {
        assert.equal(receipt.action, report[side] + '#get_deadline');
        assert.ok(receipt.requestId && !ids.has(receipt.requestId));
        ids.add(receipt.requestId);
      }
      if (name === 'cancel') {
        assert.match(report.error.message, /cancelled/);
        assert.ok(report.reads.baseline);
        assert.equal(report.reads.candidate, undefined);
      } else if (name === 'timeout') assert.match(report.error.message, /timed out/);
      else if (name === 'unknown') {
        assert.match(report.error.message, /No approved read-only bridge action/);
        assert.equal(requests.filter(p => p.endsWith('/deadline.json')).length, 0);
      } else if (name === 'unavailable') assert.match(report.error.message, /404/);
      else {
        assert.equal(report.comparison.checks[0].deltaHours, name === 'shifted' ? 8 : 0);
        assert.equal(requests.filter(p => p.endsWith('/deadline.json')).length, 2);
      }
      return report.caller;
    });
    if (tasks.length === maxConcurrency)
      tasks.push(assert.rejects(runContract(sites[0].contract, sites[0].options), /four concurrent/));
    const results = await Promise.allSettled(tasks);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const origins = results.slice(0, sites.length).map(r => r.value);
    assert.equal(new Set(origins).size, sites.length);
    verify();
    assert.equal(debug.size - before, sites.length);
    const ports = [...debug.values()].slice(before);
    assert.equal(new Set(ports).size, sites.length);
    assert.deepEqual(readdirSync(tmp).filter(n => n.startsWith('ac-probe-')), []);
    for (const origin of [...origins, ...ports.map(p => 'http://127.0.0.1:' + p)]) {
      const close = await serve(origin, new Map());
      close();
    }
    console.log('Batch', sites.length, 'wall', Math.round(performance.now() - start), 'ms. Released callers and CDP', ports);
  } finally {
    for (const s of sites) s.stop();
  }
}

const timer = setInterval(sample, 25);
let occupied;
try {
  occupied = await serve(cliOrigin, new Map()).catch(error => {
    if (error.code !== 'EADDRINUSE') throw error;
  });
  console.log('43174 occupied', occupied ? 'by test' : 'already');
  const single = await site('normal');
  try {
    const { baseline, candidate } = single.options;
    const blocked = await runContract(single.contract, { baseline, candidate });
    assert.equal(blocked.exit, 2);
    assert.match(blocked.error.message, /EADDRINUSE/);
    writeFileSync(dir + '/occupied.json', json(blocked));
    await assert.rejects(runContract(single.contract, { baseline, candidate,
      onCaller() { throw Error('Registration refused'); }
    }), /Registration refused/);
    assert.deepEqual(single.requests, []);
  } finally { single.stop(); }
  await batch({ normal: 0, equivalent: 0, shifted: 1, unavailable: 2 });
  await batch({ timeout: 2, cancel: 2, survivor: 0, unknown: 2 });
  writeFileSync(dir + '/profiles.json', json(Object.fromEntries(debug)));
} finally {
  clearInterval(timer);
  occupied?.();
}
