# AgentContract v0.1

A deadline was still a valid timestamp, but ticket sales closed eight hours later. AgentContract runs the same authorized read against two Open Agentic Web networks in Chrome and compares their answers before release.

[Try the live demo](https://agentcontract-judge-79059d8.pages.dev/) · [Explore the fixture publisher](https://agentcontract-orchid-79059d8.pages.dev/) · [Inspect the six results](docs/demo-results.json)

Choose **Run equivalent rewrite**, then **Run real regression**. Each click requests four fresh receipts. Expand **Inspect full receipts** or select **Save JSON**. The initial CLI example and the partner preflight panel are recorded. The code makes its decisions without a model.

| Scenario | Deadline returned | Price returned | Decision |
| --- | --- | --- | --- |
| Unchanged | 08:30 +08:00 | 1,499 cents | Both pass |
| Equivalent rewrite | 00:30 UTC | 14.99 dollars | Both pass |
| Real regression | 08:30 UTC | 1,499 dollars | Block for +8 hours and +148,401 cents |

All three comparisons use the same product and event, Orchid 17, on 9 January 2027. The [partner checker](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/scripts/check_partner.mjs) checked network discovery and bridge availability. All four public networks passed after one TLS retry. Those checks do not exercise these business inputs or certify competition eligibility.

## Five-minute local check

Use Git, Node 24.4 or later in the 24.x line, and an installed Chrome or Chromium browser. Set `CHROME` to its executable if needed. Keep ports 8080 and 43170–43174 free. Run each command separately from this directory. In Windows PowerShell use `npm.cmd` and inspect `$LASTEXITCODE` after each command.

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
```

The first command runs the upstream guesthouse check. The deadline experiment and verification suite return 0 when the expected violations and errors are detected. The final command builds both sites locally, checks the exported files and exercises the three buttons and downloads in Chrome. For a release decision, run the CLI or a gate.

[Manual GitHub Actions example](docs/agentcontract.yml) uses local fixtures and read-only repository permissions. To opt in, copy it into `.github/workflows/` in your own project and dispatch the workflow. The fixture selector controls the final gate. Remote Actions execution is unverified.

## Scope

The [browser reader](lib/probe.mjs) loads the caller graph, resolves the peer, verifies a shared read and executes it via the publisher bridge. The [rules](lib/rules.mjs) compare whole-second timestamps with explicit offsets, or nonnegative amounts in cents and dollars using integer cents. Use decimal strings for high precision because JSON numbers may be rounded before comparison. Fractional cents, identity mismatches and unsupported values stop the run with exit 2. A declared read effect cannot guarantee that an untrusted handler is safe.

The six synthetic comparisons cover two invariants. They give no estimate of real-world detection rates. This snapshot strips run metadata from the opening example and keeps only summarized preflight results. Live runs generate their own receipts. See [upstream versions and attribution](THIRD_PARTY.md).

## License

The original AgentContract code is available under the [MIT License](LICENSE). The separately downloaded Agentic Web runtime, tools and examples retain their [upstream terms and attribution](THIRD_PARTY.md).
