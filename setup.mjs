import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { git, repo, revision, upstream, verifyPins } from './pins.mjs';

if (!existsSync(upstream)) {
  execFileSync('git', ['clone', '-c', 'core.autocrlf=false', '--no-checkout', repo, upstream], { stdio: 'inherit' });
  git('switch', '--detach', revision);
}
verifyPins();
console.log('Verified opening profile 0.2 and clean reference tools at', revision);
