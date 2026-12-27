import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

test('an invalid runtime checkout gives a repair hint without printing the Git command', async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), 'ac-private-checkout-'));
  await copyFile(new URL('../pins.mjs', import.meta.url), join(dir.path, 'pins.mjs'));
  await mkdir(join(dir.path, '.local/reference'), { recursive: true });
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { verifyPins } from './pins.mjs'; try { verifyPins() } catch (e) { console.log(e.message) }"],
    { cwd: dir.path, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dir.path } });
  assert.equal(child.status, 0);
  assert.equal(child.stderr, '');
  assert.match(child.stdout, /Git.*checkout/);
  assert.ok(!child.stdout.includes(dir.path));
});

test('CLI omits file paths and keeps the prior error when report creation fails', async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), 'ac-private-output-'));
  const existing = join(dir.path, 'existing.json');
  await writeFile(existing, 'preserve');
  for (const output of ['-', existing]) {
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('../cli.mjs', import.meta.url)),
      '--fixture', '--baseline', 'http://127.0.0.1:43173/baseline/store',
      '--candidate', 'http://127.0.0.1:43173/equivalent/store',
      '--contract', join(dir.path, 'absent.json'), '--json', output], { encoding: 'utf8' });
    assert.equal(child.status, 2);
    const { status, exit, error } = JSON.parse(child.stdout);
    assert.equal(status, 'ERROR');
    assert.equal(exit, 2);
    assert.doesNotMatch(child.stdout + child.stderr, /ac-private-output-/);
    if (output === existing) {
      assert.equal(error.stage, 'report');
      assert.match(error.message, /EEXIST.*new/i);
    }
    const original = output === existing ? error.previous : error;
    assert.equal(original.stage, 'configuration');
    assert.match(original.message, /ENOENT.*contract/i);
  }
  assert.equal(await readFile(existing, 'utf8'), 'preserve');
});
