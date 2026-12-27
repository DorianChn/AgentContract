import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempDisposable, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ReadRefusal } from './rules.mjs';
import { chrome } from '../pins.mjs';

export function chromeProfile(temp) {
  return {
    path: temp.path,
    async [Symbol.asyncDispose]() {
      // Profile files can still change just after Chrome exits. Never retry the reads.
      for (let retry = 0; ; retry++) {
        try {
          return await temp.remove();
        } catch (error) {
          if (!['ENOTEMPTY', 'EBUSY'].includes(error.code) || retry >= 3) {
            if (!error.path) throw error;
            const code = error.code ?? 'IO';
            throw Object.assign(Error(`${code}: Chrome profile cleanup failed. Check file locks and permissions.`), { code });
          }
          await delay(50 * (retry + 1));
        }
      }
    }
  };
}

export async function withChrome(origins, use) {
  const { ChromeLauncher } = await import('../.local/reference/tests/linking/chrome/chrome_launcher.mjs');
  const { CdpClient } = await import('../.local/reference/tests/linking/chrome/cdp_client.mjs');
  // Keep the upstream binary and clients intact. Restrict direct connections to the
  // selected origins, including loopback. Everything else goes to the closed proxy.
  class RestrictedChrome extends ChromeLauncher {
    flags() {
      // Chrome matches the resolver exclusion without IPv6 URL brackets.
      const hosts = [...new Set(origins.map(origin => {
        const { hostname } = new URL(origin);
        return hostname === '[::1]' ? '::1' : hostname;
      }))];
      const flags = super.flags().filter(flag => !flag.startsWith('--host-resolver-rules='));
      return ['--proxy-bypass-list=<-loopback>;' + origins.join(';'),
        '--host-resolver-rules=MAP * ~NOTFOUND, ' + hosts.map(h => 'EXCLUDE ' + h).join(', '), ...flags];
    }
    // Chrome holds its own OS-assigned port. Read it only from this fresh profile.
    async start() {
      const child = spawn(this.binary, this.flags(), { stdio: 'ignore', windowsHide: true });
      await once(child, 'spawn');
      this.child = child;
      this.exited = once(child, 'exit');
      const deadline = Date.now() + ChromeLauncher.START_TIMEOUT_MS;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.signalCode) throw Error('Chrome exited during startup');
        const contents = await readFile(join(this.profile, 'DevToolsActivePort'), 'utf8').catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return '';
        });
        const [line, endpoint] = contents.split('\n');
        if (endpoint?.startsWith('/devtools/browser/') && await ChromeLauncher.answers(Number(line))) {
          this.port = Number(line);
          return;
        }
        await delay(50);
      }
      throw Error('Chrome startup timed out');
    }
  }
  await using temp = chromeProfile(await mkdtempDisposable(join(tmpdir(), 'ac-probe-')));
  const browser = new RestrictedChrome(chrome, 0, join(temp.path, 'profile'), join(temp.path, 'chrome.log'));
  let cdp;
  try {
    await browser.start();
    cdp = await CdpClient.connect(browser.port);
    const { product } = await cdp.send('Browser.getVersion');
    return await use(cdp, product);
  } finally {
    cdp?.close();
    await browser.stop();
  }
}

export async function tab(cdp, origin, use) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => cdp.send(method, params, sessionId);
    const evaluate = expression => cdp.evaluate(sessionId, expression);
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Page.navigate', { url: origin });
    for (let i = 0; i < 100; i++) {
      if (await evaluate('location.origin === ' + JSON.stringify(origin) + ' && document.readyState === "complete"'))
        return await use(evaluate, send);
      await delay(40);
    }
    throw Error('Local caller failed to load');
  } finally {
    await cdp.send('Target.closeTarget', { targetId });
  }
}

export function readTarget(cdp, caller, rule, target, timeout, signal) {
  return tab(cdp, caller, async evaluate => {
    const config = JSON.stringify([rule, target]);
    signal?.throwIfAborted();
    const pending = evaluate('await (async () => { try {' +
      'const { readForReport: read } = await import("/lib/probe.mjs");' +
      'return await Promise.race([read(...' + config + '), new Promise(resolve => ' +
      'setTimeout(() => resolve({ timedOut: true, failure: "Read timed out after ' + timeout + ' ms" }), ' + timeout + '))]);' +
      '} catch (e) { return { failure: e.message } } })()');
    // Closing this target in tab's finally interrupts only this pending read.
    const result = signal ? await Promise.race([pending, once(signal, 'abort').then(() => {
      signal.throwIfAborted();
    })]) : await pending;
    if (result.timedOut) throw Object.assign(Error(result.failure), { code: 'READ_TIMEOUT' });
    if (Object.hasOwn(result, 'refusal')) throw new ReadRefusal(result.refusal);
    if (result.failure) throw Error(result.failure);
    return result;
  });
}
