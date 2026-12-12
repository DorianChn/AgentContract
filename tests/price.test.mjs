import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePrice } from '../price.mjs';

const productId = 'orchid-17';
const rule = { action: 'get_price', args: { productId }, relation: 'same-price' };
const price = (amount, unit = 'cent') => ({ productId, amount, unit });
const compare = (candidate, baseline = price(1499)) => comparePrice(rule, baseline, candidate);

test('unchanged amount and equivalent dollar amount pass', () => {
  for (const row of [price(1499), price(14.99, 'dollar'), price('14.990', 'dollar')]) {
    const result = compare(row);
    assert.equal(result.verdict, 'PASS');
    assert.equal(result.deltaCents, '0');
    assert.equal(result.actualCents, '1499');
  }
});

test('a unit-only change returns the original values and exact increase', () => {
  const result = compare(price(1499, 'dollar'));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    expected: { amount: 1499, unit: 'cent' }, actual: { amount: 1499, unit: 'dollar' },
    expectedCents: '1499', actualCents: '149900', deltaCents: '148401', verdict: 'FAIL'
  });
});

test('exact comparisons preserve single-cent differences and direction', () => {
  assert.equal(compare(price(0.29, 'dollar'), price(29)).verdict, 'PASS');
  assert.equal(compare(price(0, 'dollar'), price(0)).verdict, 'PASS');
  const result = compare(price('90071992547409.92', 'dollar'), price('9007199254740993'));
  assert.equal(result.deltaCents, '-1');
  assert.equal(result.verdict, 'FAIL');
});

test('invalid amounts, units and products are execution errors', () => {
  for (const row of [
    price(1.5), price('0.001', 'dollar'), price('1e3'), price('1'.repeat(33)), price(-1),
    price(NaN), price(Infinity), price(2 ** 53), price(2 ** 46, 'dollar'), price(null),
    price(1499, 'euro'), { ...price(1499), productId: 'other' }, undefined
  ]) assert.throws(() => compare(row));
  assert.throws(() => comparePrice({ ...rule, relation: 'same-instant' }, price(1), price(1)));
});
