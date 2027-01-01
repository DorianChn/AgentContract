import { readFileSync } from 'node:fs';
import { serve, json } from '../../lib/files.mjs';

// Only the example publishers need the repository's test server and pinned bridge.
export async function publish(callers, bridgePolicy) {
  const files = new Map([
    ['/agent-manifest.json', json({
      brand: 'Parcel', networks: [{ name: 'quotes', front_man: 'quote_reader',
        description: 'Shipping quotes', hocon: './quotes.network.json' }],
      llm_router: { base_url: 'browser://mock', mock: true },
      allowed_peers: [], peer_policy: { mode: 'closed', deny_origins: [] },
      actions: { version: 1, module: './quote.js', bridge: './bridge/action-bridge.html', agentTools: ['get_quote'] }
    })],
    ['/links.json', json({ version: 1, networks: { quotes: {} } })],
    ['/quotes.network.json', json({
      metadata: { description: 'Shipping quotes' }, llm_config: { model_name: 'local-script' }, max_steps: 5,
      tools: [{ name: 'quote_reader', function: { description: 'Read a quote',
        parameters: { type: 'object', properties: { request: { type: 'string' } }, required: ['request'] } },
        instructions: 'Read one quote.', tools: ['website_get_quote'] },
      { name: 'website_get_quote', toolbox: 'website_get_quote' }]
    })],
    ['/bridge/agent-manifest.json', json({ networks: [{ name: 'quotes' }], actions: { version: 1, module: '../quote.js' } })],
    ['/bridge/action-bridge.html', '<!doctype html><script type="module" src="/runtime/action-bridge.js"></script>'],
    ['/quote.js', readFileSync(new URL('./quote.js', import.meta.url), 'utf8')]
  ]);
  const label = '/archive/labels/sample.bin';
  let reads = 0, downloads = 0;
  const close = await serve('http://127.0.0.1:0', files, {
    callers, bridgePolicy, onFile(path) {
      if (path === '/quote.json') reads++;
      if (path === label) downloads++;
    }
  });
  return {
    downloads: () => downloads,
    setLabel: bytes => files.set(label, bytes),
    close, refresh: () => files.set('/origins.js', 'export const callers = ' + JSON.stringify(callers) + ';'), url: close.origin + '/quotes', count: () => reads, set: row => files.set('/quote.json', json(row)) };
}
