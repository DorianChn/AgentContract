import test from 'node:test';
import assert from 'node:assert/strict';
import { auditText } from '../lib/release.mjs';
import { demoOrigin, storeOrigin } from '../lib/files.mjs';

test('reject unintended addresses, private paths and credential patterns in site files', () => {
  const scan = text => auditText('/config.json', text, [demoOrigin, storeOrigin]);
  scan('connect-src ' + storeOrigin + '; frame-ancestors ' + demoOrigin);
  for (const bad of ['https://unapproved.invalid/other', 'http://127.0.0.1:43174',
    'https://user:pwd@unapproved.invalid/', '/home/tester/demo', 'C:\\Users\\tester',
    '"apiKey": "fixture"', 'Bearer ' + 'x'.repeat(20)]) assert.throws(() => scan(bad));
});
