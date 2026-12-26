import fixture from '../examples/quote/signed.json' with { type: 'json' };
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { publish } from '../examples/quote/publisher.mjs';
import { cliOrigin, json } from '../lib/files.mjs';
import template from '../examples/consumer/contract.json' with { type: 'json' };

mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/signed-');
console.log(out);
const left = await publish([cliOrigin]);
let right;
try {
  right = await publish([cliOrigin]);
  left.refresh();
  right.refresh();
  const contract = { ...template, authorizedNetworks: [left.url, right.url] };
  const base = { sku: 'box-9', expiresAt: '2027-01-21', fee: '1499', currencyUnit: 'cent' };
  const { history, old, reworded, fresh } = fixture;
  const { sha256, ...rest } = history;
  const signed = { ...contract, checks: [history] };
  const current = { ...contract, checks: [{ ...rest, mode: 'current' }] };
  const original = { ...base, ...old };
  const rewrite = { ...base, ...reworded };
  const stale = { ...rewrite, signature: old.signature };
  const cases = [
    ['legacy', { ...contract, checks: [{ relation: 'same-date', field: 'expiresAt' }] }, stale, 0, original],
    ['unchanged', signed, original, 0, original],
    ['stale', signed, stale, 1, original, 'SIGNATURE_INVALID'],
    ['resigned', signed, rewrite, 1, original, 'HISTORY_CHANGED'],
    ['fresh', current, { ...base, ...fresh }, 0, original],
    ['missing', signed, base, 2, original],
    ['bad-baseline', signed, original, 2, stale],
    ['both-rewritten', signed, rewrite, 2, rewrite]
  ];
  const ids = new Set();
  if (process.argv.includes('--control')) cases.length = 1;
  for (const [name, rule, data, , original = base] of cases) {
    left.set(original);
    right.set(data);
    const child = spawn(process.execPath, ['cli.mjs', '--contract', '-', '--baseline', left.url,
      '--candidate', right.url, '--json', '-']);
    child.stdin.end(json(rule));
    const [[exit], stdout, stderr] = await Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);
    const report = JSON.parse(stdout);
    writeFileSync(out + '/' + name + '.json', json({ exit, report, stderr }));
    console.log(name, exit, report.status, report.error?.message ?? '');
  }
  for (const [name, rule, data, expected, original = base, reason] of cases) {
    const { exit, report, stderr } = JSON.parse(readFileSync(out + '/' + name + '.json'));
    assert.equal(exit, expected, name);
    assert.equal(report.exit, exit);
    assert.doesNotMatch(stderr, /undefined/);
    for (const [side, row] of [['baseline', original], ['candidate', data]]) {
      const read = report.reads[side];
      assert.ok(read.receipt.requestId);
      ids.add(read.receipt.requestId);
      assert.deepEqual(read.receipt.result, { ...row, ...rule.args });
      assert.deepEqual(read.args, rule.args);
      assert.deepEqual(Object.keys(read.args), Object.keys(rule.args).sort());
    }
    if (reason) {
      assert.equal(report.comparison.checks[0].reason, reason);
      assert.ok(stderr.includes(reason));
    }
    if (exit === 2) assert.equal(report.error.stage, 'comparison');
  }
  assert.equal(ids.size, cases.length * 2);
  console.log(ids.size, 'unique browser receipts');
} finally { right?.close(); left.close(); }
