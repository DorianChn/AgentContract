# Check one authorized staging read

Use this [standalone workflow](staging.yml) for a staging application you own or have permission to test. The fixture trial uses a different CLI. This workflow runs [preview.8](https://github.com/DorianChn/AgentContract/tree/3ae1641338ef752438d2f2b499591ccd7a66dc62) without fixture mode.

1. Commit a reviewed `contracts/staging.json` to your application repo. Adapt the example below to your actual read. Use only synthetic records on trusted, credential-free staging sites reachable from the runner. Never include tokens, private data or production URLs.
2. Copy the workflow to `.github/workflows/agentcontract-staging.yml`. Set the two blank literals `BASELINE` and `CANDIDATE` to the exact URLs independently allowed in the contract. Both must be reviewed. Empty values stop the check. Keep the contract a regular file and restrict edits to trusted reviewers.
3. On your default branch, choose **Actions > AgentContract staging > Run workflow**. Other branch selections skip the job. Use this only where your plan covers the standard Ubuntu runner. No app build, PR inputs, repository secrets or deployment are required.

```json
{
  "version": 1,
  "action": "get_dispatch",
  "args": { "parcel": "sample-48" },
  "authorizedNetworks": [
    "https://baseline.example.invalid/dispatches",
    "https://candidate.example.invalid/dispatches"
  ],
  "checks": [{ "relation": "preserve-nonblank", "field": "lane" }]
}
```

Replace both placeholders before running. Each URL ends in the network name. The sites must implement the Open Agentic Web browser bridge. Approve the exact caller `http://127.0.0.1:43174` in CORS, frame policy and bridge caller origins. Check the manifest, front agent and toolbox grants against the [publisher requirements](../README.md#check-your-own-staging-releases). The action must return the same top-level parcel ID. A plain REST endpoint is insufficient. Loopback on a hosted runner refers to that runner.

## Interpret the summary

- PASS 0 means all checks passed.
- FAIL 1 means a comparison completed and a rule failed. Here a previously nonblank lane went blank or missing.
- ERROR 2 means no reliable verdict. Check the reported stage, especially URL authorization, caller origin and site availability. A skipped job or a setup failure provides no verdict.

The gate reports only counts or a fixed stage. Raw CLI output stays in process memory. No report is uploaded. A malformed report, a child timeout (90 seconds) or a captured stream over 4 MiB stops the gate with 2. The workflow requires the pinned SDK and runtime downloads even if the application has no dependencies.

## Hosted check on synthetic sites

[Ubuntu run 52293006050](https://github.com/DorianChn/AgentContract/actions/runs/52293006050) used the same gate shell and SDK pin in a dedicated push matrix on our own temporary loopback sites. All four jobs completed setup. The run shows **failure** because three cases deliberately returned nonzero exits.

| Case | Result | Reads (baseline / candidate / excluded) |
| --- | --- | --- |
| [Unchanged lane](https://github.com/DorianChn/AgentContract/actions/runs/52293006050/job/161720893838) | PASS 0 | 1 / 1 / 0 |
| [Blank lane](https://github.com/DorianChn/AgentContract/actions/runs/52293006050/job/161720893766) | FAIL 1 | 1 / 1 / 0 |
| [Candidate unavailable](https://github.com/DorianChn/AgentContract/actions/runs/52293006050/job/161720893807) | ERROR 2 | 1 / 0 / 0 |
| [URL outside the contract](https://github.com/DorianChn/AgentContract/actions/runs/52293006050/job/161720893417) | ERROR 2 | 0 / 0 / 0 |

Counts refer to business reads. The matrix did not exercise manual dispatch on an independent application's default branch or establish external adoption.

## Inspect a private local report

For detailed evidence, run locally in the application root with Git, Node 24.22.1 and Chrome. Start with a new sdk directory. Set BASELINE and CANDIDATE in Bash to the same approved URLs first.

```bash
git clone --no-checkout https://github.com/DorianChn/AgentContract.git sdk
git -C sdk switch --detach 3ae1641338ef752438d2f2b499591ccd7a66dc62
node sdk/setup.mjs
node sdk/cli.mjs --baseline "$BASELINE" --candidate "$CANDIDATE" --contract contracts/staging.json
```

Inspect the new runs/cli-*.json locally for request IDs, receipts and comparisons. Keep it and the terminal output private. They may include URLs, arguments, response values and upstream messages. Do not commit them.
