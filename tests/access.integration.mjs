// All handlers use the same synthetic GET. Only declarations or grants vary.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { runContract } from 'agentcontract';
import { json, serve } from '../lib/files.mjs';
import { publish } from '../examples/quote/publisher.mjs';
import template from '../examples/quote/contract.json' with { type: 'json' };

const code = await readFile(new URL('../examples/quote/quote.js', import.meta.url), 'utf8');
const row = { sku: 'box-9', expiresAt: '2027-03-01T00:30:00Z', fee: '1499', currencyUnit: 'cent', desk: 'A' };
const callers = [];
async function fixture(mode) {
  const tool = 'website_get_quote';
  const front = { name: 'reader', instructions: 'Read one synthetic quote.',
    function: { description: 'Read a quote', parameters: { type: 'object',
      properties: { request: { type: 'string' } }, required: ['request'] } },
    tools: mode === 'no-agent' ? [] : [tool] };
  const effects = { write: "effect: 'write',", missing: '', irreversible: "effect: 'irreversible'," };
  const module = code.replace("effect: 'read',", effects[mode] ?? "effect: 'read',");
  if (mode in effects) assert.notEqual(module, code);
  let reads = 0;
  const files = new Map([
    ['/agent-manifest.json', json({
      brand: 'Test', networks: [{ name: 'quotes', front_man: 'reader', description: 'Quotes', hocon: './quotes.network.json' }],
      llm_router: { base_url: 'browser://mock', mock: true }, allowed_peers: [],
      peer_policy: { mode: 'closed', deny_origins: [] },
      actions: { version: 1, module: './quote.js', bridge: './bridge/action-bridge.html',
        agentTools: mode === 'no-manifest' ? [] : ['get_quote'] }
    })],
    ['/quotes.network.json', json({ metadata: { description: 'Quotes' }, max_steps: 2,
      tools: mode === 'no-toolbox' ? [front] : [front, { name: tool, toolbox: tool }] })],
    ['/links.json', json({ version: 1, networks: { quotes: {} } })],
    ['/bridge/agent-manifest.json', json({ networks: [{ name: 'quotes' }], actions: { version: 1, module: '../quote.js' } })],
    ['/bridge/action-bridge.html', '<!doctype html><script type="module" src="/runtime/action-bridge.js"></script>'],
    ['/quote.js', module], ['/quote.json', json(row)]
  ]);
  const close = await serve('http://127.0.0.1:0', files, {
    callers: mode === 'no-cors' ? [] : callers,
    onFile(path) { if (path === '/quote.json') reads++; }
  });
  return { close, url: close.origin + '/quotes', count: () => reads,
    refresh: () => files.set('/origins.js', 'export const callers = ' + json(mode === 'no-caller' ? [] : callers)) };
}

await mkdir('runs', { recursive: true });
const dir = await mkdtemp('runs/access-');
console.log(dir);
const summary = [];
// A missing tool reference can fail earlier, during upstream network validation.
const expected = {
  write: 'EFFECT_NOT_READ', missing: 'EFFECT_NOT_READ', irreversible: 'EFFECT_NOT_READ',
  'no-agent': 'FRONT_NOT_LISTED', 'no-manifest': 'MANIFEST_NOT_LISTED', 'no-caller': 'ACTION_NOT_VISIBLE'
};
const base = await publish(callers);
base.set(row);
try {
  for (const mode of ['read', 'write', 'missing', 'irreversible', 'no-agent', 'no-manifest',
    'no-toolbox', 'no-caller', 'no-cors', 'unauthorized']) {
    const test = await fixture(mode);
    try {
      const baseline = base.url, candidate = test.url, before = base.count();
      const rule = { ...template, authorizedNetworks: [baseline, mode === 'unauthorized' ? baseline + 'Other' : candidate] };
      const report = await runContract(rule, { baseline, candidate, onCaller(origin) {
        callers.push(origin);
        base.refresh(); test.refresh();
        return () => { callers.length = 0; };
      } });
      const counts = [base.count() - before, test.count()];
      await writeFile(dir + '/' + mode + '.json', json(report));
      console.log(mode, report.status, report.exit, counts, report.error?.message ?? '');
      assert.equal(report.exit, mode === 'read' ? 0 : 2);
      assert.deepEqual(counts, [mode === 'unauthorized' ? 0 : 1, mode === 'read' ? 1 : 0]);
      if (mode !== 'read') {
        assert.equal(report.reads.candidate, undefined);
        assert.equal(report.error.diagnostic, expected[mode]);
        if (expected[mode]) {
          assert.equal(report.error.code, undefined);
          assert.doesNotMatch(JSON.stringify(report.error), /127\.0\.0\.1|box-9|get_quote|1499/);
        }
        assert.equal(report.error.stage, mode === 'unauthorized' ? 'configuration' : 'candidate');
        if (mode === 'no-toolbox') assert.match(report.error.message, /references missing tool/);
        else if (!['no-cors', 'unauthorized'].includes(mode))
          assert.match(report.error.message, /No approved read-only bridge action/);
      }
      summary.push({ mode, status: report.status, exit: report.exit, counts, stage: report.error?.stage, diagnostic: report.error?.diagnostic });
    } finally { test.close(); }
  }
} finally { base.close(); }
await writeFile(dir + '/summary.json', json(summary));
