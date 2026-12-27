import { dispatcher } from './lib/queue.mjs';
import { spawn } from 'node:child_process';
import { addAbortListener, once } from 'node:events';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { isProxy } from 'node:util/types';
import { validateV1, compareV1 } from './lib/v1.mjs';

// Copy data properties only. Never invoke a caller's getters or toJSON methods.
function snapshot(value, ancestors = new Set()) {
  if (value === null || ['boolean', 'string'].includes(typeof value) || Number.isFinite(value)) return value;
  const invalid = () => { throw TypeError('Expected plain JSON data'); };
  if (typeof value !== 'object' || isProxy(value) || ancestors.has(value)) invalid();
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) invalid();
  ancestors.add(value);
  const entries = [];
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === 'length') continue;
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !d.enumerable || !Object.hasOwn(d, 'value') ||
        (array && key !== String(entries.length))) invalid();
    entries.push([key, snapshot(d.value, ancestors)]);
  }
  ancestors.delete(value);
  if (array && entries.length !== value.length) invalid();
  return array ? entries.map(pair => pair[1]) : Object.fromEntries(entries);
}

export function validateContract(input) {
  return validateV1(snapshot(input));
}

export function compareResults(input, baseline, candidate) {
  return compareV1(snapshot(input), snapshot(baseline), snapshot(candidate));
}

export const maxConcurrency = 4;
export const { direct: runContract, createQueue: createContractQueue } = dispatcher(maxConcurrency, prepare, execute);

// Each child owns its caller socket, browser process, profile and report.
function prepare(input, { baseline, candidate, timeoutMs = 15000,
  callerPort, callerIPv6 = false, onCaller, signal }) {
  const rule = validateContract(input);
  if (typeof baseline !== 'string' || typeof candidate !== 'string' || !Number.isInteger(timeoutMs))
    throw TypeError('Expected network strings and an integer timeoutMs');
  if (onCaller !== undefined && typeof onCaller !== 'function') throw TypeError('Expected onCaller function');
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw TypeError('Expected AbortSignal');
  if (typeof callerIPv6 !== 'boolean') throw TypeError('Expected boolean callerIPv6');
  const port = callerPort ?? (onCaller ? 0 : undefined);
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535))
    throw RangeError('Expected callerPort 0..65535');
  return { rule, baseline, candidate, timeoutMs, port, callerIPv6, onCaller, signal };
}

async function execute({ rule, baseline, candidate, timeoutMs, port, callerIPv6, onCaller, signal }) {
  const child = spawn(process.execPath, [
    fileURLToPath(new URL('./cli.mjs', import.meta.url)), '--contract', '-',
    '--baseline=' + baseline, '--candidate=' + candidate, '--timeout-ms=' + timeoutMs, '--json', '-',
    ...(callerIPv6 ? ['--caller-ipv6'] : []),
    ...(port === undefined ? [] : ['--caller-port=' + port])
  ], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore', 'ipc'],
    env: { ...process.env, AGENTCONTRACT_SDK: '1' } });
  const closed = once(child, 'close');
  let failure, release, started = false;
  const send = message => {
    if (child.connected) child.send(message, () => {}); // A completed child may already be closing.
  };
  const cancel = () => { if (started) send('cancel'); };
  const listener = signal && addAbortListener(signal, cancel);
  child.once('message', ({ caller }) => {
    started = true;
    if (signal?.aborted) return cancel();
    try {
      if (onCaller) {
        const cleanup = onCaller(caller);
        if (typeof cleanup !== 'function') throw TypeError('onCaller must return a cleanup function');
        release = cleanup;
      }
      if (!signal?.aborted) send('ready');
    } catch (error) {
      failure = error;
      send('stop');
    }
  });
  child.stdin.on('error', error => { failure = error; });
  child.stdin.end(JSON.stringify(rule));
  try {
    const [[code], output] = await Promise.all([closed, text(child.stdout)]);
    if (failure) throw failure;
    if (!output) throw Error('CLI stopped without a report (exit ' + code + ')');
    const report = JSON.parse(output);
    if (![0, 1, 2].includes(code) || report.exit !== code || report.status !== ['PASS', 'FAIL', 'ERROR'][code])
      throw Error('Inconsistent CLI exit and report');
    return report;
  } finally {
    listener?.[Symbol.dispose]();
    await release?.();
  }
}
