import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { parseArgs } from 'node:util';
import { createContractQueue } from 'agentcontract';
import { monitor, site, portAudit } from '../tests/fixtures/browser-run.mjs';
import { json } from '../lib/files.mjs';

const option = { type: 'string' };
const { values } = parseArgs({ options: { jobs: option, seconds: option, concurrency: option } });
function limit(name, fallback, max) {
  const n = Number(values[name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > max) throw RangeError(name + ' must be 1..' + max);
  return n;
}
const jobs = limit('jobs', 6, 300);
const seconds = limit('seconds', 30, 300);
const concurrency = limit('concurrency', 2, 4);
const cases = [
  ['normal', 'OK'], ['shifted', 'VIOLATION'], ['disconnect', 'READ_ERROR'],
  ['cancel', 'RUN_CANCELLED'], ['timeout', 'READ_TIMEOUT'], ['equivalent', 'OK']
];

mkdirSync('runs', { recursive: true });
const dir = mkdtempSync('runs/soak-');
console.log(dir);
const { tmp, sample, debug, verify, peak } = monitor(dir);
const queue = createContractQueue({ concurrency, capacity: 0 });
const rows = [], ids = new Set();
const audit = portAudit();
const rssStart = process.memoryUsage.rss();
let rssPeak = rssStart, next = 0, reason, chrome;
const start = performance.now(), cpu = process.cpuUsage();
const timer = setInterval(() => {
  sample();
  rssPeak = Math.max(rssPeak, process.memoryUsage.rss());
}, 25);
function interrupt() {
  reason = 'interrupted';
  void queue.close({ cancel: true });
}
process.on('SIGINT', interrupt);

async function job(index) {
  const [name, expected] = cases[index % cases.length];
  const s = await site(name);
  try {
    const result = await queue.run(s.contract, s.options);
    const { code, runMs, report, id } = result;
    const receipts = Object.values(report?.reads ?? {}).map(r => r.receipt.requestId);
    const row = { index, name, id, code, runMs, completedMs: performance.now() - start,
      caller: report?.caller, publisher: s.stop.origin, receipts, stage: report?.error?.stage };
    rows.push(row);
    writeFileSync(dir + '/' + index + '.json', json({ result, requests: s.requests }));
    assert.equal(code, expected, name + ' returned ' + code);
    assert.ok(report.browser);
    chrome = report.browser;
    assert.deepEqual(s.callers, []);
    for (const receipt of receipts) {
      assert.ok(receipt && !ids.has(receipt));
      ids.add(receipt);
    }
    if (result.exit !== 2) {
      assert.equal(report.comparison.checks[0].deltaHours, name === 'shifted' ? 8 : 0);
      assert.equal(receipts.length, 2);
    } else if (name !== 'timeout') {
      assert.equal(report.error.stage, 'candidate');
      assert.deepEqual(Object.keys(report.reads), ['baseline']);
    }
    s.stop();
    await audit.check([report.caller, s.stop.origin], debug, readdirSync(tmp));
  } finally { s.stop(); }
}

// Refill one slot at a time. Never allocate a publisher for a future backlog.
async function worker() {
  while (!reason && next < jobs) {
    if (performance.now() - start >= seconds * 1000) { reason = 'duration'; break; }
    if (freemem() < 1024 ** 3) { reason = 'low-memory'; break; }
    try { await job(next++); }
    catch (error) { reason ??= 'failure'; throw error; }
  }
}

const workers = await Promise.allSettled(Array.from({ length: concurrency }, worker));
await queue.close();
clearInterval(timer);
process.off('SIGINT', interrupt);
const elapsedMs = performance.now() - start;
const usage = process.cpuUsage(cpu);
const leftovers = readdirSync(tmp).filter(n => n.startsWith('ac-probe-'));
const times = rows.map(r => r.runMs).sort((a,b) => a - b);
const percentile = p => times[Math.ceil(times.length * p) - 1] ?? null;
const rssEnd = process.memoryUsage.rss();
const summary = {
  node: process.version, os: process.platform, chrome, jobs, seconds, concurrency,
  stopped: reason ?? 'jobs', completed: rows.length, elapsedMs,
  jobsPerSecond: rows.length * 1000 / elapsedMs, p50Ms: percentile(.5), p95Ms: percentile(.95),
  driver: { rssStart, rssPeak: Math.max(rssPeak, rssEnd), rssEnd, cpuUs: usage.user + usage.system },
  peakProfiles: peak(), profiles: Object.fromEntries(debug), leftovers,
  ...audit.stats(), receipts: ids.size, queue: queue.stats()
};
writeFileSync(dir + '/summary.json', json(summary));
writeFileSync(dir + '/runs.json', json(rows));
console.log('Completed', rows.length, 'in', Math.round(elapsedMs), 'ms. Stop:', summary.stopped);
const failed = workers.find(w => w.status === 'rejected');
if (failed) throw failed.reason;
assert.ok(['duration', 'jobs'].includes(summary.stopped));
assert.ok(rows.length && peak() <= concurrency);
verify();
assert.equal(debug.size, rows.length);
assert.deepEqual(leftovers, []);
assert.deepEqual(summary.busy, []);
assert.equal(summary.portChecks, rows.length * 3);
assert.deepEqual(queue.stats(), { waiting: 0, running: 0, closed: true });
