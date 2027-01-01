// Run against a fresh local installation before seeding its runtime.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix, sep } from 'node:path';

const root = process.argv[2];
assert.ok(root, 'Pass the installed node_modules/agentcontract directory');
const read = file => readFileSync(join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.name, 'agentcontract');
const files = new Set(readdirSync(root, { recursive: true, withFileTypes: false })
  .map(f => f.replaceAll(sep, '/')));
const missing = [];
function check(file, from) {
  if (!files.has(file)) missing.push(from + ' -> ' + file);
}
for (const file of [pkg.bin.agentcontract, pkg.exports['.'].import, pkg.exports['.'].types,
  pkg.exports['./contract.schema.json'], 'LICENSE', 'THIRD_PARTY.md',
  'examples/consumer/artifact.mjs', 'examples/quote/publisher.mjs',
  'examples/quote/quote.js', 'examples/quote/contract.json', 'examples/quote/signed.json',
  'examples/consumer/contract.json', 'examples/consumer/check.mjs', 'examples/consumer/smoke.mjs'])
  check(posix.normalize(file), 'package');
for (const key of ['setup', 'sdk:check', 'literal:check', 'compat:check', 'harbor:check'])
  check(pkg.scripts[key].replace(/^node /, ''), key);

// Only inline Markdown file links and static relative ESM imports.
for (const file of files) {
  if (!file.endsWith('.md') && !file.endsWith('.mjs')) continue;
  const pattern = file.endsWith('.md') ? /\]\(([^)\s]+)\)/g : /\bfrom\s+['"](\.\.?\/[^'"]+)['"]/g;
  for (const [, target] of read(file).matchAll(pattern)) {
    const path = target.split('#')[0];
    // setup.mjs supplies the browser runtime separately at /runtime/.
    if (file === 'lib/probe.mjs' && path.startsWith('../runtime/')) continue;
    if (path && !/^[a-z]+:/i.test(path)) check(posix.join(posix.dirname(file), path), file);
  }
}
assert.deepEqual(missing, []);
console.log('Installed entry points, sample assets and relative links verified.');
