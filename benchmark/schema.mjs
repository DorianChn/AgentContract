// Use the benchmark's locked Ajv, without adding a runtime dependency.
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import schema from '../contract.schema.json' with { type: 'json' };
import template from '../examples/quote/contract.json' with { type: 'json' };
import signed from '../examples/quote/signed.json' with { type: 'json' };
import { validateContract } from '../sdk.mjs';

const validate = new Ajv({ strict: true }).compile(schema);
const literal = { relation: 'fixed-value', field: 'tier', expected: null };
const { sha256, ...rest } = signed.history;
const cases = [
  ...[null, '', true, false, 0, -1, Number.MAX_SAFE_INTEGER].map(expected => [{ ...literal, expected }, true]),
  ...[[], {}, 0.5, Number.MAX_SAFE_INTEGER + 1].map(expected => [{ ...literal, expected }, false]),
  ...['toString', 'constructor', 'prototype', 'a.b', '__proto__'].map(field => [{ ...literal, field }, false]),
  [{ ...literal, extra: 1 }, false], [{ relation: 'fixed-value', field: 'tier' }, false],
  [signed.history, true], [rest, false], [{ ...rest, mode: 'current' }, true],
  [{ ...signed.history, mode: 'current' }, false]
];
for (const [check, expected] of cases) {
  const contract = { ...template, checks: [...template.checks, check] };
  assert.equal(validate(contract), expected, JSON.stringify(check));
  if (expected) validateContract(contract);
  else assert.throws(() => validateContract(contract));
}
console.log(cases.length, 'schema and runtime checks passed');

const singleton = { ...template, singleton: true, args: {} };
for (const [patch, valid] of [[{}, true], [{ args: template.args }, false], [{ idField: 'sku' }, false],
  [{ singleton: false }, false], [{ singleton: null }, false]]) {
  const contract = { ...singleton, ...patch };
  assert.equal(validate(contract), valid);
  if (valid) validateContract(contract);
  else assert.throws(() => validateContract(contract));
}
console.log('5 singleton schema and runtime checks passed');
