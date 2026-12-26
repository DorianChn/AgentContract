# Choosing a release check

A shipping quote must keep its service tier and deadline. Its price may be rewritten from 1499 cents to 14.99 dollars. Which check belongs in CI?

| Requirement | Start with | Tradeoff |
| --- | --- | --- |
| Require a string or an allowed unit | JSON Schema | Validate each payload without a browser. |
| Keep the tier Standard | A direct equality assertion or a schema constant | Simplest when this is the only requirement. |
| Keep the same instant or price across representations | Compare normalized values in existing tests, or use AgentContract on compatible read actions | Raw equality rejects harmless rewrites. Browser reads add startup and runtime costs. |
| Verify a complete UI journey | Your browser automation suite | A read receipt alone cannot demonstrate the user journey. |

If you already use AgentContract, combine rules in one v1 contract. The following is a checks array, not a complete contract.

```json
[
  { "relation": "fixed-value", "field": "display", "expected": "Standard" },
  { "relation": "same-instant", "field": "expiresAt" },
  { "relation": "same-price", "amountField": "fee", "unitField": "currencyUnit" }
]
```

For other currencies add a supported `currencyField`. No FX conversion is performed. Only run authorized, compatible read actions. A synthetic trial cannot validate your app. The [trial card](../benchmark/TRIAL.md) shows what to inspect.

### Three questions for an independent trial

1. How many minutes from opening the instructions to the first report, including setup? If blocked, which step and after how many minutes?
2. How many of the three quote reports could you explain from the JSON alone (0–3)? Record the first field that was unclear.
3. Did a workflow in your own repository actually run the check and block an intentional synthetic regression? Record yes/no, the observed exit code and whether it used the supplied fixture or your own authorized action.

Feedback is voluntary. Share only redacted answers. No tokens, private URLs, raw receipts or account information are needed.
