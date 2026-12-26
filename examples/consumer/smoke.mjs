// Copy to an empty consumer directory after installing the preview tarball.
import assert from 'node:assert/strict';
import { runContract } from 'agentcontract';
import { publish } from './node_modules/agentcontract/examples/quote/publisher.mjs';
import template from './node_modules/agentcontract/examples/consumer/contract.json' with { type: 'json' };
import pkg from './node_modules/agentcontract/package.json' with { type: 'json' };

assert.equal(pkg.version, '0.2.0-preview.1');
const callers = [], ids = new Set();
const left = await publish(callers);
let right;
try {
  right = await publish(callers);
  const baseline = left.url, candidate = right.url;
  const rule = { ...template, authorizedNetworks: [baseline, candidate] };
  const base = { sku: 'box-9', expiresAt: '2027-01-21', fee: '1499', currencyUnit: 'cent', currency: 'USD' };
  left.set(base);
  for (const [name, change, exit] of [
    ['equivalent', { fee: '14.99', currencyUnit: 'dollar' }, 0],
    ['next-day', { expiresAt: '2027-01-22' }, 1],
    ['currency', { currency: 'CAD' }, 1],
    ['unknown', { currency: 'ZZZ' }, 2]
  ]) {
    const next = { ...base, ...change };
    right.set(next);
    const report = await runContract(rule, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        left.refresh();
        right.refresh();
        return () => {
          callers.length = 0;
          left.refresh();
          right.refresh();
        };
      }
    });
    console.log(name, report.browser, report.status, 'exit', report.exit);
    assert.equal(report.exit, exit, report.error?.message);
    assert.equal(callers.length, 0);
    for (const [side, row] of [['baseline', base], ['candidate', next]]) {
      const read = report.reads[side];
      assert.equal(read.effect, 'read');
      assert.equal(read.receipt.action, report[side] + '#get_quote');
      assert.ok(read.receipt.requestId);
      ids.add(read.receipt.requestId);
      assert.deepEqual(read.receipt.result, { ...row, count: 2, insured: false });
    }
    if (exit === 2) {
      assert.equal(report.error.stage, 'comparison');
      assert.match(report.error.message, /unsupported currency/);
    } else {
      const [date, price] = report.comparison.checks;
      assert.equal(date.deltaDays, name === 'next-day' ? 1 : 0);
      if (name === 'currency') assert.equal(price.reason, 'CURRENCY_CHANGED');
      else assert.equal(price.deltaCents, '0');
    }
  }
  assert.equal(ids.size, 8);
  console.log('Verified 8 unique browser receipts.');
} finally {
  right?.close();
  left.close();
}
