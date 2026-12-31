import { compare } from '../compare.mjs';
import { comparePrice } from '../price.mjs';

// Shared by Node validation and the browser. Never resolve publisher-supplied URLs.
export function artifactPath(check) {
  const legacy = Object.hasOwn(check, 'file');
  if (legacy === Object.hasOwn(check, 'path')) throw TypeError('Select exactly one artifact location');
  const value = legacy ? check.file : check.path;
  const parts = typeof value === 'string' ? value.split('/') : [];
  if (!parts.length || parts.length > (legacy ? 1 : 8) ||
      !parts.every(part => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(part)))
    throw TypeError('Invalid artifact location');
  return (legacy ? '/artifacts/' : '/') + value;
}

export function checkNetwork(target) {
  const url = new URL(target);
  if (url.origin + url.pathname !== target || url.username || url.password ||
      !/^\/(?:[\w-]+\/)*[A-Za-z][\w-]*$/.test(url.pathname) ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))))
    throw Error('Expected a canonical HTTPS network URL or local HTTP network URL without credentials, query or fragment');
  return url;
}

export function authorize(rule, baseline, candidate, origin) {
  const deadline = rule?.relation === 'same-instant' && rule.action === 'get_deadline'
    && rule.field === 'deadline' && rule.toleranceMs === 0;
  const price = rule?.relation === 'same-price' && rule.action === 'get_price';
  const pickup = rule?.relation === 'preserve-nonblank' && rule.action === 'get_pickup'
    && rule.field === 'pickupLocation';
  const id = deadline ? 'eventId' : price ? 'productId' : 'orderId';
  const keys = ['authorizedNetworks', 'action', 'args', 'relation'];
  if (deadline || pickup) keys.push('field');
  if (deadline) keys.push('toleranceMs');
  if (!(deadline || price || pickup) || Object.keys(rule).some(k => !keys.includes(k)) ||
      typeof rule.args?.[id] !== 'string' || !rule.args[id].trim() || Object.keys(rule.args).length !== 1)
    throw Error('Invalid contract. Use get_deadline, get_price or get_pickup with its matching rule and ID.');
  authorizeNetworks(rule, baseline, candidate, origin);
}

export function authorizeNetworks(rule, baseline, candidate, origin) {
  if (!Array.isArray(rule.authorizedNetworks) || !rule.authorizedNetworks.length)
    throw Error('An explicit authorizedNetworks list is required');
  rule.authorizedNetworks.forEach(checkNetwork);
  for (const target of [baseline, candidate]) {
    if (!rule.authorizedNetworks.includes(target) || checkNetwork(target).origin === origin)
      throw Error('Target must be an explicitly authorized cross-origin network');
  }
  if (baseline === candidate) throw Error('Choose distinct baseline and candidate network URLs');
}

function comparePickup(rule, baseline, candidate) {
  const { field, args: { orderId } } = rule;
  if (rule.action !== 'get_pickup' || field !== 'pickupLocation' ||
      typeof orderId !== 'string' || !orderId.trim()) throw Error('Invalid pickup contract');
  if (baseline?.orderId !== orderId || candidate?.orderId !== orderId) throw Error('Order mismatch');
  return compareText(field, baseline, candidate);
}

export function compareText(field, baseline, candidate) {
  if (!Object.hasOwn(baseline, field) || typeof baseline[field] !== 'string' || !baseline[field].trim())
    throw Error('A nonblank baseline ' + field + ' is required');
  const present = Object.hasOwn(candidate, field);
  const value = candidate[field];
  if (present && typeof value !== 'string') throw Error('Expected a string ' + field);
  const state = !present ? 'missing' : value === '' ? 'empty' : value.trim() ? 'present' : 'blank';
  return { field, baseline: baseline[field], expected: 'nonblank string',
    actual: present ? { state, value } : { state },
    verdict: state === 'present' ? 'PASS' : 'FAIL' };
}

export function evaluate(rule, left, right) {
  if (rule.relation === 'preserve-nonblank') {
    if (left?.receipt?.status !== 'succeeded' || right?.receipt?.status !== 'succeeded')
      throw Error('Pickup comparison requires two successful receipts');
    return comparePickup(rule, left.receipt.result, right.receipt.result);
  }
  const fn = rule.relation === 'same-price' ? comparePrice : compare;
  return fn(rule, left.receipt.result, right.receipt.result);
}

// Report only the first failed predicate. Catalog filtering can hide the reason for absence.
const refusals = Object.freeze({
  ACTION_NOT_VISIBLE: 'No exact match in the caller-visible catalog. Check the selected network and action.',
  EFFECT_NOT_READ: 'The visible action does not declare a read effect. Stop and verify its behavior.',
  NOT_BRIDGE: 'The visible action is not a bridge action. Check the published interface.',
  MANIFEST_NOT_LISTED: 'Check the action against manifest actions.agentTools.',
  FRONT_NOT_LISTED: 'Check the website tool against the front agent tools list.',
  TOOLBOX_MISMATCH: 'Check the website tool name against its toolbox binding.'
});

export class ReadRefusal extends Error {
  constructor(reason) {
    if (typeof reason !== 'string' || !Object.hasOwn(refusals, reason)) throw Error('Invalid read diagnostic');
    super('No approved read-only bridge action [' + reason + ']. ' + refusals[reason]);
    this.diagnostic = reason;
  }
}

export function readPlan(engine, peer, target, rule) {
  const ref = target + '#' + rule.action;
  const scope = { base: peer.base, network: peer.network.name };
  const action = engine.actions.catalog(scope).find(item => item.ref === ref);
  const front = peer.network.getAgentSpec(peer.network.findFrontMan());
  const toolbox = 'website_' + rule.action;
  const allowed = peer.manifest.actions?.agentTools;
  if (!action) throw new ReadRefusal('ACTION_NOT_VISIBLE');
  if (action.effect !== 'read') throw new ReadRefusal('EFFECT_NOT_READ');
  if (action.availability !== 'bridge') throw new ReadRefusal('NOT_BRIDGE');
  if (!Array.isArray(allowed) || !allowed.includes(rule.action)) throw new ReadRefusal('MANIFEST_NOT_LISTED');
  if (!Array.isArray(front?.tools) || !front.tools.includes(toolbox)) throw new ReadRefusal('FRONT_NOT_LISTED');
  if (peer.network.getAgentSpec(toolbox)?.toolbox !== toolbox) throw new ReadRefusal('TOOLBOX_MISMATCH');
  if (rule.singleton === true) {
    const schema = action.inputSchema;
    if (scope.network !== target.split('/').at(-1) || schema?.type !== 'object' ||
        schema.additionalProperties !== false || !schema.properties ||
        typeof schema.properties !== 'object' || Array.isArray(schema.properties) ||
        Object.keys(schema.properties).length || (schema.required !== undefined &&
          (!Array.isArray(schema.required) || schema.required.length)))
      throw Error('Expected a matching network and closed zero-argument singleton action');
  }
  return engine.actions.prepare({ kind: 'action', action: ref, arguments: rule.args });
}
