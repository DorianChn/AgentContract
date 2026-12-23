import { cliOrigin, demoOrigin, file, json, serve, storeOrigin, variants } from './files.mjs';

export const pickupVariants = ['baseline', 'normal', 'equivalent', 'empty', 'blank', 'missing', 'null'];

export function storeFiles(callers, { pickup = false } = {}) {
  const releases = pickup ? pickupVariants : variants;
  const data = JSON.parse(file(pickup ? 'fixtures/pickup.json' : 'fixtures/price.json'));
  const actions = pickup ? ['get_pickup'] : ['get_deadline', 'get_price'];
  const files = new Map();
  const manifest = JSON.parse(file('publisher/agent-manifest.json'));
  const graph = JSON.parse(file('publisher/events.network.json'));
  const entry = manifest.networks[0];
  Object.assign(entry, { name: 'store', front_man: 'store_reader', hocon: './store.network.json',
    description: pickup ? 'Read the pickup location for a ticket order.' : 'Read event deadlines and ticket prices for Orchid 17.' });
  manifest.brand = 'Orchid Box Office';
  manifest.actions.module = './store-actions.js';
  manifest.actions.agentTools = actions;
  const front = graph.tools[0];
  graph.metadata.description = front.function.description = entry.description;
  front.name = entry.front_man;
  if (pickup) front.instructions = 'Read the requested order once. Return its unmodified action receipt.';
  front.tools = actions.map(name => 'website_' + name);
  graph.tools = [front, ...front.tools.map(toolbox => ({ name: toolbox, toolbox }))];
  const bridge = { networks: [{ name: entry.name }], actions: { version: 1, module: '../store-actions.js' } };
  for (const variant of releases) {
    const folder = '/' + variant + '/';
    const put = (path, body) => files.set(folder + path, body);
    put('agent-manifest.json', json(manifest));
    put('store.network.json', json(graph));
    put('links.json', json({ version: 1, networks: { store: {} } }));
    put('bridge/agent-manifest.json', json(bridge));
    put('bridge/action-bridge.html', file('publisher/bridge/action-bridge.html').replace('../runtime/', '/runtime/'));
    put('store-actions.js', file(pickup ? 'fixtures/pickup-actions.js' : 'fixtures/store-actions.js'));
    put('origins.js', 'export const callers = ' + JSON.stringify(callers) + ';');
    if (!pickup) put('deadline.json', file('fixtures/' + variant + '.json'));
    put(pickup ? 'pickup.json' : 'price.json', json(data[variant]));
  }
  files.set('/index.html', '<!doctype html><title>Orchid Box Office</title><h1>Orchid Box Office</h1>' +
    '<p>Read-only release fixtures for AgentContract. Open a network manifest below.</p>' +
    releases.map(v => '<p><a href="/' + v + '/agent-manifest.json">' + v + '</a></p>').join(''));
  return files;
}

// Keep the original CLI fixtures separate. Only the paired demo publishes
// both catalogs, each with its own manifest and allowed actions.
export function demoStoreFiles(caller, legacyCallers = [caller]) {
  const files = storeFiles(legacyCallers);
  const pickup = storeFiles([caller], { pickup: true });
  for (const [path, body] of pickup) {
    if (path !== '/index.html') files.set('/pickup-' + path.slice(1), body);
  }
  files.set('/index.html', files.get('/index.html') + '<h2>Pickup locations</h2>' +
    pickupVariants.map(v => '<p><a href="/pickup-' + v + '/agent-manifest.json">' + v + '</a></p>').join(''));
  return files;
}

export function startStore({ pickup = false } = {}) {
  const callers = pickup ? [cliOrigin] : [cliOrigin, demoOrigin];
  return serve(storeOrigin, storeFiles(callers, { pickup }), { callers });
}
