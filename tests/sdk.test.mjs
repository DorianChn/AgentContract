import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { validateContract, compareResults, runContract } from 'agentcontract';
import rule from '../examples/quote/contract.json' with { type: 'json' };

const row = { sku: 'box-9', expiresAt: '2027-03-01T08:30:00+08:00', fee: 1499, currencyUnit: 'cent', desk: 'A' };
const [baseline, candidate] = rule.authorizedNetworks;

test('v1 snapshots inputs and accepts up to 32 checks', () => {
  const copy = validateContract(rule);
  copy.args.sku = 'changed';
  assert.equal(rule.args.sku, 'box-9');
  const checks = Array.from({ length: 32 }, (_, i) => ({ relation: 'preserve-nonblank', field: 'desk' + i }));
  assert.equal(validateContract({ ...rule, checks }).checks.length, 32);
  assert.throws(() => validateContract({ ...rule, checks: checks.concat(checks[0]) }));
});

test('closed rule vocabulary, field mappings and single string ID', () => {
  for (const patch of [
    { version: 2 }, { extra: true }, { args: {} }, { args: { sku: '  ' } }, { args: { sku: 'x', other: 'y' } },
    { action: 'save_quote' }, { checks: [] }, { checks: [{ relation: 'other' }] },
    { checks: [{ ...rule.checks[0], field: 'sku' }] }, { checks: [{ ...rule.checks[0], field: 'nested.date' }] },
    { checks: [{ ...rule.checks[1], unitField: 'fee' }] }, { checks: [{ ...rule.checks[2], extra: true }] },
    { authorizedNetworks: [baseline, baseline] }, { authorizedNetworks: [baseline, candidate + '?v=1'] }
  ]) assert.throws(() => validateContract({ ...rule, ...patch }));
});

test('reject non-data inputs without invoking accessors or serialization hooks', () => {
  let calls = 0;
  const callback = () => { calls++; };
  for (const args of [{ sku: callback }, { get sku() { calls++; } }, { sku: 'x', toJSON: callback }])
    assert.throws(() => validateContract({ ...rule, args }), /plain JSON/);
  assert.equal(calls, 0);
});

test('one failed check fails the whole comparison, presence does not imply equality', () => {
  const next = { ...row, expiresAt: '2027-03-01T00:30:00Z', fee: '14.99', currencyUnit: 'dollar', desk: 'B' };
  assert.equal(compareResults(rule, row, next).verdict, 'PASS');
  const result = compareResults(rule, row, { ...next, fee: '15.00' });
  assert.equal(result.verdict, 'FAIL');
  assert.deepEqual(result.checks.map(c => c.verdict), ['PASS', 'FAIL', 'PASS']);
  assert.equal(result.checks[1].deltaCents, '1');
});

test('missing, empty and blank differ from a malformed result', () => {
  const { desk, ...missing } = row;
  for (const [next, state] of [[missing, 'missing'], [{ ...row, desk: '' }, 'empty'], [{ ...row, desk: '\t' }, 'blank']]) {
    const result = compareResults(rule, row, next);
    assert.equal(result.verdict, 'FAIL');
    assert.equal(result.checks[2].actual.state, state);
  }
  assert.throws(() => compareResults(rule, missing, row), /baseline/);
  assert.throws(() => compareResults(rule, row, { ...row, fee: 100, desk: null }), /checks\[2\]/);
  assert.throws(() => compareResults(rule, row, { ...row, sku: 'x' }), /ID mismatch/);
  assert.throws(() => compareResults(rule, row, { ...row, expiresAt: 'invalid' }), /checks\[0\]/);
});

test('SDK retains exact CLI authorization before browser launch', async () => {
  for (const target of [baseline, candidate + '2']) {
    const report = await runContract(rule, { baseline, candidate: target });
    assert.equal(report.exit, 2);
    assert.equal(report.error.stage, 'configuration');
    assert.deepEqual(report.reads, {});
  }
  await assert.rejects(runContract({ ...rule, version: 0 }, { baseline, candidate }), /version/);
});

test('CLI never falls back to legacy rules for an unknown version', () => {
  const proc = spawnSync(process.execPath, ['cli.mjs', '--contract', '-', '--baseline', baseline,
    '--candidate', candidate, '--json', '-'], { input: JSON.stringify({ ...rule, version: 9 }), encoding: 'utf8' });
  assert.equal(proc.status, 2);
  assert.match(JSON.parse(proc.stdout).error.message, /version/);
});

test('caller port and signal are checked before any registration', async () => {
  for (const callerPort of [-1, 65536, '0', 1.5])
    await assert.rejects(runContract(rule, { baseline, candidate, callerPort }), /callerPort/);
  await assert.rejects(runContract(rule, { baseline, candidate, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('ephemeral mode still rejects an unauthorized target before registration', async () => {
  let registered = false;
  const report = await runContract(rule, {
    baseline, candidate: candidate + '2', onCaller() { registered = true; return () => {}; }
  });
  assert.equal(registered, false);
  assert.equal(report.exit, 2);
  assert.equal(report.error.stage, 'configuration');
});
