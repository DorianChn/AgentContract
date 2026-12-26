import { createHash, createPublicKey, verify } from 'node:crypto';

// Buffer decoding alone accepts padded, truncated and noncanonical inputs.
function bytes(value, name, size) {
  if (typeof value === 'string' && value.length && value.length <= 87382) {
    const data = Buffer.from(value, 'base64url');
    if (data.toString('base64url') === value && (!size || data.length === size)) return data;
  }
  throw TypeError('Cannot verify ' + name + ': expected canonical unpadded base64url');
}

export function receiptKey(check) {
  bytes(check.publicKey, 'Ed25519 public key', 32);
  return createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: check.publicKey } });
}

export function compareSigned(check, left, right) {
  const key = receiptKey(check);
  const history = check.mode === 'history';
  function inspect(row, side) {
    const body = bytes(row[check.field], side + ' body');
    const signature = bytes(row[check.signatureField], side + ' signature', 64);
    return { sha256: createHash('sha256').update(body).digest('hex'),
      valid: verify(null, body, key, signature) };
  }
  const expected = inspect(left, 'baseline');
  if (!expected.valid) throw TypeError('Invalid baseline signature');
  if (history && expected.sha256 !== check.sha256) throw TypeError('Baseline differs from pinned history');
  const actual = inspect(right, 'candidate');
  let reason;
  if (!actual.valid) reason = 'SIGNATURE_INVALID';
  else if (history && (actual.sha256 !== check.sha256 || left[check.signatureField] !== right[check.signatureField]))
    reason = 'HISTORY_CHANGED';
  return { expected, actual, verdict: reason ? 'FAIL' : 'PASS', reason };
}
