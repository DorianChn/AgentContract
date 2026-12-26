import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createContractQueue } from 'agentcontract';
import { serve, json } from '../lib/files.mjs';
import { monitor, site } from './fixtures/browser-run.mjs';

mkdirSync('runs', { recursive: true });
const root = mkdtempSync('runs/queue-');
console.log(root);
const cases = [
  ['normal', 'OK'], ['equivalent', 'OK'], ['shifted', 'VIOLATION'], ['timeout', 'READ_TIMEOUT'],
  ['normal', 'QUEUE_CANCELLED'], ['normal', 'QUEUE_TIMEOUT'], ['cancel', 'RUN_CANCELLED'],
  ['unavailable', 'READ_ERROR'], ['unknown', 'READ_ERROR'], ['normal', 'OK'],
  ['shifted', 'VIOLATION'], ['equivalent', 'OK'], ['survivor', 'OK'], ['normal', 'OK']
];

async function stress(concurrency) {
  const dir = root + '/' + concurrency;
  mkdirSync(dir);
  const { debug, sample, verify, tmp, peak } = monitor(dir);
  const timer = setInterval(sample, 25);
  const sites = [], events = [], receipts = new Set(), origins = new Set();
  const queue = createContractQueue({ concurrency, capacity: cases.length - concurrency,
    onEvent(event) {
      events.push(event);
      if (event.state === 'RUNNING') return Promise.reject(Error('observer failed'));
    }
  });
  try {
    for (const [name] of cases) sites.push(await site(name));
    const start = performance.now();
    const tasks = sites.map(({ contract, options }, i) =>
      queue.run(contract, { ...options, queueTimeoutMs: i === 5 ? 5 : 60000 }));
    const excess = queue.run(sites[0].contract, sites[0].options);
    sites[4].controller.abort();
    const closing = queue.close();
    assert.equal((await excess).code, 'QUEUE_FULL');
    const results = await Promise.all(tasks);
    await closing;
    const wallMs = Math.round(performance.now() - start);
    writeFileSync(dir + '/events.json', json(events));
    const rows = results.map(({ id, code, waitMs, runMs, report, exit }, i) => {
      const { requests, callers } = sites[i];
      writeFileSync(dir + '/' + i + '.json', json({ result: results[i], requests }));
      assert.deepEqual(callers, []);
      assert.equal(code, cases[i][1]);
      assert.equal(exit, code === 'OK' ? 0 : code === 'VIOLATION' ? 1 : 2);
      if (!report) {
        assert.deepEqual(requests, []);
        assert.equal(runMs, 0);
      } else {
        origins.add(report.caller);
        assert.equal(report.baseline, sites[i].options.baseline);
        assert.equal(report.candidate, sites[i].options.candidate);
        for (const [side, { receipt }] of Object.entries(report.reads)) {
          assert.equal(receipt.action, report[side] + '#get_deadline');
          assert.ok(receipt.requestId && !receipts.has(receipt.requestId));
          receipts.add(receipt.requestId);
        }
        if (exit !== 2) {
          assert.equal(requests.filter(p => p.endsWith('/deadline.json')).length, 2);
          assert.equal(report.comparison.checks[0].deltaHours, exit === 1 ? 8 : 0);
        }
        if (code === 'RUN_CANCELLED') assert.deepEqual(Object.keys(report.reads), ['baseline']);
      }
      return { id, code, waitMs: Math.round(waitMs), runMs: Math.round(runMs) };
    });
    const starts = events.filter(e => e.state === 'RUNNING').map(e => e.id);
    assert.deepEqual(starts, results.filter(r => r.report).map(r => r.id));
    assert.equal(starts.length, 12);
    assert.equal(new Set(starts).size, 12);
    assert.equal(Math.max(...events.map(e => e.running)), concurrency);
    assert.equal(Math.max(...events.map(e => e.waiting)), cases.length - concurrency);
    assert.equal(events.filter(e => e.code).length, cases.length + 1);
    for (const event of events) {
      assert.ok(Object.isFrozen(event));
      assert.deepEqual(Object.keys(event).sort(), ['closed','code','id','runMs','running','state','waitMs','waiting']);
    }
    assert.deepEqual(queue.stats(), { waiting: 0, running: 0, closed: true });
    verify();
    assert.equal(debug.size, 12);
    assert.ok(peak() <= concurrency);
    assert.deepEqual(readdirSync(tmp).filter(n => n.startsWith('ac-probe-')), []);
    for (const origin of new Set([...origins, ...Array.from(debug.values(), p => 'http://127.0.0.1:' + p)])) {
      const release = await serve(origin, new Map());
      release();
    }
    const summary = { concurrency, wallMs, node: process.version, os: process.platform,
      chrome: results[0].report.browser, peakProfiles: peak(), profiles: Object.fromEntries(debug),
      receipts: receipts.size, rows };
    writeFileSync(dir + '/summary.json', json(summary));
    console.log('FIFO', starts.length, 'runs, limit', concurrency, 'peak profiles', peak(),
      'wall', wallMs, 'ms, unique receipts', receipts.size, 'ports released');
  } finally {
    await queue.close({ cancel: true });
    clearInterval(timer);
    for (const s of sites) s.stop();
  }
}

await stress(4);
await stress(2);
