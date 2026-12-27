import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';
import template from './contract.json' with { type: 'json' };
import { publish } from './publisher.mjs';
import { json } from '../../lib/files.mjs';

mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/quote-');
console.log(out);
const callers = [];
const base = await publish(callers);
let next;
try {
  next = await publish(callers);
  const baseline = base.url, candidate = next.url;
  const contract = { ...template, authorizedNetworks: [baseline, candidate] };
  const row = { sku: 'box-9', expiresAt: '2027-03-01T08:30:00+08:00', fee: '1499', currencyUnit: 'cent', desk: 'A' };
  base.set(row);
  const equivalent = { ...row, expiresAt: '2027-03-01T00:30:00Z', fee: '14.99', currencyUnit: 'dollar', desk: 'B' };
  const drift = { ...row, expiresAt: '2027-03-01T08:30:00Z', currencyUnit: 'dollar', desk: '  ' };
  for (const [name, data, exit] of [
    ['equivalent', equivalent, 0], ['drift', drift, 1], ['wrong-id', { ...drift, sku: 'box-8' }, 2]
  ]) {
    next.set(data);
    const counts = [base.count(), next.count()];
    const start = performance.now();
    const report = await runContract(contract, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        base.refresh();
        next.refresh();
        return () => {
          callers.length = 0;
          base.refresh();
          next.refresh();
        };
      }
    });
    assert.deepEqual(callers, []);
    writeFileSync(out + '/' + name + '.json', json(report));
    console.log(name, report.status, report.exit, Math.round(performance.now() - start), 'ms', report.error?.message ?? '');
    assert.equal(report.exit, exit);
    assert.deepEqual([base.count(), next.count()], counts.map(n => n + 1));
    for (const [side, expected] of [['baseline', row], ['candidate', data]]) {
      const { receipt } = report.reads[side];
      assert.ok(receipt.requestId);
      assert.equal(receipt.action, report[side] + '#get_quote');
      assert.deepEqual(receipt.result, expected);
    }
    if (exit === 2) {
      assert.equal(report.error.stage, 'comparison');
      assert.equal(report.error.diagnostic, 'RESULT_ID_MISMATCH');
      assert.match(report.error.message, /ID mismatch/);
      assert.equal(report.comparison, undefined);
    } else {
      const checks = report.comparison.checks;
      assert.deepEqual(checks.map(c => c.verdict), Array(3).fill(report.status));
      assert.equal(checks[0].deltaHours, exit ? 8 : 0);
      assert.equal(checks[1].deltaCents, exit ? '148401' : '0');
      assert.equal(checks[2].actual.state, exit ? 'blank' : 'present');
    }
  }
} finally {
  next?.close();
  base.close();
}
