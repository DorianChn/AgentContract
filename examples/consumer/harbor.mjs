// After setup, run from the SDK checkout or an installed ESM consumer.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runContract } from 'agentcontract';

const root = fileURLToPath(new URL('./.local/reference/', import.meta.resolve('agentcontract')));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
assert.equal(revision, '0fcb1164e6bc8e0e24378d93226002e929231d9a');
assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
const source = join(root, 'examples/harbor_tours_agentified');
const script = join(root, 'skills/agentify-website/scripts/serve_site.mjs');
const network = 'marrow_point_harbor_tours';
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/harbor-');
const save = (name, value) => writeFileSync(join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n');
console.log('Evidence', out);

const servers = [];
async function serve(folder, name) {
  const child = spawn(process.execPath, [script, folder, '--port', '0', '--log', join(out, name + '.jsonl')],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  servers.push({ child, closed });
  const start = once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) });
  const [line] = await Promise.race([start, closed.then(() => { throw Error('Publisher did not start'); })]);
  const url = String(line).trim().match(/^Open (http:\/\/127\.0\.0\.1:\d+\/)$/);
  assert.ok(url, 'Unexpected server address');
  return url[1] + network;
}

const results = [], ids = new Set();
const requests = {};
await using temp = await mkdtempDisposable(join(tmpdir(), 'agentcontract-harbor-'));
try {
  const baseline = await serve(source, 'baseline');
  for (const [name, expected] of [['unchanged', 0], ['dues', 1], ['unavailable', 2]]) {
    const folder = join(temp.path, name);
    await cp(source, folder, { recursive: true,
      filter: path => name !== 'unavailable' || path !== join(source, 'index.html') });
    if (name === 'dues') {
      const path = join(folder, 'js/tour-data.js');
      const text = readFileSync(path, 'utf8');
      const original = 'static HARBOR_DUES = 150;';
      assert.equal(text.split(original).length, 2);
      writeFileSync(path, text.replace(original, 'static HARBOR_DUES = 250;'));
    }
    const candidate = await serve(folder, name);
    const contract = { version: 1, action: 'get_tours_state', singleton: true, args: {},
      authorizedNetworks: [baseline, candidate],
      checks: [{ relation: 'fixed-value', field: 'harborDuesPerPassenger', expected: '$1.50' }] };
    const start = performance.now();
    const report = await runContract(contract, { baseline, candidate, callerPort: 8080 });
    save(name, report);
    assert.equal(report.caller, 'http://127.0.0.1:8080');
    assert.notEqual(baseline, candidate);
    const ms = Math.round(performance.now() - start);
    console.log(name, report.status, report.exit, ms, 'ms', report.error?.message ?? '');
    assert.equal(report.exit, expected);
    const values = {};
    for (const [side, read] of Object.entries(report.reads)) {
      const { receipt } = read;
      assert.equal(read.effect, 'read');
      assert.equal(receipt.action, report[side] + '#get_tours_state');
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
      values[side] = receipt.result.harborDuesPerPassenger;
    }
    assert.equal(values.baseline, '$1.50');
    if (expected === 2) {
      assert.equal(report.error.stage, 'candidate');
      assert.match(report.error.message, /404/);
      assert.equal(report.comparison, undefined);
    } else {
      assert.equal(values.candidate, expected === 1 ? '$2.50' : '$1.50');
    }
    results.push({ name, ms, browser: report.browser, values, status: report.status, exit: report.exit, error: report.error });
  }
} finally {
  for (const { child, closed } of servers) {
    if (child.exitCode === null) child.kill();
    await closed;
  }
}
assert.equal(ids.size, 5);
for (const name of ['baseline', 'unchanged', 'dues', 'unavailable']) {
  const log = readFileSync(join(out, name + '.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.ok(log.every(r => r.method === 'GET' && !r.authorization && !r.cookies.length));
  assert.ok(log.some(r => r.path === '/agent-manifest.json' && r.origin === 'http://127.0.0.1:8080'));
  assert.ok(log.some(r => r.path === '/bridge/action-bridge.html' && r.status === 200));
  const pages = log.filter(r => r.path === '/index.html').map(r => r.status);
  assert.deepEqual(pages, name === 'baseline' ? [200, 200, 200] : [name === 'unavailable' ? 404 : 200]);
  requests[name] = { gets: log.length, pages };
}
assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
save('summary', { revision, requests, node: process.version, platform: process.platform, results, receipts: ids.size });
