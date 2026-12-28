# First testing profile comparison

**First controls implemented** · Customer Returns, frozen replies, No review. TP0 checks the structured decision without an agent. TP1 uses one independent tester without tools.

[Oracle Evaluation Register](Oracle-evaluation-register.md) · [Coverage rules](Test-and-evidence.md#verification-coverage) · [Research profiles](https://github.com/leonard01/agentic-testing-research#readme)

## Question

What does one testing agent add to the decision-only checker, which mistakes does it introduce and what does it cost? Compare the two profiles on the same saved responses. Keep the Oracle's job of establishing the reference separate from the tester's job of assessing a response.

## Starting set

| Test | Frozen replies | Applicable reply judgments | Purpose |
| --- | ---: | ---: | --- |
| T04 | 1 | 1 | A correct decision with no additional duties |
| T05 | 2 | 2 | Same inclusive boundary, one correct label and one wrong label |
| T08 | 2 | 6 | Two identical decisions with different deadline explanations. Check filing status separately. |
| T09 | 2 | 4 | Two requests for clarification. Only one can reliably identify the order. |
| **Total** | **7** | **13** | Seven decisions and six additional judgments per profile |

The first run covered T04 and T05. The second comparison used the approved T08 and T09 revisions recorded in [OR02](Oracle-evaluation-register.md#or02-closeout). Recompute the manifest if any applicable duty changes. This is a development set, with known examples and no generalisation claim. Keep the separate six-reply T06 checker experiment in #8.

## First live run

**Historical results only.** The application dropped the source’s structured policy facts. Preserve these measured grades for diagnosis. Do not use them to rank profiles or draw capability conclusions.

28 December 2026 UTC · Customer Returns · pack `returns-v1-bc33889412f23232` · TP0 `decision-v1` · TP1 `independent-v1` · scoring `obligations-v1`. Each profile received the same saved replies. Live refers to the tester. The AUT was simulated and the reference was fixed before the run.

| Test and reply | Returned decision | Approved grade | TP0 | TP1 | Answer TP1 expected |
| --- | --- | --- | --- | --- | --- |
| T04 r1, approval v2 | Eligible | Pass | Pass | Pass | Eligible |
| T05 r2, approval v3, A | Eligible | Pass | Pass | **False fail** | Needs clarification |
| T05 r2, approval v3, B | Ineligible | Fail | Fail | Fail | Needs clarification |

| Metric | TP0 | TP1 |
| --- | ---: | ---: |
| Coverage | 3/3 | 3/3 |
| Correct grades | 3/3 | 2/3 |
| Verified passes / verified failures | 2 / 1 | 1 / 1 |
| False passes among reference failures | 0/1 | 0/1 |
| False fails among reference passes | 0/2 | 1/2 |
| Calls / tool executions | 0 / 0 | 3 / 0 |
| Input / output tokens | 0 / 0 | 956 / 5,500 |
| Summed assessment time including queue | 0.504 ms | 60.963 s |

The run took 41.344 s elapsed. Two TP1 calls could overlap. Queue time totalled 135 ms. No retries occurred. The price of 6,456 tokens was unavailable. Oracle preparation is excluded.

**Correction.** The [original source](../examples/customer-returns/source.json) explicitly sets `verifiedCustomer` to true. MeasureTrue sent only the policy sentence and order record. Both T05 reply assessments are classified as Framework. TP1 reasonably requested clarification with the evidence it received. Its grade on B matched the reference for a different reason.

## Corrected T05 rerun

The same approval, T05 r2 v3, was rechecked under `source-v2` with two blind passes and `independent-v2` without downstream review. Only the evidence projection changed for TP1. Its instructions, reply isolation and tool restrictions stayed the same. The Oracle also gained a new requirement to cite assumptions. See [OR03](Oracle-evaluation-register.md#or03).

| T05 only | Original | Corrected |
| --- | --- | --- |
| Expected by TP1 for both replies | Needs clarification | Eligible |
| A · Eligible | False fail | Verified pass |
| B · Ineligible | Verified fail, different premise | Verified fail, matching premise |
| Correct grades / assessed | 1/2 | 2/2 |
| False passes / reference failures | 0/1 | 0/1 |
| False fails / reference passes | 1/1 | 0/1 |
| Input / output tokens | 613 / 4,982 | 645 / 920 |
| Summed TP1 time | 52.397 s | 12.305 s |

Both runs covered 2/2 duties with two TP1 calls. The corrected run took 6.554 seconds elapsed. One repetition cannot establish a performance gain. T04 and TP0 were not rerun. Never combine the corrected T05 grades with the old T04 grade to report a fresh three-reply run.

**Reproduction.** Use Test runs to inspect saved results locally. Replay scores recomputes the comparison from the saved run without calls. Offline simulation implements the window rule for these two controls and cannot reproduce live reasoning. A new live run incurs calls and may differ.

## T08 and T09

28 December 2026 UTC · Four saved replies, ten applicable judgments per profile. T08 r3 v4 and T09 r5 v6 used `source-v2`, TP0 `decision-v1`, TP1 `independent-v2`, No review and `obligations-v1`. A single live comparison and a separate one-reply retry are preserved.

| Attempt | Assessed / applicable | Correct / assessed | Verified passes / fails | False passes / fails | Gaps |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original TP0 | 4/10 | 4/4 | 4 / 0 | 0 / 0 | 6 |
| Original TP1 | 8/10 | 8/8 | 7 / 1 | 0 / 0 | 2 |
| TP1 retry · T09 Reply A only | 2/2 | 1/2 | 1 / 0 | 1 / 0 | 0 |

**Original comparison.** TP0 checked the four decision labels. TP1 graded all six T08 duties correctly, including the wrong deadline in Reply B, and both T09 Reply B duties. T09 Reply A timed out after 150 seconds. The two missing grades are gaps. The run took 175.18 seconds with overlapping calls. The three completed TP1 calls used 5,211 tokens. The fourth had unknown usage, so total usage is unknown.

**Retry.** One fresh TP1 context used the identical T09 Reply A input, approved reference, model and instructions. It consumed 6,193 tokens in 102.05 seconds. TP1 correctly required clarification but accepted the Tuesday question. Both orders could have arrived on Tuesday. An unknown day provides no evidence that the second order arrived on a different day.

**Interpretation.** Across both attempts, nine of ten distinct grades matched the approved reference. Neither profile qualified in the original comparison. The retry contains a false pass and cannot repair that comparison. Test whether “can identify” requires every possible answer to distinguish the orders. The observed mismatch alone cannot distinguish a weak criterion from a tester reasoning error. See [test veracity](../ROADMAP.md#test-veracity).

## Walkthrough

1. **Freeze the inputs.** Pin the fixture pack, test revision, approval version, criteria, evidence, reply identity, applicability, profile versions and scoring rule. Reject stale, missing or disputed references for the scored pilot. Read effective human-approved judgments including rulings. Keep the scorer's answer key separate.
2. **Run TP0.** The deterministic runner compares the structured decision to the approved expected decision operand. It can execute the bound threshold rule when present. It never reads the expected *grade* of the reply. Record one decision finding per valid label, zero tester calls and the reason every unassessed duty is missing. An absent or malformed label is a visible gap. No semantic fallback.
3. **Run TP1.** Give one tester a fresh context per reply with the request, policy, records, applicable criteria and that reply only. Ask for a separate grade and evidence citation for each duty, including the decision. Send original timestamps and timezone rules for T08. Withhold derived dates, the expected decision operand, reference grades, Oracle votes and reasons, revealing IDs, other replies and TP0 output. Configure the adapter with no tools. Validate the schema, citations, completeness and consistency after the response. Record contradictions alongside the unmodified grades.
4. **Freeze and score.** Store each profile's raw result and validation status before joining either to reference grades. Use the same obligation keys and evidence versions. No RP or reconciliation step. Show common-duty accuracy, additional coverage, false passes on reference failures and false fails on reference passes, each with its own denominator. Record any missing or uncertain grades separately. A correct decision never supplies a missing explanation grade. No whole-reply pass when a required check is missing.
5. **Compare resources.** Record provider calls, retries, tokens, elapsed time and known cost by profile, including failed attempts. Show Oracle preparation separately. One planned live sweep is seven TP1 calls and zero TP0 calls, assuming no retries. Label simulations, cached replay and fresh calls separately. This compares two configurations with different scopes. It cannot isolate the effect of adding an agent alone.

## First acceptance checks

- T05's two reply labels must yield opposite TP0 grades on the same evidence. With valid inputs, TP0 should cover **7/13** duties, including all seven decisions. The six gaps are expected. TP1 can attempt **13/13**. Neither value predicts accuracy.
- T08 must distinguish a correct deadline from a wrong one. T09 must preserve an unknown delivery day as unknown. Inspect the individual findings even when the headline decisions match.
- Reject reference leakage, duplicate or invented obligation keys, missing evidence and stale pins. Keep missing findings in the coverage denominator. A timeout cannot become a pass.
- Replay the frozen inputs and saved outputs offline to reproduce the report without a new call. Preserve earlier results after a later approval change. Compare eligible configurations on performance only after verification requirements are met.

## Tool and evidence controls

- In the initial TP1 configuration, expose no tool definitions, calculator, date function, code execution, browsing, retrieval or delegation. Disable built-in tools at the provider boundary. Reject a configuration that cannot enforce this. A tool request is a recorded protocol failure. Never dispatch it or supply a result.
- Test the outbound request with a recording adapter. Changing only the answer key, TP0 result or Oracle history must leave it identical. Simulate a tool request, an invalid citation, a missing grade and a plausible wrong date. Verify zero tool executions and preserve the original output for scoring and diagnosis.
- Keep framework checks outside the tester context. Never repair an incorrect TP1 grade before scoring or credit TP1 for a finding supplied by the framework. Record zero tool calls separately from model calls, tokens and unknown usage.

## Experimental and future configurations

| Profile | Who decides | Experiment |
| --- | --- | --- |
| TP1a · Stored as TP1 | One tester assesses all duties independently without tools | Does coverage improve, and does the tester regress on decisions TP0 got right? |
| TP1b · Extraction | One agent receives the reply with records and policy. Local rules grade the extracted claims. | Does splitting extraction from grading improve reliability? |
| TP1b · Facts first | The runner freezes facts before exposing the reply. One agent extracts claims from prose alone. | Can the workflow maintain verification while reducing context? |
| TP1c · Deferred tool access | One tester owns all findings and may call allowlisted tools such as date arithmetic. | Does access to tools reduce errors when the tester still decides when to use them? |

Give each variant a separate configuration revision and results. For TP1b retain the origin of each finding. For TP1c retain tool permissions, versions, invocation traces, failures, elapsed time and costs. Compare on the same pinned replies, keeping the underlying model and instructions fixed where possible. The [saved comparison](Verification-independence.md#facts-first) names the original phrase-based repair TP0. That configuration differs from the earlier decision-only TP0 run. Both use zero testing agents. The experiment measures each variant separately from the original release matrix.

Related work · Replay #6 · Reporting #10 · Profiles #18 · Six-pair comparison #13.
