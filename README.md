# AgentContract v0.1

A deadline was still a valid timestamp, but ticket sales closed eight hours later. AgentContract runs the same authorized read against two Open Agentic Web networks in Chrome and compares their answers before release.

[Try the live demo](https://agentcontract-judge-79059d8.pages.dev/) · [Explore the fixture publisher](https://agentcontract-orchid-79059d8.pages.dev/) · [Inspect the six results](docs/demo-results.json)

Choose **Run equivalent rewrite**, then **Run real regression**. Leave **Simulated model · Optional BYOK** closed for the free demo. Each click requests four fresh cross-origin reads. Expand **Inspect full receipts** or select **Save JSON**. The opening CLI example and partner preflight panel are recorded. Only the returned action data enters the deterministic comparisons.

| Scenario | Deadline returned | Price returned | Decision |
| --- | --- | --- | --- |
| Unchanged | 08:30 +08:00 | 1,499 cents | Both pass |
| Equivalent rewrite | 00:30 UTC | 14.99 dollars | Both pass |
| Real regression | 08:30 UTC | 1,499 dollars | Block for +8 hours and +148,401 cents |

All three comparisons use the same product and event, Orchid 17, on 9 January 2027. The [partner checker](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/scripts/check_partner.mjs) checked network discovery and bridge availability. All four public networks returned exit 0 in the 13 December 2026 preflight. The checker reports the publisher's same-origin bridge redirect. The browser follows it. Formal competition validation remains unverified.

## Browser modes

The free default uses the reference simulator (`browser://mock`) for tool selection. In a live run the caller's `reader` invokes the publisher's `store_reader` in your browser. The approved read runs through the bridge on the publisher origin. Check the two agents and their route in each receipt's `execution` field. Downloaded reports label the modes `recorded`, `browser-mock` or `byok`.

For optional provider access, expand the model selector and choose **Use my OpenAI key (BYOK)**. The only permitted external router is `https://api.openai.com/v1`. Select `gpt-4.1-mini` or `gpt-4.1` and review the cost notice. One scenario may send up to 16 model requests with synthetic instructions, tool definitions and results. Provider charges may apply. Cancel stops further work. A missing key, rejected request, timeout or unsupported tool call stops the comparison with **Execution error** and clears the previous report. Switch back to simulation explicitly.

Use this option only on a trusted copy. The page handles the credential in memory for one run and clears the field at launch. It saves no profile. The [transport guard](web/provider.mjs) permits only the fixed chat completions endpoint and rejects redirects. Scripts on the caller origin and privileged browser extensions remain part of the trust boundary. Avoid password saving and sharing authenticated logs. The free checks below use a loopback provider double. **Real provider access, live inference and judge key compatibility remain unverified.**

## Five-minute local check

Use Git, Node 24.4 or later in the 24.x line, and an installed Chrome or Chromium browser. Set `CHROME` to its executable if needed. Keep ports 8080 and 43170–43175 free. Run each command separately from this directory. In Windows PowerShell use `npm.cmd` and inspect `$LASTEXITCODE` after each command.

```sh
npm run setup
npm run gate -- equivalent
npm run gate -- shifted
npm run gate -- unavailable
```

Setup downloads and checks a pinned upstream repository under `.local/reference`. No package install, API key, account or paid service is needed. Each gate starts a loopback fixture server, runs both contracts and stops the server. It returns the higher of the two exit codes.

| Exit | Meaning | Example |
| --- | --- | --- |
| 0 | Both comparisons passed | `equivalent` |
| 1 | A completed comparison found a violation | `shifted` |
| 2 | Configuration, input, execution or reporting failed | `unavailable` |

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

[Manual GitHub Actions example](docs/agentcontract.yml) uses local fixtures and read-only repository permissions. To opt in, copy it into `.github/workflows/` in your own project and dispatch the workflow. The fixture selector controls the final gate. Remote Actions execution is unverified.

## Scope

The [CLI reader](lib/probe.mjs) loads the caller graph, resolves the peer, verifies a shared read and executes it directly via the publisher bridge without model access. The [rules](lib/rules.mjs) compare whole-second timestamps with explicit offsets, or nonnegative amounts in cents and dollars using integer cents. Use decimal strings for high precision because JSON numbers may be rounded before comparison. Fractional cents, identity mismatches and unsupported values stop the run with exit 2. A declared read effect cannot guarantee that an untrusted handler is safe.

The six synthetic comparisons cover two invariants. They give no estimate of real-world detection rates. This snapshot strips run metadata from the opening example and keeps only summarized preflight results. Live runs generate their own receipts. See [upstream versions and attribution](THIRD_PARTY.md).

## License

The original AgentContract code is available under the [MIT License](LICENSE). The separately downloaded Agentic Web runtime, tools and examples retain their [upstream terms and attribution](THIRD_PARTY.md).
