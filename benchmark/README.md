# Three checks on the same shipping quotes

[Five-minute trial](TRIAL.md) · [Fixed inputs and expected outcomes](cases.json) · [Schema](quote.schema.json) · [Runner](run.mjs)

Pick the simplest check that expresses the requirement. To keep the tier fixed, use `quote.display === "Standard"` or a schema constant. To keep the same instant through a timezone rewrite, compare normalized timestamps. A browser framework can host either assertion. This experiment does not compare browser frameworks.

## Run locally

Use the preview.8 source checkout. The benchmark code and its dependencies are excluded from the SDK archive. After [setup](TRIAL.md), run from the repo root with Node 24 and a populated npm cache:

```sh
npm ci --prefix benchmark --offline --ignore-scripts --no-audit --no-fund
npm test --prefix benchmark
```

Use `npm.cmd` in PowerShell. The lockfile pins Ajv 8.17.1 and its four dependencies in this folder only. An empty cache blocks the offline benchmark. The SDK trial has no Ajv dependency. No account, model or external test endpoint is used. Open the printed folder for `summary.json` and one live report per case. A successful runner means the measurements completed and replay matched the SDK. It does not mean every check classified every case correctly.

## What the checks know

All cases start with the same synthetic quote. The hand-written expectations require the same product, instant and price, a nonblank desk and the literal tier Standard. A different product, fractional cent or impossible date is unjudgeable. The runner calls two loopback publishers through Chrome once per case, verifies both receipts against the fixtures, then replays the same result objects.

| Approach | Integration on existing results | Boundary |
| --- | --- | --- |
| Draft 7 schema | Compile once, validate both rows | Required fields, constants, patterns, unit-dependent precision. Timestamp pattern checks shape only. |
| Field equality | Compare the six named fields with strict equality | Any edit fails, including an allowed desk move. |
| SDK preview.4 | Supply authorized networks, ID and [three checks](../examples/quote/contract.json), then run the contract | Checks instant, price and desk presence. No tier assertion. Use an extra literal check for that requirement. |

## One Windows run

Node 24.22.1, Chrome 159.0.8154.110. Counts below apply only to these selected examples. Binary rejection on an unjudgeable input may be a useful release block, but does not classify it as ERROR. These three inputs are excluded from the first two columns.

| Check | False alarms / 4 allowed | Misses / 5 regressions | Other 3 inputs | Median replay per pair |
| --- | ---: | ---: | --- | ---: |
| Schema | 0 | 2 (later, price) | 2 rejected, bad date accepted | 0.55 µs |
| Field equality | 3 | 0 | 3 rejected | 0.05 µs |
| SDK | 0 | 1 (literal tier) | 3 ERROR | 14.53 µs |

The 12 shared live invocations took 13.22 s in total, including SDK process and browser lifecycle, discovery, reads and comparison. No separate browser time is charged to any replay method. Schema initialization took 16.21 ms. Replay times exclude fixture setup, browser work and disk I/O. Each case uses 20 warmups and five batches of 100 calls. The table reports the median of per-case batch medians. SDK replay includes validation and copying. Small timings are sensitive to JIT and scheduling. No production throughput or adoption is inferred.

## Local follow-up • fixed-value

The table above records the original Round 12 results. In this checkout run the same commands after setup without switching back to the old version. The runner now appends a fourth column, `withLiteral`. It adds an explicit fixed-value check for the known requirement that display must equal Standard. The original `sdk` column replays the unchanged three-check configuration on those same receipts using the current engine. It does not load an old binary. The JSON report for each live call contains the extended contract. The original cases, expected outcomes and Draft 7 schema are unchanged.

This is a targeted correction on a known dataset, not an estimate of unseen error rates. For separate boolean, integer, string and missing-field examples run `npm run literal:check` from the source root. A single direct equality assertion remains sufficient when only one literal matters.

After the benchmark dependency install, run `node benchmark/schema.mjs` from the repository root for strict schema compilation and runtime parity checks.

[Publisher version compatibility in real Chrome](UPSTREAM.md)
