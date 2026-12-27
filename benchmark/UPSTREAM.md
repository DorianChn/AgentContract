# Publisher compatibility matrix

The caller and static server stay at Cognizant `0fcb1164e6bc8e0e24378d93226002e929231d9a`.
Only the publisher files vary. Historical local Chrome results with the two Apache-2.0 examples, recorded before preview.8. The commands below target the new candidate.
Rows are baseline, columns are candidate. Values are SDK exit codes.

| Publisher | 0.2.2 | scoped | pinned | 0.2.3 |
|---|---:|---:|---:|---:|
| 0.2.2 | 2 | 2 | 2 | 2 |
| scoped | 2 | 0 | 0 | 0 |
| pinned | 2 | 0 | 0 | 0 |
| 0.2.3 | 2 | 0 | 0 | 0 |

- **0 PASS** — Harbor Tours `get_tours_state` preserves $1.50 per passenger. Guesthouse `get_house_policies` returns a nonblank page. The harness also verifies the page URL and nonempty sections. Neither check compares all content.
- **1 FAIL** — changing Harbor dues to $2.50 in a disposable candidate copy fails against pinned, for both scoped and 0.2.3.
- **2 ERROR** — removing index.html in separate copies gives a candidate 404. The stock matrix errors occur earlier, at authorization. A rejected baseline skips the candidate entirely.

[Scoped](https://github.com/cognizant-ai-labs/agentic-web/commit/892bcb883aba62ac2c565d06f5eb8913fc1387e4)
introduces explicit per-agent tools. Its immediate parent `ffae6f28` also returns 2 against pinned in both examples.
The older manifests list the actions but lack the required front-agent binding and toolbox pair.
A publisher owner can explicitly upgrade to [0.2.3](https://github.com/cognizant-ai-labs/agentic-web/releases/tag/0.2.3)
and review the intended grant before rerunning. Never infer permission from a manifest alone.

For the selected files requested in both examples, pinned and 0.2.3 had identical content hashes.
Scoped differs in the loaded network, runtime/actions.js and runtime/action-transport.js.
Hashes come from local files matched to GET logs. This tests two singleton reads only.
It gives no coverage of model routing, other actions, hosted services or swapping the caller runtime.

## Reproduce in Git Bash

Use a clean checkout of this candidate, Node 24.22.1, npm, Git, Chrome and free IPv6 loopback port 8083
(the examples authorize that caller). Reserve space for five disposable local clones.
Setup needs public GitHub access on a cold start. The matrix uses the local full clone only.

```bash
set -eo pipefail

trial=$(mktemp -d)
npm pack --offline --ignore-scripts --pack-destination "$trial"
cp benchmark/upstream.mjs "$trial/"
cd "$trial"
printf '{"private":true,"type":"module"}\n' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund ./agentcontract-0.2.0-preview.8.tgz
node node_modules/agentcontract/setup.mjs
ref=node_modules/agentcontract/.local/reference
git -C "$ref" rev-parse HEAD '0.2.2^{commit}' '0.2.3^{commit}'
node upstream.mjs
echo "$trial/runs"
```

Expect 38 comparisons, 50 distinct successful receipts, and harness exit 0 only when all expectations hold.
Keep runs/upstream-*/summary.json with the per-case JSON and server logs.
Check error.stage and error.message first, then provenance.grants and reads. To inspect the transition:

```bash
git -C "$ref" diff ffae6f28 892bcb88 -- 'examples/*_agentified/*.network.json'
git -C "$ref" log --oneline 0fcb1164..0.2.3 -- examples/harbor_tours_agentified/runtime
```

Pin the SDK source commit, tarball hash, Node/Chrome versions, caller revision and publisher SHAs.
[The runner](upstream.mjs) verifies both release tags against exact commits and records example tree IDs.
If tags or history are missing, use a fresh full reference clone. Review new revisions and permissions
in isolation before extending the matrix. Keep the previous pins and reports for comparison.
