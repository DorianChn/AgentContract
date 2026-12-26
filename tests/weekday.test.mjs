import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import template from '../examples/consumer/contract.json' with { type: 'json' };

const label = { relation: 'weekday-date', field: 'expiresAt', textField: 'display' };
const rule = { ...template, checks: [label] };
const base = { sku: 'box-9', expiresAt: '2027-01-21', display: 'Thu, Jan 21, 2027' };
const wrong = { ...base, display: 'Wed, Jan 21, 2027' };
const compare = display => compareResults(rule, base, { ...base, display }).checks[0];

test('legacy same-date ignores the displayed weekday', () => {
  assert.equal(compareResults({ ...rule, checks: [template.checks[0]] }, base, wrong).verdict, 'PASS');
});

test('a correct field with a wrong weekday is a violation, not a parse error', () => {
  const mismatch = compare(wrong.display);
  assert.equal(mismatch.verdict, 'FAIL');
  assert.equal(mismatch.reason, 'WEEKDAY_MISMATCH');
  assert.equal(mismatch.expected.weekday, 'Thursday');
  assert.equal(mismatch.actual.weekday, 'Wednesday');
  assert.equal(compare('Friday, January 22, 2027').reason, 'DATE_MISMATCH');
});

test('equivalent label forms and pre-epoch leap dates', () => {
  for (const display of [base.display, 'Thursday, January 21, 2027', 'thu, JAN 21, 2027'])
    assert.equal(compare(display).verdict, 'PASS');
  const leap = { ...base, expiresAt: '1968-02-29', display: 'Thursday, Feb 29, 1968' };
  assert.equal(compareResults(rule, leap, leap).verdict, 'PASS');
  const other = { ...base, expiresAt: '2027-01-22', display: 'Fri, Jan 22, 2027' };
  assert.equal(compareResults(rule, base, other).verdict, 'PASS');
  assert.equal(compareResults({ ...rule, checks: [...rule.checks, template.checks[0]] }, base, other).verdict, 'FAIL');
});

test('bad baseline, unsupported grammar and impossible dates cannot give a verdict', () => {
  assert.throws(() => compareResults(rule, wrong, base), /baseline/);
  for (const display of [null, '', 'Thursday', 'Thu, Feb 29, 2027', 'Thu, Jan 21, 2027 or later', 'Thur, Jan 21, 2027', 'Thu, Foo 21, 2027'])
    assert.throws(() => compare(display), /candidate/);
  assert.throws(() => compareResults(rule, base, { sku: 'box-9', expiresAt: base.expiresAt }), /candidate/);
  assert.throws(() => compareResults(rule, base, { ...base, expiresAt: '2027-01-21T00:00:00Z' }), /candidate/);
});

test('label mapping is closed and distinct', () => {
  for (const change of [{ textField: 'sku' }, { textField: 'expiresAt' }, { textField: 'meta.label' }, { format: 'auto' }])
    assert.throws(() => validateContract({ ...rule, checks: [{ ...label, ...change }] }));
});
