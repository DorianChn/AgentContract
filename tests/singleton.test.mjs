import { readPlan } from '../lib/rules.mjs';
import { authorizeV1 } from '../lib/v1.mjs';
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

const [left, right] = rule.authorizedNetworks;
const caller = 'http://127.0.0.1:43174';
test('singleton requires both authorized URLs to identify the same network name', () => {
  const other = right + '_other';
  authorizeV1(rule, left, right, caller);
  assert.throws(() => authorizeV1(rule, left, other, caller));
  assert.throws(() => authorizeV1({ ...rule, authorizedNetworks: [left, other] }, left, other, caller));
  assert.throws(() => authorizeV1(rule, left, left, caller));
  assert.throws(() => authorizeV1(rule, left, right, new URL(left).origin));
});

test('singleton rejects even optional parameters and mismatched network before preparation', () => {
  const tool = 'website_' + rule.action;
  const peer = { base: new URL(left).origin, network: { name: 'quotes', findFrontMan: () => 'front',
    getAgentSpec: () => ({ tools: [tool], toolbox: tool }) }, manifest: { actions: { agentTools: [rule.action] } } };
  const schema = { type: 'object', properties: {}, additionalProperties: false };
  const entry = { ref: left + '#' + rule.action, effect: 'read', availability: 'bridge', inputSchema: schema };
  let calls = 0;
  const prepare = patch => readPlan({ actions: {
    catalog: () => [{ ...entry, ...patch }], prepare() { calls++; }
  } }, peer, left, rule);
  prepare({});
  for (const patch of [{ effect: 'write' }, { availability: 'local-only' }, { ref: left + '#get_other' },
    { inputSchema: undefined }, { inputSchema: { ...schema, additionalProperties: true } },
    { inputSchema: { ...schema, properties: { sku: { type: 'string' } } } }])
    assert.throws(() => prepare(patch));
  peer.network.name = 'other';
  assert.throws(() => prepare({}));
  assert.equal(calls, 1);
});
