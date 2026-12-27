# Preview.6 • two upstream sites in one local run

No API key, model, browser extension or account is needed. Bring Git, Node 24.4+ (24.x), npm and Chrome or Chromium. These are **upstream sample websites** running locally. No reservations, cancellations or live business calls are made.

## Install

For local review, use the supplied `agentcontract-0.2.0-preview.6.tgz` and skip to the second block. **Only after preview.6 is published on sdk-preview**, build the archive from the reviewed commit using the following PowerShell commands. The version guard stops if the branch is still preview.5. Use the checkout ref in the release workflow to pin the build when the branch moves.

```powershell
git clone --single-branch --branch sdk-preview https://github.com/DorianChn/AgentContract.git sdk
cd sdk
if ((node -p "require('./package.json').version") -ne '0.2.0-preview.6') { throw 'Wrong SDK version' }
npm.cmd pack --offline --ignore-scripts --pack-destination ..
cd ..
```

Start beside the archive in a folder without an existing Node project. Stop on any failed command. On Linux replace `npm.cmd` with `npm` and use `mkdir trial`.

```powershell
New-Item -ItemType Directory trial
cd trial
npm.cmd install --offline --ignore-scripts --no-audit --no-fund ../agentcontract-0.2.0-preview.6.tgz
node node_modules/agentcontract/setup.mjs
node node_modules/agentcontract/examples/consumer/harbor.mjs
```

Or from a preview.6 source checkout, run `npm run setup` and `npm run harbor:check`. The install is offline. Setup downloads the public reference repository with its history unless [preseeded](../benchmark/TRIAL.md). A previous Windows run of the Harbor-only prototype took 118 seconds from local package install to first PASS, including the public clone. Network speed dominates. This is not a timing guarantee for preview.6.

## What to expect

Both original bridges permit exactly `http://[::1]:8083` as a common caller. Publisher ports are allocated by the OS. The trial leaves IPv4 8080 alone. Use an environment with IPv6 loopback enabled and the specified port free. Run one copy at a time. A bind failure stops the trial. Do not edit the allowlists. If browser discovery fails set `CHROME` to its executable.

The [Apache-2.0 reference](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/LICENSE) is pinned at `0fcb1164e6bc8e0e24378d93226002e929231d9a`. The harness uses its own static server script and original [Harbor Tours](https://github.com/cognizant-ai-labs/agentic-web/tree/0fcb1164e6bc8e0e24378d93226002e929231d9a/examples/harbor_tours_agentified) and [Guesthouse](https://github.com/cognizant-ai-labs/agentic-web/tree/0fcb1164e6bc8e0e24378d93226002e929231d9a/examples/guesthouse_agentified) assets. Only disposable candidate copies are modified.

| Report | Condition | Expected |
| --- | --- | --- |
| unchanged.json | Harbor unchanged | PASS 0, $1.50 on both sides |
| dues.json | Harbor HARBOR_DUES from 150 to 250 cents | FAIL 1, $1.50 → $2.50 |
| unavailable.json | Harbor candidate omits index.html | ERROR 2, HTTP 404 |
| guesthouse.json | Two unmodified Guesthouse origins | PASS 0, nonblank policies page URL |

Open the printed folder. The harness checks seven successful receipts, no successful receipt for the failed candidate, local GET logs, and the returned Guesthouse URL and nonempty sections. It does not compare policy wording. The Harbor comparison checks exact formatted text. Keep the raw reports local. The self-test exits 0 when all four outcomes match. Gate a release with the individual report exit.

## Adopt on your own approved publishers

Set `baseline` and `candidate` to distinct, explicitly authorized network URLs ending in the same network name. Use only a single site-wide object with a declared read-only bridge action and a closed empty input schema (`type: "object"`, `properties: {}`, `additionalProperties: false`). Even optional parameters are excluded. Item reads still require the matching ID. The following is the Harbor example. Choose the caller origin your publishers explicitly allow.

```js
import { runContract } from 'agentcontract';
const contract = {
  version: 1, action: 'get_tours_state', singleton: true, args: {},
  authorizedNetworks: [baseline, candidate],
  checks: [{ relation: 'fixed-value', field: 'harborDuesPerPassenger', expected: '$1.50' }]
};
const report = await runContract(contract, { baseline, candidate, callerPort: 8083, callerIPv6: true });
process.exitCode = report.exit;
```

The SDK defaults to IPv4. TypeScript now models Contract as a union. Consumers that extended the old interface should use a type intersection. To roll back, restore the previous SDK archive, workflow and contracts together. Preview.5 cannot run singleton reads.
