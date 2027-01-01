// Run in the checkout or copy this file into a fresh ESM consumer.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';
const { publish } = await import(new URL('./examples/quote/publisher.mjs', import.meta.resolve('agentcontract')));
const instant = { relation: 'same-instant', field: 'expiresAt' };
const money = { relation: 'same-price', amountField: 'fee', unitField: 'currencyUnit', currencyField: 'currency' };
const base = { sku: 'box-9', expiresAt: '2027-01-21T08:00:00+08:00', fee: '1499', currencyUnit: 'cent', currency: 'USD' };
const sites = [], callers = [], ids = new Set();
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/tolerance-');
console.log(out);
try {
  for (let i = 0; i < 2; i++) sites.push(await publish(callers));
  const [left, right] = sites;
  const baseline = left.url, candidate = right.url;
  left.set(base);
  for (const [name, delta, exit, limit = 2, extra = {}] of [
    ['equivalent', 0, 0, null], ['strict', 1, 1, null], ['zero', -1, 1, 0],
    ['inside', 1, 0], ['inside-negative', -1, 0], ['edge', 2, 0], ['edge-negative', -2, 0],
    ['outside', 3, 1], ['outside-negative', -3, 1],
    ['currency', 0, 1, 2, { currency: 'CAD' }],
    ['missing-currency', 0, 2, 2, { currency: undefined }],
    ['fractional-cent', 0, 2, 2, { fee: '14.999' }],
    ['bad-time', 0, 2, 2, { expiresAt: '2027-01-21T00:00:00' }]
  ]) {
    const checks = limit === null ? [instant, money] : [
      { ...instant, toleranceMs: limit * 1000 }, { ...money, toleranceCents: limit }
    ];
    const row = { ...base, expiresAt: new Date(Date.parse(base.expiresAt) + delta * 1000).toISOString().replace('.000Z', 'Z'),
      fee: String(1499 + delta).replace(/(..)$/, '.$1'), currencyUnit: 'dollar', ...extra };
    right.set(row);
    const before = sites.map(s => s.count());
    const report = await runContract({ version: 1, action: 'get_quote', args: { sku: base.sku },
      authorizedNetworks: [baseline, candidate], checks }, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        sites.forEach(s => s.refresh());
        return () => { callers.length = 0; sites.forEach(s => s.refresh()); };
      }
    });
    writeFileSync(out + '/' + name + '.json', JSON.stringify(report, null, 2));
    console.log(name, report.status, report.exit, report.error?.stage ?? '');
    assert.equal(report.exit, exit);
    assert.deepEqual(sites.map(s => s.count()), before.map(n => n + 1));
    assert.equal(callers.length, 0);
    for (const side of ['baseline', 'candidate']) {
      const { receipt } = report.reads[side];
      assert.equal(receipt.status, 'succeeded');
      assert.equal(receipt.action, report[side] + '#get_quote');
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
    }
    if (exit === 2) {
      assert.equal(report.error.stage, 'comparison');
      assert.equal(report.comparison, undefined);
      continue;
    }
    const [time, price] = report.comparison.checks;
    assert.equal(time.deltaMs, delta * 1000);
    assert.equal(time.toleranceMs, checks[0].toleranceMs);
    assert.equal(price.toleranceCents, checks[1].toleranceCents);
    if (name === 'currency') {
      assert.equal(price.reason, 'CURRENCY_CHANGED');
      assert.equal(price.deltaCents, undefined);
      assert.equal(time.verdict, 'PASS');
    } else {
      assert.equal(price.deltaCents, String(delta));
      assert.equal(time.verdict, report.status);
    }
    assert.equal(price.verdict, report.status);
  }
  assert.equal(ids.size, 26);
  console.log('Verified 26 distinct receipts.');
} finally {
  sites.forEach(s => s.close());
}
