import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '../../lib/files.mjs';
import { storeFiles } from '../../lib/store.mjs';

export function monitor(dir, readPort = readFileSync) {
  const tmp = resolve(dir, 'temp');
  mkdirSync(tmp);
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp;
  const debug = new Map();
  const unreadable = new Map();
  let peak = 0;
  function sample() {
    const names = readdirSync(tmp).filter(n => n.startsWith('ac-probe-'));
    peak = Math.max(peak, names.length);
    for (const name of names) {
      // Chrome writes one port per fresh profile. Never reopen it during teardown.
      if (debug.has(name)) continue;
      try {
        const port = parseInt(readPort(resolve(tmp, name, 'profile/DevToolsActivePort'), 'utf8'), 10);
        if (port) {
          debug.set(name, port);
          unreadable.delete(name);
        }
      } catch (error) {
        // Windows may lock the file during creation. Report a persistent failure
        // after the jobs have drained, never crash from the timer mid-cleanup.
        if (error.code !== 'ENOENT') unreadable.set(name, error.code ?? 'UNKNOWN');
      }
    }
  }

  function verify() {
    assert.deepEqual([...unreadable], [], 'Unreadable Chrome port files');
  }
  return { tmp, sample, debug, verify, peak: () => peak };
}

export async function site(name) {
  const callers = [], files = new Map(), requests = [];
  const controller = new AbortController();
  const stop = await serve('http://127.0.0.1:0', files, {
    callers, onFile(path) {
      requests.push(path);
      if (name === 'disconnect' && path === '/baseline/deadline.json') stop();
      if (name === 'cancel' && path === '/normal/agent-manifest.json') controller.abort();
    }
  });
  const variant = ['cancel', 'timeout', 'survivor', 'unknown', 'disconnect'].includes(name) ? 'normal' : name;
  const baseline = stop.origin + '/baseline/store', candidate = stop.origin + '/' + variant + '/store';
  const contract = { version: 1, action: name === 'unknown' ? 'get_unknown' : 'get_deadline', args: { eventId: 'orchid-17' },
    checks: [{ relation: 'same-instant', field: 'deadline' }], authorizedNetworks: [baseline, candidate] };
  const options = {
    baseline, candidate, signal: controller.signal, timeoutMs: name === 'timeout' ? 1 : 15000,
    onCaller(origin) {
      assert.deepEqual(callers, []);
      callers.push(origin);
      for (const [path, body] of storeFiles(callers)) files.set(path, body);
      return () => { callers.length = 0; files.clear(); };
    }
  };
  return { name, stop, controller, contract, options, callers, requests };
}

// Check each retired listener promptly. A port number is not a persistent identity.
export function portAudit() {
  const retired = new Set(), ports = new Set(), busy = [];
  let portChecks = 0;
  return {
    async check(origins, debug, live) {
      const released = [...origins];
      for (const [name, port] of debug) {
        if (retired.has(name) || live.includes(name)) continue;
        retired.add(name);
        released.push('http://127.0.0.1:' + port);
      }
      for (const origin of released) {
        ports.add(origin);
        portChecks++;
        try {
          const close = await serve(origin, new Map());
          close();
        } catch (error) { busy.push({ origin, code: error.code }); }
      }
    },
    stats: () => ({ portChecks, distinctPorts: ports.size, busy })
  };
}
