// Works from a source checkout or beside an installed preview package.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';

const example = name => new URL('./examples/quote/' + name, import.meta.resolve('agentcontract'));
const { publish } = await import(example('publisher.mjs'));
const data = async name => (await import(example(name), { with: { type: 'json' } })).default;
const { history, old, reworded, fresh } = await data('signed.json');
const { sha256, ...rest } = history;
const template = await data('contract.json');
const expected = 'camera=(), microphone=()';
const check = { relation: 'bridge-permissions-policy', expected };
const expose = 'Permissions-Policy, Access-Control-Expose-Headers';
const valid = { value: expected, expose };
const callers = [], ids = new Set();
const policy = {};
const row = { sku: 'box-9', expiresAt: '2027-01-21', fee: '1499', currencyUnit: 'cent' };
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/compat-');
console.log(out);
const left = await publish(callers, valid);
let right;
try {
  right = await publish(callers, policy);
  const baseline = left.url, candidate = right.url;
  left.set({ ...row, ...old });
  for (const [name, headers, state, receipt, rule, exit, reason] of [
    ['match', valid, 'visible', old, history, 0],
    ['changed', { value: 'camera=()', expose }, 'visible', old, history, 1, 'POLICY_CHANGED'],
    ['missing', { expose }, 'missing', old, history, 1, 'POLICY_MISSING'],
    ['hidden', { value: expected }, 'unknown', old, history, 2],
    ['absent-unknown', {}, 'unknown', old, history, 2],
    ['denied', { ...valid, deny: true }, 'unreadable', old, history, 2],
    ['resigned', valid, 'visible', reworded, history, 1, 'HISTORY_CHANGED'],
    ['current', valid, 'visible', fresh, { ...rest, mode: 'current' }, 0]
  ]) {
    Object.assign(policy, { value: undefined, expose: undefined, deny: false }, headers);
    right.set({ ...row, ...receipt });
    const contract = { ...template, checks: [check, rule], authorizedNetworks: [baseline, candidate] };
    const report = await runContract(contract, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        left.refresh();
        right.refresh();
        return () => { callers.length = 0; left.refresh(); right.refresh(); };
      }
    });
    writeFileSync(out + '/' + name + '.json', JSON.stringify(report, null, 2));
    console.log(name, report.status, report.exit, report.reads.candidate?.bridgePolicy?.state,
      report.error?.message ?? report.comparison.checks.find(c => c.reason)?.reason ?? '');
    assert.equal(report.exit, exit);
    assert.deepEqual(report.reads.baseline.bridgePolicy, { state: 'visible', value: expected });
    assert.equal(report.reads.candidate.bridgePolicy.state, state);
    if (state === 'visible') assert.equal(report.reads.candidate.bridgePolicy.value, headers.value);
    if (exit === 2) assert.equal(report.error.stage, 'comparison');
    if (reason) assert.ok(report.comparison.checks.some(c => c.reason === reason));
    for (const side of ['baseline', 'candidate']) {
      const read = report.reads[side];
      assert.ok(read.receipt.requestId);
      assert.deepEqual(read.receipt.result, { ...row, ...(side === 'baseline' ? old : receipt) });
      ids.add(read.receipt.requestId);
    }
  }
  assert.equal(ids.size, 16);
  console.log('Verified 16 unique browser receipts.');
} finally { right?.close(); left.close(); }
