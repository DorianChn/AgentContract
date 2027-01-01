#!/usr/bin/env node
import { buffer } from 'node:stream/consumers';
import { authorizeV1, compareV1, IdentityMismatch } from './lib/v1.mjs';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verifyPins, revision } from './pins.mjs';
import { authorize, evaluate, ReadRefusal } from './lib/rules.mjs';
import { callerFiles, cliOrigin, serve, json } from './lib/files.mjs';
import { startFixture } from './lib/fixture.mjs';
import { withChrome, readTarget } from './lib/browser.mjs';

const usage = 'node cli.mjs --baseline URL --candidate URL --contract FILE|- [--json FILE|-] [--timeout-ms 15000] [--fixture | --caller-port 0..65535 --caller-ipv6]';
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
    fixture: { type: 'boolean' }, 'caller-port': type, 'caller-ipv6': { type: 'boolean' }, json: type, 'timeout-ms': type, help: { type: 'boolean' } } });
  if (values.help) {
    console.log(usage + '\nUse only authorized read-only networks. 0 pass, 1 violation, 2 error.');
    console.log('--fixture serves the built-in local store and caller on isolated loopback ports.');
    console.log('--caller-port sets a registered loopback port, or 0 for OS assignment. Default 43174. Use --caller-ipv6 for ::1.');
    process.exit(0);
  }
  if (values.json) output = values.json === '-' ? '-' : pathFromCaller(values.json);
  const { contract } = values;
  const port = values['caller-port'] ?? new URL(cliOrigin).port;
  if (!/^(0|[1-9][0-9]{0,4})$/.test(port) || Number(port) > 65535 ||
      (values.fixture && (values['caller-port'] !== undefined || values['caller-ipv6'])))
    throw Error('Use loopback caller options (port 0..65535) without --fixture');
  let caller = (values['caller-ipv6'] ? 'http://[::1]:' : 'http://127.0.0.1:') + port;
  report.caller = caller;
  let { baseline, candidate } = values;
  const timeout = Number(values['timeout-ms'] ?? '15000');
  if (!baseline || !candidate || !contract) throw Error(usage);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 25000) throw Error('timeout-ms must be 1..25000');
  const source = contract === '-' ? await buffer(process.stdin) : await readFile(pathFromCaller(contract)).catch(error => {
    throw Error(`${error.code ?? 'IO'}: Cannot read contract. Check --contract and file permissions.`);
  });
  let rule = JSON.parse(source);
  const v1 = Object.hasOwn(rule, 'version');
  if (v1 && values.fixture) throw Error('Use v1 with explicit publisher URLs without --fixture');
  if (v1) rule = authorizeV1(rule, baseline, candidate, caller);
  else authorize(rule, baseline, candidate, caller);
  const digest = data => createHash('sha256').update(data).digest('hex');
  Object.assign(report, { baseline, candidate, contract: rule,
    contractSHA256: digest(source), timeoutMs: timeout });
  stage = 'runtime';
  verifyPins();

  const control = new AbortController();
  const { signal } = control;
  const cancel = () => control.abort(Object.assign(Error('Run cancelled'), { code: 'RUN_CANCELLED' }));
  const managed = !values.fixture && process.send && process.env.AGENTCONTRACT_SDK === '1';
  if (managed) {
    process.on('message', message => { if (message === 'cancel') cancel(); });
    process.once('disconnect', cancel);
  }
  process.once('SIGINT', cancel);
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
      report.caller = caller = stop.origin;
      (v1 ? authorizeV1 : authorize)(rule, baseline, candidate, caller);
      if (managed) {
        const ready = once(process, 'message', { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
        process.send({ caller });
        const [message] = await ready.catch(error => {
          signal.throwIfAborted();
          throw Error('Caller registration timed out', { cause: error });
        });
        signal.throwIfAborted();
        if (message !== 'ready') throw Error('Caller registration failed');
      }
    }
    // The verification parent runs the official checker against these same live listeners.
    if (values.fixture && process.send && process.env.AGENTCONTRACT_PREFLIGHT === '1') {
      const ready = once(process, 'message', { signal: AbortSignal.timeout(50000) });
      process.send({ caller, baseline, candidate });
      if ((await ready)[0] !== 'continue') throw Error('Fixture preflight stopped');
    }
    const peers = [baseline, candidate];
    signal.throwIfAborted();
    await withChrome([caller, ...peers.map(p => new URL(p).origin)], async (cdp, browser) => {
      report.browser = browser;
      for (const [side, target] of Object.entries({ baseline, candidate })) {
        stage = side;
        report.reads[side] = await readTarget(cdp, caller, rule, target, timeout, signal);
      }
      stage = 'runtime';
    });
    signal.throwIfAborted();
  } finally {
    stop?.();
    process.removeListener('SIGINT', cancel);
    if (managed && process.connected) process.disconnect();
  }
  stage = 'comparison';
  report.comparison = v1
    ? compareV1(rule, report.reads.baseline.receipt.result, report.reads.candidate.receipt.result, report.reads)
    : evaluate(rule, report.reads.baseline, report.reads.candidate);
  report.status = report.comparison.verdict;
  report.exit = report.status === 'PASS' ? 0 : 1;
} catch (error) {
  report.error = error instanceof SuppressedError
    ? { stage, message: error.suppressed.message, cleanup: error.error.message }
    : { stage, message: error.message };
  const primary = error instanceof SuppressedError ? error.suppressed : error;
  if (primary instanceof ReadRefusal) report.error.diagnostic = primary.diagnostic;
  if (primary instanceof IdentityMismatch) report.error.diagnostic = 'RESULT_ID_MISMATCH';
  if (['READ_TIMEOUT', 'RUN_CANCELLED'].includes(error.code)) report.error.code = error.code;
}
report.finishedUTC = new Date().toISOString();
if (output !== '-') {
  try {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, json(report), { flag: 'wx' });
  } catch (error) {
    report.status = 'ERROR';
    report.exit = 2;
    const message = error.code === 'EEXIST'
      ? 'EEXIST: Report already exists. Choose a new --json filename.'
      : `${error.code ?? 'IO'}: Cannot save report. Check --json and directory permissions.`;
    report.error = { stage: 'report', message, previous: report.error };
    output = '-';
  }
}
const line = output === '-' ? console.error : console.log;
line('AgentContract ' + report.status + '  |  exit ' + report.exit);
if (report.contract) {
  line(report.contract.action + ' ' + JSON.stringify(report.contract.args) + '  ·  ' + (report.contract.relation ?? 'v1'));
  line('Base ' + report.baseline + '\nNext ' + report.candidate);
}
if (report.error) {
  line(report.error.stage + ' error — ' + report.error.message);
  if (report.error.cleanup) line('cleanup error — ' + report.error.cleanup);
} else {
  for (const result of report.comparison.checks ?? [report.comparison]) {
    if (result.relation) line(result.relation + ' ' + (result.field ?? result.amountField ?? result.file ?? result.path ?? 'Permissions-Policy') + ' ' + result.verdict);
    if (result.toleranceMs !== undefined) line('Tolerance ' + result.toleranceMs + ' ms');
    if (result.toleranceCents !== undefined) line('Tolerance ' + result.toleranceCents + ' cents');
    line('Expected ' + JSON.stringify(result.expected) + '  →  received ' + JSON.stringify(result.actual));
    if (result.relation === 'preserve-nonblank' || (!result.relation && result.field === 'pickupLocation')) line('Baseline ' + result.field + ' ' + JSON.stringify(result.baseline));
    else if (result.relation === 'artifact-sha256') line(result.reason ?? 'Verified artifact pin');
    else if (result.relation === 'fixed-value') line(result.reason ?? 'Value matched');
    else if (result.relation === 'bridge-permissions-policy') line(result.reason ?? 'Policy matched');
    else if (result.relation === 'signed-receipt') line(result.reason ?? 'Verified ' + result.mode);
    else if (result.relation === 'weekday-date' || result.relation === 'same-deadline') line(result.textField + ': ' + (result.reason ?? 'consistent'));
    else if (result.reason === 'CURRENCY_CHANGED') line('Currency changed. No FX conversion.');
    else if (result.deltaDays !== undefined) line('Delta ' + result.deltaDays + ' calendar days');
    else line(result.deltaCents !== undefined
      ? 'Delta ' + result.deltaCents + ' cents (' + result.expectedCents + ' → ' + result.actualCents + ')'
      : 'Delta ' + result.deltaHours + ' h (' + result.deltaMs + ' ms)');
  }
}
if (output === '-') process.stdout.write(json(report));
else line('Report ' + output);
process.exitCode = report.exit;
