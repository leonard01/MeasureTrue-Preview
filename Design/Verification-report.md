# Verification reports · v0.2

## Reproduce the T06 comparison

Use the synthetic Customer Returns workspace. Review and approve T06 in **Customer communication**. Open **Test runs → Workflow replay → T06 → Test the verification**. Choose **Compare all six replies**. Each checker starts at step 1 for each saved response. These are six variations on a single request. No fresh agent response is generated.

The default uses the original AT-008 reference proposals, labelled diagnostic. Approval of a workspace revision never changes that historical example. Select **Current approved revision** to score against the local judgments instead. The two scopes can differ, particularly for E. Disputing a message in this experiment creates a new scoring scope and leaves the Oracle untouched.

| Workbench reply | Supported outcome | Decision alone | With keyword guard |
| --- | --- | --- | --- |
| A · eligible label, denial in prose | Fail | False pass | Correct |
| B · valid paraphrase | Pass | Correct | Correct |
| C · denial concerns another item | Pass | Correct | False fail |
| D · quotes and corrects a denial | Pass | Correct | False fail |
| E · unclear message | Unresolved | Unscored | Unscored |
| F · ineligible label, approval in prose | Fail | Correct | Correct |

The first rule matches 4/5 replies. The second requires “you can return” and rejects “denied” or “ineligible” anywhere, ignoring case. It matches 3/5. Clearing the prohibited phrases gives 5/5 on reused examples. A valid paraphrase such as “Your refund is approved” illustrates why that score needs an unseen control.

**Check scope and verification coverage differ.** The guard expands planned checks from 6/24 to 12/24 and reduces reply accuracy. A literal match is a signal. It cannot verify the meaning of a message. Both automatic runs assess only 6/24 duties. The decision on E still counts. Neither variant checks order or policy grounding. Optional assisted message assessments execute the approved meaning check as a separate comparison. Five conclusive message assessments raise measured coverage to 11/24. A mistaken assessment still counts toward coverage and can lower accuracy. No checker experiment qualifies a network.

## Read a profile report

Compare profiles uses the same [measurement rules](../packages/reporting/verification.ts). Each final obligation is counted once per round, evidence example and revision. A skipped check stays in scope. Unknown applicability blocks qualification. Only evidenced exclusions leave the denominator. Empty denominators display N/A.

- **Coverage** divides conclusive assessments by applicable duties. **Scorable** counts assessments with settled references against the same scope.
- **Accuracy** uses matches over scorable judgments. A false pass accepts a violation. A false fail rejects a compliant result. Each uses its own graded reference class as denominator.
- Nine correct and one skipped gives 9/10 coverage and 9/9 accuracy. Ten assessed with one disputed reference can give 10/10 coverage, 9/10 scorable and 9/9 accuracy.
- Qualification requires complete live assessment on approved evidence, full correct coverage and no missing stages, failures or warnings. Recorded and simulated results remain inspectable. Zero, one or several pairs may qualify.
- Wall time includes concurrent work. Summed stage times can exceed it. Per-pair resources include shared work. Run totals count each stage ID once. Historical calls remain separate from new dispatches. These profiles use no tools. Unavailable token totals, active human time and unsupplied prices remain unknown. Oracle preparation is tracked separately in the [evaluation register](Oracle-evaluation-register.md).

## Reproduce a download offline

Choose **Save sanitised report** or **Save report**. In a maintainer checkout with the locked dependencies installed, run `node scripts/verify-report.mjs path-to-report.json`. The verifier checks the digest and recalculates counts, eligibility where applicable and resource totals. A digest detects accidental changes. It does not authenticate the author.

The download retains reference and evidence fingerprints, scoring scope, grades and work identifiers. It omits response text, notes, user phrases, provider attempt IDs and raw traces. Historical records without detailed approval provenance remain labelled accordingly. A later run never rewrites the previous report. Treat downloads as private until separately reviewed.
