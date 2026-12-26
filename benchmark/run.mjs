import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import Ajv from 'ajv';
import ajv from 'ajv/package.json' with { type: 'json' };
import schema from './quote.schema.json' with { type: 'json' };
import suite from './cases.json' with { type: 'json' };
import { compareResults, runContract } from '../sdk.mjs';
import { publish } from '../examples/quote/publisher.mjs';
import template from '../examples/quote/contract.json' with { type: 'json' };

const root = fileURLToPath(new URL('../runs/', import.meta.url));
mkdirSync(root, { recursive: true });
const out = mkdtempSync(join(root, 'benchmark-'));
const save = (name, data) => writeFileSync(join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n');
console.log('Evidence', out);
const start = performance.now();
const validate = new Ajv({ strict: true }).compile(schema);
const schemaSetupMs = performance.now() - start;
assert.ok(validate(suite.baseline));
const fields = schema.required;
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const batches = 5, iterations = 100;
function measure(fn, verdict) {
  for (let i = 0; i < 20; i++) assert.equal(fn(), verdict);
  const samples = [];
  for (let i = 0; i < batches; i++) {
    const t = performance.now();
    let count = 0;
    for (let j = 0; j < iterations; j++) if (fn() === verdict) count++;
    samples.push((performance.now() - t) * 1000 / iterations);
    assert.equal(count, iterations);
  }
  return median(samples);
}

const rows = [], ids = new Set(), callers = [];
const first = await publish(callers);
let second;
try {
  second = await publish(callers);
  const baseline = first.url, candidate = second.url;
  const original = { ...template, authorizedNetworks: [baseline, candidate] };
  const rule = { ...original, checks: [...original.checks,
    { relation: 'fixed-value', field: 'display', expected: 'Standard' }] };
  first.set(suite.baseline);
  for (const [name, expected, patch, rationale] of suite.cases) {
    const next = { ...suite.baseline, ...patch };
    if (patch.desk === null) delete next.desk;
    second.set(next);
    const t = performance.now();
    const report = await runContract(rule, { baseline, candidate, onCaller(origin) {
      callers.push(origin);
      first.refresh();
      second.refresh();
      return () => { callers.length = 0; first.refresh(); second.refresh(); };
    } });
    const liveMs = performance.now() - t;
    save(name, report);
    assert.deepEqual(callers, []);
    if (report.exit === 2) assert.equal(report.error.stage, 'comparison', report.error.message);
    const pair = [report.reads.baseline.receipt, report.reads.candidate.receipt];
    for (const receipt of pair) {
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
    }
    const [a,b] = pair.map(r => r.result);
    assert.deepEqual(a, suite.baseline);
    assert.deepEqual(b, next);
    const changed = fields.filter(key => a[key] !== b[key]);
    const replay = contract => () => {
      try { return compareResults(contract, a, b).verdict; }
      catch (error) {
        if (report.exit !== 2 || error.message !== report.error.message) throw error;
        return 'ERROR';
      }
    };
    const methods = {
      schema: () => validate(a) && validate(b) ? 'PASS' : 'FAIL',
      equality: () => fields.every(key => a[key] === b[key]) ? 'PASS' : 'FAIL',
      sdk: replay(original),
      withLiteral: replay(rule)
    };
    const verdict = Object.fromEntries(Object.entries(methods).map(([key, fn]) => [key, fn()]));
    const schemaError = validate.errors?.[0] ?? null;
    assert.equal(verdict.withLiteral, report.status);
    const replayUs = Object.fromEntries(Object.entries(methods).map(([key, fn]) => [key, measure(fn, verdict[key])]));
    rows.push({ name, expected, rationale, verdict, changed, schemaError, liveMs, replayUs,
      evidence: name + '.json', requestIds: pair.map(r => r.requestId) });
    console.log(name, expected, verdict.schema, verdict.equality, verdict.sdk, verdict.withLiteral, Math.round(liveMs), 'ms');
  }
  assert.equal(first.count(), rows.length);
  assert.equal(second.count(), rows.length);
} finally {
  second?.close();
  first.close();
}

const summary = {};
for (const method of ['schema', 'equality', 'sdk', 'withLiteral']) {
  const matrix = {};
  for (const expected of ['PASS', 'FAIL', 'ERROR']) {
    const matching = rows.filter(r => r.expected === expected);
    matrix[expected] = Object.fromEntries(['PASS', 'FAIL', 'ERROR'].map(status =>
      [status, matching.filter(r => r.verdict[method] === status).length]));
  }
  summary[method] = { matrix, falseAlarms: matrix.PASS.FAIL, missed: matrix.FAIL.PASS,
    medianReplayUs: median(rows.map(r => r.replayUs[method])) };
}
const liveTotalMs = rows.reduce((sum, r) => sum + r.liveMs, 0);
save('summary', { node: process.version, platform: process.platform, ajv: ajv.version, schemaSetupMs,
  batches, iterations, liveTotalMs, distinctReceipts: ids.size, summary, rows });
console.log(summary, ids.size, 'receipts');
