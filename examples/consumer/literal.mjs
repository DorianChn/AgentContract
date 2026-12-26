// Run from this checkout or copy beside a local ESM installation.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';

const example = name => new URL('./examples/quote/' + name, import.meta.resolve('agentcontract'));
const { publish } = await import(example('publisher.mjs'));
const { default: template } = await import(example('contract.json'), { with: { type: 'json' } });
const callers = [], ids = new Set();
const base = { sku: 'box-9', expiresAt: '2027-02-01T10:00:00Z', fee: '900', currencyUnit: 'cent',
  desk: 'South', display: 'Priority', insured: false, count: 3 };
const { insured, ...missing } = base;
const fixed = (field, expected) => ({ relation: 'fixed-value', field, expected });
const checks = [...template.checks, fixed('display', 'Priority'), fixed('insured', false), fixed('count', 3)];
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/literal-');
console.log(out);
const left = await publish(callers);
let right;
try {
  right = await publish(callers);
  const baseline = left.url, candidate = right.url;
  const contract = { ...template, authorizedNetworks: [baseline, candidate], checks };
  for (const [name, row, exit, failures, original = base] of [
    ['equivalent', { ...base, desk: 'East', fee: '9.00', currencyUnit: 'dollar' }, 0, []],
    ['case', { ...base, display: 'priority' }, 1, ['VALUE_CHANGED']],
    ['boolean', { ...base, insured: true }, 1, ['VALUE_CHANGED']],
    ['absent', missing, 1, ['FIELD_MISSING']],
    ['combined', { ...base, count: 4, fee: '901' }, 1, ['same-price', 'VALUE_CHANGED']],
    ['wrong-baseline', base, 2, [], { ...base, count: 4 }]
  ]) {
    left.set(original);
    right.set(row);
    const report = await runContract(contract, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        left.refresh();
        right.refresh();
        return () => { callers.length = 0; left.refresh(); right.refresh(); };
      }
    });
    writeFileSync(out + '/' + name + '.json', JSON.stringify(report, null, 2) + '\n');
    console.log(name, report.status, report.exit, report.error?.message ?? '');
    assert.equal(report.exit, exit);
    assert.equal(callers.length, 0);
    for (const [side, value] of [['baseline', original], ['candidate', row]]) {
      const { receipt } = report.reads[side];
      assert.equal(receipt.action, report[side] + '#get_quote');
      assert.deepEqual(receipt.result, value);
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
    }
    if (exit === 2) {
      assert.equal(report.error.stage, 'comparison');
      assert.match(report.error.message, /baseline count/);
    } else {
      const failed = report.comparison.checks.filter(c => c.verdict === 'FAIL');
      assert.deepEqual(failed.map(c => c.reason ?? c.relation), failures);
    }
  }
  assert.equal(ids.size, 12);
  console.log('Verified 12 unique browser receipts.');
} finally { right?.close(); left.close(); }
