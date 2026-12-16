import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const template = JSON.parse(readFileSync('trial/template.json', 'utf8'));
const job = template.jobs.contracts;
const cwd = job.defaults.run['working-directory'];
const checkout = job.steps[0].with;
const gate = job.steps.at(-1);
const input = template.on.workflow_dispatch.inputs.candidate;
const expected = { normal: 0, equivalent: 0, shifted: 1, unavailable: 2 };

assert.equal(existsSync('package.json'), false);
assert.equal(checkout.repository, 'DorianChn/AgentContract');
assert.match(checkout.ref, /^[a-f0-9]{40}$/);
assert.equal(checkout.path, 'agentcontract');
assert.equal(checkout['persist-credentials'], false);
assert.equal(job['continue-on-error'], undefined);
assert.equal(cwd, checkout.path);
assert.deepEqual(Object.keys(template.on), ['workflow_dispatch']);
assert.deepEqual(template.permissions, { contents: 'read' });
assert.deepEqual(input.options.toSorted(), Object.keys(expected).sort());
assert.equal(input.default, 'equivalent');
assert.deepEqual(gate.env, { CANDIDATE: '${{ inputs.candidate }}' });
assert.deepEqual(Object.keys(gate).sort(), ['env', 'name', 'run']);

if (process.argv[2] === 'prepare') {
  // A local composite reuses the checkout, setup actions and shell steps verbatim.
  // Composite run steps need explicit shell and working-directory fields.
  assert.equal(existsSync(cwd), false);
  const steps = job.steps.slice(0, -1).map(step => step.uses ? step :
    { shell: 'bash', 'working-directory': cwd, ...step });
  const action = { name: template.name, description: 'Trial setup', runs: { using: 'composite', steps } };
  writeFileSync('trial/action.yml', JSON.stringify(action, null, 2), { flag: 'wx' });
  console.log('No root package.json. Trial checkout:', checkout.repository, checkout.ref, cwd);
} else {
  assert.equal(process.argv[2], 'verify');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  assert.equal(sha, checkout.ref);
  console.log('Verified pinned checkout:', sha);
  for (const candidate of input.options) {
    const code = expected[candidate];
    const result = spawnSync('bash', ['-e', '-c', gate.run], {
      cwd, env: { ...process.env, CANDIDATE: candidate }, encoding: 'utf8', timeout: 120000
    });
    if (result.error) throw result.error;
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    assert.equal(result.status, code, candidate + ' exit');
    const [, dir] = result.stdout.match(/^Evidence (runs\/v01-[\w-]+)$/m) ?? [];
    assert(dir, 'Missing gate evidence');
    const read = name => JSON.parse(readFileSync(cwd + '/' + dir + '/' + name + '.json', 'utf8'));
    const report = read('summary');
    assert.equal(report.mode, candidate);
    assert.equal(report.exit, code);
    assert.deepEqual(report.cases.map(row => row.key), ['deadline-' + candidate, 'price-' + candidate]);
    for (const row of report.cases) {
      const receipt = read(row.key);
      assert.equal(receipt.exit, row.exit);
      assert.equal(receipt.status, row.status);
      assert.deepEqual(receipt.comparison, row.comparison);
      assert.deepEqual(receipt.error, row.error);
      assert.equal(row.exit, code);
      assert.equal(row.status, ['PASS', 'FAIL', 'ERROR'][code]);
      if (code === 2) {
        assert.equal(row.error.stage, 'candidate');
        assert.match(row.error.message, /manifest fetch 404/);
        assert.equal(row.comparison, undefined);
      }
    }
    if (code !== 2) {
      assert.equal(report.cases[0].comparison.deltaMs, code === 1 ? 28800000 : 0);
      assert.equal(report.cases[1].comparison.deltaCents, code === 1 ? '148401' : '0');
    }
    console.log('Verified trial', candidate, 'exit', code, 'and both reports');
  }
}
