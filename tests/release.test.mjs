import test from 'node:test';
import assert from 'node:assert/strict';
import { auditText } from '../lib/release.mjs';
import { demoOrigin, storeOrigin } from '../lib/files.mjs';
import { demoFiles } from '../lib/demo.mjs';
import { endpoint, completion, providerRun, providerFetch } from '../web/provider.mjs';
import { randomBytes } from 'node:crypto';

test('reject unintended addresses, private paths and credential patterns in site files', () => {
  const scan = text => auditText('/config.json', text, [demoOrigin, storeOrigin]);
  scan('connect-src ' + storeOrigin + '; frame-ancestors ' + demoOrigin);
  for (const bad of ['https://unapproved.invalid/other', 'http://127.0.0.1:43174',
    'https://user:pwd@unapproved.invalid/', '/home/tester/demo', 'C:\\Users\\tester',
    '"apiKey": "fixture"', 'Bearer ' + 'x'.repeat(20)]) assert.throws(() => scan(bad));
});

test('allow only the direct caller endpoint in its declared files', () => {
  assert.equal(endpoint, 'https://api.openai.com/v1');
  assert.equal(completion, endpoint + '/chat/completions');
  const scan = (path, text, site = 'caller') => auditText(path, text, [demoOrigin, storeOrigin], site);
  for (const [path, url] of [['/provider.mjs', endpoint], ['/agent-manifest.json', endpoint],
    ['/_headers', completion]]) {
    scan(path, url);
    assert.throws(() => scan(path, url, 'publisher'));
    assert.throws(() => scan(path, url + '/other'));
    assert.throws(() => scan(path, url + '?query'));
    assert.throws(() => scan('/app.mjs', url));
  }
  const files = demoFiles(storeOrigin);
  const router = JSON.parse(files.get('/agent-manifest.json')).llm_router;
  assert.deepEqual(router, { base_url: 'browser://mock', mock: true, byok_router: endpoint });
  assert.match(files.get('/runtime/llm.js'), /import \{ providerFetch as fetch \}/);
});

test('reject other destinations, model changes and body disclosure before fetch', async t => {
  const transport = t.mock.method(globalThis, 'fetch', () => { throw Error('No network in unit tests'); });
  const key = randomBytes(32).toString('hex');
  const model = 'gpt-4.1-mini';
  assert.throws(() => providerRun(key, 'unapproved'));
  const request = { method: 'POST', headers: { Authorization: 'Bearer ' + key },
    signal: new AbortController().signal, body: JSON.stringify({ model, stream: true }) };
  for (const address of [completion + '?query', endpoint + '/other', storeOrigin + '/chat/completions'])
    await assert.rejects(providerFetch(address, request), /rejected/);
  await assert.rejects(providerFetch(completion, { ...request, method: 'GET' }), /rejected/);
  await assert.rejects(providerFetch(completion, { ...request,
    body: JSON.stringify({ model, stream: true, messages: [key] }) }), /rejected/);
  assert.equal(transport.mock.callCount(), 0);
});
