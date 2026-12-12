import { callerFiles, file, json, variants } from './files.mjs';

export function demoFiles(publisher) {
  const peers = variants.map(v => publisher + '/' + v + '/store');
  const files = callerFiles(peers);
  for (const name of ['index.html', 'app.mjs', 'style.css'])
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
