import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';
import { publish } from '../examples/quote/publisher.mjs';

// Reuse the fixture's manifest and bridge on loopback, serving a read-only
// release record and binary under the very same origin as that bridge.
const callers = [], ids = new Set();
const original = Buffer.from([0, 13, 10, 255]), changed = Buffer.from([0, 13, 10, 254]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pin = { version: '1.0', sha256: hash(original) };
const next = { version: '1.1', sha256: hash(changed) };
const rule = { relation: 'artifact-sha256', file: 'sample.bin', ...pin };
const nested = { relation: 'artifact-sha256', path: 'archive/files/release-0.5/skills/cross-check/SKILL.md', ...pin };
const record = { sku: 'box-9', ...pin };
const fixture = await publish(callers);
const sites = [];
async function site() {
  const state = { requests: 0, paths: [], reads: 0, downloads: 0, redirects: 0, data: record, bytes: original };
  const server = createServer(async (req, res) => {
    state.requests++;
    const artifact = ['/artifacts/sample.bin', '/'+nested.path, '/releases/a_2.txt'].includes(req.url);
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (callers.includes(req.headers.origin) && !(state.mode === 'cors' && artifact))
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    if (artifact) {
      state.paths.push(req.url);
      state.downloads++;
      if (state.mode === 'redirect') return res.writeHead(302, { Location: '/other' }).end();
      if (state.mode === 'timeout') return;
      if (state.mode === 'missing') return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(state.bytes);
    }
    if (req.url === '/other') state.redirects++;
    if (req.url === '/quote.json') { state.reads++; return res.end(JSON.stringify(state.data)); }
    if (req.url === '/quote.js') {
      res.setHeader('Content-Type', 'text/javascript');
      return res.end(`import { callers } from './origins.js';
        export function registerActions(registry) {
          registry.register({ name: 'get_quote', description: 'Read release metadata', effect: 'read',
            availability: 'bridge', callerOrigins: callers,
            inputSchema: { type: 'object', properties: { sku: { type: 'string' } }, required: ['sku'] },
            async execute({sku}) {
              if (sku !== 'box-9') throw Error('Unknown sample');
              return (await fetch('/quote.json', {credentials:'omit'})).json();
            }
          });
        }`);
    }
    if (req.url.startsWith('//')) return res.writeHead(404).end();
    if (!/^\/[a-zA-Z0-9_./-]+$/.test(req.url)) return res.writeHead(404).end();
    const upstream = await fetch(new URL(fixture.url).origin + req.url, {redirect:'error'});
    for (const h of ['content-type','content-security-policy'])
      if (upstream.headers.has(h)) res.setHeader(h, upstream.headers.get(h));
    res.writeHead(upstream.status).end(Buffer.from(await upstream.arrayBuffer()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  state.url = 'http://127.0.0.1:' + server.address().port + '/quotes';
  state.close = () => { server.close(); server.closeAllConnections(); };
  sites.push(state);
  return state;
}
mkdirSync('runs', { recursive: true });
const dir = mkdtempSync('runs/artifact-');
console.log(dir);
try {
  const a = await site(), b = await site();
  async function check(name, expected, data, bytes, mode, relation = rule) {
    Object.assign(b, { data, bytes, mode });
    const before = sites.map(s => [s.reads, s.downloads]);
    const checks = Array.isArray(relation) ? relation : [relation];
    const report = await runContract({ version: 1, action: 'get_quote', args: { sku:'box-9' },
      authorizedNetworks: [a.url,b.url], checks }, {
      baseline:a.url, candidate:b.url,
      onCaller(origin) {
        callers.push(origin); fixture.refresh();
        return () => { callers.length = 0; fixture.refresh(); };
      }
    });
    const counts = sites.map((s,i) => [s.reads-before[i][0],s.downloads-before[i][1]]);
    const paths = sites.map((s,i) => s.paths.slice(before[i][1]));
    for (const path of paths.flat()) assert.equal(path, relation.path ? '/' + relation.path : '/artifacts/sample.bin');
    writeFileSync(dir+'/'+name+'.json', JSON.stringify({report,counts,paths},null,2));
    console.log(name, report.status, report.exit, report.error?.message ?? report.comparison.checks[0].reason ?? '', JSON.stringify(counts));
    assert.equal(report.exit, expected);
    assert.equal(b.redirects, 0);
    for (const read of Object.values(report.reads)) {
      assert.ok(read.receipt.requestId && !ids.has(read.receipt.requestId));
      ids.add(read.receipt.requestId);
    }
    const skip = ['unknown','absent','malformed'].includes(name);
    assert.deepEqual(counts, [[1, +(name !== 'control')], [1, +(name !== 'control' && !skip)]]);
    if (expected === 1) assert.equal(report.comparison.checks[0].reason, name.endsWith('both') ? 'PIN_MISMATCH' : 'DIGEST_MISMATCH');
    if (mode) assert.equal(report.reads.candidate.artifact.error, {
      missing:'HTTP_404', redirect:'DOWNLOAD_FAILED', cors:'DOWNLOAD_FAILED', timeout:'TIMEOUT', large:'TOO_LARGE'
    }[mode]);
    if (name === 'normal' || name === 'new') assert.equal(report.comparison.checks[0].actual.sha256, hash(bytes));
    return report;
  }
  await check('control', 0, record, changed, null, ['version','sha256'].map(field => ({
    relation:'fixed-value', field, expected:record[field]
  })));
  await check('normal', 0, record, original);
  await check('bytes', 1, record, changed);
  await check('both', 1, { ...record, sha256: next.sha256 }, changed);
  await check('declaration', 1, { ...record, sha256: next.sha256 }, original);
  await check('new', 0, { ...record, ...next }, changed, null, { ...rule, next });
  await check('unknown', 2, { ...record, ...next }, changed);
  await check('absent', 2, { sku:record.sku, version:pin.version }, original);
  await check('malformed', 2, { ...record, sha256:'bad' }, original);
  for (const mode of ['missing','redirect','cors','timeout'])
    await check(mode, 2, record, original, mode);
  await check('large', 2, record, Buffer.alloc(1024 * 1024 + 1), 'large');
  await check('nested', 0, { ...record, url:'/other' }, original, null, nested);
  await check('alternate', 0, record, original, null, { ...nested, path:'releases/a_2.txt' });
  await check('nested-both', 1, { ...record, sha256:next.sha256 }, changed, null, nested);
  await check('nested-new', 0, { ...record, ...next }, changed, null, { ...nested, next });
  for (const mode of ['redirect','cors','timeout','large'])
    await check('nested-' + mode, 2, record, mode === 'large' ? Buffer.alloc(1048577) : original, mode, nested);
  const before = sites.map(s => s.requests);
  for (const path of ['//invalid', '../file', '/file', 'a%2fb', 'x?y', 'x#z']) {
    await assert.rejects(async () => runContract({version:1, action:'get_quote', args:{sku:'box-9'},
      authorizedNetworks:[a.url,b.url], checks:[{...nested,path}]}, {baseline:a.url,candidate:b.url}), /artifact location/);
  }
  const denied = await runContract({ version:1, action:'get_quote', args:{sku:'box-9'},
    authorizedNetworks:[a.url,b.url], checks:[rule] }, {baseline:a.url, candidate:b.url + 'Other'});
  assert.equal(denied.exit, 2);
  assert.equal(denied.error.stage, 'configuration');
  const refused = await runContract({version:1, action:'get_quote', args:{sku:'box-9'},
    authorizedNetworks:[a.url,b.url], checks:[nested]}, {baseline:a.url,candidate:b.url+'Other'});
  assert.equal(refused.exit, 2);
  assert.equal(refused.error.stage, 'configuration');
  assert.deepEqual(sites.map(s => s.requests), before);
  console.log('6 invalid paths and 2 excluded networks: zero publisher requests');
  console.log('excluded ERROR 2 no reads');
  a.bytes = changed;
  await check('bad-base', 2, record, original);
  assert.equal(ids.size, 46);
  console.log(ids.size, 'distinct receipts');
} finally {
  for (const site of sites) site.close();
  fixture.close();
}
