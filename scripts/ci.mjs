import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { checkPartner, verifyPins, revision } from '../pins.mjs';
import { storeOrigin, json, variants } from '../lib/files.mjs';

const pickup = process.argv[2] === 'pickup';
const mode = process.argv[pickup ? 3 : 2];
const pickupCases = { normal: 0, equivalent: 0, empty: 1, blank: 1, missing: 1, null: 2, unavailable: 2 };
const verification = mode === '--verify';
const network = variant => storeOrigin + '/' + variant + '/store';
const summary = { revision, mode, cases: [] };
if (pickup) summary.contract = 'pickup';
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/v01-');
console.log('Evidence ' + out);
const save = (name, value) => writeFileSync(out + '/' + name + '.json', json(value), { flag: 'wx' });

// The CLI keeps both listeners open for the partner checks and the browser reads.
async function preflight(args, key, missingManifest) {
  const child = fork(args[0], args.slice(1), {
    env: { ...process.env, AGENTCONTRACT_PREFLIGHT: '1' }, timeout: 120000
  });
  const exited = once(child, 'exit');
  try {
    const [ready] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => { throw Error('Fixture CLI exited before ready'); })
    ]);
    const officialExit = ['baseline', 'candidate'].map(side => {
      const check = checkPartner(ready[side], ready.caller);
      save('official-' + key + '-' + side, check);
      console.log('check_partner', key, side, check.exit);
      const expect404 = missingManifest && side === 'candidate';
      assert.equal(check.exit, expect404 ? 1 : 0, check.stdout + check.stderr);
      if (expect404) assert.match(check.stdout + check.stderr, /manifest.*404/);
      return check.exit;
    });
    child.send('continue');
    const [status] = await exited;
    return { status, ready, officialExit };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

async function run(name, variant, expected, { timeout, unauthorized } = {}) {
  const key = name + '-' + (unauthorized ? 'denied' : timeout ? 'timeout' : variant);
  const contract = 'contracts/' + name + '.json';
  const baseline = network('baseline');
  const candidate = network(unauthorized ? 'not-allowed' : variant);
  const reportPath = out + '/' + key + '.json';
  const args = ['cli.mjs', '--fixture', '--baseline', baseline, '--candidate', candidate,
    '--contract', contract, '--json', reportPath];
  if (timeout) args.push('--timeout-ms', String(timeout));
  const result = verification && (expected !== 2 || pickup)
    ? await preflight(args, key, variant === 'unavailable')
    : spawnSync(process.execPath, args, { stdio: 'inherit', timeout: 75000 });
  if (result.error) throw result.error;
  const { status, officialExit, ready } = result;
  const report = JSON.parse(readFileSync(reportPath));
  assert.equal(report.exit, status);
  assert.equal(report.status, ['PASS', 'FAIL', 'ERROR'][report.exit]);
  if (report.exit === 2) assert(report.error && !report.comparison);
  summary.cases.push({ key, command: 'node ' + args.join(' '), exit: status, status: report.status,
    caller: report.caller, baseline: report.baseline, candidate: report.candidate,
    comparison: report.comparison, error: report.error, officialExit });
  if (verification) {
    if (report.error?.cleanup) throw Error(key + ' — ' + report.error.message + ' — ' + report.error.cleanup);
    assert.equal(status, expected, key + ' unexpected exit' + (report.error ? ' — ' + report.error.message : ''));
  }
  if (ready) {
    summary.official.baseline = officialExit[0];
    summary.official[variant] = officialExit[1];
    assert.equal(report.caller, ready.caller);
    if (pickup) verifyPickup(report, variant);
    for (const side of ['baseline', 'candidate']) {
      const url = ready[side];
      assert.equal(report[side], url);
      assert.equal(new URL(url).pathname, new URL(side === 'baseline' ? baseline : candidate).pathname);
      if (expected === 2 && side === 'candidate') {
        assert.equal(report.reads.candidate, undefined);
        continue;
      }
      const read = report.reads[side];
      assert.equal(read.caller, report.caller);
      assert.equal(read.target, url);
      assert.equal(read.receipt.action, url + '#' + report.contract.action);
      assert.equal(read.receipt.status, 'succeeded');
      assert.equal(read.effect, 'read');
      const fixture = side === 'baseline' ? 'baseline' : variant;
      const expectedResponse = name === 'deadline'
        ? JSON.parse(readFileSync('fixtures/' + fixture + '.json'))
        : JSON.parse(readFileSync('fixtures/' + name + '.json'))[fixture];
      assert.deepEqual(read.receipt.result, expectedResponse);
    }
    if (name === 'price') assert.equal(report.comparison.deltaCents, variant === 'shifted' ? '148401' : '0');
    if (name === 'deadline') assert.equal(report.comparison.deltaMs, variant === 'shifted' ? 28800000 : 0);
  }
  return report;
}

function verifyPickup(report, variant) {
  const payloads = JSON.parse(readFileSync('fixtures/pickup.json'));
  const served = variant === 'unavailable' ? ['baseline'] : ['baseline', variant];
  assert.deepEqual(report.fixtureResponses, served.map(version => ({
    path: '/' + version + '/pickup.json', body: json(payloads[version])
  })));
  if (variant === 'null' || variant === 'unavailable') {
    assert.equal(report.error.stage, 'candidate');
    assert.match(report.error.message, variant === 'null' ? /Invalid result\.pickupLocation/ : /manifest fetch 404/);
  } else {
    const state = ['normal', 'equivalent'].includes(variant) ? 'present' : variant;
    assert.equal(report.comparison.actual.state, state);
    assert.equal(report.comparison.actual.value, payloads[variant].pickupLocation);
    assert.equal(report.comparison.baseline, payloads.baseline.pickupLocation);
  }
}

async function main() {
  if (pickup) {
    if (!verification && !Object.hasOwn(pickupCases, mode))
      throw Error('Choose pickup ' + Object.keys(pickupCases).join(', '));
    verifyPins();
    if (!verification) return (await run('pickup', mode)).exit;
    summary.official = {};
    for (const [variant, expected] of Object.entries(pickupCases)) await run('pickup', variant, expected);
    console.log('Verified five pickup comparisons and two execution errors against seven pairs of partner checks.');
    return 0;
  }
  if (!verification && ![...variants.slice(1), 'unavailable'].includes(mode))
    throw Error('Choose normal, equivalent, shifted or unavailable');
  verifyPins();
  if (!verification) {
    const deadline = await run('deadline', mode);
    const price = await run('price', mode);
    return Math.max(deadline.exit, price.exit);
  }
  summary.official = {};
  for (const name of ['deadline', 'price']) {
    await run(name, 'normal', 0);
    await run(name, 'equivalent', 0);
    await run(name, 'shifted', 1);
  }
  const missing = await run('price', 'unavailable', 2);
  assert.equal(missing.error.stage, 'candidate');
  assert.match(missing.error.message, /404/);
  const timed = await run('deadline', 'equivalent', 2, { timeout: 1 });
  assert.match(timed.error.message, /timed out/);
  const denied = await run('price', 'normal', 2, { unauthorized: true });
  assert.equal(denied.error.stage, 'configuration');
  assert.deepEqual(denied.reads, {});
  console.log('Verified six comparisons and three execution/configuration errors.');
  return 0;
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
