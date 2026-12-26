import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import { compareV1 } from '../lib/v1.mjs';
import template from '../examples/quote/contract.json' with { type: 'json' };

const expected = 'camera=()';
const check = { relation: 'bridge-permissions-policy', expected };
const rule = { ...template, checks: [check] };
const visible = { state: 'visible', value: expected };
const row = { ...template.args, bridgePolicy: visible };
const compare = (candidate, baseline = visible) => compareV1(rule, row, row, {
  baseline: { bridgePolicy: baseline }, candidate: { bridgePolicy: candidate }
}).checks[0];

test('policy accepts only a literal expectation and no target or arbitrary header', () => {
  validateContract(rule);
  for (const change of [{ expected: '' }, { expected: ' camera=()' }, { expected: 1 },
    { expected: 'a'.repeat(1025) }, { path: '/' }, { header: 'other' }])
    assert.throws(() => validateContract({ ...rule, checks: [{ ...check, ...change }] }));
});

test('action data cannot stand in for browser header evidence', () => {
  assert.throws(() => compareResults(rule, row, row), /readable baseline/);
  for (const state of ['unknown', 'unreadable'])
    assert.throws(() => compare({ state }), /Cannot establish/);
});

test('baseline must match the declared policy even if both sites agree', () => {
  const other = { state: 'visible', value: 'microphone=()' };
  assert.throws(() => compare(other, other), /readable baseline/);
  assert.throws(() => compare(visible, { state: 'missing' }), /readable baseline/);
  assert.equal(compare(visible).verdict, 'PASS');
  assert.equal(compare(other).reason, 'POLICY_CHANGED');
  assert.equal(compare({ state: 'missing' }).reason, 'POLICY_MISSING');
});
