import test from 'node:test';
import assert from 'node:assert/strict';
import { chromeProfile } from '../lib/browser.mjs';

const failure = code => Object.assign(Error('profile cleanup: ' + code), { code });

function fixture(...errors) {
  const calls = { reads: 0, removals: 0 };
  const temp = {
    path: 'profile',
    async remove() {
      const error = errors[calls.removals++];
      if (error) throw error;
    }
  };
  async function run() {
    await using profile = chromeProfile(temp);
    assert.equal(profile.path, temp.path);
    calls.reads++;
    return 'receipt';
  }
  return { calls, run };
}

test('a clean profile is removed once', async () => {
  const { run, calls } = fixture();
  assert.equal(await run(), 'receipt');
  assert.deepEqual(calls, { reads: 1, removals: 1 });
});

test('temporary ENOTEMPTY retries removal alone and preserves the result', async () => {
  const { run, calls } = fixture(failure('ENOTEMPTY'), failure('ENOTEMPTY'));
  assert.equal(await run(), 'receipt');
  assert.deepEqual(calls, { reads: 1, removals: 3 });
});

test('persistent ENOTEMPTY surfaces the last error after three retries', async () => {
  const errors = Array.from({ length: 4 }, () => failure('ENOTEMPTY'));
  const { run, calls } = fixture(...errors);
  await assert.rejects(run, error => error === errors.at(-1));
  assert.deepEqual(calls, { reads: 1, removals: 4 });
});

for (const code of ['EACCES', 'EPERM', 'EIO']) {
  test(code + ' propagates on the first removal attempt', async () => {
    const original = failure(code);
    const { run, calls } = fixture(original);
    await assert.rejects(run, error => error === original);
    assert.deepEqual(calls, { reads: 1, removals: 1 });
  });
}
