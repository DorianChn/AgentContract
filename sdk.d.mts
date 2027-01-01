type ArtifactPin = { version: string, sha256: string };
type ArtifactCheck = ArtifactPin & { relation: 'artifact-sha256', next?: ArtifactPin } &
  ({ file: string, path?: never } | { path: string, file?: never });
type ArtifactReading = { sha256: string, bytes: number };
type ArtifactEvidence = ArtifactReading & { version: string, declared: string };
type SignedCheck = { relation: 'signed-receipt', field: string, signatureField: string, publicKey: string } &
  ({ mode: 'history', sha256: string } | { mode: 'current', sha256?: never });
type Verification = { sha256: string, valid: boolean };
type PolicyCheck = { relation: 'bridge-permissions-policy', expected: string };
type PolicyReading = { state: 'visible', value: string } | { state: 'missing' };
// Numbers must be safe integers. Runtime validation enforces the range.
export type FixedValue = string | boolean | number | null;
type FixedCheck = { relation: 'fixed-value', field: string, expected: FixedValue };
export type Check =
  | ArtifactCheck
  | FixedCheck
  | PolicyCheck
  | SignedCheck
  | { relation: 'weekday-date' | 'same-deadline', field: string, textField: string }
  | { relation: 'same-instant', field: string, toleranceMs?: number }
  | { relation: 'same-date' | 'preserve-nonblank', field: string }
  | ({ relation: 'same-price', amountField: string, unitField: string } &
      ({ currencyField: string, toleranceCents?: number } | { currencyField?: string, toleranceCents?: 0 }));

export type Contract = {
  version: 1;
  action: `get_${string}`;
  authorizedNetworks: readonly string[];
  checks: readonly Check[];
} & (
  | { singleton: true, args: Record<string, never>, idField?: never }
  | { singleton?: never, args: Record<string, string | number | boolean>, idField?: string }
);

export type Verdict = 'PASS' | 'FAIL';
type Money = { amount: string | number, unit: 'cent' | 'dollar', currency?: string };
export type CheckResult = { verdict: Verdict } & (
  | (ArtifactCheck & { expected: ArtifactEvidence, actual: ArtifactEvidence, reason?: 'PIN_MISMATCH' | 'DIGEST_MISMATCH' })
  | (FixedCheck & (
      { actual: { state: 'missing' }, verdict: 'FAIL', reason: 'FIELD_MISSING' }
    | { actual: { state: 'present', value: FixedValue }, verdict: 'FAIL', reason: 'VALUE_CHANGED' }
    | { actual: { state: 'present', value: FixedValue }, verdict: 'PASS', reason?: never }))
  | (PolicyCheck & { actual: PolicyReading, reason?: 'POLICY_MISSING' | 'POLICY_CHANGED' })
  | (SignedCheck & { expected: Verification, actual: Verification, reason?: 'SIGNATURE_INVALID' | 'HISTORY_CHANGED' })
  | { relation: 'same-deadline', field: string, textField: string,
      expected: { date: string, text: string, statedDate: string },
      actual: { date: string, text: string, statedDate: string | null },
      reason?: 'DEADLINE_REMOVED' | 'DEADLINE_CONFLICT' | 'DEADLINE_CHANGED' }
  | { relation: 'same-instant', field: string, toleranceMs?: number, expected: string, actual: string,
      expectedUTC: string, actualUTC: string, deltaHours: number, deltaMs: number }
  | { relation: 'weekday-date', field: string, textField: string,
      expected: { date: string, weekday: string }, actual: { date: string, weekday: string, text: string },
      reason?: 'DATE_MISMATCH' | 'WEEKDAY_MISMATCH' }
  | { relation: 'same-date', field: string, expected: string, actual: string, deltaDays: number }
  | ({ relation: 'same-price', amountField: string, unitField: string, currencyField?: string, toleranceCents?: number,
       expected: Money, actual: Money, expectedCents: string, actualCents: string } &
     ({ deltaCents: string, reason?: never } |
      { verdict: 'FAIL', reason: 'CURRENCY_CHANGED', deltaCents?: never }))
  | { relation: 'preserve-nonblank', field: string, baseline: string, expected: 'nonblank string',
      actual: { state: 'missing' } | { state: 'present' | 'blank' | 'empty', value: string } }
);
export interface Comparison { verdict: Verdict, checks: CheckResult[] }
export interface Read {
  artifact?: ArtifactReading | { error: string };
  bridgePolicy?: PolicyReading | { state: 'unknown' | 'unreadable', status?: number };
  effect: 'read';
  receipt: { action: string, requestId: string, status: 'succeeded', result: Record<string, unknown> };
}
type Reads = Record<'baseline' | 'candidate', Read>;
export type ReadDiagnostic = 'ACTION_NOT_VISIBLE' | 'EFFECT_NOT_READ' | 'NOT_BRIDGE' |
  'MANIFEST_NOT_LISTED' | 'FRONT_NOT_LISTED' | 'TOOLBOX_MISMATCH' | 'RESULT_ID_MISMATCH';
export type Report = { runId: string, startedUTC: string, runtime: string, caller: string } & (
  | ({ reads: Reads, comparison: Comparison, contract: Contract, contractSHA256: string,
       baseline: string, candidate: string } & ({ status: 'PASS', exit: 0 } | { status: 'FAIL', exit: 1 }))
  | { status: 'ERROR', exit: 2, reads: Partial<Reads>, error: { stage: string, message: string, cleanup?: string, diagnostic?: ReadDiagnostic, code?: "READ_TIMEOUT" | "RUN_CANCELLED" } }
);
export function validateContract(input: unknown): Contract;
export function compareResults(contract: Contract, baseline: unknown, candidate: unknown): Comparison;
export const maxConcurrency: 4;
export interface RunOptions {
  baseline: string, candidate: string, timeoutMs?: number;
  callerIPv6?: boolean; callerPort?: number; signal?: AbortSignal; onCaller?: (origin: string) => () => void | Promise<void>;
}
export function runContract(contract: Contract, options: RunOptions): Promise<Report>;
export type QueueCode = 'OK' | 'VIOLATION' | 'QUEUE_FULL' | 'QUEUE_CLOSED' | 'QUEUE_TIMEOUT'
  | 'QUEUE_CANCELLED' | 'RUN_CANCELLED' | 'READ_TIMEOUT' | 'CONFIGURATION'
  | 'READ_ERROR' | 'COMPARISON_ERROR' | 'RUNTIME_ERROR' | 'SDK_ERROR';
export interface QueueStats { waiting: number; running: number; closed: boolean }
export interface QueueEvent extends QueueStats {
  id: string;
  state: 'QUEUED' | 'RUNNING' | Report['status'];
  code?: QueueCode;
  waitMs: number;
  runMs: number;
}
export type QueueResult = QueueEvent & (
  | { state: 'PASS', exit: 0, code: 'OK', report: Extract<Report, {exit: 0}> }
  | { state: 'FAIL', exit: 1, code: 'VIOLATION', report: Extract<Report, {exit: 1}> }
  | { state: 'ERROR', exit: 2, code: Exclude<QueueCode, 'OK' | 'VIOLATION'>,
      report?: Extract<Report, {exit: 2}> }
);
export interface ContractQueue {
  run(contract: Contract, options: RunOptions & { queueTimeoutMs?: number }): Promise<QueueResult>;
  stats(): QueueStats;
  close(options?: { cancel?: boolean }): Promise<void>;
}
export function createContractQueue(options?: {
  concurrency?: number;
  capacity?: number;
  queueTimeoutMs?: number;
  onEvent?: (event: Readonly<QueueEvent>) => void;
}): ContractQueue;
