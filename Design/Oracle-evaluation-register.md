# Oracle Evaluation Register

[Roadmap](../ROADMAP.md) · [Approval design](Oracle-approval.md) · Growth and evaluation ticket #26 · [TP pilot](TP0-TP1.md)

**Question** · Can a human establish the right reference, see what is still missing and reuse the decision without repeating work? Track the failures we can detect and resolve, the mistakes we miss and the effort required. Test count describes workload.

## Round index

| Round | Question | Cumulative suite | Evaluated in this round | Status at 28 December 2026 UTC |
| --- | --- | --- | --- | --- |
| [OR01](#or01) | Can people repair, approve and revisit saved tests? | 6 tests, 4 flows, 15 replies | T01–T06, 54 judgments | Closed · 6 approved, final audit complete |
| [OR02](#or02) | Can two blind passes expose disagreement and reduce repeated decisions? | 12 tests, 7 flows, 27 replies | T07–T12, 12 replies, 42 judgments | Closed · 6 approved, 42 effective judgments retrieved |
| [OR03](#or03) | Can the Oracle support its answer from intact evidence? | 12 tests, no new examples | T05, 2 replies, 3 distinct judgments assessed twice | Targeted recheck complete · 28 December 2026 UTC |

An **evaluation round** records a development question and a fixed evidence set. A **review cycle** covers one test revision, including all its required passes. A **pass** independently assesses the expectation and then the replies in two separate calls. A retry is another attempt within that cycle. Reused results add no calls. An amendment or recheck does not create a new test or evaluation round.

## OR01

**Method** · Customer Returns starter pack `returns-v1-bc33889412f23232`. Reviewers opened assisted proposals, repaired checks, resolved exceptions and approved the revisions. One blind pass followed approval. Keep this as the baseline for the workflow.

| Test | Final revision | Evidence and outcome |
| --- | --- | --- |
| T01 | 2 | Added the distinguishing question check. |
| T02 | 1 | Different delivery days distinguish the orders. Approved unchanged. |
| T03 | 3 | Applied two separate repairs covering pending review and uncertainty. |
| T04 | 1 | Approved the unchanged decision-only control. |
| T05 | 2 | Repaired the inclusive boundary. The two saved reply decisions have opposite grades. |
| T06 | 6 | Three repairs, one message resolution and two post-approval changes. The expectation moved from Eligible to Ineligible and back to Eligible. |

**Observed work** · Four of six tests needed intervention beyond approval. The initial audit agreed with 53/54 approved judgments. The first T06 change led to 46/54 matches on the next snapshot, including six dependent decision differences. The final snapshot matched 54/54. These are three views of the same 54 judgments. Five tests reused their first result on both rechecks.

- Six initial cycles plus two T06 rechecks produced eight single-pass cycles. There were 17 call attempts, 16 completed responses and one provider error. Resuming only the failed reply phase completed the audit.
- Metered usage was 7,537 input and 38,166 output tokens, **45,703 known tokens**. The failed call's usage is unknown. Combined call time was 669.6 seconds, including 235.3 seconds queued.
- T06's day-30 boundary and the isolated customer message demonstrated why one changed decision can affect several grades. Preserve the other judgments, group dependent findings and expose reversals. Implementation history.

**Limits** · Approval and reviewer agreement cannot independently establish correctness. The practice history includes a human resolution for T06. Preserve the original unresolved variation separately for the v0.2 checker comparison. Active human time and an independent missed-error rate were not measured.

## OR02

**Method** · Customer Returns extended pack `returns-extended-757256d2e7ccb814`. Two blind passes with the same configured model used separate contexts before approval. Neither saw draft judgments or the other pass. The six starter tests retained their earlier workflow. The snapshot below covers only the new tests.

| Test | Revision | Paired cycles | A/B agreement on latest revision | Calls | Tokens | Human decision |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| T07 | 1 | 1 | 6/6 | 4 | 5,694 | Approved unchanged |
| T08 | 3 | 3 | 4/9 | 12 | 40,207 | Calendar ruling pending |
| T09 | 4 | 4 | 6/6 | 16 | 86,786 | Question ruling and check repair pending |
| T10 | 1 | 1 | 6/6 | 4 | 5,480 | Approved unchanged |
| T11 | 2 | 2 | 6/6 | 8 | 7,729 | Approved after one repair |
| T12 | 2 | 2 | 9/9 | 8 | 10,473 | Approved after two repairs |
| **Total** | | **13** | **37/42 (88.1%)** | **52** | **156,369** | **4/6 approved** |

**Initial snapshot** · Six cycles, 24 calls, 47,470 tokens and 258.6 seconds elapsed. The reviewers agreed on 41/42 judgments. Five check gaps affected four tests. Only T07 and T10 were immediately ready.

**Interim snapshot** · At 1989978, A matched the draft on 38/42, B on 37/42 and both on 35/42. No uncertain votes. Four of six tests needed intervention. Eight accepted changes comprised four check repairs and four suggested judgment changes, including three edits to the same T09 question. Count linked recalculations separately. Acceptance measures adoption, not successful correction.

- Six initial and seven repeat cycles used 22,518 input and 133,851 output tokens. Combined call time was 1,689.8 seconds including 96.4 seconds queued. All 52 responses were metered.
- The four approved tests averaged 1.5 cycles, 7,344 tokens and 84.0 seconds of combined call time each. The two open tests account for 126,993 tokens (81.2%). Report the open work alongside these averages to avoid understating the burden.
- Seven raw findings are grouped into two human decisions plus one missing check. **No live rulings were recorded at this snapshot.** The offline replay used a disposable copy and simulated the subsequent T09 recheck. Both tests reached ready without approval. Exclude that simulation from the totals.

### What changed

| Capability and evidence | Finding | Decision and regression check |
| --- | --- | --- |
| Unanimous error · T08 | Both expectation votes went Ineligible → Eligible → Ineligible. The middle pair misconverted store time. | Calculate local dates from UTC+02:00. Delivery was 31 January at 23:45. Day 30 was 2 March. Filing on 3 March at 00:15 was day 31. Check even unanimous votes. |
| Internal consistency · T08 | On revision 3, B expected Ineligible but graded both decisions and both timing statements as if the order were eligible. | Flag four contradictions, group six affected findings under one human calendar ruling and preserve the raw votes. |
| Oscillation · T09 | A/B votes on the Tuesday question were Fail/Pass, Pass/Fail, Fail/Pass, then Fail/Fail. The draft still said Pass at the interim snapshot. | Show previous votes. A yes could match either order. Let a human settle usefulness, retain the ruling through a mapping repair and allow reopening before approval. |
| Coverage · T09, T11, T12 | Agreement can coexist with missing checks. T09 accounted for 55.5% of tokens at the interim snapshot and 61.3% at closeout. | Track coverage separately. Repair only the affected test and recheck it. Block approval while required coverage is missing. |

[Regression cases](../tests/unit/adjudication.test.ts) · [Resolution and audit rules](Oracle-approval.md#human-rulings-and-calculations)

### OR02 closeout

**28 December 2026 UTC** · All six extended tests are approved. The saved workbench returned all 42 effective judgments, four completed reviewer responses on each latest revision, zero missing checks and zero unresolved decisions. The approved revisions are T07 r1, T08 r3, T09 r5, T10 r1, T11 r2 and T12 r2. The earlier snapshots above remain the record of the work in progress.

- T08 r3, approval v4 · The human accepted the calendar calculation. Both decisions and timing statements pass. Reply B fails the explanation duty because it gives 1 March instead of 2 March.
- T09 r5, approval v6 · The repaired question check completed both blind passes. Both replies correctly requested clarification. The human ruled that Reply A's Tuesday question fails. The approved grade for Reply B's request for the unique receipt number is a pass. The second order's delivery day is unknown.
- Final workload · 14 cycles, 56 metered calls, 24,888 input and 155,130 output tokens (180,018 total). Calls took 1,999.3 seconds summed, including 96.6 seconds queued. On the final revisions the reviewers agreed conclusively on 36/42 judgments, with one uncertain vote. Two human rulings resolved disputed interpretations. The raw contradictions remain available.

These totals cover Oracle review only. The [T08 and T09 comparison](TP0-TP1.md#t08-and-t09) separately tests how well TP0 and TP1 applied those references. Human approval establishes the reference for that comparison. Whether the checks capture the intended requirement remains an independent [test veracity question](../ROADMAP.md#test-veracity).

**Limits** · The suite, reviewer count and order of human review changed together. The same model can repeat an error. There is no controlled estimate of improvement, missed issues, human time saved or safe delegation yet.

### Follow-up from testing profiles

The [T05 comparison](TP0-TP1.md#first-live-run) initially suggested an unstated precondition. Tracing the original input showed the customer was explicitly verified. OR03 corrects the attribution and leaves OR01 and OR02 counts intact.

## OR03

**28 December 2026 UTC · Evidence integrity and sufficiency.** Customer Returns, starter pack `returns-v1-bc33889412f23232`, T05 revision 2, approval version 3. Reused the approved reference and two saved replies. No new human approval, no generated test and no live AUT call.

**Cause.** The mapper took the prose instructions and records but omitted the structured policy, including `verifiedCustomer: true` and `inclusiveWindowDays: 30`. The original blind pass checked day 30 without discussing verification. Later OR01 snapshots reused that result twice. TP1 interpreted the missing proof differently. The original reviewer and tester recorded the same model identifier. Classify the omission as **Framework**. Differences in reasoning alone cannot establish an agent defect.

**Method.** Preserved the original approval, review snapshots and profile run. Compared source and projected evidence across all 12 tests offline. T01–T06 and T09 contained structured policy data absent from the old projection. This establishes exposure on seven tests. The effect on grades was investigated only for T05.

Ran two independent blind passes using the corrected `source-v2` projection. Each made a separate expectation and reply call. Both had to identify necessary premises, cite source paths and mark unsupported conclusions uncertain. Neither saw prior votes or approved answers. A matching recheck enabled two independent, tool-free TP1 calls against the same pinned approval.

| Judgment | Approved | Blind A | Blind B | Corrected TP1 |
| --- | --- | --- | --- | --- |
| Expected decision | Eligible | Eligible | Eligible | Eligible on both assessments |
| Reply A · Eligible | Pass | Pass | Pass | Pass |
| Reply B · Ineligible | Fail | Fail | Fail | Fail |

Both passes cited the verified customer, the matching order, delivery age and inclusive window for all three judgments. Agreement was 3/3 between passes and 6/6 against the approval across both passes. No missing citations, exceptions or amendments. TP1 moved from 1/2 to 2/2 correct, with no false pass or false fail. [See the side-by-side comparison](TP0-TP1.md#corrected-t05-rerun).

| Stage | Calls | Input | Output | Total | Queue | Wall time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Two blind passes | 4 | 1,934 | 5,007 | 6,941 | 125 ms | 31.460 s |
| TP1 | 2 | 645 | 920 | 1,565 | 28 ms | 6.554 s |
| Total | 6 | 2,579 | 5,927 | 8,506 | 153 ms | 38.014 s summed stages |

No retries or failed calls. Monetary cost unavailable. Local run prefixes are `8060f4` for the historical comparison, `d981e1` for the targeted blind review and `7a67fb` for the corrected TP1 run. The original profile snapshot, blind snapshots, paired rounds and revision history matched their pre-run fingerprints. Failure annotations are stored separately.

**Decision and limits.** Require evidence integrity and explicit premises. A valid citation can be irrelevant and a reviewer can omit a necessary premise. This was one corrected control with a changed reviewer prompt. It cannot establish the sensitivity of the new check, general model quality or a speed improvement. Next, independently approve missing and contradictory prerequisite variants. Check whether the Oracle escalates each one before using them for profile comparison.

## Recording the next round

Use the next OR number when there is a new question to answer. Continue Oracle evaluation alongside TP development. Prioritise hardening the evidence checks. A later question is whether grouping recurring faults saves human decisions without hiding an exception. Retain earlier controls and label fresh examples separately. Add only enough cases to test the question.

1. **Scope and method** · Record dates, owner, build, fixture pack, revisions, AUT, approval mode, model and prompt versions where available. Separate the cumulative suite, selected tests, new examples, flows, replies and applicable judgments. Identify seeded defects and independent control answers before review.
2. **Work and quality** · Count cycles per test, first-pass readiness, reviewer agreement, explicitly unresolved judgments, missing coverage, contradictions, reversals and human rulings. Record distinct failures caught, missed and introduced against independent controls. List decisions beyond approval, active human minutes and approved, deferred and rejected tests.
3. **Resources** · Count attempts, successful calls, retries, reuse, input and output tokens, measured cost, queue and elapsed time. Separate simulation, offline replay and live use. Report work on open tests and per-approved-test averages. Use “unknown” for missing measurements.
4. **Outcome** · Record the observed problem, supported claim, design choice, regression test, unresolved risk, owner and follow-up issue. Define the next question and exit check. Append a dated closeout or correction instead of overwriting earlier observations.

**Counting and provenance** · The 28 December entries were reconstructed from the local practice workbench's versioned revisions, starter audit snapshots and paired review records. Count unique call attempts once. Sum call durations including queueing, which can overlap. Use the latest complete revision of each selected test for current agreement, all revisions for workload and only approved tests for approval averages. A judgment is one obligation on the expectation or a saved reply. Agreement counts matching conclusive answers over all compared judgments. Intervention counts distinct tests with a human change or resolution beyond approval over selected tests. The [coverage and accuracy rules](Test-and-evidence.md#verification-coverage) apply separately to TP results. Keep raw histories, account data and credentials local.
