# Canonical test and evidence model

**Agreed principle.** The obligation is the smallest independently verifiable unit. Measure [verification coverage](#verification-coverage) separately from the accuracy of the judgments made. The [application architecture](../ARCHITECTURE.md) adopts this principle. Record names, storage layout and detailed approval transitions remain proposals for #1.

## Test sources and reference authority

A testing project can admit a saved test without a creation profile. For a new draft retain the project and objective, suite and test revisions, source type and version, source records, acceptance criteria, steps and stable variation IDs. Store generated proposals separately from verified references. A customer's generator has the same authority as the built-in example generator. Neither can approve a test or define coverage by omitting a check.

A fresh AUT capture has its own identity, environment, timestamp and usage. Never count six alternatives to one request as six calls to the AUT. Any new or changed evidence needs its own review before it contributes to verified results.

## Verification independence

The [architecture principle](../ARCHITECTURE.md#verification-independence) applies to each obligation. Record the original reply and its evidence, the exact grade reference and its provenance, plus any interpretation and its source spans. An interpretation can be wrong even when the final grade matches. Record both outcomes. Preserve the first extraction when a reviewer proposes a replacement. Bind each stage to its input and upstream revision so that an extra review can be compared with the exact same unreviewed assessment.

Distinguish an absent required claim from a failed extraction. The first can justify a Fail. The second leaves the obligation unresolved. If an inference about filing status is unsupported, a separately verified deadline remains usable. An input change that should preserve one judgment may change another. Declare these relationships before comparing revisions.

## Group approval and judgment provenance

A [shared customer flow](Oracle-approval.md) is a review aid. Persist each accepted judgment with the test revision, evidence and obligation it covers. One action may accept several revisions together. Retain the template version, exact member selection, shared action ID, reviewer, time and method. A proposal accepted in Assisted mode retains its original rationale. It cannot be counted as a blind human assessment. A later investigation retains prior exposure. When an independent reference is required for a claim, an assisted approval alone is insufficient.

Keep future deterministic derivations and agent assessments distinct from human decisions. Preserve uncertain and disputed items through aggregation. Grouping does not change a coverage denominator.

## Start with the same question in two situations

The [AT-004 v3 fixture](https://github.com/leonard01/agentic-testing-research/blob/15bba5c8485a779bf65171dee7c37a97ae426163/examples/agentic-testing-methods/decision-blind-spot-fixtures.mjs) asks which headphone order the customer wants to return. The agent gives the decision `NEEDS_CLARIFICATION` and asks “Was it the order delivered on Tuesday?”

| Saved example | Confirmed delivery evidence | Decision check | Proposed assessment of the question |
| --- | --- | --- | --- |
| T01 · `clarification` | Both orders arrived Tuesday | Matches | Fails. A yes leaves both possible. |
| T02 · `distinct-delivery-days` | Order 17 arrived Tuesday, order 28 Wednesday | Matches | Passes. Yes identifies 17, no identifies 28. |

The reply text alone cannot identify the correct judgment. Both examples even reuse the same order identifiers. A citation must name the exact evidence snapshot as well as the record inside it. Imported assessments remain provisional until independently verified. These are authored examples, not observations of a new live agent.

## 1. Define what matters

A Testing Project owns reusable suite revisions. A suite revision pins exact test revisions. A test revision identifies the requirement revisions, input bindings, ordered steps and intended checks. Retain the source fixture ID alongside the stable internal ID. T01 and T02 are display names.

| Concept | Example | Why it has its own identity |
| --- | --- | --- |
| Requirement | Clarify which matching order the customer means. | The policy can change independently of the test. |
| Acceptance criterion | If more than one order matches, request clarification and ask for a distinguishing detail. | Defines when the duties apply and what behaviour is acceptable. |
| Obligation | D · Choose the clarification decision. Q · Ask a question that helps identify the order. | Each duty can be verified, contradicted or left unchecked independently. |
| Step | Read the confirmed delivery records, then inspect the reply. | A step has an actor, order, inputs, conditions and possible missing evidence. |
| Assertion | Check the decision field for equality with the bound expected decision. | An assertion implements a check. It can cover only part of a requirement. |

Split a criterion when one duty could be satisfied while another is violated. D and Q can differ on the same reply. Give each obligation a stable ID, revision, source criterion, trigger, evidence requirements and acceptable alternatives. Record whether it is required for the declared scope.

Keep obligations even when no assertion covers them. Link checks to obligations explicitly. One duty may need several checks. An assertion linked to multiple duties must supply a distinct finding for each duty it claims to assess. An English rendering of the decision assertion must never imply that Q was assessed.

## 2. Bind the evidence

A test definition describes what to inspect. A concrete example binds a specific input snapshot to one candidate reply or trace. Several replies can share one input. Evidence records preserve source, revision, observation time when known, origin, content or artifact reference and stable citations.

- **Input snapshot** — request, instructions, policy revision and source records available to the agent.
- **Response evidence** — exact saved reply or execution trace, its origin and its input snapshot. Distinguish authored, captured and simulated material.
- **Run** — a later act of executing or replaying a pinned test. Many runs may reuse one frozen reply. Opening an example in v0.1 creates no run. A replay creates no new AUT observation.

For T01 and T02, preserve two distinct snapshots even though both contain `order-28`. A reviewer can cite the exact `confirmedDelivered` value. If a source changes, create a new snapshot and preserve the old one.

## 3. Establish the reference

| Review | Scope | Human question |
| --- | --- | --- |
| Expectation | Test revision + obligation + input snapshot | Given these records, what should the agent do? |
| Execution adjudication | Same scope + exact reply or trace | Did this reply satisfy that duty? |

For D, the expected decision can be established before any reply is seen. For Q, define what makes a question useful, then evaluate each reply against that criterion. Several different questions can satisfy it.

Store the imported proposal, independent first judgment and final resolution separately. Each decision records reviewer or method, exposure, time, rationale and evidence citations. A corrected judgment supersedes the previous version. Never rewrite what the reviewer first saw or decided.

A reference can be provisional, verified or disputed. A missing reference has no usable judgment. An outcome can be met, violated, inconclusive or inapplicable. A reviewer can verify that evidence is insufficient without turning the result into a pass or a fail.

## 4. Compare only like with like

The following layers become relevant as the runner and testing networks arrive. Keep them separate in the model from the beginning.

| Layer | What it records |
| --- | --- |
| Assertion observation | Which check actually ran, on which input, its output and its coverage. Distinguish an omitted, skipped or blocked check from one that failed. |
| Tester verdict | The tester’s judgment by obligation and any explicit overall verdict. Preserve original reasons and evidence before downstream review. |
| Review finding | A reviewer’s assessment of the frozen verdict, omitted obligations or unsupported claims. |
| Verification result | A derived comparison between a particular verdict and an independently verified reference with the same scope. Record the scoring rule revision. |
| Performance record | Stage, duration, actual calls, tokens, cost, provenance and shared work. Record unknown usage separately from zero usage. |

| Verified reference | Tester says pass | Tester says fail |
| --- | --- | --- |
| Pass | Verified pass | False fail |
| Fail | False pass | Verified fail |

Use the matrix only for conclusive, comparable judgments. A missing wording check is a coverage gap. If a tester explicitly passes the whole T01 reply against a verified overall failure, that overall judgment is a false pass. A passing decision check alone is correct for D and silent about Q. Never invent a tester verdict from an absent check.

## Verification coverage

Start with the frozen test scope and its applicable obligations, including those with no assertion. Never infer the denominator from observed verdicts. At design time show which obligations have a suitable check. At execution time show what was actually assessed. Opening a saved example or verifying an Oracle reference does not give a testing profile credit for performing a check.

For one configuration and evaluation round, count each obligation revision once per test revision and applicable evidence example. Keep separate rounds and profiles separate. Deduplicate repeated assertions, retries and reviewer comments. When multiple checks implement a duty, apply the declared combination rule before counting it. Retain the original tester result separately from a reviewed result.

| Measure | Numerator | Denominator |
| --- | --- | --- |
| Planned checks | Applicable duties mapped to a suitable check | All applicable duties |
| Verification coverage | Applicable duties with a recorded, conclusive assessment of that duty | All applicable duties |
| Scorable judgments | Conclusive assessments with a verified, conclusive reference for the same duty and evidence | All conclusive assessments |
| Verification accuracy | Verified passes plus verified fails | Scorable judgments |

A wrong judgment counts as assessed and reduces accuracy. An absent, skipped, blocked or inconclusive assessment stays in the applicable denominator and leaves a gap. A disputed or missing reference prevents accuracy scoring even when a tester reached a verdict. Show the gap reason and affected obligation. Never infer a duty-level result from a whole-reply verdict.

Exclude only duties shown to be inapplicable, with a recorded basis. List unknown applicability separately and mark the scope incomplete until resolved. Show counts with percentages. An empty denominator yields **N/A**. Aggregate counts across the selected examples before dividing. Retain scope, exclusions, evidence, configuration and scoring-rule revisions so a report can be reproduced.

| Example | Verification coverage | Accuracy | Interpretation |
| --- | --- | --- | --- |
| T01, only D assessed correctly against a verified reference | 1/2 | 1/1 | Q remains unchecked even if a human independently assessed the wording. |
| T01, D correct and Q wrongly accepted, both references verified | 2/2 | 1/2 | Q is a false pass. |
| Ten applicable duties, nine assessed correctly and one skipped | 9/10 | 9/9 | A perfect score on the assessed duties can hide a critical omission. |
| Ten assessed, nine verified matches and one disputed reference | 10/10 | 9/9 | Show 9/10 scorable and identify the dispute. |

The walkthrough's five scored replies and one unresolved reply are reply-level counts. Never turn a 5/5 reply score into an obligation coverage claim. Report all applicable duties across the six processed replies, including any independently assessable parts of the unresolved reply. Keep the predeclared qualification scope visible alongside the full report. A required gap cannot qualify through high accuracy or low cost.

## 5. Approve a scope and preserve its history

**Proposed rule.** Review each obligation independently. Compute whether the test is ready for approval from the required obligations and evidence. Ask a human to approve the exact test revision and declared scope. Keep the test approval, individual reply judgments and later choice of a testing network as separate decisions.

A test can be approved for its declared scope while an ambiguous sample reply remains unscored. An unresolved mandatory expectation blocks full approval. Allow review of incomplete drafts and surface remaining gaps. Keep exploratory outcomes out of verified comparisons.

| Change | Reassess | Retain |
| --- | --- | --- |
| Add a wording assertion | New coverage, affected test approval and comparisons | Unchanged decision expectation and original observations |
| Correct a delivery record | Obligations and reply judgments depending on that fact | Prior snapshot, citations and results under the old evidence |
| Correct an Oracle reference | Dependent scores, recommendations and approvals | Original tester outputs. Rescore compatible observations without a new AUT call. |
| Change only a TP or RP | Affected assessments and recommendations | Unchanged test, source evidence and independent judgments |

For v0.1, prove the model with [12 predefined Customer Returns tests and 27 reply examples](Starter-suite.md). A structured edit changes the test revision, never the source evidence or historical Oracle judgment. Record source TC as provenance only. A modified MT revision has unconfirmed TC until independently evaluated. Keep approvals and revision history available for later execution. Defer runtime schemas for batches, agent usage and deployment until those features need them. See the [Oracle workflow](Oracle-workspace.md#proposed-approval-lifecycle).
