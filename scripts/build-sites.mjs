import { buildSites } from '../lib/release.mjs';

await buildSites(process.argv.slice(2));
console.log('Local build only. No upload performed.');
