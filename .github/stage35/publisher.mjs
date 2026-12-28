import { readFileSync } from 'node:fs';
import { serve, json } from '../../../sdk/lib/files.mjs';

// Only the example publishers need the repository's test server and pinned bridge.
export async function publish(callers, row, unavailable = false) {
  let requests = 0, reads = 0, missingManifest = 0;
  class Routes extends Map {
    get(path) {
      requests++;
      if (path === '/agent-manifest.json' && !this.has(path)) missingManifest++;
      return super.get(path);
    }
  }
  const files = new Routes([
    ['/agent-manifest.json', json({
      brand: 'Parcel', networks: [{ name: 'dispatches', front_man: 'dispatch_reader',
        description: 'Shipping dispatches', hocon: './dispatches.network.json' }],
      llm_router: { base_url: 'browser://mock', mock: true },
      allowed_peers: [], peer_policy: { mode: 'closed', deny_origins: [] },
      actions: { version: 1, module: './dispatch.js', bridge: './bridge/action-bridge.html', agentTools: ['get_dispatch'] }
    })],
    ['/links.json', json({ version: 1, networks: { dispatches: {} } })],
    ['/dispatches.network.json', json({
      metadata: { description: 'Shipping dispatches' }, llm_config: { model_name: 'local-script' }, max_steps: 5,
      tools: [{ name: 'dispatch_reader', function: { description: 'Read a dispatch',
        parameters: { type: 'object', properties: { request: { type: 'string' } }, required: ['request'] } },
        instructions: 'Read one dispatch.', tools: ['website_get_dispatch'] },
      { name: 'website_get_dispatch', toolbox: 'website_get_dispatch' }]
    })],
    ['/bridge/agent-manifest.json', json({ networks: [{ name: 'dispatches' }], actions: { version: 1, module: '../dispatch.js' } })],
    ['/bridge/action-bridge.html', '<!doctype html><script type="module" src="/runtime/action-bridge.js"></script>'],
    ['/dispatch.js', readFileSync(new URL('./dispatch.js', import.meta.url), 'utf8')]
  ]);
  if (unavailable) files.delete('/agent-manifest.json');
  files.set('/origins.js', 'export const callers = ' + json(callers));
  files.set('/dispatch.json', json(row));
  const close = await serve('http://127.0.0.1:0', files, {
    callers, onFile(path) { if (path === '/dispatch.json') reads++; }
  });
  return { close, url: close.origin + '/dispatches', counts: () => [requests, reads, missingManifest] };
}
