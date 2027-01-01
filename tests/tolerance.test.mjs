import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContract, compareResults } from 'agentcontract';
import template from '../examples/quote/contract.json' with { type: 'json' };

const [time, price] = template.checks;
const money = { ...price, currencyField: 'currency' };
const rule = (...checks) => ({ ...template, checks });
const row = { ...template.args, expiresAt: '2027-01-01T00:00:00Z', fee: '90071992547409931234',
  currencyUnit: 'cent', currency: 'USD' };

test('reject invalid limits and unknown keys without coercion', () => {
  for (const value of [-1, 1.5, null, '1', true, Infinity, NaN, undefined]) {
    assert.throws(() => validateContract(rule({ ...money, toleranceCents: value })));
    assert.throws(() => validateContract(rule({ ...time, toleranceMs: value })));
  }
  for (const check of [
    { ...money, toleranceCents: 101 }, { ...time, toleranceMs: 3600001 },
    { ...price, toleranceCents: 1 }, { ...time, toleranceCents: 0 }, { ...price, toleranceMs: 0 },
    { ...time, tolerance: 0 }, { ...time, relation: 'same-date', toleranceMs: 0 }
  ]) assert.throws(() => validateContract(rule(check)));
  validateContract(rule({ ...price, toleranceCents: 0 }, { ...money, toleranceCents: 100 },
    { ...time, toleranceMs: 3600000 }));
});

test('decimal strings retain exact cents beyond Number precision in either direction', () => {
  const other = { ...row, fee: '900719925474099312.35', currencyUnit: 'dollar' };
  for (const [a,b,delta] of [[row,other,'1'],[other,row,'-1']]) {
    assert.equal(compareResults(rule(money),a,b).verdict,'FAIL');
    const result = compareResults(rule({ ...money, toleranceCents: 1 }),a,b);
    assert.equal(result.verdict,'PASS');
    assert.equal(result.checks[0].deltaCents,delta);
  }
});

test('limits apply independently with no rounding or suppression of invalid evidence', () => {
  const later = { ...row, expiresAt: '2027-01-01T00:00:01Z', fee: '90071992547409931236' };
  const check = (ms, cents) => rule({ ...time, toleranceMs: ms }, { ...money, toleranceCents: cents });
  for (const [ms,cents,expected] of [[999,2,['FAIL','PASS']],[1000,1,['PASS','FAIL']]]) {
    const result = compareResults(check(ms,cents),row,later);
    assert.equal(result.verdict,'FAIL');
    assert.deepEqual(result.checks.map(c=>c.verdict),expected);
  }
  for (const bad of [{currency:'XXX'}, {currencyUnit:'other'}, {fee:'0.5'}, {expiresAt:'bad'}])
    assert.throws(() => compareResults(check(1,100),row,{...later,...bad}));
});
