import { verifyPins } from './pins.mjs';
import { demoOrigin, storeOrigin, serve } from './lib/files.mjs';
import { demoFiles } from './lib/demo.mjs';
import { startStore } from './lib/store.mjs';

verifyPins();
const stop = await startStore();
try {
  await serve(demoOrigin, demoFiles(storeOrigin), { peers: [storeOrigin] });
  console.log('AgentContract ' + demoOrigin + '/   Orchid Box Office ' + storeOrigin + '/');
} catch (error) { stop(); throw error; }
