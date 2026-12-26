import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { publish } from '../examples/quote/publisher.mjs';
import { cliOrigin, json } from '../lib/files.mjs';
import template from '../examples/consumer/contract.json' with { type: 'json' };

mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/consumer-');
console.log(out);
const left = await publish([cliOrigin]);
let right;
try {
  right = await publish([cliOrigin]);
  left.refresh();
  right.refresh();
  const contract = { ...template, authorizedNetworks: [left.url, right.url] };
  const { idField, ...single } = { ...contract, args: { sku: 'box-9' } };
  const [date, price] = contract.checks;
  const { currencyField, ...nominal } = price;
  const base = { sku: 'box-9', expiresAt: '2027-01-21', fee: '1499', currencyUnit: 'cent', currency: 'USD' };
  const { currency, ...missing } = base;
  left.set(base);
  const cases = [
    ['instant-control', { ...single, checks: [{ ...date, relation: 'same-instant' }] }, base, 2],
    ['nominal-control', { ...single, checks: [nominal] }, { ...base, currency: 'CAD' }, 0],
    ['date', { ...single, checks: [date] }, base, 0],
    ['multi', { ...contract, checks: [nominal] }, base, 0],
    ['currency', { ...single, checks: [price] }, { ...base, currency: 'CAD' }, 1],
    ['equivalent', contract, { ...base, fee: '14.99', currencyUnit: 'dollar' }, 0],
    ['next-day', contract, { ...base, expiresAt: '2027-01-22' }, 1],
    ['mixed', contract, { ...base, expiresAt: '2027-01-21T00:00:00Z' }, 2],
    ['missing', contract, missing, 2],
    ['unknown', contract, { ...base, currency: 'ZZZ' }, 2]
  ];
  for (const [name, rule, data] of cases) {
    right.set(data);
    const child = spawn(process.execPath, ['cli.mjs', '--contract', '-', '--baseline', left.url,
      '--candidate', right.url, '--json', '-']);
    child.stdin.end(json(rule));
    const [[exit], stdout, stderr] = await Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);
    const report = JSON.parse(stdout);
    writeFileSync(out + '/' + name + '.json', json({ exit, report, stderr }));
    console.log(name, exit, report.status, report.error?.message ?? '');
  }
  for (const [name, rule, data, expected] of cases) {
    const { exit, report, stderr } = JSON.parse(readFileSync(out + '/' + name + '.json'));
    assert.equal(exit, expected, name);
    assert.equal(report.exit, exit);
    assert.doesNotMatch(stderr, /undefined/);
    for (const [side, row] of [['baseline', base], ['candidate', data]]) {
      const read = report.reads[side];
      assert.ok(read.receipt.requestId);
      assert.deepEqual(read.receipt.result, { ...row, ...rule.args });
      assert.deepEqual(read.args, rule.args);
      assert.deepEqual(Object.keys(read.args), Object.keys(rule.args).sort());
    }
    if (exit === 2) assert.equal(report.error.stage, 'comparison');
  }
} finally { right?.close(); left.close(); }
