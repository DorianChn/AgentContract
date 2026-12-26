import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import template from '../examples/consumer/contract.json' with { type: 'json' };

const check = { relation: 'same-deadline', field: 'expiresAt', textField: 'display' };
const rule = { ...template, checks: [check] };
const base = { sku: 'box-9', expiresAt: '2027-01-31', display: 'By the end of January' };
const run = (changes, left = base) => compareResults(rule, left, { ...left, ...changes }).checks[0];

test('legacy date equality and nonblank text both miss a lost deadline', () => {
  const checks = [template.checks[0], { relation: 'preserve-nonblank', field: 'display' }];
  assert.equal(compareResults({ ...template, checks }, base, { ...base, display: 'No deadline' }).verdict, 'PASS');
});

test('same-deadline preserves month end and equivalent explicit dates', () => {
  for (const display of [base.display, 'BY THE END OF JANUARY 2027', 'By 2027-01-31']) {
    const result = run({ display });
    assert.equal(result.verdict, 'PASS');
    assert.equal(result.actual.statedDate, base.expiresAt);
  }
  for (const date of ['2000-02-29', '1900-02-28', '2028-02-29', '2027-02-28']) {
    const feb = { ...base, expiresAt: date, display: 'By the end of February' };
    assert.equal(run({ display: 'By ' + date }, feb).verdict, 'PASS');
  }
});

test('loss, contradiction and consistent movement have different reasons', () => {
  const lost = run({ display: 'No deadline' });
  assert.equal(lost.verdict, 'FAIL');
  assert.equal(lost.reason, 'DEADLINE_REMOVED');
  assert.equal(lost.actual.statedDate, null);
  for (const display of ['By 2027-01-30', 'By the end of February', 'By the end of January 2028'])
    assert.equal(run({ display }).reason, 'DEADLINE_CONFLICT');
  assert.equal(run({ expiresAt: '2028-01-31' }).reason, 'DEADLINE_CHANGED');
});

test('uncertain language, invalid field and contradictory baseline are errors', () => {
  for (const display of ['January', 'By the end of Jan', 'By the end of Smarch', 'No deadline yet',
    'By 2027-02-29', 'By 2027-01-31 or later', '', null, '下个月底', 'By the end of January at 5pm'])
    assert.throws(() => run({ display }), /candidate/);
  for (const expiresAt of ['2027-02-29', '2027-01-31T00:00:00Z', null])
    assert.throws(() => run({ expiresAt, display: 'No deadline' }), /candidate/);
  for (const display of ['No deadline', 'By 2027-01-30', 'tomorrow'])
    assert.throws(() => run({}, { ...base, display }), /baseline/);
  assert.throws(() => compareResults(rule, base, { sku: base.sku, expiresAt: base.expiresAt }), /candidate/);
  for (const textField of ['expiresAt', 'sku', 'nested.text'])
    assert.throws(() => validateContract({ ...rule, checks: [{ ...check, textField }] }));
});
