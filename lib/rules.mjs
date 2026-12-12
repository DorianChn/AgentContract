import { compare } from '../compare.mjs';
import { comparePrice } from '../price.mjs';

export function checkNetwork(target) {
  const url = new URL(target);
  if (url.origin + url.pathname !== target || url.username || url.password ||
      !/^\/(?:[\w-]+\/)*[A-Za-z][\w-]*$/.test(url.pathname) ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))))
    throw Error('Expected a canonical HTTPS network URL or local HTTP network URL without credentials, query or fragment');
  return url;
}

export function authorize(rule, baseline, candidate, origin) {
  const deadline = rule?.relation === 'same-instant';
  const id = deadline ? 'eventId' : 'productId';
  const keys = ['authorizedNetworks', 'action', 'args', 'relation', ...(deadline ? ['field', 'toleranceMs'] : [])];
  if (!rule || Object.keys(rule).some(k => !keys.includes(k)) ||
      (deadline ? rule.action !== 'get_deadline' || rule.field !== 'deadline' || rule.toleranceMs !== 0
        : rule.relation !== 'same-price' || rule.action !== 'get_price') ||
      typeof rule.args?.[id] !== 'string' || !rule.args[id].trim() || Object.keys(rule.args).length !== 1)
    throw Error('Invalid contract. Use a single get_deadline or get_price read with its matching rule and ID.');
  if (!Array.isArray(rule.authorizedNetworks) || !rule.authorizedNetworks.length)
    throw Error('An explicit authorizedNetworks list is required');
  rule.authorizedNetworks.forEach(checkNetwork);
  for (const target of [baseline, candidate]) {
    if (!rule.authorizedNetworks.includes(target) || checkNetwork(target).origin === origin)
      throw Error('Target must be an explicitly authorized cross-origin network');
  }
  if (baseline === candidate) throw Error('Choose distinct baseline and candidate network URLs');
}

export function evaluate(rule, left, right) {
  const fn = rule.relation === 'same-price' ? comparePrice : compare;
  return fn(rule, left.receipt.result, right.receipt.result);
}

export function readPlan(engine, peer, target, rule) {
  const ref = target + '#' + rule.action;
  const scope = { base: peer.base, network: peer.network.name };
  const action = engine.actions.catalog(scope).find(item => item.ref === ref);
  const front = peer.network.getAgentSpec(peer.network.findFrontMan());
  const toolbox = 'website_' + rule.action;
  const allowed = peer.manifest.actions?.agentTools;
  if (!action || action.effect !== 'read' || action.availability !== 'bridge' ||
      !Array.isArray(allowed) || !allowed.includes(rule.action) ||
      !Array.isArray(front?.tools) || !front.tools.includes(toolbox) ||
      peer.network.getAgentSpec(toolbox)?.toolbox !== toolbox)
    throw Error('No approved read-only bridge action for ' + ref);
  return engine.actions.prepare({ kind: 'action', action: ref, arguments: rule.args });
}
