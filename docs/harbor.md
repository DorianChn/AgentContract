# Try an upstream read in five minutes

This local candidate adds an explicit zero-argument contract. Public AgentContract [preview.5](https://github.com/DorianChn/AgentContract/tree/8c2ad951222cdf49df14677d7615596cd5d3b65f) requires an echoed ID and rejects this example before opening a browser. Use the reviewed **0.2.0-preview.6-local.15** archive. No registry release is assumed.

## Run in a new folder

Bring Node 24.4+ (24.x), npm, Git and an installed Chrome or Chromium. Leave loopback port 8080 free. The official bridge allows that exact caller. If another process uses the port, stop the trial. Do not broaden the site's allowlist. Use only a trusted local checkout. No account, API key, model or browser extension is needed.

Place the reviewed tarball alone in an empty directory. From PowerShell run:

```powershell
npm.cmd install --offline --ignore-scripts --no-audit --no-fund ./agentcontract-0.2.0-preview.6-local.15.tgz
node node_modules/agentcontract/setup.mjs
node node_modules/agentcontract/examples/consumer/harbor.mjs
```

Use `npm` instead of `npm.cmd` on Linux. The first command installs locally. Setup clones the public reference repository and checks its revision, history and runtime files. This step needs GitHub network access unless you already placed a clean checkout at `node_modules/agentcontract/.local/reference` with its tags and pinned HEAD. Browser tests run only on loopback. If discovery fails set `CHROME` to the browser executable. From a source checkout of this candidate use `npm run setup` then `npm run harbor:check`.

## Inspect the evidence

Open the printed `runs/harbor-*` folder. The baseline is Cognizant's unmodified [Harbor Tours](https://github.com/cognizant-ai-labs/agentic-web/tree/0fcb1164e6bc8e0e24378d93226002e929231d9a/examples/harbor_tours_agentified) at `0fcb1164e6bc8e0e24378d93226002e929231d9a` ([Apache-2.0](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/LICENSE)). The checkout stays clean. The harness starts the upstream static server on separate loopback ports and prepares disposable candidate copies.

| Report | Only change in the candidate | Expected outcome |
| --- | --- | --- |
| unchanged.json | None | PASS 0, both show $1.50 |
| dues.json | Change HARBOR_DUES in js/tour-data.js from 150 to 250 cents | FAIL 1, $1.50 → $2.50 |
| unavailable.json | Omit index.html while keeping discovery and the bridge available | ERROR 2, candidate page fetch returns 404 |

The [bridge](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/examples/harbor_tours_agentified/bridge/bridge-actions.js) publishes a site-wide read with an empty input schema. The harness uses the following v1 fields plus the two exact local network URLs it starts in `authorizedNetworks`:

```json
{
  "version": 1,
  "action": "get_tours_state",
  "singleton": true,
  "args": {},
  "checks": [{"relation":"fixed-value","field":"harborDuesPerPassenger","expected":"$1.50"}]
}
```

Call `runContract(contract, { baseline, candidate, callerPort: 8080 })`. Only use this mode for a single site-wide object. No item ID is inferred. Parameterized actions still require ID matching and cannot opt out. The check compares the formatted string exactly, so a harmless formatting change can also fail. It does not validate the whole catalog or exercise booking, cancellation or live business services.

Read `reads.baseline.receipt` and `reads.candidate.receipt` for action, request ID and payload. There are five successful receipts across three comparisons. The failed page read has no successful candidate receipt. The JSONL logs show the local HTTP requests. Keep raw results local. The harness exits 0 only when the three expected outcomes and evidence checks match. A release gate should propagate the individual report exit instead.
