import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import template from '../examples/quote/contract.json' with { type: 'json' };

const rule = (expected, field = 'flag') => ({ ...template, checks: [{ relation: 'fixed-value', field, expected }] });
const row = flag => ({ sku: 'box-9', flag });
const check = (expected, value) => compareResults(rule(expected), row(expected), row(value)).checks[0];

test('fixed scalars retain type, case, whitespace and Unicode distinctions', () => {
  for (const value of [null, '', false, true, 0, -3, Number.MAX_SAFE_INTEGER, 'Priority'])
    assert.equal(check(value, value).verdict, 'PASS');
  for (const [expected, value] of [[false, 0], ['0', 0], [null, 'null'], ['A', 'a'], ['A', 'A '], ['é', 'e\u0301']]) {
    const result = check(expected, value);
    assert.equal(result.verdict, 'FAIL');
    assert.equal(result.reason, 'VALUE_CHANGED');
    assert.deepEqual(result.actual, { state: 'present', value });
  }
});

test('missing, empty and null are distinct', () => {
  const result = compareResults(rule(null), row(null), template.args).checks[0];
  assert.equal(result.reason, 'FIELD_MISSING');
  assert.deepEqual(result.actual, { state: 'missing' });
  assert.equal(check('', null).reason, 'VALUE_CHANGED');
});

test('neither a missing nor a changed baseline authorizes a verdict', () => {
  for (const original of [template.args, row('Express'), row(null)])
    assert.throws(() => compareResults(rule('Priority'), original, original), /baseline/);
});

test('unsupported scalar domains are errors in config and results', () => {
  for (const value of [[], {}, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined, Infinity]) {
    assert.throws(() => validateContract(rule(value)));
    assert.throws(() => check(1, value));
  }
  assert.throws(() => validateContract({ ...template, checks: [{ relation: 'fixed-value', field: 'x' }] }));
});

test('flat own fields only, without executing accessors', () => {
  for (const key of ['__proto__', 'prototype', 'constructor', 'toString', 'a.b', 'sku', 'list[0]'])
    assert.throws(() => validateContract(rule(1, key)));
  let calls = 0;
  const candidate = { sku: 'box-9', get flag() { calls++; return true; } };
  assert.throws(() => compareResults(rule(true), row(true), candidate));
  assert.equal(calls, 0);
  assert.throws(() => compareResults(rule(true), row(true), Object.create(row(true))));
});

test('composed checks preserve other violations and an error overrides an earlier failure', () => {
  const checks = [...rule(true).checks, { relation: 'same-date', field: 'arrival' }];
  const original = { ...row(true), arrival: '2027-02-01' };
  const run = arrival => compareResults({ ...template, checks }, original, { ...row(false), arrival });
  assert.deepEqual(run('2027-02-02').checks.map(c => c.verdict), ['FAIL', 'FAIL']);
  assert.throws(() => run('unknown'), /calendar/);
});
