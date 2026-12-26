import { addAbortListener } from 'node:events';
import { randomUUID } from 'node:crypto';

function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw RangeError(name + ' must be ' + min + '..' + max);
  return value;
}

function outcome(report) {
  if (report.exit === 0) return 'OK';
  if (report.exit === 1) return 'VIOLATION';
  if (report.error.code) return report.error.code;
  switch (report.error.stage) {
    case 'configuration': return 'CONFIGURATION';
    case 'baseline': case 'candidate': return 'READ_ERROR';
    case 'comparison': return 'COMPARISON_ERROR';
    default: return 'RUNTIME_ERROR';
  }
}

// One dispatcher per SDK module. Scan past saturated queues, never past an
// eligible older job. Slot release includes the publisher cleanup callback.
export function dispatcher(limit, prepare, execute) {
  const pending = [];
  let active = 0;

  function pump() {
    while (active < limit) {
      const next = pending.find(job => job.available());
      if (!next) break;
      next.start();
    }
  }

  async function direct(input, options) {
    const task = prepare(input, options);
    task.signal?.throwIfAborted();
    if (active >= limit) throw RangeError('At most four concurrent runs per SDK instance');
    active++;
    try { return await execute(task); }
    finally { active--; pump(); }
  }

  function createQueue({ concurrency = limit, capacity = 32, queueTimeoutMs = 60000, onEvent } = {}) {
    integer(concurrency, 1, limit, 'concurrency');
    integer(capacity, 0, 1024, 'capacity');
    integer(queueTimeoutMs, 1, 2147483647, 'queueTimeoutMs');
    if (onEvent !== undefined && typeof onEvent !== 'function') throw TypeError('Invalid onEvent');
    const waiting = new Set(), running = new Set();
    const drained = Promise.withResolvers();
    let closed = false;
    const stats = () => ({ waiting: waiting.size, running: running.size, closed });
    function checkDrain() {
      if (closed && !waiting.size && !running.size) drained.resolve();
    }
    function close({ cancel = false } = {}) {
      closed = true;
      if (cancel) {
        for (const job of waiting) job.cancel();
        for (const controller of running) controller.abort();
      }
      checkDrain();
      return drained.promise;
    }

    async function run(input, options) {
      const task = prepare(input, options);
      const timeout = integer(options.queueTimeoutMs ?? queueTimeoutMs, 1, 2147483647, 'queueTimeoutMs');
      const id = randomUUID(), queued = performance.now();
      const done = Promise.withResolvers();
      const controller = new AbortController();
      const external = task.signal;
      task.signal = controller.signal;
      let timer, started, listener;
      function event(state, code) {
        const now = performance.now();
        const data = { id, state, code, waitMs: (started ?? now) - queued,
          runMs: started === undefined ? 0 : now - started, ...stats() };
        // Never hand observers an action, target, error message or report.
        if (onEvent) Promise.resolve().then(() => onEvent(Object.freeze(data))).catch(() => {});
        return data;
      }
      function finish(code, report) {
        listener?.[Symbol.dispose]();
        const status = report?.status ?? 'ERROR';
        done.resolve({ ...event(status, code), exit: report?.exit ?? 2, report });
        checkDrain();
      }
      function dequeue() {
        clearTimeout(timer);
        pending.splice(pending.indexOf(job), 1);
        waiting.delete(job);
      }
      function cancel() {
        if (waiting.has(job)) {
          dequeue();
          finish('QUEUE_CANCELLED');
        } else controller.abort();
      }
      function expire() {
        dequeue();
        finish('QUEUE_TIMEOUT');
      }
      async function start() {
        if (performance.now() - queued >= timeout) return expire();
        dequeue();
        started = performance.now();
        active++;
        running.add(controller);
        event('RUNNING');
        let report;
        try { report = await execute(task); }
        catch { /* SDK transport or application hook failed. No retry. */ }
        finally {
          active--;
          running.delete(controller);
          finish(report ? outcome(report) : 'SDK_ERROR', report);
          pump();
        }
      }
      const job = { available: () => running.size < concurrency, start, cancel };
      if (closed) finish('QUEUE_CLOSED');
      else if (external?.aborted) finish('QUEUE_CANCELLED');
      else if ((!job.available() || active >= limit) && waiting.size >= capacity) finish('QUEUE_FULL');
      else {
        waiting.add(job);
        pending.push(job);
        if (external) listener = addAbortListener(external, cancel);
        timer = setTimeout(expire, timeout);
        event('QUEUED');
        pump();
      }
      return done.promise;
    }
    return Object.freeze({ run, close, stats });
  }
  return { direct, createQueue };
}
