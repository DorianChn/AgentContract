import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { demoFiles } from './demo.mjs';
import { demoStoreFiles, pickupVariants } from './store.mjs';
import { demoOrigin, storeOrigin, variants, file, json } from './files.mjs';
import { skill, verifyPins, revision } from '../pins.mjs';
import { completion, endpoint } from '../web/provider.mjs';

// Static imports of the two entry points in this pinned revision. Optional model
// connect screens, generated LangChain bundle and example sites are excluded.
const bridge = ['action-transport.js', 'actions.js', 'form-actions.js', 'discovered-actions.js',
  'trusted-types.js', 'web-crypto.js', 'LICENSE.txt'];
const runtime = {
  publisher: [...bridge, 'action-bridge.js'],
  caller: [...bridge, 'engine.js', 'hocon.js', 'kernel.js', 'llm.js', 'sandbox.js', 'trace.js',
    'remote.js', 'runner.js', 'mcp.js', 'model.js', 'cruse.js', 'execution-stream.js', 'turn-control.js',
    'generated/graph.gen.mjs', 'generated/validation.gen.mjs', 'provider-error.js', 'provider-http-error.js']
};
const hash = data => createHash('sha256').update(data).digest('hex');
const readActions = ['get_deadline', 'get_price'];

// Only non-destination references in the pinned sources. The three runtime
// examples are documentation or an error message.
const inert = {
  '/runtime/LICENSE.txt': 'http://www.apache.org/licenses/',
  '/runtime/kernel.js': 'https://host:port/agents/name',
  '/runtime/remote.js': 'https://partner.example/tours/tours_network',
  '/runtime/provider-error.js': 'http://localhost:11434/v1',
  '/app.mjs': 'http://www.w3.org/2000/svg'
};

export function auditText(path, contents, origins, site) {
  const code = inert[path] ? contents.replace(inert[path], '') : contents;
  const urls = code.match(/https?:\/\/[A-Za-z0-9\[][^\s"'<>);]*/gi) ?? [];
  for (const text of urls) {
    if (site === 'caller' && (
      (['/provider.mjs', '/agent-manifest.json'].includes(path) && text === endpoint) ||
      (path === '/_headers' && text === completion))) continue;
    const url = new URL(text);
    assert(origins.includes(url.origin) && !url.username && !url.password && !url.search && !url.hash,
      'Unexpected URL in ' + path);
  }
  assert(!/(?:[A-Z]:[\\/]+(?:Users|项目)|\/(?:home|Users|mnt|private|tmp)\/|file:\/\/|\.codex[\\/]|-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[\w-]{20,}|github_pat_[\w-]+|sk-[\w-]{16,}|AKIA[A-Z0-9]{16}|Bearer\s+[\w.-]{12,}|["']?(?:password|secret|api[_-]?key|access[_-]?token)["']?\s*[:=]\s*["'][^"']+["'])/i.test(code),
    'Private path or credential pattern in ' + path);
}

function auditActions(source, callers, expected) {
  const entries = [];
  // The project's own fixed module is imported by the build, never a remote site.
  source.registerActions({ register: item => entries.push(item) });
  assert.deepEqual(entries.map(e => e.name), expected);
  for (const item of entries) {
    assert.equal(item.effect, 'read');
    assert.equal(item.availability, 'bridge');
    assert.deepEqual(item.callerOrigins, callers);
  }
}

export async function buildSites(args = []) {
  verifyPins();
  const [caller, publisher] = args.length ? args : [demoOrigin, storeOrigin];
  if (args.length && (args.length !== 2 || caller === publisher || args.some(text => {
    const url = new URL(text);
    return text !== url.origin || url.protocol !== 'https:' || url.origin === new URL(endpoint).origin;
  }))) throw Error('Pass two distinct owned HTTPS origins or omit both for a local preview.');
  const peers = variants.map(v => publisher + '/' + v + '/store');
  const pickupPeers = pickupVariants.map(v => publisher + '/pickup-' + v + '/store');
  const catalogs = [
    ...variants.map(v => [v, readActions]),
    ...pickupVariants.map(v => ['pickup-' + v, ['get_pickup']])
  ];
  const policies = {
    caller: "default-src 'self'; frame-ancestors 'none'; frame-src " + publisher +
      "; connect-src 'self' " + publisher + ' ' + completion,
    publisher: "default-src 'self'; frame-ancestors " + caller + "; frame-src 'none'; connect-src 'self'"
  };
  await mkdir('runs', { recursive: true });
  const root = await mkdtemp('runs/static-');
  const audit = { revision, caller, publisher, readActions: [...readActions, 'get_pickup'], optionalCallerPost: completion,
    nonDestinationReferences: inert, files: {} };
  const sites = { caller: demoFiles(publisher), publisher: demoStoreFiles(caller) };
  const config = JSON.parse(sites.caller.get('/config.json'));
  assert.equal(config.publisher, publisher);
  assert.deepEqual(config.contracts.map(c => c.rule.action), readActions);
  for (const item of config.contracts) assert.deepEqual(item.rule.authorizedNetworks, peers);
  assert.equal(config.pickup.action, 'get_pickup');
  assert.deepEqual(config.pickup.authorizedNetworks, pickupPeers);
  assert.deepEqual(JSON.parse(sites.caller.get('/probe.network.json')).tools[0].tools, [...peers, ...pickupPeers]);
  assert.deepEqual(JSON.parse(sites.caller.get('/agent-manifest.json')).allowed_peers, [publisher]);
  assert.deepEqual(JSON.parse(sites.caller.get('/agent-manifest.json')).llm_router,
    { base_url: 'browser://mock', mock: true, byok_router: endpoint });
  for (const [variant, expected] of catalogs) {
    const manifest = JSON.parse(sites.publisher.get('/' + variant + '/agent-manifest.json'));
    assert.deepEqual(manifest.allowed_peers, []);
    assert.deepEqual(manifest.actions.agentTools, expected);
    assert.equal(manifest.actions.bridge, './bridge/action-bridge.html');
  }
  for (const [name, files] of Object.entries(sites)) {
    const dest = join(root, name);
    files.set('/_headers', '/*\n  Content-Security-Policy: ' + policies[name] +
      "; object-src 'none'; base-uri 'none'; form-action 'none'\n  Cache-Control: no-store\n" +
      (name === 'publisher' ? '  Access-Control-Allow-Origin: ' + caller + '\n' : '') +
      // Public discovery only. Never widen the action bridge, payloads or caller allowlist.
      (name === 'publisher' ? catalogs.flatMap(([variant]) =>
        ['agent-manifest.json', 'links.json', 'store.network.json'].map(file =>
          '/' + variant + '/' + file + '\n  ! Access-Control-Allow-Origin\n  Access-Control-Allow-Origin: *\n'))
        : ['/agent-manifest.json', '/links.json', '/probe.network.json'].map(path =>
          path + '\n  Access-Control-Allow-Origin: *\n')).join(''));
    files.set('/404.html', '<!doctype html><title>Missing resource</title>Resource not found.');
    files.set('/UPSTREAM.txt', (name === 'caller' ?
      'AgentContract adds a restricted fetch import to runtime/llm.js. Otherwise unmodified' : 'Unmodified') +
      ' runtime modules from cognizant-ai-labs/agentic-web, commit ' +
      revision + ', skills/agentify-website/runtime. See /runtime/LICENSE.txt\n');
    for (const entry of runtime[name]) {
      if (name === 'caller' && entry === 'llm.js') continue;
      files.set('/runtime/' + entry, file(join(skill, 'runtime', entry)));
    }
    for (const [path, body] of files) {
      auditText(path, body, [caller, publisher], name);
      const output = join(dest, path);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, body, { flag: 'wx' });
      const bytes = await readFile(output);
      assert.equal(hash(bytes), hash(body));
      audit.files[name + path] = hash(bytes);
    }
    const disk = await readdir(dest, { recursive: true, withFileTypes: true });
    assert(disk.every(e => e.isDirectory() || e.isFile()));
    assert.equal(disk.filter(e => e.isFile()).length, files.size);
  }
  for (const [v, expected] of catalogs) {
    auditActions(await import(pathToFileURL(join(root, 'publisher', v, 'store-actions.js'))), [caller], expected);
  }
  await writeFile(join(root, 'audit.json'), json(audit), { flag: 'wx' });
  console.log('Static directories', root + '/caller', root + '/publisher');
  console.log('Origins', caller, publisher, '· audited files', Object.keys(audit.files).length);
  return { root, audit };
}
