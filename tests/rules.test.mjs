import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize, checkNetwork, evaluate, readPlan } from '../lib/rules.mjs';
import price from '../contracts/price.json' with { type: 'json' };
import time from '../contracts/deadline.json' with { type: 'json' };

const [left, right] = price.authorizedNetworks;
const caller = 'http://127.0.0.1:43174';

test('reject unauthorized URLs, ambiguous contracts and non-read actions before browser launch', () => {
  authorize(price, left, right, caller);
  authorize(time, left, right, caller);
  for (const target of ['http://example.org/demo', 'https://name:secret@host/store',
    'https://host/store?x', 'https://host/store#x', 'https://host/../store', 'data:text/plain,foo'])
    assert.throws(() => checkNetwork(target));
  assert.throws(() => authorize(price, left, right + 'x', caller));
  assert.throws(() => authorize(price, left, left, caller));
  assert.throws(() => authorize(price, left, right, new URL(right).origin));
  for (const invalid of [{ ...price, action: 'buy' }, { ...price, extra: true },
    { ...price, authorizedNetworks: [] }, { ...time, toleranceMs: 1 }])
    assert.throws(() => authorize(invalid, left, right, caller));
});

test('write or unlisted remote tool never reaches prepare', () => {
  const peer = { base: left, network: { findFrontMan: () => 'front',
    getAgentSpec: () => ({ tools: ['website_get_price'], toolbox: 'website_get_price' }) },
    manifest: { actions: { agentTools: ['get_price'] } } };
  const entry = { ref: left + '#get_price', effect: 'read', availability: 'bridge' };
  const engine = { actions: { catalog: () => [entry], prepare: () => 'ready' } };
  assert.equal(readPlan(engine, peer, left, price), 'ready');
  for (const effect of ['write', 'irreversible', undefined]) {
    entry.effect = effect;
    assert.throws(() => readPlan(engine, peer, left, price));
  }
  entry.effect = 'read';
  for (const value of [[], 'get_price_history', null]) {
    peer.manifest.actions.agentTools = value;
    assert.throws(() => readPlan(engine, peer, left, price));
  }
});

test('unsupported dates and missing receipts do not get a verdict', () => {
  const row = deadline => ({ receipt: { result: { eventId: 'orchid-17', deadline } } });
  const valid = row('2027-01-09T08:30:00+08:00');
  for (const bad of [row('2027-02-30T00:00:00Z'), row('2027-01-09T00:30:00'), {}, null])
    assert.throws(() => evaluate(time, valid, bad));
});

test('report only the first observed read refusal without target or argument data', () => {
  const target = 'https://private.invalid/opaque';
  const rule = { ...price, args: { sku: 'private-value' } };
  const name = 'website_get_price';
  const entry = { ref: target + '#get_price', effect: 'read', availability: 'bridge' };
  let prepared = 0;
  for (const [reason, change] of [
    ['ACTION_NOT_VISIBLE', { ref: 'unrelated' }],
    ['EFFECT_NOT_READ', { effect: 'write' }],
    ['EFFECT_NOT_READ', { effect: 'irreversible' }],
    ['EFFECT_NOT_READ', { effect: undefined }],
    ['NOT_BRIDGE', { availability: 'local-only' }],
    ['MANIFEST_NOT_LISTED', { allowed: [] }],
    ['FRONT_NOT_LISTED', { tools: [], toolbox: null }],
    ['TOOLBOX_MISMATCH', { toolbox: 'different' }]
  ]) {
    const engine = { actions: { catalog: () => [{ ...entry, ...change }], prepare() { prepared++; } } };
    const peer = { base: target, manifest: { actions: { agentTools: change.allowed ?? [rule.action] } },
      network: { findFrontMan: () => 'reader', getAgentSpec: key => key === 'reader'
        ? { tools: change.tools ?? [name] } : { toolbox: change.toolbox ?? name } } };
    assert.throws(() => readPlan(engine, peer, target, rule), error => {
      assert.equal(error.diagnostic, reason);
      assert.match(error.message, /^No approved read-only bridge action/);
      assert.doesNotMatch(error.message, /private|opaque|get_price/);
      return true;
    });
  }
  assert.equal(prepared, 0);
});
