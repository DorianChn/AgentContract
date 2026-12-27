# First-run feedback draft

Optional. Copy the three lines into a reply or issue you choose to send. A successful run is useful too. No automatic submission. Use synthetic values only. Omit private URLs, paths, identifiers, raw reports, credentials and screenshots containing personal data.

- Platform and versions (OS, Node, browser, SDK revision, local or Actions) —
- First blocker or first successful step (command and expected result) —
- Observed result (PASS/FAIL/ERROR, exit code or short redacted error) —

Please distinguish running the example from connecting your own authorized read action to CI.

For example, share `ERROR 2 | configuration | ENOENT | reading a synthetic contract`.
If saving failed, include the stage of `error.previous` if present. A write failure can
send the full report to stdout. Review a short excerpt manually before sharing.
Reports can still contain contract values, request IDs, URLs and upstream error text.
Keep raw JSON and terminal logs private.
