import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export const repo = 'https://github.com/cognizant-ai-labs/agentic-web.git';
export const spec = 'e4a8727d5c6807233b8976f28494bbdac7bc1c6e';
export const revision = '0fcb1164e6bc8e0e24378d93226002e929231d9a';
export const upstream = fileURLToPath(new URL('./.local/reference', import.meta.url));
export const skill = resolve(upstream, 'skills/agentify-website');
export const checker = 'skills/agentify-website/scripts/check_partner.mjs';
export const chrome = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find(file => existsSync(file));

export function git(...args) {
  // Git includes the checkout path in both the thrown message and inherited stderr.
  try {
    return execFileSync('git', ['-C', upstream, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('Git executable missing. Check PATH and retry setup.');
    throw Error(`Git ${args[0]} failed (${error.code ?? error.status}). Check runtime checkout access, tags and history. See benchmark/TRIAL.md.`);
  }
}

export function verifyPins() {
  if (!existsSync(upstream)) throw Error('Missing AgentContract runtime. Run node setup.mjs in the AgentContract package directory or follow benchmark/TRIAL.md for offline setup.');
  assert.equal(git('rev-parse', 'HEAD'), revision, 'Unexpected upstream checkout');
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '', 'Dirty upstream checkout');
  assert.equal(git('rev-parse', '0.1.0^{commit}'), spec);
  assert.equal(git('rev-list','--first-parent','-1','--before=2026-11-12T04:00:00Z',revision), spec);
  assert.match(git('show', spec + ':docs/worldwide_agentic_web_mvp_spec.md'), /MVP Profile 0\.2 \|/);
  assert.equal(git('hash-object', '--no-filters', checker), git('rev-parse', revision + ':' + checker));
  if (!chrome || !existsSync(chrome)) throw Error('Set CHROME to an installed Chrome or Chromium executable');
}

export function checkPartner(url, origin) {
  const args = [checker, url, '--origin', origin];
  const result = spawnSync(process.execPath, args, { cwd: upstream, encoding: 'utf8', timeout: 20000 });
  if (result.error) throw result.error;
  return { command: 'node ' + args.join(' '), exit: result.status, stdout: result.stdout, stderr: result.stderr };
}
