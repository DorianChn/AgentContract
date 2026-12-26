# Five-minute developer trial • SDK preview.4

Use a local review checkout containing the commit below. It is not a public download. Bring Git, Node 24.4+ (24.x), Chrome or Chromium and a clean local copy of the pinned reference runtime with its tags. No account, API key, package install or credentials. Run from an empty directory. Replace both quoted paths.

```powershell
git clone --no-hardlinks "<review-checkout>" AgentContract
cd AgentContract
git switch --detach e5b25144a0bbb8e8acdd014f8aacf55ae9bd199b
git clone --no-hardlinks --no-checkout -c core.autocrlf=false "<runtime-checkout>" .local/reference
git -C .local/reference switch --detach 0fcb1164e6bc8e0e24378d93226002e929231d9a
npm.cmd run setup
npm.cmd run sdk:check
```

Stop on any failed step. The local runtime clone is required for this offline path. Without it setup normally downloads the reference. On Linux use `npm`. If discovery fails set `CHROME` to your browser executable. Open the printed `runs/quote-*` folder.

- [ ] Setup verifies the pinned runtime. The two publisher origins differ.
- [ ] `equivalent PASS 0` preserves the instant and price through formatting changes.
- [ ] `drift FAIL 1` shows +8 hours, +148401 cents and a blank desk.
- [ ] `wrong-id ERROR 2` reports an ID mismatch without a comparison.
- [ ] Each JSON has two distinct successful read IDs. The self-test exits 0 because all three outcomes were expected.

These are synthetic reads only. This is neither your own application integration nor a public CI run. Optional feedback: platform and versions, first blocker, observed status or redacted error. Nothing is sent automatically.

For the separate benchmark, return to the supplied checkout or switch the clone to `dd894131feda7ea42a269c900f38409e63b87502` if it includes that commit. Follow the [benchmark commands](README.md#run-locally) there.
