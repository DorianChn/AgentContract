// Source checkout only. Use the npm CLI that launched this script, without a shell.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const exec = (cmd, args, cwd = root) => execFileSync(cmd, args, {
  cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000
});
const git = (...args) => exec('git', args).toString().trim();
const npm = (cwd, ...args) => exec(process.execPath, [
  process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'
], cwd);

function cleanHead() {
  if (git('status', '--porcelain', '--untracked-files=all')) return null;
  return git('rev-parse', 'HEAD');
}

let stage = 'start with npm run pack:verify (no arguments)';
try {
  if (!process.env.npm_execpath || process.argv.length !== 2) throw Error();
  stage = 'use a clean Git checkout including untracked files';
  const commit = cleanHead();
  if (!commit) throw Error();
  const tree = git('rev-parse', commit + '^{tree}');
  stage = 'create temporary directory';
  using temp = mkdtempDisposableSync(join(tmpdir(), 'agentcontract-pack-'));
  stage = 'pack offline';
  const [pack] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', temp.path));
  if (!/^agentcontract-[a-zA-Z0-9.-]+\.tgz$/.test(pack.filename)) throw Error();
  const archive = join(temp.path, pack.filename);
  const tarballSHA256 = sha(readFileSync(archive));

  stage = 'install local archive offline';
  const consumer = join(temp.path, 'consumer');
  mkdirSync(consumer);
  writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}');
  npm(consumer, 'install', '../' + pack.filename);
  const installed = join(consumer, 'node_modules', 'agentcontract');

  stage = 'match packed files to the Git commit and installed bytes';
  const files = {};
  for (const { path } of pack.files) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.split('/').some(s => !s || s === '..' || s === '.'))
      throw Error();
    const source = exec('git', ['cat-file', 'blob', commit + ':' + path]);
    if (!source.equals(readFileSync(join(installed, path)))) throw Error();
    files[path] = sha(source);
  }
  stage = 'check installed entry points, assets and links with scripts/check-installed.mjs';
  exec(process.execPath, ['scripts/check-installed.mjs', installed]);
  stage = 'source changed during verification';
  if (cleanHead() !== commit) throw Error();
  console.log(JSON.stringify({ commit, tree, node: process.version, npm: npm(root, '--version').toString().trim(),
    tarballSHA256, fileCount: pack.files.length, files }, null, 2));
} catch {
  console.error('Package verification failed: ' + stage);
  process.exitCode = 1;
}
