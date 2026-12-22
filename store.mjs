import { startStore } from './lib/store.mjs';
import { storeOrigin } from './lib/files.mjs';

await startStore({ pickup: process.argv[2] === 'pickup' });
if (process.send) {
  process.send('ready');
  process.on('disconnect', () => process.exit(0));
} else console.log('Fixture networks running on ' + storeOrigin);
