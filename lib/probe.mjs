import { Engine } from '../runtime/engine.js';
import { RemoteRegistry } from '../runtime/remote.js';
import { safeName } from '../runtime/runner.js';
import { setActionWindowPrompt } from '../runtime/action-transport.js';
import { checkNetwork, readPlan, ReadRefusal } from './rules.mjs';

// Never open a fallback window or accept a write confirmation.
setActionWindowPrompt(async () => { throw Error('Bridge unavailable. Popup fallback disabled.'); });

async function prepare(rule, target, provider) {
  const destination = checkNetwork(target);
  if (!rule.authorizedNetworks.includes(target) || destination.origin === location.origin)
    throw Error('Unapproved network');
  const engine = provider ? provider.open(Engine, location.origin) : new Engine({ originUrl: location.origin });
  const { network, manifest } = await engine.loadTop();
  const front = network.getAgentSpec(network.findFrontMan());
  if (!front.tools.includes(target)) throw Error('Target absent from the caller graph');
  return { engine, destination, front, manifest };
}

// Only local policy errors carry diagnostics across the browser boundary.
export async function readForReport(rule, target) {
  try { return await read(rule, target); }
  catch (error) {
    if (error instanceof ReadRefusal) return { refusal: error.diagnostic };
    throw error;
  }
}

export async function read(rule, target) {
  const { engine, destination, manifest } = await prepare(rule, target);
  const peer = await engine.resolveRemote(target, [], null, manifest);
  const plan = readPlan(engine, peer, target, rule);
  const receipts = await engine.actions.execute(plan, list =>
    list.length === 1 && list[0].origin === destination.origin && list[0].effect === 'read' &&
    list[0].action === rule.action, crypto.randomUUID());
  const result = evidence(rule, target, peer, receipts?.[0]);
  if (rule.version === 1 && rule.checks.some(c => c.relation === 'bridge-permissions-policy')) {
    // Only the exact HTML resource used by this read, never a caller-supplied URL.
    if (result.bridge !== destination.origin + '/bridge/action-bridge.html')
      throw Error('Unsupported bridge for policy check');
    result.bridgePolicy = await readBridgePolicy(result.bridge);
  }
  const artifact = rule.version === 1 && rule.checks.find(c => c.relation === 'artifact-sha256');
  if (artifact) {
    if (typeof artifact.file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(artifact.file))
      throw Error('Invalid artifact filename');
    const row = result.receipt.result;
    const id = rule.idField ?? Object.keys(rule.args)[0];
    if (row && (rule.singleton || row[id] === rule.args[id]) &&
        (row.version === artifact.version || (artifact.next && row.version === artifact.next.version)) &&
        typeof row.sha256 === 'string' && /^[0-9a-f]{64}$/.test(row.sha256))
      result.artifact = await download(destination.origin + '/artifacts/' + artifact.file);
  }
  return result;
}

async function download(url) {
  const signal = AbortSignal.timeout(3000);
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store', signal });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      return { error: 'HTTP_' + response.status };
    }
    const reader = response.body.getReader();
    const buffer = new Uint8Array(1024 * 1024);
    let bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (bytes + value.length > buffer.length) {
        await reader.cancel();
        return { error: 'TOO_LARGE' };
      }
      buffer.set(value, bytes);
      bytes += value.length;
    }
    const hash = await crypto.subtle.digest('SHA-256', buffer.subarray(0, bytes));
    return { bytes, sha256: Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') };
  } catch { return { error: signal.aborted ? 'TIMEOUT' : 'DOWNLOAD_FAILED' }; }
}

async function readBridgePolicy(url) {
  const options = { mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' };
  let response;
  try { response = await fetch(url, options); }
  catch { return { state: 'unreadable' }; }
  await response.body?.cancel();
  if (response.status !== 200) return { state: 'unreadable', status: response.status };
  const value = response.headers.get('permissions-policy');
  if (value !== null) return { state: 'visible', value };
  // A null result alone cannot distinguish a filtered header from an absent one.
  const exposed = response.headers.get('access-control-expose-headers');
  if (exposed?.split(',').some(name => name.trim().toLowerCase() === 'permissions-policy'))
    return { state: 'missing' };
  return { state: 'unknown' };
}

function evidence(rule, target, peer, receipt) {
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

// Only the fixed demo invokes both front agents. Keep the general CLI on its
// explicit action path. Never give the deterministic router an unscoped catalog.
export async function agentRead(rule, target, slyData = {}, provider) {
  const { engine, destination, front, manifest } = await prepare(rule, target, provider);
  const field = { get_deadline: 'eventId', get_price: 'productId', get_pickup: 'orderId' }[rule.action];
  const id = rule.args[field];
  const ref = target + '#' + rule.action;
  if (!field || id !== 'orchid-17' || (rule.action === 'get_pickup' && provider) ||
      manifest.llm_router?.base_url !== 'browser://mock' || manifest.llm_router.mock !== true ||
      engine.mockLLM !== !provider ||
      engine.top.network.name !== 'probe' || front.name !== 'reader')
    throw Error('Unexpected demo request or default router');
  function requireBudget(network, agent) {
    // One tool selection and one terminal turn are required in each network.
    if ((agent.max_steps ?? network.config.max_steps ?? 12) < 2)
      throw Error('Step budget cannot complete a read');
  }
  requireBudget(engine.top.network, front);
  // Each click authorizes exactly one network per read. Scope this fresh
  // session to a subset of the published tools without changing the files.
  front.tools = [target];
  provider?.bind(engine, engine.top, front, { request: id });
  let approved = false, peer, receipt;
  engine.onConsent = async ({ kind, peerOrigin, peerLabel, requestText }) => {
    provider?.signal.throwIfAborted();
    if (approved || kind !== 'network' || peerOrigin !== destination.host ||
        peerLabel !== safeName(destination.pathname.slice(1)) || requestText !== id) return 'decline';
    approved = true;
    engine.trace.note('approved', { target });
    return 'allow';
  };
  const resolve = engine.resolveRemote.bind(engine);
  engine.resolveRemote = async (url, chain, ...args) => {
    if (!approved || url !== target || peer) throw Error('Unexpected peer or repeat call');
    const session = await resolve(url, chain, ...args);
    const reader = session.network.getAgentSpec(session.network.findFrontMan());
    if (reader.name !== 'store_reader' || session.network.name !== 'store')
      throw Error('Unexpected publisher network');
    for (const tool of reader.tools) {
      if (session.network.classifyTool(tool).kind !== 'remote') continue;
      const { folder, name } = RemoteRegistry.peerOf(tool, session.base);
      try {
        engine.registry.checkCycle([...chain, RemoteRegistry.keyOf(session.base, session.network.name)], folder, name);
      } catch (error) {
        // The runner treats cycle skips as recoverable. In a regression check
        // an incomplete read must instead surface the cause in the UI.
        throw new Error(error.message, { cause: error });
      }
      throw Error('Additional network exceeds the one-hop demo budget');
    }
    requireBudget(session.network, reader);
    readPlan(engine, session, target, rule);
    reader.tools = ['website_' + rule.action];
    provider?.bind(engine, session, reader, rule.args);
    peer = session;
    return session;
  };
  // Collect the full receipt at the action boundary. Model summaries and trace
  // previews can be truncated and must never become comparison inputs.
  const execute = engine.actions.execute.bind(engine.actions);
  engine.actions.execute = async (plan, confirm, invocationId) => {
    provider?.signal.throwIfAborted();
    const item = plan[0];
    if (!peer || receipt || plan.length !== 1 || item.entry.ref !== ref ||
        item.entry.effect !== 'read' || item.entry.availability !== 'bridge' ||
        JSON.stringify(item.args) !== JSON.stringify(rule.args) || Object.keys(item.slyData ?? {}).length)
      throw Error('Action exceeds the authorized read');
    const results = await execute(plan, confirm, invocationId);
    receipt = results?.[0];
    return results;
  };
  // Retain the request ID when the bridge rejects the output type.
  let runError;
  try { await engine.run(id, { slyData }); } catch (error) { runError = error; }
  if (rule.action === 'get_pickup' && receipt && receipt.status !== 'succeeded') {
    const error = Error(receipt.error || runError?.message || 'Pickup read failed');
    error.failedReceipt = { action: receipt.action, status: receipt.status, requestId: receipt.requestId };
    throw error;
  }
  if (runError) throw runError;
  const events = engine.trace.events;
  const failure = events.find(e => e.status === 'error' || e.kind === 'composition_limit');
  if (failure) throw Error(failure.error || failure.reason);
  const ended = events.filter(e => e.phase === 'end' && e.status === 'ok');
  const remote = ended.find(e => e.kind === 'remote_call');
  if (!remote || !peer || !receipt) throw Error('Agent run returned no read receipt');
  const calls = ended.filter(e => e.kind === 'model_call');
  const execution = {
    router: engine.userRouter.baseUrl,
    agents: events.filter(e => e.phase === 'start' && e.kind === 'agent').map(e => e.agent),
    calls: provider ? provider.calls(calls) : calls.map(({ model, routeKind, respModel, verifiedReal }) =>
      ({ model, routeKind, respModel, verifiedReal })),
    method: remote.method, peerFields: remote.peerFields ?? Object.keys(remote.requestPayload.sly_data),
    steps: events.filter(e => e.kind === 'approved' ||
      (e.phase === 'start' && ['remote_fetch', 'remote_call', 'agent', 'tool'].includes(e.kind))).map(e => e.kind)
  };
  if (execution.peerFields.length) throw Error('Unexpected private fields at peer');
  return { ...evidence(rule, target, peer, receipt), execution };
}
