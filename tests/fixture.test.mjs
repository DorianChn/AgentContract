import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import price from '../contracts/price.json' with { type: 'json' };
import { cliOrigin, storeOrigin } from '../lib/files.mjs';
import { startFixture } from '../lib/fixture.mjs';

const [baseline, normal, equivalent] = price.authorizedNetworks;

test('concurrent fixtures own independent origins while both demo ports are busy', async t => {
  for (const origin of [cliOrigin, storeOrigin]) {
    const guard = createServer().listen(Number(new URL(origin).port), '127.0.0.1');
    try {
      await once(guard, 'listening');
      t.after(() => guard.close());
    } catch (error) {
      // An existing listener is already exercising this case. Leave it alone.
      if (error.code !== 'EADDRINUSE') throw error;
    }
  }
  const pairs = await Promise.all([normal, equivalent].map(async candidate => {
    const pair = await startFixture(price, baseline, candidate);
    t.after(pair.stop);
    return pair;
  }));
  const origins = pairs.flatMap(pair => [pair.caller, new URL(pair.baseline).origin]);
  assert.equal(new Set([cliOrigin, storeOrigin, ...origins]).size, 6);
  for (const pair of pairs) {
    const publisher = new URL(pair.baseline).origin;
    assert(pair.rule.authorizedNetworks.every(url => new URL(url).origin === publisher));
    const manifest = await (await fetch(pair.caller + '/agent-manifest.json')).json();
    assert.deepEqual(manifest.allowed_peers, [publisher]);
    const response = await fetch(publisher + '/baseline/origins.js', { headers: { Origin: pair.caller } });
    assert.equal(response.headers.get('access-control-allow-origin'), pair.caller);
    assert.equal(await response.text(), 'export const callers = ' + JSON.stringify([pair.caller]) + ';');
  }
  assert.equal(price.authorizedNetworks[0], storeOrigin + '/baseline/store');
});

test('fixture mode only relocates the built-in store URLs', async () => {
  const rule = { ...price, authorizedNetworks: [baseline, normal, storeOrigin + '/other/store'] };
  await assert.rejects(startFixture(rule, baseline, normal), /local store contract/);
});
