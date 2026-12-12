import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { checkPartner, upstream, verifyPins } from './pins.mjs';

verifyPins();
const server = spawn(process.execPath, [
  'skills/agentify-website/scripts/serve_site.mjs', 'examples/guesthouse_agentified', '--port', '8080'
], { cwd: upstream, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const [ready] = await Promise.race([
    once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
    once(server, 'exit').then(() => { throw Error('Guesthouse did not start'); })
  ]);
  assert.match(String(ready), /Open http:\/\/127\.0\.0\.1:8080/);
  const result = checkPartner('http://127.0.0.1:8080/tidewhistle_guesthouse', 'http://localhost:8081');
  console.log(result.stdout, result.stderr);
  await mkdir('runs', { recursive: true });
  const folder = await mkdtemp('runs/example-');
  await writeFile(folder + '/guesthouse.json', JSON.stringify(result, null, 2) + '\n');
  console.log('Evidence:', folder);
  assert.equal(result.exit, 0);
} finally {
  server.kill();
}
