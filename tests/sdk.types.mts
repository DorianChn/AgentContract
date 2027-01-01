import { validateContract, runContract, compareResults, type Contract } from 'agentcontract';

export async function consume(input: unknown, baseline: string, candidate: string) {
  const rule: Contract = validateContract(input);
  const allowed = new Set<string>();
  const report = await runContract(rule, {
    baseline, candidate, callerPort: 0, signal: new AbortController().signal,
    onCaller(origin) {
      allowed.add(origin);
      return () => { allowed.delete(origin); };
    }
  });
  if (report.exit === 2) return report.error.diagnostic ?? report.error.message;
  const { checks } = compareResults(rule, report.reads.baseline.receipt.result, report.reads.candidate.receipt.result);
  return checks.map(check => {
    if (check.relation === 'artifact-sha256') return check.actual.sha256;
    if (check.relation === 'fixed-value') return check.actual.state === 'missing' ? check.reason : check.actual.value;
    if (check.relation === 'bridge-permissions-policy') return check.actual.state;
    if (check.relation === 'signed-receipt') return check.reason ?? check.actual.valid;
    if (check.relation === 'same-price') return check.reason === 'CURRENCY_CHANGED' ? check.reason : BigInt(check.deltaCents);
    if (check.relation === 'same-deadline') return check.reason ?? check.expected.statedDate;
    if (check.relation === 'weekday-date') return check.reason ?? check.expected.weekday;
    if (check.relation === 'same-date') return check.deltaDays;
    if (check.relation === 'same-instant') return check.deltaHours;
    return check.actual.state;
  });
}

import { createContractQueue, type QueueCode } from 'agentcontract';
export async function batch(rule: Contract, baseline: string, candidate: string) {
  const codes: QueueCode[] = [];
  const queue = createContractQueue({ concurrency: 2, capacity: 4, onEvent(event) {
    if (event.code) codes.push(event.code);
  } });
  try {
    const result = await queue.run(rule, { baseline, candidate, queueTimeoutMs: 500 });
    if (result.exit === 2) return result.report?.error.stage ?? result.code;
    return result.report.comparison.verdict;
  } finally { await queue.close({ cancel: true }); }
}

export const shipping: Contract = {
  version: 1, action: 'get_quote', idField: 'sku',
  args: { count: 2, insured: false, sku: 'box-9' },
  authorizedNetworks: ['http://127.0.0.1:43175/quotes', 'http://127.0.0.1:43176/quotes'],
  checks: [
    { relation: 'fixed-value', field: 'insured', expected: false },
    { relation: 'same-deadline', field: 'expiresAt', textField: 'deadlineLabel' },
    { relation: 'weekday-date', field: 'expiresAt', textField: 'display' },
    { relation: 'same-date', field: 'expiresAt' },
    { relation: 'same-price', amountField: 'fee', unitField: 'currencyUnit', currencyField: 'currency' }
  ]
};

export const harbor: Contract = {
  version: 1, action: 'get_tours_state', singleton: true, args: {},
  authorizedNetworks: ['http://127.0.0.1:8101/marrow_point_harbor_tours', 'http://127.0.0.1:8102/marrow_point_harbor_tours'],
  checks: [{ relation: 'fixed-value', field: 'harborDuesPerPassenger', expected: '$1.50' }]
};

// @ts-expect-error A singleton cannot carry an item argument.
const badSingleton: Contract = { ...harbor, singleton: true, args: { sku: 'box-9' } };
// @ts-expect-error Even an empty arguments object cannot be paired with idField.
const badSingletonID: Contract = { ...harbor, singleton: true, args: {}, idField: 'id' };

const release = { relation: 'artifact-sha256', version: '1', sha256: 'a'.repeat(64) } as const;
const legacy: import('agentcontract').Check = { ...release, file: 'sample.bin' };
const nested: import('agentcontract').Check = { ...release, path: 'archive/a.md' };
// @ts-expect-error The two location modes are mutually exclusive.
const ambiguous: import('agentcontract').Check = { ...release, path: 'a', file: 'a' };
// @ts-expect-error An artifact must have a location.
const missing: import('agentcontract').Check = release;

const price = { relation: 'same-price', amountField: 'fee', unitField: 'unit' } as const;
const flexible: Contract = { ...harbor, checks: [
  { relation: 'same-instant', field: 'deadline', toleranceMs: 2000 },
  { ...price, toleranceCents: 0 },
  { ...price, currencyField: 'currency', toleranceCents: 2 }
] };
// @ts-expect-error Positive price tolerance requires explicit currency evidence.
const noCurrency: import('agentcontract').Check = { ...price, toleranceCents: 1 };
// @ts-expect-error Date-only checks cannot have an instant tolerance.
const dayLimit: import('agentcontract').Check = { relation: 'same-date', field: 'day', toleranceMs: 1 };
