# Local browser endurance check

Use a source checkout with Node 24.4+ (24.x), Git, Chrome or Chromium and the pinned runtime from `npm run setup`. No model or account is used. The harness only creates its own loopback publishers. No target URL or action can be supplied.

```sh
npm run soak
npm run soak -- --jobs 18 --seconds 45 --concurrency 1
npm run soak -- --jobs 180 --seconds 60 --concurrency 4
```

The default is six jobs, 30 seconds and two slots. Limits are 1–300 jobs, 1–300 seconds and 1–4 concurrent browsers. The first limit reached stops admission. In-flight jobs finish and clean up, so wall time can exceed the requested duration. Low available memory (below 1 GiB) stops admission and fails the check. Ctrl+C requests cooperative cancellation. Use an otherwise idle machine with adequate memory. No CPU or memory quota is enforced.

The repeating cases expect an unchanged result, a real eight-hour violation, a disconnected publisher after the baseline, cancellation during candidate discovery, a 1 ms read timeout and an equivalent rewrite. The harness checks each outcome and keeps expected failures separate from its own exit status. It refuses unexpected verdicts, repeated receipt IDs, missing browser evidence, leftover profiles, occupied ports or a nonempty final queue. Port reuse is legal. Each job checks its caller and publisher ports on release. Debugging ports are checked once per retired profile at the next job completion. A later job may reuse a port. A concurrent bind by an unrelated process can still cause an inconclusive failure.

## Process tree

If Python 3 and psutil are already available, run this instead of the corresponding npm command. The wrapper launches the same driver once.

```sh
python scripts/measure.py --jobs 18 --seconds 45 --concurrency 1
python scripts/measure.py --jobs 180 --seconds 60 --concurrency 4
```

Read the printed `runs/soak-*` directory. All evidence stays local.

- `summary.json` includes job throughput, nearest-rank P50 and P95 of SDK run time in milliseconds, Node driver CPU in microseconds, driver RSS in bytes, observed profiles and cleanup checks. Job time includes startup and cleanup. Throughput counts all completed scenarios, including expected errors, and includes per-job port checks.
- `runs.json` lists individual outcomes, timing and receipt IDs. Numbered files contain the synthetic reports and served file paths.
- `tree.json` is available only with the Python wrapper. It samples the driver and its descendants at a target interval of 100 ms (see meanIntervalMs for actual cadence), excluding npm and the sampler. Child counts exclude the driver. RSS sums can double-count shared pages. CPU seconds sum the last observed user and system time per process. Short-lived children, peaks and final CPU increments can be missed. The wrapper checks observed descendants for up to five seconds after driver exit. It never kills processes by name. Investigate denied samples or surviving children before drawing conclusions.

Report duration, case mix, OS and browser version alongside metrics. The results describe this local workload, including intentional timeouts. They cannot establish long-term leak freedom or production capacity.
