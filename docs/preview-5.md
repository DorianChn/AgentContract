# AgentContract 0.2.0-preview.5 • release candidate

Local review draft. No npm publication, hosted CI result or independent integration is claimed. [Run the trial](../benchmark/TRIAL.md).

Compared with the earlier preview at `36c3f833f855ed52f65561472b5d2fd16b1ed3f8`, the candidate adds opt-in English weekday and written deadline checks, pinned Ed25519 receipt comparisons, a browser-visible bridge Permissions-Policy check and typed fixed values. Existing v1 contracts keep their selected checks. Report version 0.1.0 and CLI codes 0/1/2 are unchanged.

To keep a product tier fixed, append this object to an existing v1 `checks` array only after confirming the baseline returns this field:

```json
{ "relation": "fixed-value", "field": "display", "expected": "Standard" }
```

A changed or missing candidate value fails. An inconsistent baseline is an error. Removing this one check restores the previous contract scope. Read [the SDK guide](sdk.md) before using other checks. Date text uses a limited vocabulary. Receipt checks require a trusted public key and a supported format. The optional header check adds a read of a fixed bridge page and requires CORS visibility.

**Install and rollback.** Keep the previous verified archive, its digest, contract, lockfile and workflow together. Test preview.5 in a separate directory. To roll back, switch the consumer back to its previous directory or reinstall that exact prior archive into a fresh directory and restore its matching contract and CI pin. For a local preview.4 comparison, use a separate checkout at `e5b25144a0bbb8e8acdd014f8aacf55ae9bd199b` if available. Remove fixed-value checks before using preview.4. Older public previews may lack other relations. Run setup and the previous smoke test before resuming release gates. No production website changes are required.
