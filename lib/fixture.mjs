import { callerFiles, serve, storeOrigin, variants } from './files.mjs';
import { storeFiles } from './store.mjs';

const loopback = 'http://127.0.0.1:0';
const templates = new Set([...variants, 'unavailable'].map(v => storeOrigin + '/' + v + '/store'));

// Only translate the built-in fixture URLs, after normal contract authorization.
export async function startFixture(rule, baseline, candidate) {
  const urls = rule.authorizedNetworks;
  if (!urls.includes(baseline) || !urls.includes(candidate) || !urls.every(url => templates.has(url)))
    throw Error('Fixture mode requires the local store contract URLs');
  const files = new Map();
  const callers = [];
  const store = await serve(loopback, files, { callers });
  let caller;
  try {
    const relocate = url => store.origin + new URL(url).pathname;
    const peers = [relocate(baseline), relocate(candidate)];
    caller = await serve(loopback, callerFiles(peers), { peers });
    callers.push(caller.origin);
    for (const [path, body] of storeFiles(callers)) files.set(path, body);
    return {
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
