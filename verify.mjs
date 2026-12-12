import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { compare } from './compare.mjs';
import { spec, revision, git, checker, checkPartner, chrome, verifyPins } from './pins.mjs';

verifyPins();
const { ChromeLauncher } = await import('./.local/reference/tests/linking/chrome/chrome_launcher.mjs');
const { CdpClient } = await import('./.local/reference/tests/linking/chrome/cdp_client.mjs');
const ruleBytes = await readFile('contract.json');
const rule = JSON.parse(ruleBytes);
assert.equal(rule.peer, 'http://127.0.0.1:43171/events');
assert.equal(rule.caller, 'http://127.0.0.1:43170');
assert.equal(rule.action, 'get_deadline');
assert.deepEqual(rule.args, { eventId: 'orchid-17' });

await mkdir('runs', { recursive: true });
const out = await mkdtemp('runs/run-');
const save = (file, data) => writeFile(join(out, file), JSON.stringify(data, null, 2) + '\n');
console.log('Evidence:', out);
await writeFile(join(out, 'contract.json'), ruleBytes);

async function withSite(args, use) {
  const child = fork('site.mjs', args);
  const events = [];
  const exited = once(child, 'exit');
  try {
    const [first] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(8000) }),
      exited.then(() => { throw Error('Site failed to start ' + args); })
    ]);
    assert.equal(first.ready, args[0] === 'caller' ? rule.caller : new URL(rule.peer).origin);
    child.on('message', record => { if (!record.flushed) events.push(record); });
    const flush = () => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Site log timeout')), 5000);
      function receive(record) {
        if (!record.flushed) return;
        clearTimeout(timeout);
        child.off('message', receive);
        resolve();
      }
      child.on('message', receive);
      child.send('flush');
    });
    return await use(events, flush);
  } finally {
    child.kill();
    await exited;
  }
}

async function readInTab(cdp) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Page.navigate', { url: rule.caller }, sessionId);
    for (let i = 0; i < 100; i++) {
      if (await cdp.evaluate(sessionId, '!!document.querySelector("button:enabled")')) {
        return await cdp.evaluate(sessionId, 'document.querySelector("button").click(); await window.readResult');
      }
      await delay(60);
    }
    throw Error('Caller never became ready');
  } finally {
    await cdp.send('Target.closeTarget', { targetId });
  }
}

async function capture(cdp, label, variant) {
  await mkdir(join(out, label), { recursive: true });
  return withSite(['publisher', variant], async (requests, flush) => {
    const official = checkPartner(rule.peer, rule.caller);
    await save(label + '/official.json', official);
    await flush();
    const checked = requests.splice(0);
    await save(label + '/checked.json', checked);
    assert.equal(official.exit, 0, official.stdout + official.stderr);
    assert.equal(checked.length, 7);
    assert(!checked.some(row => row.body));
    const result = await withSite(['caller'], async (router, flushCaller) => {
      const page = await readInTab(cdp);
      await flushCaller();
      return { page, router };
    });
    await flush();
    await save(label + '/browser.json', result);
    await save(label + '/requests.json', requests);
    const { page, router } = result;
    assert(!page.error, page.error);
    assert.equal(page.origin, rule.caller);
    assert.equal(page.approvals.length, 1);
    assert.deepEqual(JSON.parse(page.request), { action: rule.action, args: rule.args });
    assert.deepEqual(page.trace.map(span => [span.kind, span.status]),
      [['remote_fetch', 'ok'], ['remote_call', 'ok']]);
    assert.deepEqual(router.filter(r => r.tool).map(r => r.tool), ['events', 'website_' + rule.action]);
    assert.deepEqual(router[1].input, rule.args);
    for (const path of ['/agent-manifest.json', '/events.network.json', '/links.json'])
      assert(requests.some(r => r.path === path && r.origin === rule.caller), 'Missing CORS read ' + path);
    assert.equal(requests.filter(r => r.path === '/bridge/action-bridge.html').length, 2);
    const reads = requests.filter(row => row.body);
    assert.equal(reads.length, 1, 'Expected one real data read');
    const body = reads[0].body;
    await writeFile(join(out, label, 'response.json'), body);
    const receipt = JSON.parse(page.answer);
    assert.equal(receipt.action, rule.peer + '#' + rule.action);
    assert.equal(receipt.status, 'succeeded');
    assert.deepEqual(receipt.result, JSON.parse(body));
    assert.deepEqual(JSON.parse(router[2].toolResult), receipt);
    console.log(label, 'official', official.exit, 'browser', receipt.result.deadline);
    return { result: receipt.result, checked, official, responseSHA256: reads[0].sha256 };
  });
}

const temp = await mkdtemp(join(tmpdir(), 'agentcontract-'));
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const browser = new ChromeLauncher(chrome, port, join(temp, 'profile'), join(temp, 'chrome.log'));
let cdp;
try {
  await browser.start();
  cdp = await CdpClient.connect(port);
  const { product } = await cdp.send('Browser.getVersion');
  const report = {
    startedUTC: new Date().toISOString(), node: process.version, browser: product, spec, revision,
    checkerBlob: git('rev-parse', revision + ':' + checker),
    contractSHA256: createHash('sha256').update(ruleBytes).digest('hex'),
    command: 'node verify.mjs', cases: []
  };
  let reference;
  for (const name of ['normal', 'equivalent', 'shifted']) {
    const left = await capture(cdp, name + '/baseline', 'baseline');
    const right = await capture(cdp, name + '/candidate', name);
    reference ??= left;
    for (const side of [left, right]) {
      assert.deepEqual(side.checked, reference.checked, 'Different public resources or checker input');
      assert.deepEqual(side.official, reference.official);
    }
    assert.deepEqual(left.result, reference.result);
    const comparison = compare(rule, left.result, right.result);
    console.log(name, comparison.verdict, 'delta hours', comparison.deltaHours);
    report.cases.push({ name, officialExit: [left.official.exit, right.official.exit],
      baselineSHA256: left.responseSHA256, candidateSHA256: right.responseSHA256, ...comparison });
  }
  await save('report.json', report);
  // Experiment success is distinct from the verdict on the deliberately broken site.
  assert.deepEqual(report.cases.map(c => [c.verdict, c.deltaHours]), [['PASS', 0], ['PASS', 0], ['FAIL', 8]]);
  console.log('Experiment reproduced. Shifted candidate failed the contract.');
} finally {
  cdp?.close();
  await browser.stop();
}
