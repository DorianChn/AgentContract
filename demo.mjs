import { verifyPins } from './pins.mjs';
import { cliOrigin, demoOrigin, storeOrigin, serve } from './lib/files.mjs';
import { demoFiles } from './lib/demo.mjs';
import { demoStoreFiles } from './lib/store.mjs';
import { completion } from './web/provider.mjs';

verifyPins();
const callers = [cliOrigin, demoOrigin];
const stop = await serve(storeOrigin, demoStoreFiles(demoOrigin, callers), { callers });
try {
  await serve(demoOrigin, demoFiles(storeOrigin), { peers: [storeOrigin], connect: [completion] });
  console.log('AgentContract ' + demoOrigin + '/   Orchid Box Office ' + storeOrigin + '/');
} catch (error) { stop(); throw error; }
