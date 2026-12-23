#!/usr/bin/env node
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verifyPins, revision } from './pins.mjs';
import { authorize, evaluate } from './lib/rules.mjs';
import { callerFiles, cliOrigin, serve, json } from './lib/files.mjs';
import { startFixture } from './lib/fixture.mjs';
import { withChrome, readTarget } from './lib/browser.mjs';

const usage = 'node cli.mjs --baseline URL --candidate URL --contract FILE [--json FILE|-] [--timeout-ms 15000] [--fixture]';
const cwd = process.cwd();
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const report = { version: '0.1.0', runId: randomUUID(), startedUTC: new Date().toISOString(),
  runtime: revision, caller: cliOrigin, status: 'ERROR', exit: 2, reads: {} };
const type = { type: 'string' };
let stage = 'configuration';
let output = join(cwd, 'runs', 'cli-' + report.runId + '.json');
const pathFromCaller = file => resolve(cwd, file);

try {
  const { values } = parseArgs({ options: { baseline: type, candidate: type, contract: type,
    fixture: { type: 'boolean' }, json: type, 'timeout-ms': type, help: { type: 'boolean' } } });
  if (values.help) {
    console.log(usage + '\nUse only authorized read-only networks. 0 pass, 1 violation, 2 error.');
    console.log('--fixture serves the built-in local store and caller on isolated loopback ports.');
    process.exit(0);
  }
  if (values.json) output = values.json === '-' ? '-' : pathFromCaller(values.json);
  const { contract } = values;
  let { baseline, candidate } = values;
  const timeout = Number(values['timeout-ms'] ?? '15000');
  if (!baseline || !candidate || !contract) throw Error(usage);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 25000) throw Error('timeout-ms must be 1..25000');
  const source = await readFile(pathFromCaller(contract));
  let rule = JSON.parse(source);
  authorize(rule, baseline, candidate, cliOrigin);
  const digest = data => createHash('sha256').update(data).digest('hex');
  Object.assign(report, { baseline, candidate, contract: rule,
    contractSHA256: digest(source), timeoutMs: timeout });
  stage = 'runtime';
  verifyPins();
  let caller = cliOrigin;
  let stop;
  try {
    if (values.fixture) {
      const fixture = await startFixture(rule, baseline, candidate);
      ({ caller, baseline, candidate, rule, stop } = fixture);
      if (fixture.fixtureResponses) report.fixtureResponses = fixture.fixtureResponses;
      authorize(rule, baseline, candidate, caller);
      Object.assign(report, { caller, baseline, candidate, contract: rule,
        templateSHA256: report.contractSHA256, contractSHA256: digest(json(rule)) });
    } else {
      const peers = [baseline, candidate];
      stop = await serve(caller, callerFiles(peers, rule.action), { peers });
    }
    // The verification parent runs the official checker against these same live listeners.
    if (values.fixture && process.send && process.env.AGENTCONTRACT_PREFLIGHT === '1') {
      const ready = once(process, 'message', { signal: AbortSignal.timeout(50000) });
      process.send({ caller, baseline, candidate });
      if ((await ready)[0] !== 'continue') throw Error('Fixture preflight stopped');
    }
    const peers = [baseline, candidate];
    await withChrome([caller, ...peers.map(p => new URL(p).origin)], async (cdp, browser) => {
      report.browser = browser;
      for (const [side, target] of Object.entries({ baseline, candidate })) {
        stage = side;
        report.reads[side] = await readTarget(cdp, caller, rule, target, timeout);
      }
      stage = 'runtime';
    });
  } finally { stop?.(); }
  stage = 'comparison';
  report.comparison = evaluate(rule, report.reads.baseline, report.reads.candidate);
  report.status = report.comparison.verdict;
  report.exit = report.status === 'PASS' ? 0 : 1;
} catch (error) {
  report.error = error instanceof SuppressedError
    ? { stage, message: error.suppressed.message, cleanup: error.error.message }
    : { stage, message: error.message };
}
report.finishedUTC = new Date().toISOString();
if (output !== '-') {
  try {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, json(report), { flag: 'wx' });
  } catch (error) {
    report.status = 'ERROR';
    report.exit = 2;
    report.error = { stage: 'report', message: error.message, previous: report.error };
    output = '-';
  }
}
const line = output === '-' ? console.error : console.log;
line('AgentContract ' + report.status + '  |  exit ' + report.exit);
if (report.contract) {
  line(report.contract.action + ' ' + JSON.stringify(report.contract.args) + '  ·  ' + report.contract.relation);
  line('Base ' + report.baseline + '\nNext ' + report.candidate);
}
if (report.error) {
  line(report.error.stage + ' error — ' + report.error.message);
  if (report.error.cleanup) line('cleanup error — ' + report.error.cleanup);
} else {
  const result = report.comparison;
  line('Expected ' + JSON.stringify(result.expected) + '  →  received ' + JSON.stringify(result.actual));
  if (result.field === 'pickupLocation') line('Baseline pickupLocation ' + JSON.stringify(result.baseline));
  else line(result.deltaCents !== undefined
    ? 'Delta ' + result.deltaCents + ' cents (' + result.expectedCents + ' → ' + result.actualCents + ')'
    : 'Delta ' + result.deltaHours + ' h (' + result.deltaMs + ' ms)');
}
if (output === '-') process.stdout.write(json(report));
else line('Report ' + output);
process.exitCode = report.exit;
