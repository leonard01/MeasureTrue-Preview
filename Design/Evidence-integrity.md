# Evidence integrity and failure classification

[Architecture](../ARCHITECTURE.md) · [OR03](Oracle-evaluation-register.md#or03) · [T05 comparison](TP0-TP1.md#corrected-t05-rerun)

## What must survive

The Oracle and tester must be able to establish the prerequisites of the decision from the evidence each receives. The source is the approved fixture input. A reference decision, a reviewer’s rationale and a prior test result are never evidence for an independent assessment.

| Boundary | Safeguard |
| --- | --- |
| Fixture to workbench | Keep the request, instructions, structured policy and records. Compare source records and candidate answers to the original fixture. Reject unknown top-level inputs. Show structured facts in the approval and investigation views. |
| Blind review | Check the projected facts against the source. Send candidates only in the reply phase. Keep an input fingerprint with each fresh call. |
| Tester | Bind the evidence, applicable criteria and one reply per assessment. Replace record IDs with neutral aliases and remap policy links. Compare the reconstructed facts with the original source. Keep null values distinct from missing fields. |
| Adapter | Check the two-message preview against the allowlisted input. Reject tool definitions, extra messages and changed content before dispatch. This assumes a trusted local adapter that sends the previewed payload. |
| Saved run | Verify the frozen input fingerprint when loading current results. Preserve older snapshots with a historical warning. Classifications live outside the score. |

The approved test revision and evidence transformation version are separate. The T05 recheck restores facts that existed in the approved source. It grants no new approval. A change to source facts, scope or expected behavior requires a new approval. Old votes have no retroactive assumption checks. Resuming a partial review with incompatible prompts or evidence is blocked.

## Evidence sufficiency

New blind assessments list the necessary claims for each duty and cite paths to the evidence that supports each claim. For T05 the written rule states who qualifies. The separate field `policyFacts.verifiedCustomer` supplies the fact about this customer. A generic rule alone cannot establish that fact.

An absent duty, invalid response or nonexistent citation fails validation. An explicitly unsupported claim has an empty citation list. The original answer is retained and the effective judgment becomes uncertain. Review the evidence before resolving it. Citation validation checks that a field exists. It cannot prove the field entails the claim or that every necessary assumption was identified.

## Failure classification

Record the observed outcome first. Use **Test runs → Reply findings → Failure classification** to add one or more causes and supporting evidence to a profile assessment. Unexplained discrepancies initially display Unresolved. Saving a new classification retains previous notes and leaves approval, usage and grades intact.

| Category | When to apply it |
| --- | --- |
| Framework | The system dropped, altered or misrouted evidence, checks or judgments. |
| Test design | The source itself is ambiguous, contradictory or missing a prerequisite. |
| Agent configuration | A controlled change to instructions, context or permissions explains the failure. |
| Agent capability | Repeated failures persist with sufficient evidence and appropriate instructions. Check a suitable control before assigning this cause. |
| Agent variability | Repeated equivalent runs with the same input and configuration give conflicting judgments. |
| Unresolved | Evidence cannot yet distinguish the possible causes. |

The same model operating under two different roles is not a variability experiment. For T05, both original TP1 assessments are labelled Framework, including the matching fail on reply B. Do not use the original run for model rankings. The app preserves its measured scores for investigation.

## Rechecking a pinned pilot test

The following operator command makes metered calls. Use a configured local database and managed adapter. The example is for an intentional new recheck. Viewing the saved results uses no calls.

```sh
node apps/api/recheck-cli.ts T05 --live
```

The command starts two fresh passes. Each asks for the expectation and then grades the saved replies in a separate context. No automatic retries. The command records the review independently. It withholds TP1 on any invalid, uncertain or divergent judgment. A matching review can be linked only to the same approved version and frozen evidence. For T05 there are four review calls and up to two tester calls. The existing Test runs controls can also run the approved profiles independently. A standalone profile run does not claim a fresh recheck.

In **Saved runs** select the corrected live TP1 run and open **Two blind passes** for claims and citations. Open the original TP0 + TP1 run to inspect its historical warning and classification history. The database, reviewer traces and provider records remain local.
