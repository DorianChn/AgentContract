// Synthetic shipping labels only. No external targets or model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { runContract } from 'agentcontract';
const { publish } = await import(new URL('./examples/quote/publisher.mjs', import.meta.resolve('agentcontract')));

const original = Buffer.from([0, 13, 10, 255]);
const replacement = Buffer.from([0, 13, 10, 254]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Reviewed independently of the two live publishers.
const pin = 'd0585d080e1306012af277c93878dfdff7c00b3e8602893d8361bbcc6e8a791c';
assert.equal(digest(original), pin);
const quote = { sku: 'box-9', version: '1.0', expiresAt: '2027-01-21', fee: '900', currencyUnit: 'cent' };
const callers = [], sites = [], ids = new Set();
mkdirSync('runs', { recursive: true });
const out = mkdtempSync('runs/artifact-trial-');
console.log(out);

try {
  for (let i = 0; i < 2; i++) sites.push(await publish(callers));
  const [left, right] = sites;
  const baseline = left.url, candidate = right.url;
  assert.notEqual(new URL(baseline).origin, new URL(candidate).origin);
  const contract = {
    version: 1, action: 'get_quote', args: { sku: quote.sku }, authorizedNetworks: [baseline, candidate],
    checks: [{ relation: 'artifact-sha256', path: 'archive/labels/sample.bin', version: '1.0', sha256: pin }]
  };
  left.set({ ...quote, sha256: pin });
  left.setLabel(original);
  for (const [name, bytes, exit] of [
    ['original', original, 0], ['replaced', replacement, 1], ['undeclared', original, 2]
  ]) {
    right.setLabel(bytes);
    right.set(exit === 2 ? quote : { ...quote, sha256: digest(bytes) });
    const before = sites.map(s => [s.count(), s.downloads()]);
    const report = await runContract(contract, {
      baseline, candidate,
      onCaller(origin) {
        callers.push(origin);
        sites.forEach(s => s.refresh());
        return () => { callers.length = 0; sites.forEach(s => s.refresh()); };
      }
    });
    writeFileSync(out + '/' + name + '.json', JSON.stringify(report, null, 2), { flag: 'wx' });
    assert.equal(report.exit, exit, name);
    assert.equal(callers.length, 0);
    for (const [i, side] of ['baseline', 'candidate'].entries()) {
      const { receipt, artifact } = report.reads[side];
      assert.equal(receipt.status, 'succeeded');
      assert.equal(receipt.action, report[side] + '#get_quote');
      assert.equal(receipt.result.version, '1.0');
      assert.ok(receipt.requestId && !ids.has(receipt.requestId));
      ids.add(receipt.requestId);
      const skip = i === 1 && exit === 2;
      assert.equal(sites[i].count() - before[i][0], 1);
      assert.equal(sites[i].downloads() - before[i][1], skip ? 0 : 1);
      const expected = skip ? undefined : i ? digest(bytes) : pin;
      assert.equal(receipt.result.sha256, expected);
      assert.equal(artifact?.sha256, expected);
    }
    if (exit === 1) assert.equal(report.comparison.checks[0].reason, 'PIN_MISMATCH');
    if (exit === 2) assert.match(report.error.message, /candidate: invalid artifact metadata/);
    console.log(name, report.status, report.exit, report.comparison?.checks[0].reason ?? report.error?.message ?? '');
  }
  console.log('Verified', ids.size, 'unique receipts. Expected failures matched.');
} finally {
  for (const site of sites) site.close();
}
