# Authorize one local registration read

This is a Loopback-only publisher exercise using the synthetic office fixture from
[Ankommen](https://github.com/vsolano9/ankommen/tree/6f772f236c9e73cfa614c5b39381421b49a9f8fc)
by Victor Solano ([Apache-2.0](https://github.com/vsolano9/ankommen/blob/6f772f236c9e73cfa614c5b39381421b49a9f8fc/LICENSE),
[NOTICE](https://github.com/vsolano9/ankommen/blob/6f772f236c9e73cfa614c5b39381421b49a9f8fc/NOTICE)).
We authorize only our own temporary publishers. No upstream permission, adoption or hosted compatibility is implied.

## Run from this candidate's root

Use Git, Node 24.22.1 and Chrome. If needed, fetch the public sources once.
Skip these two setup commands when the pinned runtime and local Git clone already exist.

```sh
node setup.mjs
git clone --no-checkout https://github.com/vsolano9/ankommen.git ../ankommen-source
```

Run offline with the local Git directory as the only argument.

```sh
node integrations/ankommen/run.mjs ../ankommen-source
```

The harness makes a private local clone at the pin, retains its license and notice,
and builds only buergeramt. The fixture needs a synthetic office.network description
for both builders. The original control retains the upstream permissions and vendor runtime.
The test server limits even this control to a single caller for cross-origin discovery
and framing. No handler is invoked directly. No API key or model is used.

| JSON report | Expected result | Receipts |
| --- | --- | --- |
| original | ERROR 2, FRONT_NOT_LISTED before the baseline action | 0 |
| same | PASS 0, nonblank title on both origins | 2 |
| blank | FAIL 1, the candidate title contains three spaces | 2 |
| unavailable | ERROR 2, candidate network JSON returns HTTP 404 | 1 |

An overall exit of 0 means every expected outcome matched. Open the printed
runs/office-* directory for reports, request logs, generated bundles, builder checks
and per-run patches. Review same.patch against the pin. Do not reuse its ephemeral port.
The script rebuilds permissions while the SDK holds the caller port.
The SDK has a 10-second caller registration budget. Slow builders can exceed it.

## What the publisher changed

1. Pair the official builder and runtime at
   [0fcb1164](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/references/network_design.md#L92-L111).
   The older vendored builder rejects explicit website tools. The temporary copy
   points scripts/build.mjs to this checkout's verified skill.
2. Keep manifest actions.agentTools limited to get_requirements. List only
   website_get_requirements on registration_guide in the HOCON source.
   The official builder generates the matching toolbox binding and runs --check.
3. In the [bridge configuration](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/references/linking.md#L57-L68),
   replace the wildcard with the exact SDK caller origin. The GET-only server
   restricts CORS to that origin on the three discovery files. It applies the
   generated bridge CSP with an additional frame-ancestors restriction.
   Mounts are revoked on cleanup.

The reviewed bridge uses RequirementsAction.definition with a read effect.
Requirements.forSituation filters in-memory fixture data. It performs no network
or storage writes. The harness checks the two implementation hashes and the
generated bindings before serving. Its contract pins step=anmeldung, group=eu
and activity=student. The upstream schema still supports other groups and activities.
Each successful receipt must echo the step, include the EU document and student note,
and have a unique request ID. Only title presence determines the business verdict.
These checks say nothing about real registration requirements or the upstream site's live policies.
