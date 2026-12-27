// Local-only CI rehearsal. Run from the source root with a clean local Handshake checkout.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runContract } from 'agentcontract';

const mode = process.argv[3] ?? 'stock';
const upstream = resolve(process.argv[2] ?? '.');
const runtime = fileURLToPath(new URL('./.local/reference/', import.meta.resolve('agentcontract')));
const source = join(runtime, 'examples/harbor_tours_agentified');
const servers = [];
const pin = (dir, sha) => {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
  if (git('rev-parse', 'HEAD') !== sha || git('status', '--porcelain')) throw Error('Checkout mismatch');
};

async function serve(dir, side) {
  const script = join(runtime, 'skills/agentify-website/scripts/serve_site.mjs');
  const child = spawn(process.execPath, [script, dir, '--host', '127.0.0.1', '--port', '0', '--log', resolve(side + '.jsonl')],
    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const closed = once(child, 'close');
  servers.push({ child, closed });
  const [line] = await Promise.race([
    once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) }),
    closed.then(() => { throw Error('Publisher stopped'); })
  ]);
  const url = String(line).trim().match(/^Open (http:\/\/127\.0\.0\.1:\d+\/)$/);
  if (!url) throw Error('Unexpected publisher address');
  return url[1] + 'marrow_point_harbor_tours';
}

async function gate() {
  if (!['stock', 'lost-source', 'missing-page', 'bad-publication'].includes(mode)) throw Error('Unknown case');
  pin(upstream, 'f94c1b17754d566737ca5bfafd8947c740c31af1');
  pin(runtime, '0fcb1164e6bc8e0e24378d93226002e929231d9a');
  await mkdir('runs', { recursive: true });
  const output = await mkdtemp('runs/handshake-');
  console.log(output);
  process.chdir(output);
  await using build = await mkdtempDisposable(resolve('candidate-'));
  const omit = { 'missing-page': 'policies.html', 'bad-publication': 'agent-manifest.json' }[mode];
  await cp(source, build.path, { recursive: true, filter: p => relative(source, p) !== omit });
  if (mode === 'lost-source') {
    // Only the disposable output loses its source URL. Keep the published declarations intact.
    const file = join(build.path, 'js/good-to-know.js');
    const text = await readFile(file, 'utf8');
    if (text.split('page: url,').length !== 2) throw Error('Fixture changed');
    await writeFile(file, text.replace('page: url,', ''));
  }
  // Same folder-policy command as Handshake's composite action. Never call its URL mode.
  const check = spawnSync(process.execPath, [join(upstream, 'cli.mjs'), './' + relative(process.cwd(), build.path),
    '--policy', 'strict'], { encoding: 'utf8', timeout: 15000 });
  console.log('Handshake strict exit', check.status, 'score', check.stdout?.match(/\b\d+\/100\b/)?.[0] ?? 'unavailable');
  if (check.status !== 0) {
    console.error('ERROR 2: publication check stopped before browser reads. Review the folder with Handshake.');
    return 2;
  }
  try {
    const baseline = await serve(source, 'baseline');
    const candidate = await serve(build.path, 'candidate');
    const report = await runContract({
      version: 1, singleton: true, action: 'get_good_to_know', args: {},
      authorizedNetworks: [baseline, candidate],
      checks: [{ relation: 'preserve-nonblank', field: 'page' }]
    }, { baseline, candidate, callerPort: 8083, callerIPv6: true });
    await writeFile('report-' + mode + '-' + report.runId + '.json', JSON.stringify(report, null, 2), { flag: 'wx' });
    console.log('AgentContract', mode, report.status, report.exit, report.error?.stage ?? 'comparison');
    return report.exit;
  } finally {
    for (const { child, closed } of servers) {
      if (child.exitCode === null) child.kill();
      await closed;
    }
  }
}

process.exitCode = 2;
try {
  process.exitCode = await gate();
} catch {
  console.error('ERROR 2: check the case, clean pinned checkouts, build directory and local server startup.');
}
