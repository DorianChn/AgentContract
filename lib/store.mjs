import { cliOrigin, demoOrigin, file, json, serve, storeOrigin, variants } from './files.mjs';

export function storeFiles(callers) {
  const prices = JSON.parse(file('fixtures/price.json'));
  const files = new Map();
  const manifest = JSON.parse(file('publisher/agent-manifest.json'));
  const graph = JSON.parse(file('publisher/events.network.json'));
  const entry = manifest.networks[0];
  Object.assign(entry, { name: 'store', front_man: 'store_reader', hocon: './store.network.json',
    description: 'Read event deadlines and ticket prices for Orchid 17.' });
  manifest.brand = 'Orchid Box Office';
  manifest.actions.module = './store-actions.js';
  manifest.actions.agentTools.push('get_price');
  const front = graph.tools[0];
  graph.metadata.description = front.function.description = entry.description;
  front.name = entry.front_man;
  front.tools.push('website_get_price');
  graph.tools.push({ name: 'website_get_price', toolbox: 'website_get_price' });
  const bridge = { networks: [{ name: entry.name }], actions: { version: 1, module: '../store-actions.js' } };
  for (const variant of variants) {
    const folder = '/' + variant + '/';
    const put = (path, body) => files.set(folder + path, body);
    put('agent-manifest.json', json(manifest));
    put('store.network.json', json(graph));
    put('links.json', json({ version: 1, networks: { store: {} } }));
    put('bridge/agent-manifest.json', json(bridge));
    put('bridge/action-bridge.html', file('publisher/bridge/action-bridge.html').replace('../runtime/', '/runtime/'));
    put('store-actions.js', file('fixtures/store-actions.js'));
    put('origins.js', 'export const callers = ' + JSON.stringify(callers) + ';');
    put('deadline.json', file('fixtures/' + variant + '.json'));
    put('price.json', json(prices[variant]));
  }
  files.set('/index.html', '<!doctype html><title>Orchid Box Office</title><h1>Orchid Box Office</h1>' +
    '<p>Read-only release fixtures for AgentContract. Open a network manifest below.</p>' +
    variants.map(v => '<p><a href="/' + v + '/agent-manifest.json">' + v + '</a></p>').join(''));
  return files;
}

export function startStore() {
  const callers = [cliOrigin, demoOrigin];
  return serve(storeOrigin, storeFiles(callers), { callers });
}
