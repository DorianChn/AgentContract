import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, validateContract } from 'agentcontract';
import template from '../examples/quote/contract.json' with { type: 'json' };

const rule = { ...template, action: 'get_tours_state', args: {}, singleton: true,
  checks: [{ relation: 'fixed-value', field: 'harborDuesPerPassenger', expected: '$1.50' }] };
const row = { harborDuesPerPassenger: '$1.50' };

test('explicit singleton accepts only an empty request and compares object results', () => {
  assert.deepEqual(validateContract(rule).args, {});
  assert.equal(compareResults(rule, row, row).verdict, 'PASS');
  assert.equal(compareResults(rule, row, { harborDuesPerPassenger: '$2.50' }).verdict, 'FAIL');
  for (const value of [null, [], 'string']) assert.throws(() => compareResults(rule, row, value));
});

test('singleton cannot disable ID checks on parameterized reads', () => {
  for (const change of [{ singleton: false }, { singleton: 1 }, { args: template.args }, { idField: 'sku' },
    { args: { sku: 'box-9' }, idField: 'sku' }, { action: 'save_tours_state' }])
    assert.throws(() => validateContract({ ...rule, ...change }));
  assert.throws(() => validateContract({ ...template, args: {} }));
  assert.throws(() => compareResults(template, template.args, { sku: 'box-8' }), /ID mismatch/);
});
