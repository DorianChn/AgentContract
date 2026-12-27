// Copy into a clean consumer with the preview.7 tarball installed and setup complete.
import { runContract } from 'agentcontract';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pins = {
  '0.2.2': '3130406592209a6bd8116d10abedbbd9578fbe98',
  before: 'ffae6f28aeb936b8ed05708c0b88a411736d1f34',
  scoped: '892bcb883aba62ac2c565d06f5eb8913fc1387e4',
  pinned: '0fcb1164e6bc8e0e24378d93226002e929231d9a',
  '0.2.3': '0cd82ff6903be79df42efb6abe1b42741f71594b'
};
const origin = 'http://[::1]:8083';
const sdk = fileURLToPath(new URL('.', import.meta.resolve('agentcontract')));
const version = JSON.parse(readFileSync(join(sdk, 'package.json'))).version;
assert.equal(version, '0.2.0-preview.7');
const reference = join(sdk, '.local/reference');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const sha = data => createHash('sha256').update(data).digest('hex');
const server = join(reference, 'skills/agentify-website/scripts/serve_site.mjs');
const sites = {
  harbor: { folder: 'harbor_tours_agentified', network: 'marrow_point_harbor_tours', page: '/index.html',
    action: 'get_tours_state', check: { relation: 'fixed-value', field: 'harborDuesPerPassenger', expected: '$1.50' } },
  house: { folder: 'guesthouse_agentified', network: 'tidewhistle_guesthouse', page: '/policies.html',
    action: 'get_house_policies', check: { relation: 'preserve-nonblank', field: 'page' } }
};
assert.equal(git(reference, 'rev-parse', 'HEAD'), pins.pinned);
assert.equal(git(reference, 'status', '--porcelain', '--untracked-files=all'), '');
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/upstream-');
console.log('Evidence', out);
const save = (name, value) => writeFileSync(join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n');
await using temp = await mkdtempDisposable(join(tmpdir(), 'ac-versions-'));
const roots = {}, provenance = {};
for (const [label, commit] of Object.entries(pins)) {
  if (label.startsWith('0.')) assert.equal(git(reference, 'rev-parse', 'refs/tags/' + label + '^{commit}'), commit);
  const dir = roots[label] = join(temp.path, label);
  git(reference, 'clone', '-q', '--local', '--no-hardlinks', '--no-checkout', '-c', 'core.autocrlf=false', reference, dir);
  git(dir, 'switch', '-q', '--detach', commit);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), commit);
  const license = git(dir, 'rev-parse', 'HEAD:LICENSE');
  assert.equal(license, git(reference, 'rev-parse', 'HEAD:LICENSE'));
  const info = provenance[label] = { commit, license, trees: {}, grants: {} };
  for (const { folder, action, network } of Object.values(sites)) {
    const site = join(dir, 'examples', folder);
    const manifest = JSON.parse(readFileSync(join(site, 'agent-manifest.json')));
    const graph = JSON.parse(readFileSync(join(site, network + '.network.json')));
    const front = manifest.networks.find(n => n.name === network).front_man;
    const tool = 'website_' + action;
    const grant = info.grants[action] = {
      inManifest: manifest.actions.agentTools.includes(action),
      inFront: graph.tools.find(t => t.name === front).tools.includes(tool),
      hasToolbox: graph.tools.some(t => t.name === tool && t.toolbox === tool)
    };
    assert.ok(grant.inManifest);
    assert.equal(grant.inFront && grant.hasToolbox, !legacy(label));
    info.trees[folder] = git(dir, 'rev-parse', 'HEAD:examples/' + folder);
    assert.match(readFileSync(join(dir, 'examples', folder, 'runtime/LICENSE.txt'), 'utf8'), /Apache License/);
  }
}
// Explicit expectations based on the upstream per-agent transition, never the observed exit.
function legacy(label) { return label === '0.2.2' || label === 'before'; }
assert.equal(git(reference, 'rev-parse', pins.scoped + '^'), pins.before);
const ids = new Set(), cases = [];
async function serve(dir, log, network, active) {
  const child = spawn(process.execPath, [server, dir, '--host', '127.0.0.1', '--port', '0', '--log', log],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  active.push({ child, closed });
  const [line] = await Promise.race([once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) }),
    closed.then(() => { throw Error('Local publisher stopped before readiness'); })]);
  const match = String(line).trim().match(/^Open (http:\/\/127\.0\.0\.1:\d+\/)$/);
  assert.ok(match);
  return match[1] + network;
}
async function run(key, left, right, variant = 'stock') {
  const site = sites[key];
  const name = [key, left, right, variant].join('-');
  const dirs = [left, right].map(label => join(roots[label], 'examples', site.folder));
  if (variant !== 'stock') {
    const copy = join(temp.path, name);
    await cp(dirs[1], copy, { recursive: true,
      filter: path => variant !== 'missing' || path !== join(dirs[1], 'index.html') });
    if (variant === 'dues') {
      const file = join(copy, 'js/tour-data.js');
      const text = readFileSync(file, 'utf8');
      const original = 'static HARBOR_DUES = 150;';
      assert.equal(text.split(original).length, 2);
      writeFileSync(file, text.replace(original, 'static HARBOR_DUES = 250;'));
    }
    dirs[1] = copy;
  }
  const active = [], logs = ['baseline', 'candidate'].map(side => join(out, name + '-' + side + '.jsonl'));
  let report, ms;
  try {
    const baseline = await serve(dirs[0], logs[0], site.network, active);
    const candidate = await serve(dirs[1], logs[1], site.network, active);
    const start = performance.now();
    report = await runContract({ version: 1, singleton: true, args: {}, action: site.action,
      authorizedNetworks: [baseline, candidate], checks: [site.check] },
      { baseline, candidate, callerPort: 8083, callerIPv6: true });
    ms = Math.round(performance.now() - start);
    save(name, report);
  } finally {
    for (const { child, closed } of active) {
      if (child.exitCode === null) child.kill();
      await closed;
    }
  }
  const blocked = legacy(left) ? 'baseline' : legacy(right) ? 'candidate' : null;
  const expected = blocked ? 2 : { stock: 0, dues: 1, missing: 2 }[variant];
  console.log(name, report.status, report.exit, ms, 'ms', report.error?.message ?? '');
  assert.equal(report.runtime, pins.pinned);
  assert.equal(report.caller, origin);
  const reads = {};
  for (const [i, side] of ['baseline', 'candidate'].entries()) {
    if (side === 'candidate' && blocked === 'baseline' && !existsSync(logs[i])) {
      reads[side] = { gets: 0, pages: [], hashes: {} };
      continue;
    }
    const log = readFileSync(logs[i], 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(log.every(r => r.method === 'GET' && !r.authorization && !r.cookies.length));
    assert.ok(log.some(r => r.path === '/agent-manifest.json' && r.origin === origin));
    const hashes = {};
    // Only hash files from known publisher folders, never a URL taken from a result.
    for (const file of ['agent-manifest.json', site.network + '.network.json', 'bridge/bridge-actions.js',
      'runtime/action-transport.js', 'runtime/actions.js', 'runtime/remote.js', 'js/tour-data.js', 'js/house-policies.js']) {
      if (log.some(r => r.path === '/' + file && r.status === 200))
        hashes[file] = sha(readFileSync(join(dirs[i], file)));
    }
    const item = reads[side] = { gets: log.length, hashes, pages: log.filter(r => r.path === site.page).map(r => r.status) };
    const read = report.reads[side];
    if (!read) continue;
    assert.equal(read.effect, 'read');
    assert.equal(read.network, site.network);
    assert.deepEqual(read.args, {});
    assert.equal(read.receipt.action, report[side] + '#' + site.action);
    assert.equal(read.receipt.status, 'succeeded');
    item.id = read.receipt.requestId;
    assert.ok(item.id && !ids.has(item.id));
    ids.add(item.id);
    assert.ok(hashes['bridge/bridge-actions.js']);
    const result = read.receipt.result;
    if (key === 'house') {
      assert.equal(result.page, new URL(site.page, report[side]).href);
      assert.ok(result.sections.length > 0);
      item.sections = result.sections.length;
    } else item.dues = result.harborDuesPerPassenger;
  }
  cases.push({ name, key, left, right, variant, expected, blocked, exit: report.exit, status: report.status,
    browser: report.browser, error: report.error, ms, reads, reportSHA256: sha(readFileSync(join(out, name + '.json'))) });
  save('summary', { version, node: process.version, platform: process.platform, caller: pins.pinned,
    provenance, cases, successfulReceipts: ids.size });
}
const matrix = ['0.2.2', 'scoped', 'pinned', '0.2.3'];
for (const key of Object.keys(sites)) {
  for (const left of matrix)
    for (const right of matrix) await run(key, left, right);
  await run(key, 'pinned', 'before');
}
for (const right of ['scoped', '0.2.3'])
  for (const variant of ['dues', 'missing']) await run('harbor', 'pinned', right, variant);
for (const dir of Object.values(roots)) assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '');
for (const c of cases) {
  assert.equal(c.exit, c.expected, c.name);
  if (c.blocked) {
    assert.equal(c.error.stage, c.blocked);
    assert.match(c.error.message, /No approved read-only bridge action/);
    assert.equal(c.reads[c.blocked].id, undefined);
    assert.deepEqual(c.reads[c.blocked].pages, []);
    if (c.blocked === 'baseline') assert.equal(c.reads.candidate.gets, 0);
    else assert.ok(c.reads.baseline.id);
    continue;
  }
  assert.deepEqual(c.reads.baseline.pages, [200]);
  assert.deepEqual(c.reads.candidate.pages, [c.expected === 2 ? 404 : 200]);
  if (c.key === 'harbor') {
    assert.equal(c.reads.baseline.dues, '$1.50');
    if (c.expected !== 2) assert.equal(c.reads.candidate.dues, c.expected ? '$2.50' : '$1.50');
    else {
      assert.equal(c.error.stage, 'candidate');
      assert.match(c.error.message, /404/);
    }
  }
}
assert.equal(cases.length, 38);
assert.equal(ids.size, 50);
console.log('Verified', cases.length, 'cases and', ids.size, 'distinct successful receipts.');
