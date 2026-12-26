import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import template from '../examples/quote/contract.json' with { type: 'json' };

const date = { ...template, checks: [{ relation: 'same-date', field: 'expiresAt' }] };
const multi = { ...date, idField: 'sku', args: { sku: 'box-9', count: 2, insured: false } };
const price = { ...template, checks: [{ ...template.checks[1], currencyField: 'currency' }] };
const row = { sku: 'box-9', expiresAt: '2024-02-29', fee: '14.99', currencyUnit: 'dollar', currency: 'USD' };
const check = (rule, changes = {}) => compareResults(rule, row, { ...row, ...changes }).checks[0];

test('calendar days accept leap days and never infer a time zone', () => {
  assert.equal(check(date).verdict, 'PASS');
  assert.equal(check(date, { expiresAt: '2024-03-01' }).deltaDays, 1);
  for (const expiresAt of ['2023-02-29', '2024-04-31', '2024-2-1', '2024-02-29T00:00:00Z', null])
    assert.throws(() => check(date, { expiresAt }), /calendar date/);
  assert.throws(() => check({ ...date, checks: [template.checks[0]] }), /timestamp/);
});

test('multi-argument snapshots sort keys, retain scalar types and check the explicit ID', () => {
  const a = validateContract(multi);
  const b = validateContract({ ...multi, args: { insured: false, count: 2, sku: 'box-9' } });
  assert.equal(JSON.stringify(a.args), '{"count":2,"insured":false,"sku":"box-9"}');
  assert.equal(JSON.stringify(a.args), JSON.stringify(b.args));
  assert.equal(check(multi).verdict, 'PASS');
  assert.throws(() => check(multi, { sku: 'other' }), /ID mismatch/);
  for (const idField of ['count', 'unknown', 'constructor']) assert.throws(() => validateContract({ ...multi, idField }));
  for (const count of [[], {}, null, 1.2, 2 ** 53]) assert.throws(() => validateContract({ ...multi, args: { ...multi.args, count } }));
});

test('currency-aware prices reject equal nominal USD and CAD without computing an FX delta', () => {
  assert.equal(check(price, { fee: '1499', currencyUnit: 'cent' }).verdict, 'PASS');
  const drift = check(price, { currency: 'CAD' });
  assert.equal(drift.verdict, 'FAIL');
  assert.equal(drift.reason, 'CURRENCY_CHANGED');
  assert.equal(drift.deltaCents, undefined);
  for (const currency of [null, '', 'usd', 'XXX', 'ZZZ']) assert.throws(() => check(price, { currency }), /currency/);
  const { currency, ...missing } = row;
  assert.throws(() => compareResults(price, row, missing), /currency/);
  assert.throws(() => compareResults(price, missing, row), /currency/);
  assert.equal(check({ ...template, checks: [template.checks[1]] }, { currency: 'CAD' }).verdict, 'PASS');
});

test('multi-argument contracts preserve exact network and closed field constraints', async () => {
  const { runContract } = await import('agentcontract');
  const [baseline, candidate] = multi.authorizedNetworks;
  const denied = await runContract(multi, { baseline, candidate: candidate + '2' });
  assert.equal(denied.exit, 2);
  assert.deepEqual(denied.reads, {});
  assert.throws(() => validateContract({ ...multi, action: 'save_quote' }));
  assert.throws(() => validateContract({ ...price, checks: [{ ...price.checks[0], currencyField: 'fee' }] }));
  const args = Object.fromEntries(Array.from({ length: 16 }, (_, i) => ['item' + i, i]));
  assert.throws(() => validateContract({ ...multi, args: { ...args, sku: 'box-9' } }));
});
