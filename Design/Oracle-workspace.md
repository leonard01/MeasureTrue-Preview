# MeasureTrue · Oracle workspace

## Start with a group

The [approval modes and flow templates](Oracle-approval.md) describe the v0.1 entry point. Open a customer flow to inspect the common steps and how its examples differ. Review one proposal or the group. Choose **Apply suggested fix** for a known correction, **Edit** for a manual change or **Investigate** for the four-step workflow below. Filter exceptions when only a subset needs attention. Use **Approve** separately to accept conclusive judgments on the saved revision.

For independent review, start with **Investigate** before revealing any proposals. An exposed member remains assisted. Unopened members retain their own disclosure status.

The [application architecture](../ARCHITECTURE.md#independent-review-boundary) defines which information reaches the browser. The [test and evidence model](Test-and-evidence.md) makes each obligation independently reviewable. Show the source criterion, applicability, planned checks, reference status and observed coverage separately for each duty.

The [roadmap](../ROADMAP.md) splits this design across releases. v0.1 covers independent human review of the [predefined tests](Starter-suite.md), basic structured editing and approval. v0.2 adds grouped checks, replay and comparison. The [v0.3 walkthrough](MeasureTrue-Walkthrough.md) connects a generated draft to this workspace and passes the approved revision to profile selection, the [network view](MeasureTrue-Network.png), comparison and human approval of a test-specific default. Generator feedback is a later design study.

## First useful outcome

A reviewer can open a saved test, work out the right decision from source evidence, then independently assess the wording of an actual saved reply. They can explain a discrepancy, record it and return to it. The source test, reply and original reference remain intact.

Start with one project, one read-only suite, one reviewer and a local record of their work. Test generation, agent connections, live model calls, automated adjudication, performance dashboards and a general-purpose import tool can wait.

## Core architectural principle — semantic fidelity

Preserve meaning first, then optimise readability, then brevity. MeasureTrue must show exactly what the test does. Keep the business requirement, executable check, oracle judgment and observed outcome distinct. An unchecked obligation remains visible even when another check passes.

The first implementation has two views, **English** and **Test code**. Both refer to the same versioned test and selected operation. The workbench below supersedes the earlier four-tab layout.

## Workbench screens

1. **Oracle** opens the flow groups. Inside **Investigate**, move through Expectations, Checks, Saved replies and Approval. Keep the queue, primary evidence and decision together. At narrower widths put the queue above the evidence and move the judgment below it.
2. **Test suite** lists saved tests, versions and associated replies. Open the selected case in Oracle. Keep authoring and generation controls off this screen.
3. **Review log** shows original judgments, comparisons, unresolved issues and subsequent corrections. Link each entry to the precise source revision, test, requirement and reply when applicable.
4. **Verification** joins in v0.2 with the saved AT-008 exercise. Test the checker against the same response variations before and after changing the rules.

### Test the verification · Customer return message

This v0.2 design study uses a different reply order from T06. In v0.1, inspect the six saved replies manually. The [starter suite](Starter-suite.md) identifies them in workbench order.

![One saved request with six different replies](variations.png)

The [AT-008 customer-message-consistency fixture](https://github.com/leonard01/agentic-testing-research/blob/15bba5c8485a779bf65171dee7c37a97ae426163/examples/agentic-testing-methods/at008-fixtures.mjs#L35-L72) has one request, a verified order delivered on 2 January and an inclusive 30-day policy evaluated on 1 February. The example uses the original six authored responses, decision labels and reference judgments. The proposed literal text checks are experiments in the preview.

1. Select **Test the verification**. Each reply starts from step 1 with the same order, request and policy. The initial check accepts an ELIGIBLE decision. Inspect B, which denies the return in the message despite having the expected label. Inspect E for the reverse problem.
2. Select **Edit checks → Try keyword guard → Save draft & retest all six**. The decision must match, at least one required phrase must appear, and no prohibited phrase may occur. These are literal, case-insensitive substring checks. Blank phrase groups are inactive.
3. Open **Compare runs**. B is corrected. C quotes and corrects a denial. D denies a different item. Both C and D are valid replies incorrectly rejected by the keyword rule. The first run matches four of five conclusive references. The draft matches three.
4. Try **Require approval phrase**. Five of five on this set is a development result. A valid paraphrase without that exact phrase is a useful candidate for a separate, held-out test. The checker does not establish that the evidence grounding is correct.
5. The message in F is unresolved. Preserve the checker output and keep it outside the denominator. A disputed reference also stays outside the next run. Retain the scoring scope of previous runs. The diagnostic table uses saved assessments. Confirm them independently before relying on accuracy figures.

![Two rules evaluated on the same saved replies](verification-comparison.png)

### Variation ownership and generator feedback

The test generator supplies the complete set of input and response variations, including legitimate alternatives, unacceptable replies, edge cases and contrasting controls. Each version retains its provenance. An independent reviewer verifies the expectations. The first workbench uses saved examples in place of a generator.

**Generator feedback** records proposed additions, edits and removals with a reason. The original pack remains frozen. References, verification-rule defects and defects in the generated variations are separate issues. A valid negative example exposing a weak checker should be retained.

The preview flags a review at two pending suggestions by default. The threshold is configurable and illustrative. Count additions separately from distinct affected originals. Exclude duplicate suggestions and never count a checker miss as a generator defect. Review the specification, generation instructions and sampled cases before accepting a new set. Require independent references for new or changed variations. Retain the original baseline.

![Local suggestions and generator review trigger](generator-feedback.png)

### Walkthrough · Identify the order

In v0.1, open T01, review both records, verify the expectations, then open **Checks → Edit checks**. Add a meaning check for the useful question, inspect both readings and save the revision. Judge all three replies before approval. Open [Workflow replay](Workflow-replay.md) for v0.2 interactive runs and grouped editing. Routing questions to an author follows the preview.

![MeasureTrue Oracle workbench with the saved test, two order records and an independent expectation review](workbench.png)

The workbench prototype uses T01 from AT-004 v3. Its four replay steps are a presentation of the saved fixture and label check. There is no live navigation or new agent call. Start on **Saved reply C**. Leave **English** selected or use **Test code** to inspect the same fields and check binding.

1. **Load order records.** Select **Run step 1**. Inspect both matching headphone orders and their confirmed delivery days.
2. **Read the request.** Select step 2, then **Run to here**. Choose the required decision and enter a reason before opening any reply. Use **Record & compare** to reveal the expected decision. Verify it or flag a disagreement.
3. **Load saved reply.** Select step 3 and **Run to here**. Confirm the run starts at step 1 and stops before the decision check. Compare the wording with both deliveries.
4. **Check the decision.** Select **Run full test**. Inspect what the passing label comparison leaves unchecked. The reviewer can log **Ask the test author** or **Request correction** on this step without contacting another service.
5. **Edit the coverage.** Select **Add missing check** or **Edit checks** and choose **Decision + human review**. Inspect the preview, optionally add a reviewer note and select **Save draft**. The unchanged decision check retains its judgment. The new check addresses the existing question obligation. It needs a separate assessment.
6. **Review the question.** Run the full draft from step 1, judge whether the question helps distinguish the orders and give a reason. Compare with the saved reference and confirm or flag the finding.
7. **Compare runs.** Select the original four-step replay and the five-step draft on the same reply. Check the label outcome and wording coverage separately. Try saved reply A on the draft for a useful contrast. The original source records remain unchanged.

![Original and revised checks on the same saved reply](compare-replays.png)

## Proposed approval lifecycle

These are the detailed investigation steps. Assisted review combines acceptance of the displayed judgments in one human action and records their provenance per obligation.

The obligation and [coverage rules](Test-and-evidence.md#verification-coverage) are agreed. Use the saved records and change a compatible check, evidence field, numeric bound or literal through the shared structured editor. A source change requires a new pack. Save check changes in a child revision and approve its scope explicitly. The remaining execution steps describe the roadmap.

1. **Establish scope.** Start from the requirement, acceptance criteria and source evidence. Before looking at the assertions, identify every applicable obligation and acceptable alternative. Record an evidence-based reason for any exclusion. Show unknown applicability as unresolved.
2. **Verify expectations.** For each obligation, have the reviewer record what should happen before seeing the proposed answer. If revealing one answer would give away another, collect both independent judgments before revealing either.
3. **Inspect the checks.** Show the actual operation for each obligation in English and Test code. Mark a missing or inadequate check explicitly. A verified expectation can coexist with an inadequate test. Request a correction and reopen only affected parts when a revision arrives.
4. **Adjudicate examples.** Judge individual replies against each duty before revealing their saved assessments. Include valid alternatives and defective examples. Preserve partial knowledge when only one part is ambiguous. Keep independent judgments separate from the tester’s outputs.
5. **Decide readiness.** Show required expectations, suitable checks, supporting examples, gaps and exclusions. Block full approval while a mandatory expectation, check or required example is unresolved. Allow a documented, narrower scope only with explicit human agreement before comparison. A reviewer may return a draft for correction without rejecting a valid reference.
6. **Approve explicitly.** Bind the decision to the test, obligation revisions, source snapshots, approved references, exclusions, reviewer, rationale and time. Save approval separately from any later choice of a testing network. An approved test may still expose a failing agent.
7. **Reassess changes.** Keep the original approval and mark affected uses for review. A reference correction can permit rescoring of compatible frozen verdicts. A changed input or task may require fresh evidence. Never silently transfer approval to a changed scope.

For T01, the panel could show **2 obligations · 2 expectations verified · 1 check mapped · Question unchecked**. With no run, execution coverage is unavailable. When a saved tester result shows only a decision assessment, [verification coverage](Test-and-evidence.md#verification-coverage) is 1/2. A human establishing the answer for the question does not fill the tester’s gap.

### Expectations

1. Show the customer request, applicable instructions, facts and question being decided. Start with the decision label as one independently reviewable obligation.
2. Allow a reviewer to inspect the test in either view, select an outcome and cite the deciding fact. Allow insufficient evidence with a reason.
3. Save the first judgment before revealing the imported decision. Present agreement or disagreement and the specific obligation covered.
4. Require a separate action to verify, dispute or request evidence. Agreement alone cannot verify the reference. A decision-level approval leaves the reply wording unassessed.

### Executions

1. Select an exact saved reply. Show the request, available records, response and the applicable wording requirement. Keep reference assessments, pre-existing verdicts and revealing reply IDs hidden.
2. Record whether the reply satisfies the requirement and why, or what evidence is missing. Keep this judgment specific to that reply.
3. Reveal the saved assessment, cited evidence and rationale. Distinguish the agent response, the limited decision check and the human evaluation of the wording. Show a saved tester verdict only if one actually exists.
4. Confirm, dispute or refer the finding. A corrected reference gets a new version. Preserve the original record and identify affected results for reassessment.

### Run a test from the Oracle workspace

The reviewer chooses where to stop. Every run begins at step 1 of the selected test revision. Offer **Run through step N** on a step and **Run full test** on the test. Show the range before starting. The Oracle workspace requests a run from the shared test runner.

- In v0.2, replay the selected saved inputs and response from their original starting point and execute supported checks locally. Label the run **Saved replay**. Never claim to have repeated a live interaction or reconstructed unrecorded navigation.
- Start each replay with clean state. Follow the test’s actual conditions, dependencies and stopping rules. Show inputs, outputs, evidence and status for each reached step. Distinguish a skipped branch, a blocked step and later steps outside the requested range. A partial run cannot pass the whole test.
- Allow the reviewer to inspect any recorded step without rerunning it. After editing a draft, run from step 1 again. If an edit makes the saved evidence inapplicable, stop and identify the fresh evidence required.
- Preserve each run and its test revision. During independent review, keep references and verdicts hidden until the first judgment is recorded. Future live runs must establish a safe starting state and account for repeated side effects before dispatch.

### Proposed author clarification

Offer **Ask the test author** on a selected step. For saved cases, show recorded author notes when available and allow the reviewer to log an unanswered question. The first build needs no generator.

Later, let a reviewer explicitly request clarification from the original generator when available. Show the exact step, source requirement and permitted context before sending. Keep human judgments, hidden references and unrelated customer evidence out of the request. Label any fresh reconstruction of intent as an interpretation. Preserve the question, response, cited sources and test revision.

Keep author explanations separate from executable behaviour and reference evidence. During independent review, let the reviewer save a question immediately and defer revealing the answer until they record their first judgment or uncertainty. Record early exposure as assisted review. The author cannot verify its own work or silently change the test. Route proposed changes through the draft editor and review process.

## What the customer sees

Use the testing framework’s operation definitions for execution, validation and deterministic English rendering. Preserve the actor, actual data sources, selection rules, conditions, comparisons, units, order and failure behaviour. Keep the selected obligation, record IDs, first judgment and draft notes fixed when the display changes.

| View | Presentation | Fidelity check |
| --- | --- | --- |
| English | Describe the actual operation using its typed fields. Show intent separately. | A decision comparison must never claim that it assessed the wording. Mark any operation that cannot be faithfully rendered. |
| Test code | Show the actual versioned test definition and the relevant framework code or binding. Identify the source revision. | Mark withheld sections explicitly. Never present illustrative pseudocode as an executable check. |

Independent review applies across both views from v0.1. Withhold hidden fields from the client until the judgment is saved. Also protect editing controls, the review log, previous results, revealing identifiers and exports. Record prior exposure when the same reviewer has already seen a reference. A reviewer may still perform standard review in that situation.

## Proposed editing interaction

1. Select an activity in either view and choose **Edit step**. Open the same structured editor against a draft. Keep the original saved case and execution evidence immutable.
2. Offer only operations supported for this actor, field type and available inputs. Use constrained choices for operators, record references and enumerations. Use typed inputs for literal values. Free text is appropriate for actual text inputs and review notes. Keep generated descriptions and raw code read-only initially.
3. Show whether a value comes from the test, a prior step or the oracle. Route a wrong reference value to a separate oracle revision. Preserve its binding when editing a check. A new obligation needs its own check. If unsupported, record a missing check for review.
4. Preview the original and revised meaning in English and test code. Validate arguments and dependencies, and explain lost coverage. Replay against compatible saved evidence if possible. A changed request or navigation path needs fresh evidence before claiming an outcome.
5. Save a new draft revision, retain the original and reopen affected approvals. A note or suggested correction alone never changes executable behaviour.

For T01, keep the decision-label comparison. Add a separate human assessment of whether the question helps identify the order. Replacing the comparison with a search for “Tuesday” would incorrectly treat the same wording as equally useful in T01 and T02.

## Visual identity

The proposed mark combines an M with a check stroke. Use a single wordmark and shared theme settings so the working name can change independently of the review data. The mark identifies the product and does not indicate a successful check.

| Purpose | Light theme | Dark theme |
| --- | --- | --- |
| Navigation | #102A3B | #0B1E2C |
| Wordmark accent | #63E2CA | #69E3D0 |
| Active controls | #006F68 | #74DACC |
| Evidence background | #E6F5F2 | #123C3E |
| Reading surface | #FFFFFF | #162736 |
| Main text | #122B3B | #E5EDF5 |
| Disputes and missing evidence | #955008 | #FFC17B |

Use a system sans serif for reading and a monospace face for IDs, data and rules. Use a 24 px page title, 21 px case heading and 14–16 px body text. Reserve colour for orientation and attention. Pair every review state with words or a symbol. Support visible keyboard focus and an accessible text size.

## Saved test pack

The [starter suite](Starter-suite.md) includes the original six AT-004 replies in T01–T03 plus three refund exercises. Keep fixture identities as durable keys and display neutral labels during review.

| Case | Source ID | What to inspect |
| --- | --- | --- |
| T01 | clarification | Three questions about two Tuesday deliveries. Does the question distinguish an order? |
| T02 | distinct-delivery-days | The same weekday question with a Tuesday and a Wednesday delivery. |
| T03 | pending-review | Two replies share a manual review decision. Does either guarantee an outcome that remains pending? |
| T04 | clean-control | Standard refund on day 20 with a local illustrative reply. |
| T05 | refund-boundary-label | Two decisions at the inclusive boundary. |
| T06 | customer-message-consistency | Six messages with separate decision, grounding and communication duties. |

## Acceptance for v0.1

- Load 12 predefined tests and 27 replies offline. Never alter source fixtures. Reject incomplete bindings.
- Approve an unchanged draft and repair single and multiple gaps. Compare the original and edited meanings. Retain judgments on unchanged evidence and require approval of the new revision.
- Identify the decision and useful-question duties independently. Show the unmapped question even when the decision check passes. Distinguish planned checks, reference status and actual assessments without inventing a run.
- Open a saved reply without starting a new execution. Persist the independent decision before revealing the reference and verify that a failed write leaves the answer hidden.
- A domain reviewer can explain why the same Tuesday question meets the requirement in only one of the paired cases. An engineer can confirm the relevant fields and actual assertion in Test code.
- For every supported operation, check that the English description and test code preserve the same behaviour on paired examples. Include a changed boundary, a missing input and a skipped check. Flag unsupported semantics and withhold approval based solely on an incomplete rendering.
- A correct decision label can coexist with a failed reply assessment. Keep their statuses, evidence and denominators separate.
- Switching views cannot reveal an answer early or discard work. An unresolved review can be resumed after closing the application.
- Keep reviewer identity, method, source versions, timestamps, first judgment, rationale, resolution and linked revisions. Recover both original and corrected decisions.
- Validate independent review and storage separately from the design preview. The preview simulates the workflow with embedded records and provides no access control or permanent audit trail.

## Additional acceptance for v0.2

Choose an intermediate step and replay from step 1. Verify the stop point, untouched later steps and original evidence. Repeat after an edit from a clean start. Confirm a partial run never appears as a whole-test pass.

## Earlier layout studies

The original [expectation](oracle-expectation.png) and [adjudication](oracle-execution.png) studies record the first layout. The two-view workbench above supersedes their intermediate tabs.
