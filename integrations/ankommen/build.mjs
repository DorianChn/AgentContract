import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { revision, verifyPins } from '../../pins.mjs';

const pin = '6f772f236c9e73cfa614c5b39381421b49a9f8fc';
const tool = 'website_get_requirements';
const text = path => readFileSync(path, 'utf8');
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = {
  'requirements-action.js': '8a19f5100433a0c3c9626a85b7510f8e483594d65a40d1533b9e4b66ad629cdd',
  'shared/requirements.js': '63924ee70a63fc536ba873216b0e8333e7abe99a9edf2ddf7f7f9fcb4547331c'
};
export function prepare(local) {
  verifyPins();
  assert.equal(revision, '0fcb1164e6bc8e0e24378d93226002e929231d9a');
  mkdirSync('runs', { recursive: true });
  const out = mkdtempSync('runs/office-');
  console.log(out);
  const cwd = resolve(out, 'office');
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  execFileSync('git', ['clone', '--local', '--no-hardlinks', '--no-checkout',
    '-c', 'core.autocrlf=false', resolve(local), cwd]);
  git('switch', '-q', '--detach', pin);
  assert.equal(git('rev-parse', 'HEAD').trim(), pin);
  assert.equal(git('status', '--porcelain'), '');
  const src = file => join(cwd, file);
  const bridge = 'src/office/bridge/bridge-actions.js';
  const original = text(src(bridge));
  assert.equal(digest(src(bridge)), 'cbb97008d9072301c1ca3017a7dfb33dfaf2be54a11cfa61f5f297cb50c7af26');
  const fixture = JSON.parse(text(src('tests/fixtures/data/offices/buergeramt.json')));
  assert.deepEqual(fixture.steps.map(s => s.id), ['anmeldung']);
  assert.equal(fixture.office.network, undefined);
  fixture.office.network = {
    description_en: 'Synthetic address registration fixture for local tests.',
    scope_en: 'Address registration in this synthetic fixture only.',
    sample_queries_en: ['How do I register my address?'], tags: ['fixture']
  };
  mkdirSync(join(out, 'fixture/offices'), { recursive: true });
  function build(name, caller, title) {
    fixture.steps[0].title_en = title;
    writeFileSync(join(out, 'fixture/offices/buergeramt.json'), JSON.stringify(fixture, null, 2));
    const log = execFileSync(process.execPath, ['scripts/build.mjs', '--target', 'local', '--only',
      'buergeramt', '--data', '../fixture', '--check'], { cwd, encoding: 'utf8' });
    writeFileSync(join(out, name + '.log'), log);
    const site = join(out, name);
    cpSync(src('dist/buergeramt'), site, { recursive: true });
    const read = file => JSON.parse(text(join(site, file)));
    const manifest = read('agent-manifest.json');
    assert.deepEqual(manifest.actions.agentTools, ['get_requirements']);
    assert.equal(manifest.networks[0].front_man, 'registration_guide');
    assert.equal(read('bridge/agent-manifest.json').actions.module, './bridge-actions.js');
    const network = read('registration_desk.network.json');
    assert.deepEqual(network.tools.map(t => [t.name, t.tools ?? t.toolbox]), caller
      ? [['registration_guide', [tool]], [tool, tool]] : [['registration_guide', []]]);
    for (const [file, hash] of Object.entries(hashes)) assert.equal(digest(join(site, file)), hash);
    const script = text(join(site, 'bridge/bridge-actions.js'));
    assert.equal(script, caller ? scoped(caller) : original);
    if (caller) assert.ok(script.includes('callerOrigins: ["' + caller + '"]'));
    return site;
  }

  const initial = fixture.steps[0].title_en;
  assert.equal(initial, 'Register your address');
  const legacy = build('legacy', null, initial);
  const edit = (file, from, to) => {
    const input = text(src(file));
    assert.equal(input.split(from).length, 2);
    writeFileSync(src(file), input.replace(from, to));
  };
  edit('scripts/build.mjs', 'join(ROOT, "vendor", "agentify-website")',
    'join(ROOT, "../../../.local/reference/skills/agentify-website")');
  edit('src/office/network.hocon.tmpl', '"tools": []', '"tools": ["website_get_requirements"]');
  function scoped(caller) {
    return original.replace(/\/\*\*[^]*?\*\//, '/** Local test copy. Only the current caller may read. */')
      .replace('callerOrigins: ["*"]', 'callerOrigins: ["' + caller + '"]');
  }
  return { out, legacy, publish(mode, origin) {
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    writeFileSync(src(bridge), scoped(origin));
    writeFileSync(join(out, mode + '.patch'), git('diff', '--', 'scripts/build.mjs', 'src/office'));
    const good = build(mode + '-base', origin, initial);
    const next = mode === 'blank' ? build(mode + '-blank', origin, '   ') : good;
    return [good, next];
  } };
}
