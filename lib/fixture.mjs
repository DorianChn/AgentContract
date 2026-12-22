import { callerFiles, serve, storeOrigin, variants } from './files.mjs';
import { storeFiles, pickupVariants } from './store.mjs';

const loopback = 'http://127.0.0.1:0';

// Only translate the built-in fixture URLs, after normal contract authorization.
export async function startFixture(rule, baseline, candidate) {
  const pickup = rule.action === 'get_pickup';
  const releases = pickup ? pickupVariants : variants;
  const templates = new Set([...releases, 'unavailable'].map(v => storeOrigin + '/' + v + '/store'));
  const urls = rule.authorizedNetworks;
  if (!urls.includes(baseline) || !urls.includes(candidate) || !urls.every(url => templates.has(url)))
    throw Error('Fixture mode requires the local store contract URLs');
  const files = new Map();
  const callers = [];
  // Capture only our synthetic payloads, even when the bridge rejects a response.
  const responses = [];
  const onFile = pickup ? (path, body) => {
    if (path.endsWith('/pickup.json')) responses.push({ path, body });
  } : undefined;
  const store = await serve(loopback, files, { callers, onFile });
  let caller;
  try {
    const relocate = url => store.origin + new URL(url).pathname;
    const peers = [relocate(baseline), relocate(candidate)];
    caller = await serve(loopback, callerFiles(peers, rule.action), { peers });
    callers.push(caller.origin);
    for (const [path, body] of storeFiles(callers, { pickup })) files.set(path, body);
    return {
      fixtureResponses: pickup ? responses : undefined,
      caller: caller.origin, baseline: peers[0], candidate: peers[1],
      rule: { ...rule, authorizedNetworks: urls.map(relocate) },
      stop() { caller(); store(); }
    };
  } catch (error) {
    caller?.();
    store();
    throw error;
  }
}
