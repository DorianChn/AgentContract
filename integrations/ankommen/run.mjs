import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { runContract } from 'agentcontract';
import { prepare } from './build.mjs';

const { out, legacy, publish } = prepare(process.argv[2]);
const network = 'registration_desk';
const args = { step: 'anmeldung', group: 'eu', activity: 'student' };
const publicFiles = ['/agent-manifest.json', '/registration_desk.network.json', '/links.json'];
const assets = ['/bridge/agent-manifest.json', '/bridge/action-bridge.html', '/bridge/bridge-actions.js',
  '/requirements-action.js', '/shared/requirements.js', '/data/office.js'];
const save = (name, data) => writeFileSync(join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n');
const ids = new Set();
const summary = [];

async function publisher(requests, side, omit) {
  let active;
  const server = createServer((req, res) => {
    const path = req.url;
    if (!active || req.method !== 'GET' || req.headers.host !== host) return res.writeHead(403).end();
    const { site, caller, policy } = active;
    const discovery = publicFiles.includes(path);
    if (discovery && req.headers.origin !== caller) return res.writeHead(403).end();
    if (discovery) res.setHeader('Access-Control-Allow-Origin', caller);
    if (path.endsWith('.html')) {
      res.setHeader('Content-Security-Policy', policy + '; frame-ancestors ' + caller);
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    }
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.once('finish', () => requests.push({ side, path, status: res.statusCode,
      cors: res.getHeader('Access-Control-Allow-Origin') }));
    const runtime = /^\/runtime\/(?:generated\/)?[\w-][\w.-]*\.m?js$/.test(path);
    if ((!discovery && !assets.includes(path) && !runtime) ||
        (omit && path === '/registration_desk.network.json')) return res.writeHead(404).end();
    const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.json') ? 'application/json' : 'text/javascript';
    try {
      const data = readFileSync(join(site, path));
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + server.address().port;
  return {
    url: 'http://' + host + '/' + network,
    mount(site, caller) {
      const headers = readFileSync(join(site, '_headers'), 'utf8');
      const policy = headers.split('/bridge/*')[1]?.match(/^\s+Content-Security-Policy: (.+)$/m)?.[1];
      assert.ok(policy?.includes("script-src 'self'"));
      active = { site, caller, policy };
    },
    revoke() { active = undefined; },
    stop() { server.close(); server.closeAllConnections(); }
  };
}

for (const [mode, expected] of [['original', 2], ['same', 0], ['blank', 1], ['unavailable', 2]]) {
  const requests = [];
  const left = await publisher(requests, 'baseline', false);
  let right;
  try {
    right = await publisher(requests, 'candidate', mode === 'unavailable');
    const baseline = left.url, candidate = right.url;
    const report = await runContract({
      version: 1, action: 'get_requirements', idField: 'step', args,
      authorizedNetworks: [baseline, candidate],
      checks: [{ relation: 'preserve-nonblank', field: 'title' }]
    }, { baseline, candidate, callerPort: 0, onCaller(origin) {
      const [a, b] = mode === 'original' ? [legacy, legacy] : publish(mode, origin);
      left.mount(a, origin);
      right.mount(b, origin);
      return () => { left.revoke(); right.revoke(); };
    } });
    save(mode, report);
    save(mode + '-requests', requests);
    console.log(mode, report.status, report.exit, report.error?.message ?? '');
    assert.equal(report.exit, expected);
    assert.equal(new Set([report.caller, new URL(baseline).origin, new URL(candidate).origin]).size, 3);
    const sides = mode === 'original' ? [] : mode === 'unavailable' ? ['baseline'] : ['baseline', 'candidate'];
    assert.deepEqual(Object.keys(report.reads), sides);
    for (const side of sides) {
      const { effect, args: actual, receipt } = report.reads[side];
      assert.equal(effect, 'read');
      assert.deepEqual(actual, args);
      assert.equal(receipt.action, report[side] + '#get_requirements');
      assert.equal(receipt.status, 'succeeded');
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
      assert.equal(receipt.result.ok, true);
      assert.equal(receipt.result.step, args.step);
      assert.equal(receipt.result.documents[0].en, 'ID card or passport');
      assert.deepEqual(receipt.result.notes, ['Students note (fixture).']);
      assert.equal(receipt.result.title, side === 'candidate' && mode === 'blank' ? '   ' : 'Register your address');
      assert.ok(requests.some(r => r.side === side && r.path === '/bridge/bridge-actions.js' && r.status === 200));
    }
    const discovery = requests.filter(r => publicFiles.includes(r.path));
    assert.ok(discovery.length && discovery.every(r => r.cors === report.caller));
    assert.equal(requests.filter(r => r.status !== 200).length, mode === 'unavailable' ? 1 : 0);
    if (mode === 'original') assert.equal(report.error.diagnostic, 'FRONT_NOT_LISTED');
    if (mode === 'unavailable') {
      assert.equal(report.error.stage, 'candidate');
      assert.ok(requests.some(r => r.side === 'candidate' && r.status === 404 && r.path === '/registration_desk.network.json'));
    }
    if (expected === 2) assert.equal(report.comparison, undefined);
    else assert.equal(report.comparison.checks[0].actual.state, expected ? 'blank' : 'present');
    summary.push({ mode, status: report.status, exit: report.exit, ids: sides.map(s => report.reads[s].receipt.requestId) });
  } finally { left.stop(); right?.stop(); }
}
assert.equal(ids.size, 5);
save('summary', summary);
