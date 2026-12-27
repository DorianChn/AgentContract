// Preload only in the test's fixture CLI. Keep browser reads and profile deletion real.
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';

if (basename(process.argv[1]) === 'cli.mjs' && process.argv.includes('--fixture')) {
  const create = fs.mkdtempDisposable;
  fs.mkdtempDisposable = async (...args) => {
    const temp = await create(...args);
    if (basename(args[0]) !== 'ac-probe-') return temp;
    const mode = process.env.AC_TEST_DISPOSAL;
    let attempts = 0;
    let removed = false;
    const remove = async () => {
      if (!removed) {
        await temp.remove();
        removed = true;
      }
      console.error('Simulated disposal attempt', ++attempts);
      if (mode === 'busy-once' && attempts > 1) return;
      if (mode === 'busy-once' || mode === 'busy-always') {
        throw Object.assign(Error('EBUSY: unlink synthetic-profile-path'), { code: 'EBUSY', path: 'synthetic-profile-path' });
      }
      if (mode === 'transient' && attempts > 2) return;
      const code = mode === 'transient' ? 'ENOTEMPTY' : mode;
      throw Object.assign(Error(code + ': simulated profile cleanup failure'), { code });
    };
    return { path: temp.path, remove, [Symbol.asyncDispose]: remove };
  };
  syncBuiltinESMExports();
}
