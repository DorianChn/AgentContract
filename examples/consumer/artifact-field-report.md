# Artifact integrity trial reported by sajiky

In a [public discussion comment](https://github.com/cognizant-ai-labs/agentic-web/discussions/349#discussioncomment-20964640) posted on 31 December 2026 at 22:39:22 UTC, sajiky described an independent test of AgentContract commit `ac8a48811333493d48f1cc60b7dc006a6a83df10`.

The developer reported using AIS Cross-check v0.5.0 (1,051 bytes) with SHA-256 `5d5ca69a80c11d48a6600fce848f62200f695f6b9d16c4bca558ecc4a32abf44`. Two isolated loopback publishers served the test. A real browser used the bridge without model calls.

According to sajiky, nested paths worked and all 23 cases matched their expected outcomes, producing 46 distinct read receipts. Six invalid paths and two unauthorized networks produced no publisher requests.

These are the developer's reported results. We have not independently reproduced this trial. Its scope excludes the live Oasis site, external CI integration and production deployment. It conveys no certification or endorsement.

[Run the separate synthetic example included in this package](../../docs/sdk.md#try-the-installed-package).
