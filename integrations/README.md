# Try a local publisher with AgentContract

These exercises use the public preview.8 source on loopback. We ran them locally with synthetic data. They do not establish upstream adoption or endorsement.

**Short description for reviewers**

> Compare two Open Agentic Web releases in Chrome without an API key. See how a missing policy link or a blank title breaks a read, then inspect the two receipts. Everything runs on loopback using sample data.

## Prepare once

Use Git, Node 24.22.1 and Chrome or Chromium. In an empty directory run

```sh
git clone --no-checkout https://github.com/DorianChn/AgentContract.git sdk
git -C sdk switch --detach 12c0e9451bb0336893f9b8a9eb9fe01b2bd952ed
cd sdk
```

Run setup once or use the [offline runtime instructions](../benchmark/TRIAL.md).
Each exercise needs only its own local Git checkout. To obtain sources if
missing, use the corresponding public clone below. Use new directories.
Review the pinned code before executing it. No global installs or model calls.

```sh
node setup.mjs
git clone -c core.autocrlf=false --no-checkout https://github.com/tqthinh704/handshake-agentic-web.git ../handshake
git -C ../handshake switch --detach f94c1b17754d566737ca5bfafd8947c740c31af1
git clone --no-checkout https://github.com/vsolano9/ankommen.git ../ankommen
```

## Two independent commands

```sh
node integrations/handshake/gate.mjs ../handshake stock
node integrations/ankommen/run.mjs ../ankommen
```

Both use [Cognizant's pinned Apache-2.0 runtime](https://github.com/cognizant-ai-labs/agentic-web/tree/0fcb1164e6bc8e0e24378d93226002e929231d9a).
Both print an evidence directory under runs/. Keep the full JSON and logs
private. Share only a reviewed stage, diagnostic and outcome.

### Handshake checks a local publication before the browser reads it

[Handshake](https://github.com/tqthinh704/handshake-agentic-web/tree/f94c1b17754d566737ca5bfafd8947c740c31af1)
([MIT](https://github.com/tqthinh704/handshake-agentic-web/blob/f94c1b17754d566737ca5bfafd8947c740c31af1/LICENSE))
runs its strict folder CLI on a disposable Harbor Tours build. The browser
reads the official sample's get_good_to_know on two origins, including the
same folder just checked. Its bridge requires the IPv6 loopback caller
`http://[::1]:8083`. Leave this port free. No recipe action is called.

Replace stock with one case below. The command propagates the gate exit.
Only the page field's nonblank presence is compared.

| Case | Local candidate change | Strict exit | Gate | Successful receipts |
| --- | --- | --- | --- | --- |
| stock | none | 0 | PASS 0 | 2 |
| lost-source | remove page from the result | 0 | FAIL 1 | 2 |
| missing-page | omit policies.html | 0 | ERROR 2 | 1 |
| bad-publication | omit manifest | 1 | ERROR 2 before Chrome | 0 |

### Ankommen exercises explicit publisher permissions

The [publisher walkthrough](ankommen/README.md) uses Ankommen at
`6f772f236c9e73cfa614c5b39381421b49a9f8fc` (Apache-2.0). It creates its
own local clone. The original configuration is refused. Our synthetic copy
authorizes one read for the exact temporary caller. Expect original ERROR 2,
same PASS 0, blank FAIL 1 and unavailable ERROR 2. The harness exits 0
only when all four match. Do not use that aggregate exit as a release gate.

## Package boundary

These source exercises and their upstream dependencies are excluded from
the npm archive. The [standalone workflow](../.github/workflows/sdk-preview.yml)
tests the installed package with 31 separate cases on its configured platforms.
[Windows and Ubuntu run](https://github.com/DorianChn/AgentContract/actions/runs/52126555410) passed against SDK commit `262ca312`. The two exercises above run separately. The package-only
[trial](../benchmark/TRIAL.md) works independently.
