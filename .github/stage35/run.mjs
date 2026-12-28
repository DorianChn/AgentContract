import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { publish } from './publisher.mjs';

const expected = new Map([
  ['normal', [0, 'PASS exit 0 | failed checks 0/1', [1, 1, 0]]],
  ['blank', [1, 'FAIL exit 1 | failed checks 1/1', [1, 1, 0]]],
  ['unavailable', [2, 'ERROR exit 2 | check candidate', [1, 0, 0]]],
  ['denied', [2, 'ERROR exit 2 | check configuration', [0, 0, 0]]]
]);
const mode = process.argv[2];
const sites = [];

async function verify() {
  if (!expected.has(mode)) throw Error('Unknown scenario');
  const [exit, verdict, reads] = expected.get(mode);
  // Only execute the exact reviewed final run block. The template ends at this block.
  const template = readFileSync('app/docs/staging.yml', 'utf8').replaceAll('\r\n', '\n');
  const lines = template.split('        run: |\n');
  assert.equal(lines.length, 2);
  const script = lines[1].replace(/^          /gm, '');
  assert.equal(createHash('sha256').update(script).digest('hex'),
    '92912a31a3412dfff83b1a06187947f0b3bf18fd4049758fa0b05638cf96585d');

  const row = { parcel: 'sample-48', lane: 'blue' };
  const callers = ['http://127.0.0.1:43174'];
  sites.push(await publish(callers, row));
  sites.push(await publish(callers, mode === 'blank' ? { ...row, lane: '   ' } : row, mode === 'unavailable'));
  sites.push(await publish(callers, row));
  const [baseline, candidate, excluded] = sites.map(s => s.url);
  mkdirSync('app/contracts', { recursive: true });
  writeFileSync('app/contracts/staging.json', JSON.stringify({
    version: 1, action: 'get_dispatch', args: { parcel: row.parcel },
    authorizedNetworks: [baseline, candidate],
    checks: [{ relation: 'preserve-nonblank', field: 'lane' }]
  }), { flag: 'wx' });

  const child = spawn('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    env: { ...process.env, BASELINE: baseline, CANDIDATE: mode === 'denied' ? excluded : candidate },
    stdio: ['ignore', 'pipe', 'ignore']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  const [code] = await once(child, 'close');
  assert.equal(code, exit);
  assert.ok(output.trim() === 'AgentContract ' + verdict);
  const counts = sites.map(site => site.counts());
  assert.deepEqual(counts.map(pair => pair[1]), reads);
  assert.equal(counts[2][0], 0);
  assert.equal(counts[1][2] > 0, mode === 'unavailable');
  if (mode === 'denied') assert.ok(counts.every(pair => pair[0] === 0));
  console.log('AgentContract ' + verdict);
  console.log('Verified ' + mode + ' | baseline/candidate/excluded reads ' + reads.join('/'));
  return code;
}

try {
  process.exitCode = await verify();
} catch {
  console.error('Harness failure: expected gate evidence was not established.');
  process.exitCode = 3;
} finally {
  for (const site of sites) site.close();
}
