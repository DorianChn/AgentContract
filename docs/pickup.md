# Preserve a published pickup location

An order can exist before the ticket office assigns a desk. The read action therefore requires the order ID and permits an optional string for the location. Once a buyer has a location, a new release must keep a nonblank location for **the same order**.

## Try the browser demo

The [public demo](https://agentcontract-judge-79059d8.pages.dev/) checks deadlines, prices and pickup locations without setup. The [pinned standalone trial](agentcontract.yml) checks deadlines and prices only.

Select **Pickup location**, choose **Field removed** and click **Run pickup check**. To run locally after setup, use `npm run demo` and open [the local caller](http://127.0.0.1:43172/).

The browser makes two live reads of synthetic data using simulated tool selection. No model key is used. The CLI example and saved partner checks on the initial screen cover time and price only. Switching to pickup clears them.

The ticket shows the requirement, baseline and returned field. **Run evidence** shows the action results and request IDs. **Save JSON** includes both receipts. Extra spaces and the unchanged desk pass. Empty text, whitespace alone and a missing field block the release. A null value causes a bridge type error. **Save error JSON** preserves the current failure and any completed read without issuing a business verdict. A failed connection before an action starts has no action request ID.

The browser uses separate `/pickup-<version>/store` networks on the paired publisher. The separate CLI fixture keeps its original URLs. Use the CLI's `unavailable` case for the manifest 404 control.

## Try the contract

Use Node 24.x (24.4 or later), Git and Chrome or Chromium. On Windows PowerShell use `npm.cmd`. Run from the project root.

```sh
npm run setup
npm run pickup:verify
```

This verification suite expects five business comparisons and two execution errors. It returns 0 when all seven have the expected outcomes. For a release decision, run one gate. The following example should exit 1.

```sh
npm run gate -- pickup missing
```

Replace `missing` with another row below. Each run uses a fresh caller and publisher on separate loopback ports. The baseline always returns `"North desk"` for order `orchid-17`.

| Candidate | Publisher payload for `pickupLocation` | Partner check, base / candidate | Browser action on candidate | CLI verdict and exit |
| --- | --- | --- | --- | --- |
| `normal` | `"North desk"` | 0 / 0 | Succeeded | PASS 0 |
| `equivalent` | `"  North desk  "` | 0 / 0 | Succeeded | PASS 0 |
| `empty` | `""` | 0 / 0 | Succeeded | FAIL 1, empty |
| `blank` | `"  \t "` | 0 / 0 | Succeeded | FAIL 1, blank |
| `missing` | Key omitted | 0 / 0 | Succeeded | FAIL 1, missing |
| `null` | JSON `null` | 0 / 0 | Bridge rejects the type | ERROR 2 |
| `unavailable` | No payload | 0 / 1 | Manifest HTTP 404 | ERROR 2 |

The partner columns come from `pickup:verify`. A single gate runs only the browser comparison. The three failures rely on successful reads. A missing receipt, failed read, wrong order ID or unusable baseline stops comparison with exit 2.

## Inspect the evidence

Open the new directory printed after `Evidence`. Compare `pickup-missing.json` and `pickup-null.json` from the verification run.

- `reads.baseline.receipt.result` and `reads.candidate.receipt.result` hold successful action responses. Each includes the order ID. The request ID lives on its receipt.
- `comparison.actual.state` distinguishes a missing key from an empty or whitespace-only string. A missing key has no `actual.value`. Raw whitespace is preserved.
- `fixtureResponses` records the synthetic publisher's served JSON bodies. The null example has a body but no successful candidate receipt or comparison. The 404 example serves only the baseline payload. This capture is limited to the built-in pickup fixture.
- `official-pickup-missing-candidate.json` contains the unmodified partner check's command, output and exit. Match its URL and origin with the report. `summary.json` lists the case exits.

The [opening Profile 0.2](https://github.com/cognizant-ai-labs/agentic-web/blob/e4a8727d5c6807233b8976f28494bbdac7bc1c6e/docs/worldwide_agentic_web_mvp_spec.md#L243-L255) describes discovery and structured result return. The pinned [partner checker](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/scripts/check_partner.mjs#L1-L9) reads the public files and bridge. It runs no pickup action. The [browser bridge](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/runtime/action-transport.js#L228-L239) validates each returned value. Its [schema subset](https://github.com/cognizant-ai-labs/agentic-web/blob/0fcb1164e6bc8e0e24378d93226002e929231d9a/skills/agentify-website/runtime/actions.js#L16-L54) rejects null for a string. Making the field required would catch an omission in every order, including unassigned ones. Here the obligation depends on the earlier response. These observations cover this pinned preflight and runtime only. Final competition validation is unverified.

## Connect a read-only site

Copy [the contract](../contracts/pickup.json), set `args.orderId`, and list your two distinct authorized network URLs in `authorizedNetworks`. Keep `get_pickup`, `pickupLocation` and `preserve-nonblank` together. Publish the read through the [browser bridge](../README.md#check-your-own-staging-releases) with the [action shape](../fixtures/pickup-actions.js). Use only test data on networks you own or have permission to test. The command below exercises that path locally.

Start `npm run store -- pickup` in one terminal. In a second terminal run the following command. It should exit 1. Stop the store with Ctrl+C.

```sh
node cli.mjs --baseline http://127.0.0.1:43173/baseline/store --candidate http://127.0.0.1:43173/missing/store --contract contracts/pickup.json --json -
```

For staging, replace both URLs and the contract path. Omit `--json -` to save in `runs/`. Keep reports and logs private. A release job should propagate the CLI exit unchanged.

The rule treats text as present when JavaScript `trim()` leaves at least one character. Changed nonblank desk names pass. It cannot verify physical location, opening hours, invisible characters outside that whitespace set or whether the text is useful.
