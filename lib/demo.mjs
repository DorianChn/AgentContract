import { callerFiles, file, json, variants } from './files.mjs';
import { skill } from '../pins.mjs';
import { endpoint } from '../web/provider.mjs';

export function demoFiles(publisher) {
  const peers = variants.map(v => publisher + '/' + v + '/store');
  const files = callerFiles(peers);
  const manifest = JSON.parse(files.get('/agent-manifest.json'));
  manifest.llm_router.byok_router = endpoint;
  files.set('/agent-manifest.json', json(manifest));
  // A module-local binding blocks redirects without replacing global fetch
  // or changing the upstream checkout, CLI, checker or publisher.
  files.set('/runtime/llm.js', '// AgentContract modification: restrict provider transport.\n' +
    "import { providerFetch as fetch } from '../provider.mjs';\n" + file(skill + '/runtime/llm.js'));
  for (const name of ['index.html', 'app.mjs', 'style.css', 'provider.mjs'])
    files.set('/' + name, file('web/' + name));
  const contracts = ['deadline', 'price'].map(key => {
    const rule = JSON.parse(file('contracts/' + key + '.json'));
    return { key, rule: { ...rule, authorizedNetworks: peers } };
  });
  files.set('/config.json', json({ publisher, contracts }));
  for (const name of ['deadline-shifted', 'price-shifted', ...variants.map(v => 'official-' + v)])
    files.set('/archive/' + name + '.json', file('fixtures/recorded/' + name + '.json'));
  return files;
}
