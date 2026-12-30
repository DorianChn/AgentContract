# Five-minute trial • AgentContract 0.2.0-preview.8

Use a supplied preview.8 checkout or the reviewed tarball. No npm registry release is assumed. You need Git, Node 24.4+ (24.x), npm and installed Chrome or Chromium. This example uses two temporary loopback sites, no model, login, API key or deployment. On Linux use `npm` for `npm.cmd`. Stop if a command fails.

**Source:** open a terminal in the supplied source root. Skip to setup.

**Tarball:** in an empty folder outside any other Node project with the reviewed archive, run the following. Confirm the archive digest against the reviewer's manifest before installing. Source-only references open the pinned GitHub snapshot. The local trial does not need those links.

```powershell
node -e "require('node:fs').writeFileSync('package.json', JSON.stringify({private:true,type:'module'}), {flag:'wx'})"
npm.cmd install --offline --ignore-scripts --no-audit --no-fund ./agentcontract-0.2.0-preview.8.tgz
cd node_modules/agentcontract
```

**Setup:** check the package first. Expect `agentcontract 0.2.0-preview.8`.

```powershell
node -p "const p=require('./package.json'); p.name+' '+p.version"
```

Setup normally clones a pinned public runtime from GitHub. For a fully offline run, first use a trusted local Git checkout with its tags and history. Replace the path below. Skip these two commands if the verified runtime already exists or you intend to use the public download.

```powershell
git clone --no-hardlinks --no-checkout -c core.autocrlf=false "<runtime-checkout>" .local/reference
git -C .local/reference switch --detach 0fcb1164e6bc8e0e24378d93226002e929231d9a
```

```powershell
npm.cmd run setup
npm.cmd run sdk:check
npm.cmd run literal:check
```

If Chrome discovery fails, set `CHROME` to its executable. Reinstalling can discard the runtime and local reports inside the package.

- [ ] Setup verifies the pinned runtime. Open the printed `runs/quote-*` folder.
- [ ] `equivalent PASS 0`, `drift FAIL 1` (+8 hours, +148401 cents), `wrong-id ERROR 2` (ID mismatch).
- [ ] The two target origins differ and each side has a distinct `receipt.requestId` under `reads`.
- [ ] The literal trial reports 12 receipts. Inspect `case.json` for VALUE_CHANGED and `absent.json` for FIELD_MISSING.

Both self-tests exit 0 when expected outcomes match. For a release gate propagate the individual CLI code. Use the [feedback checklist](../docs/first-run-feedback.md) to share only a redacted excerpt. No feedback is sent automatically. See the [selection guide](../docs/choosing.md) for optional trial questions.

For the two optional upstream examples, see [Harbor Tours and Guesthouse](../docs/harbor.md). They require the exact free IPv6 loopback origin `http://[::1]:8083`.
