import assert from 'node:assert/strict';
import test from 'node:test';
import { createContractQueue } from 'agentcontract';
import { dispatcher } from '../lib/queue.mjs';

function harness(limit = 2) {
  const started = [];
  const api = dispatcher(limit, (id, options) => ({ id, ...options }), async task => {
    started.push(task.id);
    await task.gate;
    if (task.fail) throw Error('hook failed');
    if (task.signal?.aborted) return { status: 'ERROR', exit: 2, error: { code: 'RUN_CANCELLED' } };
    return { status: 'PASS', exit: 0 };
  });
  return { started, ...api };
}

test('queue options are bounded', () => {
  for (const options of [{ concurrency: 0 }, { concurrency: 5 }, { capacity: -1 },
    { capacity: 1025 }, { queueTimeoutMs: 0 }, { queueTimeoutMs: 2 ** 31 }, { onEvent: true }])
    assert.throws(() => createContractQueue(options));
});

test('eligible FIFO across queues shares direct slots and skips saturated lanes', async () => {
  const { direct, createQueue, started } = harness();
  const a = createQueue({ concurrency: 1 }), b = createQueue();
  const one = Promise.withResolvers(), two = Promise.withResolvers();
  const directJob = direct('direct', { gate: one.promise });
  const jobs = [a.run('A1', { gate: two.promise }), a.run('A2', {}), b.run('B1', {}), b.run('B2', {})];
  await assert.rejects(direct('overflow', {}), RangeError);
  assert.deepEqual(started, ['direct', 'A1']);
  one.resolve();
  await directJob;
  await b.close();
  assert.deepEqual(started, ['direct', 'A1', 'B1', 'B2']);
  two.resolve();
  await a.close();
  assert.equal(started.at(-1), 'A2');
  assert.ok((await Promise.all(jobs)).every(r => r.code === 'OK'));
});

test('overload, cancellation and expiry free waiting capacity without dispatch', async () => {
  const { createQueue, started } = harness(1);
  const queue = createQueue({ capacity: 1 });
  const first = Promise.withResolvers(), c = new AbortController();
  const live = queue.run(1, { gate: first.promise });
  const waiting = queue.run(2, { signal: c.signal });
  assert.equal((await queue.run(3, {})).code, 'QUEUE_FULL');
  c.abort();
  assert.equal((await waiting).code, 'QUEUE_CANCELLED');
  assert.equal((await queue.run(4, { queueTimeoutMs: 5 })).code, 'QUEUE_TIMEOUT');
  const tail = queue.run(5, {});
  first.resolve();
  await queue.close();
  assert.deepEqual(started, [1, 5]);
  assert.equal((await tail).exit, 0);
  assert.equal((await live).exit, 0);
});

test('close can escalate from drain to cancel and awaits cleanup', async () => {
  const { createQueue } = harness(1);
  const q = createQueue(), gate = Promise.withResolvers();
  const live = q.run(1, { gate: gate.promise }), waiting = q.run(2, {});
  const closing = q.close();
  assert.equal((await q.run(3, {})).code, 'QUEUE_CLOSED');
  assert.equal(q.close({ cancel: true }), closing);
  assert.equal((await waiting).code, 'QUEUE_CANCELLED');
  assert.equal(q.stats().running, 1);
  gate.resolve();
  await closing;
  assert.equal((await live).code, 'RUN_CANCELLED');
  assert.deepEqual(q.stats(), { waiting: 0, running: 0, closed: true });
});

test('rejected executor and throwing observers cannot block later jobs', async () => {
  const { createQueue } = harness(1);
  const observed = [];
  const q = createQueue({ onEvent(event) {
    observed.push(Object.isFrozen(event));
    throw Error('observer failed');
  } });
  const jobs = [q.run(1, { fail: true }), q.run(2, {})];
  await q.close();
  assert.deepEqual((await Promise.all(jobs)).map(r => r.code), ['SDK_ERROR', 'OK']);
  assert.deepEqual(observed, Array(6).fill(true));
});

test('zero capacity permits immediate launch only, pre-cancel never starts', async () => {
  const { createQueue, started } = harness(1);
  const q = createQueue({ capacity: 0 });
  assert.equal((await q.run(0, { signal: AbortSignal.abort() })).code, 'QUEUE_CANCELLED');
  const first = q.run(1, {});
  const second = q.run(2, {});
  assert.equal((await second).code, 'QUEUE_FULL');
  assert.equal((await first).code, 'OK');
  assert.deepEqual(started, [1]);
  await q.close();
});

test('example publisher resolves its own assets from an external consumer directory', async () => {
  const { spawnSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const moduleURL = new URL('../lib/store.mjs', import.meta.url);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    'import {storeFiles} from ' + JSON.stringify(moduleURL.href) + '; storeFiles([]);'],
    { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('shared abort survives an earlier listener stopping propagation and releases listeners', async () => {
  const { getEventListeners } = await import('node:events');
  const { createQueue, started } = harness(1);
  const queue = createQueue();
  const gate = Promise.withResolvers();
  const abort = new AbortController();
  const { signal } = abort;
  signal.addEventListener('abort', event => event.stopImmediatePropagation(), { once: true });
  const live = queue.run(1, { signal, gate: gate.promise });
  const waiting = queue.run(2, { signal });
  abort.abort();
  gate.resolve();
  assert.equal((await waiting).code, 'QUEUE_CANCELLED');
  assert.equal((await live).code, 'RUN_CANCELLED');
  await queue.close();
  assert.deepEqual(started, [1]);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});

test('finished jobs detach from a reusable signal', async () => {
  const { getEventListeners } = await import('node:events');
  const q = harness().createQueue();
  const { signal } = new AbortController();
  for (let i = 0; i < 100; i++) await q.run(i, { signal });
  await q.close();
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});
