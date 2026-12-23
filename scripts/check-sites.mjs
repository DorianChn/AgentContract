import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { buildSites } from '../lib/release.mjs';
import { json } from '../lib/files.mjs';

const { root, audit } = await buildSites();
const traffic = [];
const servers = [];
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.html': 'text/html', '.css': 'text/css' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Serve the actual export. No dynamic files, source fallbacks or extra CORS grants.
async function mount(name) {
  const host = new URL(audit[name]);
  const headers = readFileSync(join(root, name, '_headers'), 'utf8').trim().split('\n');
  assert.equal(headers.shift(), '/*');
  const policy = Object.fromEntries(headers.map(s => s.trim().split(': ')));
  const server = createServer((req, res) => {
    const path = req.url === '/' ? '/index.html' : req.url;
    const key = name + path;
    if (req.headers.host !== host.host || req.method !== 'GET') return res.writeHead(403).end();
    if (!Object.hasOwn(audit.files, key) || !mime[extname(path)]) return res.writeHead(404).end();
    const bytes = readFileSync(join(root, key));
    if (sha(bytes) !== audit.files[key]) return res.writeHead(500).end();
    if (name === 'publisher') traffic.push({ path, origin: req.headers.origin, sha256: sha(bytes) });
    res.writeHead(200, { ...policy, 'Content-Type': mime[extname(path)] }).end(bytes);
  });
  server.listen(Number(host.port), host.hostname);
  await once(server, 'listening');
  servers.push(server);
}

try {
  await mount('caller');
  await mount('publisher');
  const { dir } = await import('./check-demo.mjs');
  const data = traffic.filter(e => /\/(price|deadline)\.json$/.test(e.path));
  assert.equal(data.length, 12);
  const bridges = traffic.filter(e => e.path.endsWith('/bridge/action-bridge.html'));
  assert.equal(bridges.length, 48);
  const manifestReads = traffic.filter(e => /^\/[^/]+\/agent-manifest\.json$/.test(e.path));
  assert.equal(manifestReads.length, 24);
  assert(manifestReads.every(r => r.origin === audit.caller));
  for (const variant of ['normal', 'equivalent', 'shifted']) {
    const download = JSON.parse(readFileSync(join(dir, 'agentcontract-' + variant + '.json')));
    const reports = download.reports;
    assert.deepEqual(reports.map(r => r.contract.action), audit.readActions.slice(0, 2));
    for (const { contract, reads } of reports) {
      const field = contract.action.slice(4);
      for (const [side, read] of Object.entries(reads)) {
        const version = side === 'baseline' ? 'baseline' : variant;
        const path = '/' + version + '/' + field + '.json';
        const sent = data.shift();
        assert.equal(sent.path, path);
        assert.equal(sent.sha256, audit.files['publisher' + path]);
        const body = JSON.parse(readFileSync(join(root, 'publisher', path)));
        const fixture = field === 'price' ? JSON.parse(readFileSync('fixtures/price.json'))[version]
          : JSON.parse(readFileSync('fixtures/' + version + '.json'));
        assert.deepEqual(body, fixture);
        assert.deepEqual(read.receipt.result, body);
        assert.equal(read.receipt.action, read.target + '#' + contract.action);
      }
    }
  }
  const pickups = traffic.filter(e => e.path.endsWith('/pickup.json'));
  assert.equal(pickups.length, 12);
  assert.equal(audit.readActions[2], 'get_pickup');
  for (const variant of ['missing', 'normal', 'equivalent', 'empty', 'null', 'blank']) {
    const name = variant === 'null' ? 'error-null' : variant;
    const download = JSON.parse(readFileSync(join(dir, 'agentcontract-pickup-' + name + '.json')));
    const report = variant === 'null' ? download : download.reports[0];
    assert.equal(report.contract.action, 'get_pickup');
    for (const side of ['baseline', 'candidate']) {
      const path = '/pickup-' + (side === 'baseline' ? 'baseline' : variant) + '/pickup.json';
      const sent = pickups.shift();
      assert.equal(sent.path, path);
      assert.equal(sent.sha256, audit.files['publisher' + path]);
      const body = JSON.parse(readFileSync(join(root, 'publisher', path)));
      if (variant === 'null' && side === 'candidate') {
        assert.equal(body.pickupLocation, null);
        assert.equal(report.reads.candidate, undefined);
      } else assert.deepEqual(report.reads[side].receipt.result, body);
    }
  }
  writeFileSync(join(dir, 'publisher-requests.json'), json(traffic));
  console.log('12 cases, 24 manifest reads, 48 bridge loads, 24 payloads. Downloads match, including the rejected null case.');
} finally {
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
}
