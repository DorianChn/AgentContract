import assert from 'node:assert/strict';
import test from 'node:test';
import { serve } from '../lib/files.mjs';
import { portAudit } from './fixtures/browser-run.mjs';

test('audit checks a released port per lifetime, skipping live and already retired profiles', async () => {
  const audit = portAudit();
  const first = await serve('http://127.0.0.1:0', new Map());
  const port = Number(new URL(first.origin).port);
  const debug = new Map([['old', port]]);
  try { await audit.check([], debug, ['old']); } finally { first(); }
  await audit.check([], debug, []);
  const second = await serve(first.origin, new Map());
  debug.set('new', port);
  try { await audit.check([], debug, ['new']); } finally { second(); }
  await audit.check([], debug, []);
  assert.deepEqual(audit.stats(), { portChecks: 2, distinctPorts: 1, busy: [] });
});

test('audit keeps failures when a listener remains active', async () => {
  const audit = portAudit();
  const close = await serve('http://127.0.0.1:0', new Map());
  try { await audit.check([close.origin], new Map(), []); } finally { close(); }
  assert.equal(audit.stats().busy.length, 1);
  assert.equal(audit.stats().busy[0].origin, close.origin);
});

test('a transient Windows port lock defers observation, persistent errors fail after drain', async () => {
  const { monitor } = await import('./fixtures/browser-run.mjs');
  const { mkdirSync, mkdtempDisposableSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  using dir = mkdtempDisposableSync(join(tmpdir(), 'ac-monitor-'));
  const env = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  let attempts = 0;
  try {
    const { sample, tmp, debug, verify } = monitor(dir.path, () => {
      if (++attempts === 2) return '55555';
      throw Object.assign(Error('locked'), { code: 'EPERM' });
    });
    mkdirSync(join(tmp, 'ac-probe-first'));
    sample();
    sample();
    sample();
    verify();
    assert.equal(attempts, 2);
    assert.equal(debug.get('ac-probe-first'), 55555);
    mkdirSync(join(tmp, 'ac-probe-second'));
    sample();
    assert.throws(verify, /Unreadable/);
  } finally {
    for (const [name, old] of Object.entries(env)) {
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    }
  }
});
