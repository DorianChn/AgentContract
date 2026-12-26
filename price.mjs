// Convert decimal digits directly to integer cents. For JSON numbers, the
// original token may already have been rounded by the runtime's JSON parser.
function cents({ amount, unit }) {
  if (unit !== 'cent' && unit !== 'dollar') throw Error('Unsupported price unit');
  if (typeof amount === 'number') {
    // At 2^46 dollars adjacent binary64 values are more than a cent apart.
    if (unit === 'cent' ? !Number.isSafeInteger(amount) : amount >= 2 ** 46)
      throw Error('Unsafe numeric price. Supply an exact decimal string.');
  } else if (typeof amount !== 'string') {
    throw Error('Expected a price number or decimal string');
  }
  const text = String(amount);
  if (text.length > 32 || !/^\d+(?:\.\d+)?$/.test(text))
    throw Error('Expected a nonnegative decimal price of at most 32 characters');
  const [whole, fraction = ''] = text.split('.');
  const scale = unit === 'dollar' ? 2 : 0;
  if (/[1-9]/.test(fraction.slice(scale))) throw Error('Price contains a fractional cent');
  return BigInt(whole + fraction.slice(0, scale).padEnd(scale, '0'));
}

export function comparePrice(rule, baseline, candidate) {
  const productId = rule?.args?.productId;
  if (rule?.action !== 'get_price' || rule.relation !== 'same-price' ||
      typeof productId !== 'string' || !productId.trim()) throw Error('Invalid price contract');
  if (baseline?.productId !== productId || candidate?.productId !== productId)
    throw Error('Product mismatch');
  const expected = { amount: baseline.amount, unit: baseline.unit };
  const actual = { amount: candidate.amount, unit: candidate.unit };
  return compareAmounts(expected, actual);
}

export function compareAmounts(expected, actual) {
  const start = cents(expected), end = cents(actual);
  return { expected, actual, expectedCents: String(start), actualCents: String(end),
    deltaCents: String(end - start), verdict: start === end ? 'PASS' : 'FAIL' };
}
