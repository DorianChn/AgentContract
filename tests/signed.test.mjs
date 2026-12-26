import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContract, compareResults } from 'agentcontract';
import template from '../examples/quote/contract.json' with { type: 'json' };
import fixture from '../examples/quote/signed.json' with { type: 'json' };

const { history, old, reworded, fresh } = fixture;
const { sha256, ...rest } = history;
const current = { ...rest, mode: 'current' };
const contract = (...checks) => ({ ...template, checks });
const compare = (check, candidate, baseline = old) => compareResults(contract(check),
  { ...template.args, ...baseline }, { ...template.args, ...candidate }).checks[0];

test('history requires an independent pin and a trusted baseline', () => {
  assert.equal(compare(history, old).actual.sha256, sha256);
  assert.throws(() => compare(history, old, reworded), /pinned history/);
  assert.throws(() => compare(history, old, { ...old, signature: fresh.signature }), /baseline signature/);
});

test('invalid signatures take precedence and changed content remains visible', () => {
  const result = compare(history, { ...reworded, signature: old.signature });
  assert.equal(result.reason, 'SIGNATURE_INVALID');
  assert.equal(result.actual.valid, false);
  assert.notEqual(result.actual.sha256, result.expected.sha256);
  assert.equal(compare(history, reworded).reason, 'HISTORY_CHANGED');
  assert.equal(compare(history, { ...old, signature: fresh.signature }).reason, 'SIGNATURE_INVALID');
});

test('current accepts new signed bytes but still requires verification', () => {
  assert.equal(compare(current, fresh).verdict, 'PASS');
  assert.equal(compare(current, { ...fresh, signature: old.signature }).verdict, 'FAIL');
});

test('history and current checks compose on independent pairs in one response', () => {
  const rule = contract(history, { ...current, field: 'latest', signatureField: 'proof' });
  const row = value => ({ ...template.args, ...old, latest: value.body, proof: value.signature });
  assert.equal(compareResults(rule, row(old), row(fresh)).verdict, 'PASS');
});

test('missing, malformed, oversized or noncanonical data cannot pass as verified', () => {
  for (const change of [{ body: null }, { body: '' }, { body: old.body + '=' },
    { body: 'A'.repeat(87383) }, { signature: 'AA' }, { signature: old.signature + '=' }])
    assert.throws(() => compare(history, { ...old, ...change }), /Cannot verify candidate/);
});

test('signed configuration rejects implicit modes, extra options and field overlap', () => {
  for (const change of [{ mode: 'any' }, { mode: 'current' }, { sha256: 'unknown' },
    { publicKey: 'AA' }, { signatureField: 'body' }, { field: 'sku' }, { algorithm: 'other' }])
    assert.throws(() => validateContract(contract({ ...history, ...change })));
  assert.throws(() => validateContract(contract(rest)));
});
