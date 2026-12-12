import { Engine } from '../runtime/engine.js';
import { setActionWindowPrompt } from '../runtime/action-transport.js';
import { checkNetwork, readPlan } from './rules.mjs';

// Never open a fallback window or accept a write confirmation.
setActionWindowPrompt(async () => { throw Error('Bridge unavailable. Popup fallback disabled.'); });

export async function read(rule, target) {
  const destination = checkNetwork(target);
  if (!rule.authorizedNetworks.includes(target) || destination.origin === location.origin)
    throw Error('Unapproved network');
  const engine = new Engine({ originUrl: location.origin });
  const { network, manifest } = await engine.loadTop();
  const front = network.getAgentSpec(network.findFrontMan());
  if (!front.tools.includes(target)) throw Error('Target absent from the caller graph');
  const peer = await engine.resolveRemote(target, [], null, manifest);
  const plan = readPlan(engine, peer, target, rule);
  const receipts = await engine.actions.execute(plan, list =>
    list.length === 1 && list[0].origin === destination.origin && list[0].effect === 'read' &&
    list[0].action === rule.action, crypto.randomUUID());
  const receipt = receipts?.[0];
  if (receipt?.status !== 'succeeded' || receipt.action !== target + '#' + rule.action)
    throw Error(receipt?.error || 'No successful read receipt');
  const { action, requestId, status, result } = receipt;
  return {
    target, caller: location.origin, readAt: new Date().toISOString(),
    network: peer.network.name, frontAgent: peer.network.findFrontMan(),
    files: peer.fetchedUrls, bridge: new URL(peer.manifest.actions.bridge, peer.base + '/').href,
    args: rule.args, effect: 'read', receipt: { action, requestId, status, result }
  };
}
