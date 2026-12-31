import { locations } from "./artifact-paths.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContract, compareResults } from 'agentcontract';
import { compareV1 } from '../lib/v1.mjs';
import template from '../examples/quote/contract.json' with { type: 'json' };

const pin = { version: '1', sha256: 'a'.repeat(64) };
const check = { relation: 'artifact-sha256', file: 'file.bin', ...pin };
const rule = { ...template, checks: [check] };
const row = { ...rule.args, ...pin };
const read = sha256 => ({ artifact: { sha256, bytes: 10 } });

test('artifact reads require one fixed filename and a reviewed pin', () => {
  validateContract(rule);
  for (const file of ['', '.', '..', '../file', 'a/b', 'a?b', '//other', 'a%20', 'a#b', 1])
    assert.throws(() => validateContract({ ...rule, checks: [{ ...check, file }] }));
  for (const change of [{ next: pin }, { sha256: 'A'.repeat(64) }, { version: 1 }, { url: 'other' }])
    assert.throws(() => validateContract({ ...rule, checks: [{ ...check, ...change }] }));
  assert.throws(() => validateContract({ ...rule, checks: [check, check] }));
  assert.throws(() => validateContract({ ...rule, args: { version: '1' } }));
});

test('metadata alone cannot certify bytes or establish a baseline', () => {
  assert.throws(() => compareResults(rule, row, row), /browser download required/);
  const digest = 'b'.repeat(64);
  const changed = { ...row, sha256: digest };
  assert.throws(() => compareV1(rule, changed, changed, {
    baseline: read(digest), candidate: read(digest)
  }), /Unverified baseline/);
});

test('a reviewed version change still requires the approved bytes', () => {
  const next = { version: '2', sha256: 'b'.repeat(64) };
  const candidate = { ...row, version: '2' };
  const result = compareV1({ ...rule, checks: [{ ...check, next }] }, row, candidate, {
    baseline: read(pin.sha256), candidate: read(pin.sha256)
  });
  assert.equal(result.checks[0].reason, 'PIN_MISMATCH');
  assert.equal(result.verdict, 'FAIL');
});

test('artifact locations use exactly one canonical path or legacy filename', () => {
  for (const [valid, location] of locations) {
    const contract = { ...rule, checks: [{ relation: check.relation, ...pin, ...location }] };
    if (valid) validateContract(contract);
    else assert.throws(() => validateContract(contract), /artifact location/);
  }
});
