import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
          if (error.code !== 'ENOTEMPTY' || retry >= 3) throw error;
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
      const hosts = [...new Set(origins.map(o => new URL(o).hostname))];
      const flags = super.flags().filter(flag => !flag.startsWith('--host-resolver-rules='));
      return ['--proxy-bypass-list=<-loopback>;' + origins.join(';'),
        '--host-resolver-rules=MAP * ~NOTFOUND, ' + hosts.map(h => 'EXCLUDE ' + h).join(', '), ...flags];
    }
  }
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  await using temp = chromeProfile(await mkdtempDisposable(join(tmpdir(), 'ac-probe-')));
  const browser = new RestrictedChrome(chrome, port, join(temp.path, 'profile'), join(temp.path, 'chrome.log'));
  let cdp;
  try {
    await browser.start();
    cdp = await CdpClient.connect(port);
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

export function readTarget(cdp, caller, rule, target, timeout) {
  return tab(cdp, caller, async evaluate => {
    const config = JSON.stringify([rule, target]);
    const result = await evaluate('await (async () => { try {' +
      'const { read } = await import("/lib/probe.mjs");' +
      'return await Promise.race([read(...' + config + '), new Promise((_,reject) => ' +
      'setTimeout(() => reject(Error("Read timed out after ' + timeout + ' ms")), ' + timeout + '))]);' +
      '} catch (e) { return { failure: e.message } } })()');
    if (result.failure) throw Error(result.failure);
    return result;
  });
}
