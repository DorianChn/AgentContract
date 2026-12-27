// Copy to an empty consumer directory after installing the preview tarball.
import assert from 'node:assert/strict';
import { runContract } from 'agentcontract';
const moduleURL = name => new URL(name, import.meta.resolve('agentcontract'));
const { publish } = await import(moduleURL('./examples/quote/publisher.mjs'));
const data = async name => (await import(moduleURL(name), { with: { type: 'json' } })).default;
const template = await data('./examples/consumer/contract.json');
const pkg = await data('./package.json');

assert.equal(pkg.version, '0.2.0-preview.6-local.15');
const callers = [], ids = new Set();
const left = await publish(callers);
let right;
try {
  right = await publish(callers);
  const baseline = left.url, candidate = right.url;
  const rule = { ...template, authorizedNetworks: [baseline, candidate] };
  const base = { sku: 'box-9', expiresAt: '2027-01-21', fee: '1499', currencyUnit: 'cent', currency: 'USD' };
  base.display = 'Thu, Jan 21, 2027';
  const label = { relation: 'weekday-date', field: 'expiresAt', textField: 'display' };
  const monthEnd = { ...base, expiresAt: '2027-01-31', display: 'By the end of January' };
  for (const [name, change, exit] of [
    ['deadline-normal', {}, 0],
    ['deadline-equivalent', { display: 'By 2027-01-31' }, 0],
    ['deadline-removed', { display: 'No deadline' }, 1],
    ['deadline-conflict', { display: 'By 2027-01-30' }, 1],
    ['deadline-ambiguous', { display: 'around January' }, 2],
    ['weekday-normal', {}, 0],
    ['weekday-equivalent', { display: 'Thursday, January 21, 2027' }, 0],
    ['weekday-conflict', { display: 'Wed, Jan 21, 2027' }, 1],
    ['weekday-unsupported', { display: 'next Thursday' }, 2],
    ['equivalent', { fee: '14.99', currencyUnit: 'dollar' }, 0],
    ['next-day', { expiresAt: '2027-01-22' }, 1],
    ['currency', { currency: 'CAD' }, 1],
    ['unknown', { currency: 'ZZZ' }, 2]
  ]) {
    const checkDeadline = name.startsWith('deadline-');
    const original = checkDeadline ? monthEnd : base;
    left.set(original);
    const next = { ...original, ...change };
    right.set(next);
    const checkLabel = name.startsWith('weekday-');
    const extra = checkDeadline ? { ...label, relation: 'same-deadline' } : label;
    const contract = checkDeadline || checkLabel ? { ...rule, checks: [...rule.checks, extra] } : rule;
    const report = await runContract(contract, {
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
    for (const [side, row] of [['baseline', original], ['candidate', next]]) {
      const read = report.reads[side];
      assert.equal(read.effect, 'read');
      assert.equal(read.receipt.action, report[side] + '#get_quote');
      assert.ok(read.receipt.requestId);
      ids.add(read.receipt.requestId);
      assert.deepEqual(read.receipt.result, { ...row, count: 2, insured: false });
    }
    if (exit === 2) {
      assert.equal(report.error.stage, 'comparison');
      if (checkDeadline) assert.match(report.error.message, /candidate: Unsupported deadline label/);
      else assert.match(report.error.message, checkLabel ? /candidate: Expected an English label/ : /unsupported currency/);
    } else {
      const [date, price, result] = report.comparison.checks;
      if (checkDeadline) {
        assert.equal(result.expected.statedDate, '2027-01-31');
        if (exit === 1) assert.equal(result.reason, name === 'deadline-removed' ? 'DEADLINE_REMOVED' : 'DEADLINE_CONFLICT');
      }
      if (checkLabel) {
        assert.equal(result.expected.weekday, 'Thursday');
        if (exit === 1) assert.equal(result.reason, 'WEEKDAY_MISMATCH');
      }
      assert.equal(date.deltaDays, name === 'next-day' ? 1 : 0);
      if (name === 'currency') assert.equal(price.reason, 'CURRENCY_CHANGED');
      else assert.equal(price.deltaCents, '0');
    }
  }
  assert.equal(ids.size, 26);
  console.log('Verified 26 unique browser receipts.');
} finally {
  right?.close();
  left.close();
}
