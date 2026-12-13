# AgentContract v0.1

**A ticket deadline moved from `08:30+08:00` to `08:30Z`. The timestamp is still valid. Sales close eight hours late.**

AgentContract runs the same read against two Open Agentic Web releases in Chrome. It checks the returned deadline and price, saves the receipts and gives CI an exit code.

[**Try the free demo**](https://agentcontract-judge-79059d8.pages.dev/) · [GitHub Actions #1 passed](https://github.com/DorianChn/AgentContract/actions/runs/49098301523) · [Sample results](docs/demo-results.json)

Choose **Run equivalent rewrite** for two passes, then **Run real regression** for **+8 h** and **+$1,484.01**. The opening example is recorded. Wait for **Live browser run** and a verdict, then select **Save JSON** under **Run evidence**. No sign-in or API key needed.

## Five-minute local check

Start in an empty directory with Git, Node 24.4+ (24.x) and Chrome or Chromium installed. In Windows PowerShell, use `npm.cmd` in place of `npm`.

```sh
git clone https://github.com/DorianChn/AgentContract.git
cd AgentContract
npm run setup
npm run gate -- equivalent
```

Expect two `AgentContract PASS` lines and exit **0**. Open the folder printed after `Evidence` for `deadline-equivalent.json`, `price-equivalent.json` and `summary.json`.

Setup fetches the pinned upstream repository into `.local/reference`. There is no npm install step. If browser discovery fails, set `CHROME` to the browser executable. Each gate starts and stops its own local fixtures. Keep ports 43173–43174 free for the gate and 8080 and 43170–43175 free for the full suite.

### Try a release that should fail

Run the following checks separately. The first catches two changed values. The second demonstrates an incomplete check.

| Command | Expected exit | Meaning |
| --- | --- | --- |
| `npm run gate -- shifted` | 1 | Both comparisons finish. The deadline and price violate the contracts. |
| `npm run gate -- unavailable` | 2 | The candidate manifest is missing. There is no business verdict. |

The gate returns the higher of the two contract exit codes. Check `$?` in Bash or `$LASTEXITCODE` in PowerShell immediately after each command.

## Read the live evidence

The default mode simulates tool selection. Each click still makes four live reads from [Orchid Box Office](https://agentcontract-orchid-79059d8.pages.dev/) on a second origin. The two releases use synthetic data. Only the returned values determine the verdict.

| Scenario | Deadline returned | Price returned | Decision |
| --- | --- | --- | --- |
| Unchanged | 08:30 +08:00 | 1,499 cents | Both pass |
| Equivalent rewrite | 00:30 UTC | 14.99 dollars | Both pass |
| Real regression | 08:30 UTC | 1,499 dollars | Block for +8 hours and +148,401 cents |

All three comparisons use the same product and event, Orchid 17, on 9 January 2027. The [partner checker](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/scripts/check_partner.mjs) checked network discovery and bridge availability. All four public networks returned exit 0 in the 13 December 2026 preflight. The checker reports the publisher's same-origin bridge redirect. The browser follows it. Formal competition validation remains unverified.

Expand **Inspect full receipts** to match the page to your download. A free live report has `source` set to `Live browser run` and `mode` set to `browser-mock`. In each `reports[].reads.candidate`, `execution.agents` shows `reader` and `store_reader`. The adjacent `receipt.result` holds the original answer.

For the local UI, start `npm run demo` and open [the caller](http://127.0.0.1:43172/). Optionally run `npm run demo:check` in another terminal. Stop the demo before running other checks.

## Run a single contract

Start `npm run store`. In a second terminal, run this command. Expect exit 1 and an exact difference of 148401 cents. Stop the store with Ctrl+C when finished.

```sh
node cli.mjs --baseline http://127.0.0.1:43173/baseline/store --candidate http://127.0.0.1:43173/shifted/store --contract contracts/price.json --json -
```

With `--json -`, stdout contains JSON and stderr carries the human-readable summary. Omit the option to save a fresh report in `runs/`, or pass a new filename. Existing reports are never overwritten. Keep reports private if they contain sensitive responses.

1. Edit a copy of the [deadline](contracts/deadline.json) or [price](contracts/price.json) contract. Specify the item ID and the exact baseline and candidate URLs in `authorizedNetworks`. Use only trusted read-only networks you own or have explicit permission to test.
2. Use canonical HTTPS network URLs or loopback HTTP, ending in the network name. Allow the CLI caller `http://127.0.0.1:43174` in your staging site's CORS, frame policy and bridge caller list. The public fixture publisher allows only the hosted demo caller.
3. Expose the action through `actions.agentTools` and the front agent's matching `website_` toolbox. Set its effect to `read` and its availability to `bridge`. See the [fixture handlers](fixtures/store-actions.js) and [publisher setup](lib/store.mjs). Replace both URLs and the contract file in the command above.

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

- `sites:check` builds both sites on loopback and checks all three downloads against the rendered receipts and publisher files.
- `check-interop.mjs` checks the two-agent path, consent, private fields and five failure cases.
- `byok:check` generates an ephemeral test marker and substitutes a local provider only in memory. It verifies six comparisons, three downloads, credential isolation and 16 failure cases. No external inference or account is required.

[This repository's workflow](.github/workflows/agentcontract.yml) runs on pushes to `main`, pull requests targeting `main` and manual dispatch. [Run #1](https://github.com/DorianChn/AgentContract/actions/runs/49098301523) passed on commit [1fb9430](https://github.com/DorianChn/AgentContract/commit/1fb9430d644fc17b1bd2821d1e00c48619d46a9b) with synthetic sites on the Ubuntu runner. The final gate defaults to `equivalent`. Selecting `shifted` or `unavailable` manually should fail that step.

The [manual-only example](docs/agentcontract.yml) depends on this project's scripts and fixtures. To test a site you control, use the [single-contract command](#run-a-single-contract) with your own authorized URLs and contract.

## Optional model access

For optional provider access, expand the model selector and choose **Use my OpenAI key (BYOK)**. The only permitted external router is `https://api.openai.com/v1`. Select `gpt-4.1-mini` or `gpt-4.1` and review the cost notice. One scenario may send up to 16 model requests with synthetic instructions, tool definitions and results. Provider charges may apply. Cancel stops further work. A missing key, rejected request, timeout or unsupported tool call stops the comparison with **Execution error** and clears the previous report. Switch back to simulation explicitly.

Use this option only on a trusted copy. The page handles the credential in memory for one run and clears the field at launch. It saves no profile. The [transport guard](web/provider.mjs) permits only the fixed chat completions endpoint and rejects redirects. Scripts on the caller origin and privileged browser extensions remain part of the trust boundary. Avoid password saving and sharing authenticated logs. The automated provider checks use a loopback provider double. **Real provider access, live inference and judge key compatibility remain unverified.**

## Scope

The [CLI reader](lib/probe.mjs) loads the caller graph, resolves the peer, verifies a shared read and executes it directly via the publisher bridge without model access. The [rules](lib/rules.mjs) compare whole-second timestamps with explicit offsets, or nonnegative amounts in cents and dollars using integer cents. Use decimal strings for high precision because JSON numbers may be rounded before comparison. Fractional cents, identity mismatches and unsupported values stop the run with exit 2. A declared read effect cannot guarantee that an untrusted handler is safe.

The six synthetic comparisons cover two invariants. They give no estimate of real-world detection rates. This snapshot strips run metadata from the opening example and keeps only summarized preflight results. Live runs generate their own receipts. See [upstream versions and attribution](THIRD_PARTY.md).

## License

The original AgentContract code is available under the [MIT License](LICENSE). The separately downloaded Agentic Web runtime, tools and examples retain their [upstream terms and attribution](THIRD_PARTY.md).
