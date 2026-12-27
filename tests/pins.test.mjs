import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtempDisposable } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

test('a fresh installation points to runtime setup without exposing the install path', async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), 'ac fresh 安装-'));
  const file = join(temp.path, 'pins.mjs');
  await copyFile(new URL('../pins.mjs', import.meta.url), file);
  const { verifyPins } = await import(pathToFileURL(file));
  assert.throws(verifyPins, error => {
    assert.match(error.message, /node setup\.mjs/);
    assert.match(error.message, /benchmark\/TRIAL\.md/);
    assert.ok(!error.message.includes(temp.path));
    return true;
  });
});
