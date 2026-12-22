import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize, evaluate } from '../lib/rules.mjs';
import { cliOrigin, storeOrigin } from '../lib/files.mjs';
import { storeFiles } from '../lib/store.mjs';
import rule from '../contracts/pickup.json' with { type: 'json' };
import data from '../fixtures/pickup.json' with { type: 'json' };

const read = result => ({ receipt: { status: 'succeeded', result } });
const compare = (candidate, baseline = data.baseline) => evaluate(rule, read(baseline), read(candidate));
const [base, next] = rule.authorizedNetworks;

test('pickup requires the exact action, field, order and two authorized networks', () => {
  authorize(rule, base, next, cliOrigin);
  for (const patch of [{ action: 'get_price' }, { field: 'orderId' }, { relation: 'same-price' },
    { args: { orderId: '' } }, { args: { ...rule.args, extra: 'x' } }, { toleranceMs: 0 },
    { authorizedNetworks: [base] }]) {
    assert.throws(() => authorize({ ...rule, ...patch }, base, next, cliOrigin));
  }
  assert.throws(() => authorize(rule, base, next, storeOrigin));
  assert.throws(() => authorize(rule, base, base, cliOrigin));
});

test('preservation accepts formatting and a different nonblank location without checking its correctness', () => {
  for (const value of ['North desk', '  North desk  ', 'South desk', '服务台', '0']) {
    const result = compare({ ...data.baseline, pickupLocation: value });
    assert.equal(result.verdict, 'PASS');
    assert.deepEqual(result.actual, { state: 'present', value });
  }
});

test('missing, empty and whitespace-only locations have distinct evidence', () => {
  for (const state of ['empty', 'blank', 'missing']) {
    const result = compare(data[state]);
    assert.equal(result.verdict, 'FAIL');
    assert.equal(result.baseline, 'North desk');
    assert.equal(result.actual.state, state);
    assert.equal(Object.hasOwn(result.actual, 'value'), state !== 'missing');
    assert.equal(result.actual.value, data[state].pickupLocation);
  }
  assert.equal(compare({ ...data.baseline, pickupLocation: '\u00a0\n' }).actual.state, 'blank');
});

test('unknown reference, wrong identity and wrong types cannot produce a business verdict', () => {
  for (const baseline of [data.missing, data.empty, data.blank, data.null])
    assert.throws(() => compare(data.missing, baseline), /baseline/);
  for (const value of [null, 0, false, [], {}])
    assert.throws(() => compare({ ...data.baseline, pickupLocation: value }), /string/);
  for (const wrong of [{}, null, { ...data.baseline, orderId: 'different' }]) {
    assert.throws(() => compare(wrong), /Order mismatch/);
    assert.throws(() => compare(data.normal, wrong), /Order mismatch/);
  }
  assert.throws(() => evaluate(rule, read(data.baseline), {}), /successful receipts/);
  const failed = { receipt: { status: 'unknown', result: data.missing } };
  assert.throws(() => evaluate(rule, read(data.baseline), failed), /successful receipts/);
});

test('only the separate pickup store exposes get_pickup and its data', () => {
  const original = storeFiles([cliOrigin]);
  const pickup = storeFiles([cliOrigin], { pickup: true });
  const tools = files => JSON.parse(files.get('/baseline/agent-manifest.json')).actions.agentTools;
  assert.deepEqual(tools(original), ['get_deadline', 'get_price']);
  assert.deepEqual(tools(pickup), ['get_pickup']);
  assert.equal(original.has('/baseline/pickup.json'), false);
  assert.equal(pickup.has('/baseline/price.json'), false);
  for (const variant of Object.keys(data)) {
    for (const file of ['agent-manifest.json', 'store.network.json', 'store-actions.js'])
      assert.equal(pickup.get('/' + variant + '/' + file), pickup.get('/baseline/' + file));
  }
});
