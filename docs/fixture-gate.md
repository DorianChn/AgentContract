# Read the two fixture verdicts

[Copy this caller](call-fixture.yml) and follow the [manual run steps](../README.md#try-it-in-your-github-repo). Use a repository where Actions policy permits public reusable workflows and your plan covers the standard Ubuntu runner.

The caller pins [the reusable workflow](https://github.com/DorianChn/AgentContract/blob/1340099d40b0eb166b05057b1d202461f3919719/.github/workflows/fixture-gate.yml). It accepts only the four names below. It checks out [the fixture CLI](https://github.com/DorianChn/AgentContract/tree/bd9b6875744f57fa7c8539490d357d4e98ec90cd) with read-only contents permission. Chrome reads synthetic sites on loopback. No caller code, custom URL, API key, deployment or artifact upload is involved.

## Hosted evidence

[Run 52219891743](https://github.com/DorianChn/AgentContract/actions/runs/52219891743) **failed overall**. Our repository called the pinned workflow from a push matrix on Ubuntu. All four jobs passed input validation and setup. Two deliberately failing cases preserved their nonzero exits. The manual caller in an independent repository remains unverified.

| Input and job | Deadline | Price | Gate |
| --- | --- | --- | --- |
| [normal](https://github.com/DorianChn/AgentContract/actions/runs/52219891743/job/161483093471) | 0 h | 0 cents | PASS 0 |
| [equivalent](https://github.com/DorianChn/AgentContract/actions/runs/52219891743/job/161483093820) | 0 h | 0 cents | PASS 0 |
| [shifted](https://github.com/DorianChn/AgentContract/actions/runs/52219891743/job/161483093848) | +8 h | +148401 cents | FAIL 1 |
| [unavailable](https://github.com/DorianChn/AgentContract/actions/runs/52219891743/job/161483093791) | manifest 404 | manifest 404 | ERROR 2 |

Open **Verify runtime and run the selected gate**. Look for both CLI verdicts. A setup failure produces no business verdict. GitHub may require sign-in for detailed logs. The JSON reports stay on the temporary runner.

To reproduce locally with Git, Node 24.22.1 and Chrome, use a fresh directory and run each gate separately. The last two intentionally return 1 and 2.

```sh
git clone --no-checkout https://github.com/DorianChn/AgentContract.git trial
git -C trial switch --detach bd9b6875744f57fa7c8539490d357d4e98ec90cd
cd trial
node setup.mjs
npm run gate -- normal
npm run gate -- equivalent
npm run gate -- shifted
npm run gate -- unavailable
```

In Windows PowerShell use `npm.cmd`. Check each exit immediately with `$LASTEXITCODE` or, in Bash, `$?`. This trial covers only the two sample contracts. It provides no evidence of external adoption.
