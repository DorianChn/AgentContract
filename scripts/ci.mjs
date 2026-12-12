import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { checkPartner, verifyPins, revision } from '../pins.mjs';
import { cliOrigin, storeOrigin, json, variants } from '../lib/files.mjs';

const mode = process.argv[2];
const verification = mode === '--verify';
const network = variant => storeOrigin + '/' + variant + '/store';
const summary = { revision, mode, cases: [] };
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/v01-');
console.log('Evidence ' + out);
const save = (name, value) => writeFileSync(out + '/' + name + '.json', json(value), { flag: 'wx' });

function run(name, variant, expected, { timeout, unauthorized } = {}) {
  const key = name + '-' + (unauthorized ? 'denied' : timeout ? 'timeout' : variant);
  const contract = 'contracts/' + name + '.json';
  const baseline = network('baseline');
  const candidate = network(unauthorized ? 'not-allowed' : variant);
  const reportPath = out + '/' + key + '.json';
  const args = ['cli.mjs', '--baseline', baseline, '--candidate', candidate,
    '--contract', contract, '--json', reportPath];
  if (timeout) args.push('--timeout-ms', String(timeout));
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 75000 });
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.error) throw result.error;
  const report = JSON.parse(readFileSync(reportPath));
  assert.equal(report.exit, result.status);
  assert.equal(report.status, ['PASS', 'FAIL', 'ERROR'][report.exit]);
  if (report.exit === 2) {
    assert(report.error && !report.comparison);
  } else if (verification) {
    for (const [side, url] of Object.entries({ baseline, candidate })) {
      const read = report.reads[side];
      assert.equal(read.target, url);
      assert.equal(read.receipt.action, url + '#' + report.contract.action);
      assert.equal(read.receipt.status, 'succeeded');
      assert.equal(read.effect, 'read');
      const fixture = side === 'baseline' ? 'baseline' : variant;
      const expectedResponse = name === 'price'
        ? JSON.parse(readFileSync('fixtures/price.json'))[fixture]
        : JSON.parse(readFileSync('fixtures/' + fixture + '.json'));
      assert.deepEqual(read.receipt.result, expectedResponse);
    }
    if (name === 'price') assert.equal(report.comparison.deltaCents, variant === 'shifted' ? '148401' : '0');
    else assert.equal(report.comparison.deltaMs, variant === 'shifted' ? 28800000 : 0);
  }
  const row = { key, command: 'node ' + args.join(' '), exit: result.status, status: report.status,
    comparison: report.comparison, error: report.error };
  if (verification && expected !== 2) {
    // check_partner accepts a network and caller origin. It has no action argument.
    row.officialExit = [summary.official.baseline, summary.official[variant]];
    assert.deepEqual(row.officialExit, [0, 0]);
  }
  summary.cases.push(row);
  if (verification) assert.equal(result.status, expected, key + ' unexpected exit');
  return report;
}

async function main() {
  if (!verification && ![...variants.slice(1), 'unavailable'].includes(mode))
    throw Error('Choose normal, equivalent, shifted or unavailable');
  verifyPins();
  const server = fork('store.mjs');
  const exited = once(server, 'exit');
  try {
    await Promise.race([
      once(server, 'message', { signal: AbortSignal.timeout(8000) }),
      exited.then(() => { throw Error('Fixture server failed to start'); })
    ]);
    if (!verification) {
      const codes = ['deadline', 'price'].map(name => run(name, mode).exit);
      return Math.max(...codes);
    }
    summary.official = {};
    for (const variant of variants) {
      const check = checkPartner(network(variant), cliOrigin);
      save('official-' + variant, check);
      console.log('check_partner', variant, check.exit);
      summary.official[variant] = check.exit;
      assert.equal(check.exit, 0, check.stdout + check.stderr);
    }
    for (const name of ['deadline', 'price']) {
      run(name, 'normal', 0);
      run(name, 'equivalent', 0);
      run(name, 'shifted', 1);
    }
    const missing = run('price', 'unavailable', 2);
    assert.equal(missing.error.stage, 'candidate');
    assert.match(missing.error.message, /404/);
    const timed = run('deadline', 'equivalent', 2, { timeout: 1 });
    assert.match(timed.error.message, /timed out/);
    const denied = run('price', 'normal', 2, { unauthorized: true });
    assert.equal(denied.error.stage, 'configuration');
    assert.deepEqual(denied.reads, {});
    console.log('Verified six comparisons and three execution/configuration errors.');
    return 0;
  } finally {
    server.kill();
    await exited;
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error);
  summary.failure = error.message;
  process.exitCode = 2;
}
summary.exit = process.exitCode;
save('summary', summary);
