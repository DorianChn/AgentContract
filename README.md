# AgentContract SDK 0.2.0-preview.8

**A ticket deadline moved from `08:30+08:00` to `08:30Z`. The timestamp is still valid. Sales close eight hours late.**

AgentContract runs the same read against two Open Agentic Web releases in Chrome. It checks deadlines, prices and whether a published pickup location disappears. It saves the receipts and gives CI an exit code.

**[Try the installed SDK on synthetic files](https://github.com/DorianChn/AgentContract/blob/fcdd03c0f661a20aeb94d49d6d6428720eea2b5f/docs/sdk.md#try-the-installed-package)** · [Independent trial report](https://github.com/DorianChn/AgentContract/blob/fcdd03c0f661a20aeb94d49d6d6428720eea2b5f/examples/consumer/artifact-field-report.md)

sajiky reports testing a public AIS Cross-check file with SDK `ac8a488` in a real browser against two isolated loopback publishers. All 23 outcomes matched expectations, with 46 read receipts. We have not reproduced this trial. It establishes no live-site integration, production deployment, external CI adoption or endorsement.

**Public preview.8 source.** See the [source-only integration guide](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/integrations/README.md) for Handshake and Ankommen.

[Try the 17-line CI gate](#try-it-in-your-github-repo) · [Try two official upstream examples](docs/harbor.md) · [Five-minute trial](benchmark/TRIAL.md) · [Prior release notes](docs/preview-5.md) · [Choosing a check](docs/choosing.md)

Use the SDK for authorized Open Agentic Web browser reads with matching IDs or a single site-wide record with no parameters. A plain JSON endpoint is insufficient. The [trial card](benchmark/TRIAL.md) covers a local archive. The compatibility matrix in `benchmark/UPSTREAM.md` is an optional source-only test.

## Five-minute SDK quickstart

Start in the supplied preview.8 source root with Git, Node 24.4+ (24.x), npm and Chrome or Chromium. Confirm the version below before running. No API key, account or npm install is needed. Setup normally downloads the pinned public runtime. For offline setup or a local tarball, use the [trial card](benchmark/TRIAL.md). The public main branch does not contain this candidate.

```powershell
node -p "require('./package.json').version"
npm.cmd run setup
npm.cmd run sdk:check
```

Expect `0.2.0-preview.8`. On Linux use `npm` instead of `npm.cmd`. Setup downloads a pinned runtime from GitHub and verifies it. If browser discovery fails, set `CHROME` to the executable. The example starts two synthetic shipping sites on loopback and reads each through Chrome. Open the printed `runs/quote-*` directory.

| Expected line | What happened | Report |
| --- | --- | --- |
| `equivalent PASS 0` | Same instant and price, pickup desk still present | `equivalent.json` |
| `drift FAIL 1` | Eight hours later, $1,484.01 more, blank desk | `drift.json` |
| `wrong-id ERROR 2` | Different SKU, comparison refused | `wrong-id.json` |

Inspect `reads.baseline.receipt` and `reads.candidate.receipt`, then `comparison.checks` or `error`. **The example exits 0 when all three outcomes match.** For a release gate, propagate the individual exit code as in [check.mjs](examples/consumer/check.mjs). Only use explicitly authorized, compatible read actions. [Share a redacted first-run report](docs/first-run-feedback.md).

To run the same **27 synthetic cases** as the standalone CI sample, use these commands after setup (Git Bash or PowerShell on Windows). All three use temporary loopback ports.

```sh
node examples/consumer/smoke.mjs
npm.cmd run compat:check
npm.cmd run literal:check
```

On Linux replace `npm.cmd` with `npm`. For additional signed receipt controls run `npm run signed:check` with loopback port 43174 free.

Run `npm.cmd run harbor:check` for the remaining four cases on the original Harbor Tours and Guesthouse sample sites. See the [quickstart](docs/harbor.md) for requirements.

## Copy the SDK smoke workflow

[Windows and Ubuntu CI](https://github.com/DorianChn/AgentContract/actions/runs/53102926583) verified the offline package for `fcdd03c` on both platforms. The separate 31-case compatibility test used the older SDK pin `262ca312`.

Copy [sdk-preview.yml](https://github.com/DorianChn/AgentContract/blob/fcdd03c0f661a20aeb94d49d6d6428720eea2b5f/.github/workflows/sdk-preview.yml) to `.github/workflows/sdk-preview.yml` on the default branch of a public test repo with Actions enabled. Choose **Actions → AgentContract SDK smoke → Run workflow**. Use standard hosted runners. No custom secrets or deployment.

In a manual consumer run, each job checks out only the pinned SDK, packs it and installs it offline in an empty consumer. Checkout and runtime setup need network access. Look for **26 unique browser receipts**, **16** and **12** across 27 cases on each OS, including [weekday labels](docs/sdk.md#weekday-labels), [written deadlines](docs/sdk.md#written-deadlines), [signed receipts](docs/sdk.md#signed-receipt-compatibility), [bridge policy](docs/sdk.md#bridge-permissions-policy) and [fixed values](docs/sdk.md#fixed-values). The final upstream step runs four more cases and verifies seven receipts. It requires IPv6 loopback port 8083. This tests local sample sites. It does not exercise your app. CLI reports remain at 0.1.0.

## Hosted demo and earlier release

The remaining sections describe the main project checkout. Workflow, site and test files are source-only. For an installed tarball, use the [trial card](benchmark/TRIAL.md).

[**Try the free demo**](https://agentcontract-judge-79059d8.pages.dev/) · [Run in your repo](#try-it-in-your-github-repo) · [Project CI](https://github.com/DorianChn/AgentContract/actions/workflows/agentcontract.yml) · [Sample results](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/demo-results.json)

Choose **Run equivalent rewrite** for two passes, then **Run real regression** for **+8 h** and **+$1,484.01**. The opening example is recorded. Wait for **Live browser run** and a verdict, then select **Save JSON** under **Run evidence**. No sign-in or API key needed.

**Bring your own read action** · After setup, run `npm run sdk:check` for two local shipping sites, one `get_quote` call per release and three checks on the same receipts. See the [Node and TypeScript SDK](docs/sdk.md) and [v1 JSON Schema](contract.schema.json).

Run `npm run quote:check` to check [calendar dates, multi-argument reads and currency changes](docs/sdk.md#calendar-dates-request-parameters-and-currency) in Chrome.

For larger batches, use the [bounded FIFO queue](docs/sdk.md#bounded-queue). Run `npm run queue:check` to exercise cancellation, overload and browser cleanup on loopback.
Run `npm run soak` for six loopback jobs or use the [endurance and process measurement guide](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/soak.md) for longer runs.

## Main branch local check (time and price)

No API key or `npm install` needed. Start in an empty directory with Git, Node 24.4+ (24.x) and Chrome or Chromium installed. In Windows PowerShell, use `npm.cmd` in place of `npm`.

```sh
git clone https://github.com/DorianChn/AgentContract.git
cd AgentContract
npm run setup
npm run gate -- equivalent
```

Expect two `AgentContract PASS` lines and exit **0**. Open the folder printed after `Evidence` for `deadline-equivalent.json`, `price-equivalent.json` and `summary.json`.

Setup fetches the pinned upstream repository into `.local/reference`. If browser discovery fails, set `CHROME` to the browser executable. The gate and `ci:verify` request two loopback ports per comparison and hold them through the browser reads. Concurrent runs can share a checkout. Each report records the actual caller and publisher URLs. Other commands still use fixed ports (8080 and 43170–43175 across the full suite).

## Try it in your GitHub repo

Test two synthetic releases on an Ubuntu runner. The [17-line caller](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/call-fixture.yml) checks deadlines and prices without checking out your application. No Node project or custom secrets are required.

1. In a test repo with Actions enabled and write access, copy the caller into a new `.github/workflows/agentcontract-trial.yml` on the [default branch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
2. Choose **Actions > AgentContract trial > Run workflow**. Keep `equivalent`. Open the contracts job and expand **Verify runtime and run the selected gate** for both verdicts.
3. Choose `shifted` to see a regression block the job or `unavailable` for a failed read. Both runs should be red. [Compare the four recorded jobs](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/fixture-gate.md).

Prefer an inline workflow? Use the [standalone template](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/agentcontract.yml) instead. To test the preview package, use [SDK smoke](#copy-the-sdk-smoke-workflow). For your own sites, see [authorized staging releases](#check-your-own-staging-releases).

### Expected gate results

| Workflow input | Local command | Exit | What the log shows |
| --- | --- | --- | --- |
| `equivalent` | `npm run gate -- equivalent` | 0 | PASS twice. Same instant and price in different formats. |
| `normal` | `npm run gate -- normal` | 0 | PASS twice. Both values are unchanged. |
| `shifted` | `npm run gate -- shifted` | 1 | FAIL twice. The deadline moves by +8 hours and the price by +148401 cents. |
| `unavailable` | `npm run gate -- unavailable` | 2 | ERROR twice. The candidate manifest returns HTTP 404. No business verdict. |

Both nonzero exits fail the gate step. **1** means a completed comparison violated the contract. **2** means the check could not finish, for example due to configuration, a timeout or a network error. The gate returns the higher of the two codes. For local checks, read `$?` in Bash or `$LASTEXITCODE` in PowerShell immediately after each command.

## Check for a lost pickup location

An unassigned order can omit its pickup desk. Once a buyer has one, an otherwise valid response that drops the field breaks the contract. Run `npm run pickup:verify` after setup for all seven cases. Run `npm run gate -- pickup missing` for a single failing gate (exit 1). The [pickup guide](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/pickup.md) covers the editable contract, raw evidence and the difference between missing, empty and JSON `null`.

Open the [live demo](https://agentcontract-judge-79059d8.pages.dev/) or run `npm run demo` and open [the local caller](http://127.0.0.1:43172/). Select **Pickup location** → **Field removed** → **Run pickup check**. Compare the request IDs under **Run evidence** and save the live JSON.

## Read the live evidence

Chrome tests on the public demo covered deadlines, prices and pickup locations. **Time & price** makes four live reads from [Orchid Box Office](https://agentcontract-orchid-79059d8.pages.dev/) on a second origin. **Pickup location** makes two. These tests used synthetic data and simulated tool selection. Local rules determine the verdict. Real model inference and external CI adoption remain unverified.

| Scenario | Deadline returned | Price returned | Decision |
| --- | --- | --- | --- |
| Unchanged | 08:30 +08:00 | 1,499 cents | Both pass |
| Equivalent rewrite | 00:30 UTC | 14.99 dollars | Both pass |
| Real regression | 08:30 UTC | 1,499 dollars | Block for +8 hours and +148,401 cents |

All three comparisons use the same product and event, Orchid 17, on 9 January 2027. The [partner checker](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/scripts/check_partner.mjs) checked network discovery and bridge availability. All four networks used for time and price returned exit 0 in the 13 December 2026 preflight. The checker reports the publisher's same-origin bridge redirect. The browser follows it. The [Stage 1 checker](https://github.com/cognizant-ai-labs/agentic-web/tree/287d599e180256b79786e30e5a435ef6de88050e/conformance) also drives the page. Its scripted mode can confirm the model interface while leaving partner calls and live inference untested. Use the browser receipts to check the actual reads. Formal judging remains unverified.

Expand **Inspect full receipts** to match the page to your download. A free live report has `source` set to `Live browser run` and `mode` set to `browser-mock`. In each `reports[].reads.candidate`, `execution.agents` shows `reader` and `store_reader`. The adjacent `receipt.result` holds the original answer.

For the local UI, start `npm run demo` and open [the caller](http://127.0.0.1:43172/). Optionally run `npm run demo:check` in another terminal. Stop the demo before running other checks.

## Run a single contract

For a self-contained price check, use `--fixture`. The two URLs select local examples. The CLI serves them on its own ports, so no separate store process is needed. Expect exit 1 and a difference of 148401 cents.

```sh
node cli.mjs --fixture --baseline http://127.0.0.1:43173/baseline/store --candidate http://127.0.0.1:43173/shifted/store --contract contracts/price.json --json -
```

Fixture mode accepts only the built-in store URLs listed in the contract. It keeps the file unchanged and records its hash in `templateSHA256`. The report's `contractSHA256` covers the effective contract with the assigned addresses.

With `--json -`, stdout contains JSON and stderr carries the human-readable summary. Omit the option to save a fresh report in `runs/`, or pass a new filename. Existing reports are never overwritten. Keep reports private if they contain sensitive responses.

### Check your own staging releases

**Remove `--fixture` for your own URLs.** The CLI defaults to the caller origin `http://127.0.0.1:43174` registered by your site. If that port is busy, it returns exit 2. For parallel runs, [register a temporary caller or select a different approved port](docs/sdk.md#concurrent-runs-and-cancellation). To exercise this path locally, start `npm run store` on port 43173, run the example above without `--fixture` in another terminal and stop the store with Ctrl+C.

Unversioned contracts support the Open Agentic Web browser bridge with `get_deadline(eventId)`, `get_price(productId)` or `get_pickup(orderId)`. For other approved `get_*` bridge actions, use [contract v1](docs/sdk.md). A plain JSON endpoint alone is insufficient.

1. Edit a copy of the [deadline](contracts/deadline.json), [price](contracts/price.json) or [pickup](contracts/pickup.json) contract. Specify the item ID and the exact baseline and candidate URLs in `authorizedNetworks`. Use only trusted read-only networks you own or have explicit permission to test.
2. Use canonical HTTPS network URLs or loopback HTTP, ending in the network name. Allow the CLI caller `http://127.0.0.1:43174` in your staging site's CORS, frame policy and bridge caller list. Only the hosted demo caller can invoke the fixture actions. The static build exposes the network descriptions, manifests and links for cross-origin discovery.
3. Expose the action through `actions.agentTools` and the front agent's matching `website_` toolbox. Set its effect to `read` and its availability to `bridge`. See the [fixture handlers](fixtures/store-actions.js) and [publisher setup](lib/store.mjs). Replace both URLs and the contract file in the command above.

For your own CI, use the [staging workflow](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/staging.yml) and [setup guide](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/staging.md). It runs the preview.8 CLI with your reviewed contract and two explicit network URLs. The fixture trial pins an earlier CLI that rejects v1 contracts. See [four hosted staging checks](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/staging.md#hosted-check-on-synthetic-sites).

## Verify or integrate

```sh
npm run example
npm test
npm run ci:verify
npm run sites:check
node scripts/check-interop.mjs
npm run byok:check
```

The first command runs the upstream guesthouse check. The deadline experiment and verification suite return 0 when the expected violations and errors are detected. For a release decision, run the CLI or a gate.

- `ci:verify` runs the pinned partner checker on both live URLs for each of six comparisons before the browser reads. It also checks a missing manifest, a timeout and a disallowed URL, then runs the seven [pickup cases](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/pickup.md).
- `sites:check` builds both sites on loopback and checks the time, price and pickup downloads against the rendered receipts and publisher files. It also verifies that disconnecting the publisher clears the prior result.
- `check-interop.mjs` checks the two-agent path, consent, private fields and five failure cases.
- `byok:check` generates an ephemeral test marker and substitutes a local provider only in memory. It verifies six comparisons, three downloads, credential isolation and 16 failure cases. No external inference or account is required.

[This repository's workflow](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/.github/workflows/agentcontract.yml) runs on pushes to `main`, pull requests targeting `main` and manual dispatch. [Run #1](https://github.com/DorianChn/AgentContract/actions/runs/49098301523) passed on commit [1fb9430](https://github.com/DorianChn/AgentContract/commit/1fb9430d644fc17b1bd2821d1e00c48619d46a9b) with synthetic sites on the Ubuntu runner. The final gate defaults to `equivalent`. Selecting `shifted` or `unavailable` manually should fail that step.

The [manual trial](#try-it-in-your-github-repo) skips the project test suite and runs only setup and the selected gate.

To reproduce the **Standalone trial** job, open [Actions → AgentContract](https://github.com/DorianChn/AgentContract/actions/workflows/agentcontract.yml), select **Run workflow** and keep `equivalent` selected. The job starts in an empty workspace, loads [the trial template](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/docs/agentcontract.yml) and its [test helper](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/.github/trial-smoke.mjs), then runs the pinned checkout and setup once. It checks all four choices against their expected exits and JSON reports. Only the test helper treats the expected exits 1 and 2 as successful checks. The copied workflow still fails on either exit.

## Optional model access

For optional provider access, choose **Use my OpenAI key (BYOK)** on the time and price tab. The only permitted external router is `https://api.openai.com/v1`. Select `gpt-4.1-mini` or `gpt-4.1` and review the cost notice. One scenario may send up to 16 model requests with synthetic instructions, tool definitions and results. Provider charges may apply. Cancel stops further work. A missing key, rejected request, timeout or unsupported tool call stops the comparison with **Execution error** and clears the previous report. Switch back to simulation explicitly.

A completed text response without a tool call can appear as a plain-text model reply. It stops the run with no verdict and never enters the receipts or JSON. Use this option only on a trusted copy. The page handles the credential in memory for one run and clears the field at launch. It saves no profile. The [transport guard](https://github.com/DorianChn/AgentContract/blob/f2bd05728d157e3565d30bde5da774cdf8841aef/web/provider.mjs) permits only the fixed chat completions endpoint and rejects redirects. Scripts on the caller origin and privileged browser extensions remain part of the trust boundary. Avoid password saving and sharing authenticated logs. The automated provider checks use a loopback provider double. **Real provider access, live inference and judge key compatibility remain unverified.**

## Scope

The [CLI reader](lib/probe.mjs) loads the caller graph, resolves the peer, verifies a shared read and executes it directly via the publisher bridge without model access. The [rules](lib/rules.mjs) compare whole-second timestamps with explicit offsets, or nonnegative amounts in cents and dollars using integer cents. Use decimal strings for high precision because JSON numbers may be rounded before comparison. Fractional cents, identity mismatches and unsupported values stop the run with exit 2. A declared read effect cannot guarantee that an untrusted handler is safe.

The synthetic cases cover three specific business rules. They give no estimate of real-world detection rates. This snapshot strips run metadata from the opening example and keeps only summarized preflight results. Live runs generate their own receipts. See [upstream versions and attribution](THIRD_PARTY.md).

## License

The original AgentContract code is available under the [MIT License](LICENSE). The separately downloaded Agentic Web runtime, tools and examples retain their [upstream terms and attribution](THIRD_PARTY.md).
