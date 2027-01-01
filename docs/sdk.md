# One read per release, multiple checks

Use Node 24.4+ (24.x), Git and Chrome or Chromium. From this checkout run:

```sh
npm run setup
npm run sdk:check
```

Setup fetches the pinned browser runtime if missing. No npm dependencies, API keys or model calls are needed. The [example](../examples/quote/run.mjs) starts two loopback publishers on separate OS-assigned ports and replaces only the two example network URLs. The example registers the exact OS-assigned caller origin for each run and removes it afterwards.

| Report in runs/quote-*/ | Expected exit | Evidence |
| --- | --- | --- |
| equivalent.json | 0 | Same instant, 1499 cents equals 14.99 dollars, desk A becomes B |
| drift.json | 1 | +8 hours, +148401 cents, blank desk |
| wrong-id.json | 2 | The second release returns another SKU. Both receipts are retained without a verdict. |

The example succeeds only if all three expected outcomes and the per-site read counts match. Its servers stop on completion. To inspect saved data offline from this checkout, substitute your report path:

```js
// replay.mjs
import { readFileSync } from 'node:fs';
import { validateContract, compareResults } from './sdk.mjs';

const { contract, reads } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const rule = validateContract(contract);
console.log(compareResults(rule, reads.baseline.receipt.result, reads.candidate.receipt.result));
```

Replay evaluates supplied data. It does not verify the origin or integrity of a saved file.

## Diagnose a rejected read

On ERROR (2), inspect `error.stage` and optional `error.diagnostic`.
For example, `candidate / FRONT_NOT_LISTED` means the selected front agent
does not list the website tool. Check the published network with its owner.
Keep the action disabled unless it is explicitly authorized and read-only.

| Diagnostic | First observed mismatch |
| --- | --- |
| ACTION_NOT_VISIBLE | No exact reference in the caller-visible catalog. The cause is unknown. |
| EFFECT_NOT_READ | The visible action's effect is not read. |
| NOT_BRIDGE | The visible action is not available through the bridge. |
| MANIFEST_NOT_LISTED | The action is absent from manifest actions.agentTools. |
| FRONT_NOT_LISTED | The front agent does not list the website tool. |
| TOOLBOX_MISMATCH | The corresponding tool lacks the exact toolbox binding. |
| RESULT_ID_MISMATCH | After both reads, a result does not echo the requested top-level ID. |

These codes are separate from timeout and cancellation codes in `error.code`.
Earlier network, configuration or runtime validation errors may have no diagnostic.
The first six checks stop before preparing that action. No extra discovery or retry occurs.
For support, share only the stage and diagnostic after review. Full reports may contain
URLs, arguments, returned values and upstream error text. Run
`node tests/access.integration.mjs` after setup for synthetic browser controls.

## Connect two authorized releases

Copy [contract.json](../examples/quote/contract.json). Replace both URLs with your exact network URLs, and map your action, ID and output fields. Follow the [bridge setup](../README.md#check-your-own-staging-releases) and compare the [example handler](../examples/quote/quote.js). Only run against trusted sites you control or have permission to test. Review the allowlist yourself. A site's read declaration cannot guarantee what its implementation does.

```sh
node cli.mjs --contract my.json --baseline http://127.0.0.1:43175/quotes --candidate http://127.0.0.1:43176/quotes --json -
```

The command assumes your publishers are running at the template URLs. Use `--contract -` for JSON on stdin. With `--json -`, stdout is JSON and progress goes to stderr. Reports contain inputs and raw responses. Do not include secrets.

The SDK ships as local ESM with [TypeScript declarations](../sdk.d.mts). Import the checkout by relative path, or use `agentcontract` inside the package or via a local workspace link. No registry release is required. An external consumer next to a checkout named AgentContract can use:

```js
import { readFileSync } from 'node:fs';
import { validateContract, runContract } from '../AgentContract/sdk.mjs';

try {
  const rule = validateContract(JSON.parse(readFileSync('my.json', 'utf8')));
  const [baseline, candidate] = rule.authorizedNetworks;
  const report = await runContract(rule, { baseline, candidate, timeoutMs: 15000 });
  console.log(JSON.stringify(report));
  process.exitCode = report.exit;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
```

- `validateContract` returns a detached v1 contract or throws. `compareResults` takes two raw result objects and returns an ordered comparison or throws on unusable data. Both work without setup.
- `runContract` starts the CLI in a child process and returns its report in memory. Match on `exit` for PASS (0), FAIL (1) or ERROR (2). Invalid SDK input, process launch or report transport failures can reject the promise. The timeout is per read, 1–25000 ms. Browser startup and cleanup take additional time.
- Every check must pass. A malformed comparison takes priority over any business failure. The CLI retains the original unversioned contracts and their single-result shape. The SDK accepts only version 1, independent of the CLI report version. The built-in `--fixture` option is for unversioned contracts.

## Contract v1

The [Draft 7 schema](../contract.schema.json) supports editor validation. Runtime checks also enforce canonical URL spelling and prevent field overlap within a check. Use plain JSON data only. Unknown properties, versions and relations are rejected. No expressions, callbacks or nested field paths are supported.

- One `get_` action with a letter after the prefix. Names start with an ASCII letter and contain up to 64 letters, digits or underscores in total. Field names exclude `constructor` and `prototype`. Normally both results must echo the designated nonblank string ID in `args`. For an authorized site-wide read with no input, explicitly set `singleton: true` and `args: {}`, omit `idField` and expect two object results. Both authorized URLs must end in the same network name, which must match each discovered network. Both actions must declare a closed empty object input schema without optional parameters. The offline comparator sees results only, so it cannot verify live metadata. See [the upstream walkthrough](harbor.md).
- At least two distinct canonical networks. Use HTTPS or HTTP on localhost or 127.0.0.1. No credentials, query or fragment. Neither target may share the caller origin. Only approved read actions exposed on the bridge and front agent are eligible.
- Supply 1–32 checks. `same-instant` requires whole seconds and an explicit offset or Z. `same-price` accepts cent or dollar, converts to exact integer cents and rejects fractional cents. Prefer decimal strings to avoid prior JSON number rounding. `preserve-nonblank` requires a nonblank baseline. Missing, empty and whitespace-only candidates fail. Null and wrong types are errors. A different nonblank string passes.

## Calendar dates, request parameters and currency

Run `npm run quote:check` in a checkout with port 43174 free. Twenty-five browser comparisons use synthetic shipping data on two loopback publishers. The [standalone consumer](../examples/consumer/check.mjs) imports only the installed package. Copy it and [contract.json](../examples/consumer/contract.json) into a separate project, install the local tarball as described below, configure the two approved network URLs and run `node check.mjs`. The two publishers must be running and allow the registered caller. The example prints the report and forwards exit 0, 1 or 2.

- Use `same-date` for exact Gregorian YYYY-MM-DD values. Invalid dates, timestamps and mixed formats are errors. The signed `deltaDays` counts calendar boundaries, independent of the host time zone. Use `same-instant` for timestamp equivalence. Neither rule extracts dates or weekdays from prose.
- For parameterized reads without `idField`, keep the original single nonblank string argument. With `idField`, name the nonblank string identifier echoed in both results. Supply 1–16 named arguments including that ID. Additional values may be strings, booleans or safe integers. No arrays or nested objects. Keys are serialized in ASCII order. The CLI digest still covers the original input bytes. Only the ID must be echoed. Review both raw receipts when checking other inputs.
- Add `currencyField` to `same-price` to require matching currency codes. A USD to CAD change fails even at equal nominal amounts. Both codes are recorded, with reason `CURRENCY_CHANGED` and no cross-currency delta. Missing, lowercase or unknown codes are errors. Codes use the host Node Intl currency list excluding XXX and XTS. Pin Node and ICU for repeatability. This rule still assumes cent/dollar units and does no FX conversion. Without this mapping the old nominal comparison ignores currency, including changes between USD and CAD.

The schema checks structure. The runtime enforces the link between idField and a nonblank argument, field separation and valid result values. Use trusted read-only publishers only.

## Weekday labels

Add this optional check to a v1 contract. Keep `same-date` to also detect an internally consistent move to a different day.

```json
[
  { "relation": "same-date", "field": "expiresAt" },
  { "relation": "weekday-date", "field": "expiresAt", "textField": "display" }
]
```

Each release must supply a Gregorian YYYY-MM-DD field and one complete English label such as `Thu, Jan 21, 2027` or `Thursday, January 21, 2027`. Use full names or their first three letters, case-insensitive, a one- or two-digit day, a four-digit year and the punctuation and single spaces shown. Both fields must be distinct from each other and the ID. Local time zones do not affect the result.

A valid candidate label naming another day returns DATE_MISMATCH first. For the same day, a contradictory weekday returns WEEKDAY_MISMATCH. Both are violations (1). A contradictory baseline, missing or malformed label, impossible date or unsupported grammar gives a comparison error (2, queue COMPARISON_ERROR). Prose, multiple dates, localized names and relative deadlines are outside this grammar. A missing field rejected earlier by the publisher can instead cause a read error (2).

## Written deadlines

Use this v1 check when one date field and one English label express the same release deadline.

```json
{ "relation": "same-deadline", "field": "expiresAt", "textField": "display" }
```

Both fields are required. The ISO date is a Gregorian calendar day. The label must match one complete form below, case-insensitive with single spaces. No clock, locale or model is consulted.

| Label | Interpretation |
| --- | --- |
| By the end of January | Last day of that month in the same response's ISO year |
| By the end of January 2027 | Last day of the named month and year |
| By 2027-01-31 | Exact calendar day |
| No deadline | Explicit removal, allowed only as evidence of a candidate violation |

Use full English month names. The baseline must state an actual deadline matching its field. A candidate saying No deadline gives DEADLINE_REMOVED. A different stated day from its field gives DEADLINE_CONFLICT. A consistent date change from the baseline gives DEADLINE_CHANGED. These return 1 in that order of precedence. The report includes raw text, field date and normalized statedDate (null on explicit removal).

Missing fields, blank text, timestamps, impossible dates, a contradictory baseline, ranges, qualifiers and arbitrary prose return 2. A publisher can reject malformed data before comparison. A day-level match makes no assertion about cut-off times, time zones or legal interpretation. Keep the legacy rules for other field types.

## Concurrent runs and cancellation

Run `npm run parallel:check` from a source checkout for two batches of four isolated browsers. See [the test](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/tests/parallel.integration.mjs) and [shipping example](../examples/quote/run.mjs) for working publishers.

```js
// Each job has its own pair of controlled publishers.
const controller = new AbortController();
const pending = runContract(rule, {
  baseline, candidate, signal: controller.signal,
  onCaller(origin) {
    // Your fixture updates CORS, frame ancestors and bridge callerOrigins together.
    return pair.allowTemporarily(origin); // synchronous registration, returns cleanup
  }
});
// Call controller.abort() to cancel this job.
const report = await pending;
```

- The SDK accepts four active jobs per loaded module (`maxConcurrency`). A fifth rejects with RangeError without launching a child. Bound your own queue across processes. Every live job uses a CLI process and a separate Chrome with a temporary profile and an OS-assigned debugging port.
- With `onCaller`, the caller also binds an OS-assigned loopback port. The SDK invokes this trusted application hook after binding and before browsing. Return a cleanup function, which may be async. The SDK awaits cleanup after child exit. Registration must finish within 10 seconds and undo any partial changes if it throws. Keep grants local, temporary and specific to that job. Never allow arbitrary localhost origins.
- Without the hook the default stays 43174 for existing static policies. Choose a preauthorized port per job using `callerPort` or CLI `--caller-port` (1–65535). Zero requests OS assignment and only works if the publisher can authorize that exact origin. Port conflicts return 2. Built-in `--fixture` already allocates both ports and rejects overrides.
- A pre-aborted signal rejects before startup. During a run, abort requests cooperative shutdown. Browser startup and cleanup can delay completion. A cancelled read returns ERROR 2 and preserves completed receipts. Cancellation cannot undo a completed operation. Hook or cleanup exceptions reject the SDK promise. Independent CLI processes have no shared limit.

## Bounded queue

Use `createContractQueue` when you have more jobs than browser slots. Run `npm run queue:check` in the checkout for a complete loopback example. The following assumes each job supplies a trusted contract and run options for its own publisher pair. For parallel jobs use distinct preauthorized caller ports or use `onCaller` as shown above.

```js
import { createContractQueue } from 'agentcontract';

export async function checkReleases(jobs) {
  const queue = createContractQueue({
    concurrency: 2, capacity: 16, queueTimeoutMs: 30000,
    onEvent({ id, state, code, waiting, running, waitMs, runMs }) {
      console.log({ id, state, code, waiting, running, waitMs, runMs });
    }
  });
  try {
    const results = await Promise.all(jobs.map(({ rule, options }) => queue.run(rule, options)));
    process.exitCode = Math.max(0, ...results.map(result => result.exit));
    return results;
  } finally {
    await queue.close({ cancel: true });
  }
}
```

- Defaults are 4 active jobs (1–4), 32 waiting jobs (0–1024), and 60,000 ms to start. Override `queueTimeoutMs` per run (1–2147483647). Capacity zero admits only immediate starts. Each SDK module shares four slots between direct calls and all its queues. Eligible jobs start in submission order. A saturated queue cannot block another queue with capacity. No automatic retries.
- `queue.stats()` returns waiting and running counts and the closed flag. `close()` stops admission and drains accepted jobs. `close({ cancel: true })` also removes waiters and signals running jobs. Both await release of slots including publisher cleanup. A hanging application cleanup can delay shutdown. Use a separate AbortSignal per job to cancel individually.
- `run` resolves with a local UUID, final state, code, exit, timings and the CLI report when available. Invalid contracts or SDK options reject before admission. SDK invocation or hook failures produce SDK_ERROR without a report. The direct API retains its original rejection behavior.
- Optional events are frozen snapshots for QUEUED, RUNNING and terminal PASS, FAIL or ERROR. Rejected admission emits only a terminal event. Monotonic waitMs covers time before dispatch. runMs includes process startup, browser work and cleanup. Events exclude network URLs, inputs, raw errors and receipts. No telemetry is transmitted. Observer failures are ignored and observers are not awaited. Keep them fast. Treat returned reports as private.

| Exit | Code | Meaning |
| --- | --- | --- |
| 0 | OK | All checks passed |
| 1 | VIOLATION | A business check failed |
| 2 | QUEUE_FULL, QUEUE_CLOSED, QUEUE_TIMEOUT, QUEUE_CANCELLED | No browser started |
| 2 | READ_TIMEOUT, RUN_CANCELLED | A read timed out or a running job was cancelled |
| 2 | CONFIGURATION, READ_ERROR, COMPARISON_ERROR, RUNTIME_ERROR, SDK_ERROR | No reliable business verdict |

## Local package

### Verify the current source commit

From a clean source checkout with Git, Node 24.4+ (24.x) and npm, run `npm run --silent pack:verify` (Windows PowerShell: `npm.cmd run --silent pack:verify`). Save stdout outside the checkout, for example `> ../pack-report.json`. Trust the JSON only on exit 0. Dirty or untracked files stop verification.

This packs the working tree offline, installs in a disposable consumer with lifecycle scripts disabled, compares each installed package file to the captured Git commit and runs the installed-file checker. The JSON records the commit, tree, tool versions, archive SHA-256 and per-file SHA-256. Compare tarballs under the same toolchain. The archive is temporary. No Chrome or runtime download is needed. This checks packaging only. The consumer workflow tests its separately pinned revision.

### Keep a local archive

From the source root, use a new directory for the archive and its consumer. These commands check the installed files before runtime setup. On Windows PowerShell use `npm.cmd` for `npm`.

```sh
mkdir trial
npm pack --offline --ignore-scripts --pack-destination trial
cd trial
node -e "require('node:fs').writeFileSync('package.json', JSON.stringify({private:true,type:'module'}), {flag:'wx'})"
npm install --offline --ignore-scripts --no-audit --no-fund ./agentcontract-0.2.0-preview.8.tgz
node ../scripts/check-installed.mjs node_modules/agentcontract
```

The checker lives in the source checkout. If you only have the archive, follow the [trial card](../benchmark/TRIAL.md).

 Import `agentcontract` from ESM or use the installed agentcontract binary. The tarball includes SDK, CLI, fixtures and notices. Live reads still require Chrome and the pinned Git checkout under the installed package. Run `node node_modules/agentcontract/setup.mjs` with network access or preseed its `.local/reference` from a verified local copy before running setup. Reinstallation may discard that cache. Offline comparisons require neither Chrome nor the checkout.

## Signed receipt compatibility

Run `npm run signed:check` after setup (keep loopback port 43174 free). The eight CLI comparisons use two local publishers, Chrome and [fixed public fixtures](../examples/quote/signed.json). The example tests the application's signed data inside the action result. It does not authenticate the browser transport receipt or invoke a site's own verifier.

Copy the fixture's `history` object into a v1 contract's `checks`. Set `field` and `signatureField` to two distinct top-level result fields. Both must contain canonical unpadded base64url strings. The first decodes to 1–65536 original bytes, the second to a 64-byte detached signature. Pin the trusted 32-byte Ed25519 public key (base64url JWK x) in `publicKey` independently of the responses. Never supply a private key. Node [verify](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoverifyalgorithm-data-key-signature-callback) checks plain [Ed25519](https://www.rfc-editor.org/rfc/rfc8032) over those exact bytes without any JSON or text normalization.

- `mode: "history"` requires `sha256`, the lowercase hex SHA-256 of the archived body bytes from before release. Keep this pin under review. Both signatures must verify, both bodies must match the pin and the candidate signature must equal the baseline signature.
- `mode: "current"` forbids the digest pin. Both signatures must verify, but content may change. For an old receipt and a new one in the same response, use separate field pairs and both checks. Current mode alone cannot prove history, freshness, identity binding or replay resistance.
- An invalid candidate signature yields FAIL 1 (`SIGNATURE_INVALID`). A verified rewrite of history yields FAIL 1 (`HISTORY_CHANGED`). Inspect both digests even if verification failed. A missing or malformed field, invalid baseline, pin mismatch on the baseline or unsupported configuration yields ERROR 2. The test harness expects these outcomes and exits 0 when all match.

This is a project-specific data mapping. It does not implement JWS, DSSE, certificate validation, key rotation or any particular issuer's receipt format. The fixtures contain only synthetic messages, signatures, a public key and a digest. Reports include the original action responses. Use non-sensitive fixtures and keep reports private.

## Bridge Permissions-Policy

After setup run `npm run compat:check`. The example combines signed data and a browser-only check. To add the check, copy a stable, reviewed value from your own deployment configuration into the contract:

```json
{ "relation": "bridge-permissions-policy", "expected": "camera=(), microphone=()" }
```

Enable only on authorized networks where the read action uses exactly the same publisher origin's `/bridge/action-bridge.html`. After a successful action, the browser makes one additional GET to that fixed bridge per release. Credentials, referrer, redirects and cache reuse are disabled. The policy is observed on this separate fetch, not captured from the iframe navigation. There is no arbitrary URL or header option.

The publisher must allow the specific caller origin via CORS. To make absence distinguishable from filtering, return this exposure list even when the policy itself is absent:

```http
Access-Control-Expose-Headers: Permissions-Policy, Access-Control-Expose-Headers
```

Look at `reads.baseline.bridgePolicy` and `reads.candidate.bridgePolicy`. A readable baseline must match the expected string. Comparison uses the exact browser-visible value after Fetch header processing. A changed value or confirmed absence on the candidate is FAIL 1. Unknown exposure, denied reads, non-200 responses and an unusable baseline are ERROR 2. A visible matching value is PASS 0. Offline `compareResults` cannot establish browser evidence and rejects this check.

This compares a declared literal. It does not read your configuration file, parse policy semantics, evaluate browser enforcement, inspect other pages or assess overall security. See [Fetch response filtering](https://fetch.spec.whatwg.org/#concept-filtered-response-cors) and [Permissions-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy).

## Fixed values

Append an explicit literal to a v1 contract's checks. For example, keep the service tier while allowing a price rewrite:

```json
[
  { "relation": "same-price", "amountField": "fee", "unitField": "currencyUnit" },
  { "relation": "fixed-value", "field": "display", "expected": "Standard" }
]
```

Only an own, flat field is allowed. Use the usual v1 field names, excluding the ID and Object prototype names. No paths, accessors or code. Expected values and comparable data are JSON strings, booleans, null or safe integers (±9007199254740991). Comparison uses parsed JS values with strict equality. No trimming, case folding, Unicode normalization or coercion. Zero and negative zero compare equal. JSON numeric precision lost before comparison cannot be recovered. Use strings for exact decimal text.

| Condition | Result |
| --- | --- |
| Both sides match the declaration | PASS 0 |
| Candidate key missing, even for expected null | FAIL 1, FIELD_MISSING |
| Present but different supported value or type, including null | FAIL 1, VALUE_CHANGED |
| Baseline missing or different, unknown rule, invalid config, array, object, unsafe or fractional number | ERROR 2 |

A missing candidate has `actual.state = "missing"`. A present one includes `actual.value`, including explicit null. A comparison error stops the entire comparison, even if another check failed. A publisher may reject invalid output earlier in the runtime, which is also ERROR. Only assert public test values because reports contain the contract and responses.

Run `npm run literal:check` after setup. It uses two local synthetic publishers and checks strings, booleans, integers, absence, an inconsistent baseline and simultaneous drift. The null and unsupported-type cases use offline SDK tests because these quote fixtures declare typed fields.

Use `callerIPv6: true` with `callerPort` (CLI `--caller-ipv6 --caller-port 8083`) only for an explicitly permitted IPv6 loopback caller. The default remains IPv4. This does not change the publisher URL allowlist.

## Pin a small release file

[Read an external developer report on nested artifact paths](../examples/consumer/artifact-field-report.md) for a separate loopback trial of commit `ac8a488`.

### Try the installed package

With Git, Node 24.4+ (24.x), Chrome and the reviewed archive in an empty consumer directory, use the offline steps below. Replace the placeholder with a trusted **local** runtime Git checkout containing its tags and history. Skip the two Git commands if the installed runtime is already seeded. Stop on any error. Do not run setup with an absent checkout when offline.

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./agentcontract-0.2.0-preview.8.tgz
git clone --no-hardlinks --no-checkout -c core.autocrlf=false "<local-runtime-checkout>" node_modules/agentcontract/.local/reference
git -C node_modules/agentcontract/.local/reference switch --detach 0fcb1164e6bc8e0e24378d93226002e929231d9a
node node_modules/agentcontract/setup.mjs
node node_modules/agentcontract/examples/consumer/artifact.mjs
```

Use `npm.cmd` in Windows PowerShell. The [example](../examples/consumer/artifact.mjs) starts two temporary loopback publishers and reads a synthetic shipping label at `archive/labels/sample.bin`. No key or live service is needed. The three expected results are listed below.

- `original PASS 0` for the reviewed four bytes.
- `replaced FAIL 1 PIN_MISMATCH` when both the bytes and declaration change under version 1.0.
- `undeclared ERROR 2` when the digest is missing. The candidate file is skipped.

Inspect the three JSON reports in the printed directory. Six distinct receipts cover metadata reads. The five file downloads are separate observations. The example exits 0 when all three expectations match. In release CI, propagate the individual report's exit code.

### Configure your own authorized read

Use one optional `artifact-sha256` check with a trusted read action returning the usual ID plus top-level strings `version` and `sha256`. Verify the original file independently before release and review its pin in source control. Never generate the pin from the candidate under test. Grant read access to the exact file on both authorized origins before enabling the check.

```json
{
  "relation": "artifact-sha256",
  "file": "sample.bin",
  "version": "1.0",
  "sha256": "d0585d080e1306012af277c93878dfdff7c00b3e8602893d8361bbcc6e8a791c",
  "next": {
    "version": "1.1",
    "sha256": "6d7cb2eb3abf5ac8ad8d17b5ced733ceb47bc71dcf46dd99602bdb89588d4a0d"
  }
}
```

These pins cover the synthetic bytes `00 0d 0a ff` and `00 0d 0a fe`. Remove `next` to recognize only 1.0. Versions are exact labels. An optional distinct reviewed version is also allowed, with its own digest. This does not enforce an upgrade or track previously released versions automatically.

Choose exactly one location for both releases. The original `"file": "sample.bin"` requests `/artifacts/sample.bin`. To use a different directory, replace that property with `"path": "archive/files/release-0.5/skills/cross-check/SKILL.md"` and review the pin for those bytes. Chrome prepends a slash and uses each authorized network's origin, independent of the network pathname. A returned URL is ignored. The same path must exist on both releases.

Use 1–8 slash-separated tokens without a leading slash. Empty segments, dot segments, percent escapes, backslashes, query strings, fragments and full URLs are rejected before discovery. TypeScript checks the choice of property. Runtime validation checks the string itself. Path, file and version tokens start with an ASCII letter or digit and contain at most 64 ASCII letters, digits, dots, underscores or hyphens. Use 64 lowercase hex digits for SHA-256. The GET omits credentials and referrer, rejects redirects and requires readable CORS and HTTP 200. The check hashes up to 1 MiB of decoded response bytes in memory with a three-second fetch timeout, subject to the overall read timeout. This limits processed data, not wire traffic. It never executes or saves the file.

- PASS 0 requires the live baseline declaration and bytes to match the reviewed original and the candidate to match its reviewed version.
- FAIL 1 reports DIGEST_MISMATCH for bytes differing from the declaration or PIN_MISMATCH when both changed together.
- ERROR 2 covers unverified baselines, unknown versions, missing or malformed metadata, failed reads and limits. Metadata-only `compareResults` cannot verify this check.

Inspect `reads.baseline.artifact` and `reads.candidate.artifact` alongside the action receipts. The download is a separate observation, not a signed receipt or an atomic snapshot. From a prepared source checkout run `node tests/artifact.integration.mjs` for the two-origin controls. The test exits zero when expected failures are observed.

## Allow a bounded difference

Version 1 checks default to exact equality. Opt in per check only for differences the caller can accept. For example, these checks allow up to two seconds and two cents in either direction, including the boundary.

```json
[
  { "relation": "same-instant", "field": "expiresAt", "toleranceMs": 2000 },
  { "relation": "same-price", "amountField": "fee", "unitField": "currencyUnit", "currencyField": "currency", "toleranceCents": 2 }
]
```

- `toleranceMs` is an integer from 0 to 3,600,000. Timestamps still require whole seconds and explicit offsets. A 999 ms limit cannot admit a one-second difference. Equivalent offsets produce zero difference.
- `toleranceCents` is an integer from 0 to 100. A positive limit requires `currencyField`. Matching codes are mandatory for tolerance. A currency change fails without a price delta. Missing or unsupported currency evidence, invalid units and fractional cents produce errors. Omitting the currency mapping retains the strict nominal comparison for older contracts.
- Limits are absolute, never percentages. Reports preserve signed deltas even on PASS. Every check must pass. Malformed evidence returns ERROR 2. Invalid contracts are rejected before reading either site.

Compare against a reviewed baseline. Replacing it after every small change can hide cumulative drift. From a prepared source checkout, run `node tests/tolerance.integration.mjs` to exercise the boundaries on two loopback publishers. The self-test exits zero when the expected PASS, FAIL and ERROR results match.
