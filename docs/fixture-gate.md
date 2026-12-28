# Try the deadline and price gate

**Local candidate.** GitHub cannot resolve the new workflow until its exact commit is public. The [existing standalone template](agentcontract.yml) remains available.

After publication, copy [call-fixture.yml](call-fixture.yml) to `.github/workflows/agentcontract-trial.yml` on the default branch of a test repository with Actions enabled. Choose **Actions > AgentContract trial > Run workflow**. Use the standard Ubuntu runner only where your plan covers it.

| Selection | Expected gate result |
| --- | --- |
| equivalent or normal | PASS 0 |
| shifted | FAIL 1 for +8 hours and +148401 cents |
| unavailable | ERROR 2 for a missing candidate manifest |

Both nonzero exits fail the GitHub job. Read the two CLI verdicts in the log. A runner or setup failure may stop the job before any verdict.

The caller pins one [reusable workflow](../.github/workflows/fixture-gate.yml). That workflow runs only the synthetic deadline and price CLI at `bd9b687`, with read-only contents permission. No application checkout, custom secrets, model, uploads or deployment. The runner supplies Chrome. The SDK package smoke suite is separate.

This tests a CI connection with local fixtures. It does not check your staging site. Keep URLs, commands and PR text out of the input. For a real release use an explicitly authorized contract and propagate its own exit code.
