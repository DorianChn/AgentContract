import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { storeOrigin } from '../lib/files.mjs';

function run(mode, exit, attempts, ...args) {
  const preload = new URL('./fixtures/cleanup-error.mjs', import.meta.url);
  const child = spawnSync(process.execPath, ['--import', preload.href, ...args], {
    env: { ...process.env, AC_TEST_DISPOSAL: mode }, encoding: 'utf8', timeout: 90000
  });
  if (child.error) throw child.error;
  assert.equal(child.status, exit, child.stdout + child.stderr);
  assert.doesNotMatch(child.stderr, /TypeError|reading 'deltaMs'/);
  assert.equal(child.stderr.match(/Simulated disposal attempt/g)?.length, attempts);
  return child;
}

function deadline(variant) {
  return ['cli.mjs', '--fixture', '--baseline', storeOrigin + '/baseline/store',
    '--candidate', storeOrigin + '/' + variant + '/store', '--contract', 'contracts/deadline.json', '--json', '-'];
}

test('temporary ENOTEMPTY preserves the actual eight-hour violation and exit 1', () => {
  const { stdout } = run('transient', 1, 3, ...deadline('shifted'));
  const report = JSON.parse(stdout);
  assert.equal(report.exit, 1);
  assert.equal(report.status, 'FAIL');
  assert.equal(report.comparison.deltaMs, 28800000);
});

test('verification saves persistent ENOTEMPTY and exits 2 before comparing missing results', () => {
  const { stdout } = run('ENOTEMPTY', 2, 4, 'scripts/ci.mjs', '--verify');
  const [, dir] = stdout.match(/^Evidence (runs\/v01-[\w-]+)$/m);
  const read = name => JSON.parse(readFileSync(dir + '/' + name + '.json'));
  const report = read('deadline-normal');
  const summary = read('summary');
  assert.equal(summary.exit, 2);
  assert.equal(summary.cases.length, 1);
  assert.equal(summary.cases[0].exit, 2);
  assert.deepEqual(summary.cases[0].error, { stage: 'runtime', message: 'ENOTEMPTY: simulated profile cleanup failure' });
  assert.ok(summary.failure.includes(report.error.message));
  assert.equal(report.exit, 2);
  assert.equal(report.status, 'ERROR');
  assert.equal(report.comparison, undefined);
  assert.deepEqual(report.error, summary.cases[0].error);
  for (const side of ['baseline', 'candidate']) assert.equal(report.reads[side].receipt.status, 'succeeded');
});

test('a failed read and denied cleanup retain both causes in the CLI and JSON', () => {
  const { stdout, stderr } = run('EACCES', 2, 1, ...deadline('unavailable'));
  const report = JSON.parse(stdout);
  assert.equal(report.exit, 2);
  assert.equal(report.error.stage, 'candidate');
  assert.match(report.error.message, /manifest fetch 404/);
  assert.equal(report.error.cleanup, 'EACCES: simulated profile cleanup failure');
  assert.match(stderr, /manifest fetch 404/);
  assert.ok(stderr.includes(report.error.cleanup));
});

test('a brief EBUSY during cleanup keeps the real regression', () => {
  const { stdout } = run('busy-once', 1, 2, ...deadline('shifted'));
  assert.equal(JSON.parse(stdout).comparison.deltaMs, 28800000);
});

test('persistent EBUSY reports the file lock without a profile path', () => {
  const { stdout, stderr } = run('busy-always', 2, 4, ...deadline('normal'));
  assert.match(JSON.parse(stdout).error.message, /EBUSY.*profile/);
  assert.doesNotMatch(stdout + stderr, /synthetic-profile-path/);
});
