# MeasureTrue roadmap

**Inspection preview target · Monday, 4 January 2027.** The [public concept](https://github.com/leonard01/agentic-testing-research/tree/main/docs/measuretrue) illustrates the proposed service. The preview will let interested parties examine an agent-agnostic design and trace one complete synthetic Customer Returns journey from intent through verification and performance. Workshop Scheduling is optional. Customer access, installation support and operating a service for others are outside this release.

This is a build plan. Numbers refer to development tickets. The date is a target. The v0.2 snapshot is public for inspection. Development history and service access remain private.

## What drives the roadmap

The priority is to evaluate the testing process. Establish test validity with the Oracle, evaluate verdicts against approved evidence and compare performance among qualifying configurations. Progress is measured by the verification failures we can expose and explain. Generating more tests is useful only when it helps answer those questions.

Keep two entry points for v0.3. A saved test can go directly to Oracle review without a generator or live connection. A bounded demonstration can start with one deterministic CP1 draft. Reuse the same revision, review, replay and reporting contracts. General-purpose generation, configurable creation networks, customer imports and knowledge management are later extensions.

## Current position

**28 December 2026 UTC** · The v0.1 Oracle workbench is implemented. All 12 Customer Returns tests in the pilot workspace have human approvals. The [v0.2 framework](Design/Profile-framework.md) now compares testing and review profiles on frozen replies. The [saved-reply pilot](Design/TP0-TP1.md#t08-and-t09) exposed both a timeout and a false pass on separate attempts. Neither profile qualified in that comparison.

**v0.2 implemented** · The [six-reply checker study and reporting controls](Design/Verification-report.md) reproduce the expected failure pattern. The v0.3 journey still needs generation, the network diagram, the curated six combinations and a human-approved default. The dates below remain targets.

## Proposed delivery sequence

| Dates | Target | Evidence of progress |
| --- | --- | --- |
| 27–29 December | v0.1 · Oracle first | Review predefined tests, make basic structured edits where needed and approve a reusable revision offline. |
| 30–31 December | v0.2 · Replay and measure | Extend the editor, replay from step 1 and compare verification and performance. |
| 1–2 January | v0.3 · Customer journeys | Generate, approve, inspect the network, run the six pairs, compare both metrics and save an approved default. |
| 3 January | Release rehearsal | A fresh reviewer can trace the example and its limitations without credentials. Check publication scope and prepare the go/no-go record. |
| 4 January | Inspection preview decision | Publish only if approved and ready. Otherwise document the blockers and revised target. |

The **launch** label identifies required work. **Stretch** items can move without holding up the first journey. **Follow-up** items stay outside the January release. If time is tight, prioritise the complete first journey, trustworthy measurements and reproducible evidence over additional agents. The concept video is available independently.

## v0.1 · Human Oracle workbench

**Implemented** · The approval dashboard shows one decision at a time, supports holds and keeps human approval separate from paired review. Shared progress indicators and persistent activity follow work across screens. The [Oracle interface principles](Design/Interface-principles.md) also guide Test suite, Review log and Test runs. The suite separates approval from pilot availability. Results show discrepancies before performance and link directly to the affected replies.

### Oracle evaluation rounds

Use the [Oracle Evaluation Register](Design/Oracle-evaluation-register.md) to track distinct failures, verified corrections, human intervention and cost. Count selected tests separately from cumulative suite size, review cycles, calls and judgments. Keep the original snapshots and append the closeout evidence.

| Round | Scope | Decision |
| --- | --- | --- |
| [OR01](Design/Oracle-evaluation-register.md#or01) · Closed | Six starter tests, four flows | Keep basic assisted repair, local approval history and a single post-approval audit as controls. |
| [OR02](Design/Oracle-evaluation-register.md#or02-closeout) · Closed | Six new tests, 12 total, seven flows | Retrieved all 42 effective judgments after the T08 calendar ruling and the T09 question repair, recheck and ruling. Keep the separate tester results linked to the approved revisions. |
| [OR03](Design/Oracle-evaluation-register.md#or03) · Targeted recheck complete | T05, two saved replies | Preserve structured policy facts, check assumptions and retain the original evidence loss for diagnosis. |

A later grouping experiment under #26 can test whether fewer human decisions hide exceptions. Choose the examples and round number when the experiment starts.

### Workbench and approval scope

**Implemented** · [Human rulings and calculations](Design/Oracle-approval.md#human-rulings-and-calculations) on the extended batch. Use T08 to exercise a unanimous date error, a reviewer contradicting its own expectation and linked grades. Use T09 to exercise a repeated reversal, a binding human ruling and a separate check repair. Approval remains explicit.

**Implemented for T07–T12** · Run [two blind passes](Design/Oracle-approval.md#independent-blind-review) before human approval. Surface differences against the draft and each other, dependent grades, coverage gaps and reversals. Apply suggestions with their reasons and repeat both passes on changed tests only. The human approves the resulting revisions. Measure reviewer agreement, intervention, amendment acceptance, rounds, tokens and latency separately from later TP/RP performance. T01–T06 retains the original post-approval audit for comparison.

Develop Oracle interactions one observed use case at a time. T06 showed that one ambiguous message could force a second review of six replies. The approval screen now isolates that judgment and preserves the others. Require new examples before generalising this behaviour to different kinds of uncertainty.

Use one local project, one reviewer and [12 predefined tests with 27 reply examples](Design/Starter-suite.md). The simulated AUT is **Customer Returns**, based on the research Classification agent (AUT1). The extended batch adds record conflicts, missing facts and a local filing deadline. Judge the underlying obligations before inspecting checks. The [Oracle workspace](Design/Oracle-workspace.md) keeps source evidence immutable. No generator, agent connection, execution or replay is needed.

Start with [seven shared customer flows](Design/Oracle-approval.md). **Assisted** review presents a group template, changing inputs and exceptions. Reviewers can accept displayed proposals without re-entering assessments. **Manual** review starts with Investigate before disclosure. Once a proposal has been shown, retain assisted provenance. Never approve another member by inference.

Follow the [accepted application architecture](ARCHITECTURE.md). Use TypeScript workspaces, React and Vite, a Fastify API with OpenAPI, shared JSON Schema contracts and SQLite via Drizzle. In Manual review withhold references until the independent judgment is saved. Use the [obligation model](Design/Test-and-evidence.md) in #1. Keep the approved scope independent of the checks that happen to exist.

| Ticket | Deliverable |
| --- | --- |
| #1 | A versioned test model and typed operations shared by rendering and execution. |
| #2 | Six starter and six extended fixtures, separate editable drafts, neutral IDs and hidden references. Preserve historical TC separately from repair effort. |
| #3 | Oracle queue, central evidence panel and judgment controls. Two faithful views, English and Test code. |
| #4 | Independent expectation review with a recorded first judgment before revealing proposed answers. |
| #24 | Apply one Oracle suggestion or all supported fixes for a test in one click. Keep manual editing and explicit approval of the saved revision. |
| #5 | Adjudicate saved replies, record disputes, approve the exact revision and reopen its history. |
| #25 | Review shared customer flows, see differences, approve selected eligible revisions together and keep Investigate available. |

**Group exit check** · Open the return flow. Approve T04 alone or repair T05 and approve both in one action. Verify that stale revisions, incomplete checks and uncertain references cannot slip through. Confirm that an interrupted write changes neither member. Reopen a test and inspect the method and selected revisions in its log.

**Beyond v0.1** · #26 uses findings from each round to choose the next experiment. No fixed suite size gates a release. In **Supervised** mode a human approves criteria and resolves exceptions and audit samples. **Delegated** mode adds explicit, monitored and revocable authority. Preserve how each judgment was established in results. Both modes are future work outside the v0.3 launch requirements.

**Exit check** · A reviewer can explain why asking about Tuesday is useful for one pair of orders and useless for another. Show both obligations, including the unmapped question, even if the decision label passes. Keep the Oracle judgment separate from tester coverage. Run the review and restart checks offline after installation. Verify types, Vitest and Playwright in GitHub Actions without provider credentials.

Rehearse an unchanged approval, a single repair and a multi-edit correction. Verify that required gaps block approval and that reopening a test creates no run. Retain approved definitions and evidence bindings for replay in v0.2 and TP/RP evaluation in v0.3.

## Current priority · hardening

Protect the existing evidence and approval boundaries before expanding the network. [OR03](Design/Oracle-evaluation-register.md#or03) traced the T05 discrepancy to a dropped policy field. Source checks, cited assumptions, separate classification history and the two-pass T05 rerun are implemented. Keep the original run as a regression record. See [evidence integrity](Design/Evidence-integrity.md).

Test missing and contradictory prerequisites, check whether plausible but irrelevant citations escape review, and recheck affected controls before using historical scores to compare agents. Keep changes to human approvals explicit.

## Test veracity

**Does the test enforce what the customer intended?** A match with an approved judgment establishes agreement with that reference. The investigations below challenge the reference and the executable test itself. Start with an optional Oracle investigation on isolated copies. The full validation system is planned work and does not add a gate to the January preview.

| Order | Ticket | Evidence needed |
| --- | --- | --- |
| Pilot available | #28 · Counterexamples | Weak checks accepted two invalid replies and rejected one valid alternative. The experimental repair left all four separately authored controls open. |
| Pilot available | #29 · Mutation and metamorphic testing | Original replies detected 4/6 defects. The expanded set exposed a fifth on day 30. One wording change lost coverage. All eight input comparisons matched their expected relation. |
| Next | #27 · Blind reconstruction | Infer criteria and intent from executable checks in a fresh context. Freeze both before disclosing the originals or challenge results. Compare both directions with approved criteria first and requirements for intent. |
| Next | #30 · Evidence and assumptions | Distinguish missing, contradictory and irrelevant evidence from a defect in the data supplied to the tester. Extend the T05 safeguards. |
| Next | #31 · Cross-test consistency | Show conflicting rules, omissions or scope drift together. Preserve legitimate boundary cases, alternatives and policy differences. |
| Then | #32 · Veracity profiles | Report test and suite evidence by dimension, with denominators, unresolved findings, human decisions and links to examples. Keep critical findings visible without a composite score. |
| Later | #33 · Validation depth | Compare a local baseline with deeper checks on the same held-out examples. Measure extra defects found, false alarms, human effort and cost. Challenge the generator and Oracle separately with #23. |

**Verification independence** · Both initial interpretations were confirmed in the pilot workspace. The [eight-reply comparison](Design/Verification-independence.md) exposed four TP1 false failures hidden by correct whole-reply verdicts. One new indirect request remains disputed. Next, assess whether deriving facts before reading the reply improves consistency. Use new controls with incorrect decision labels and deliberately faulty extractions to measure the value of review. Keep these results separate from the upcoming blind reconstruction.

**Exit evidence** · Show a reproducible difference, its independently adjudicated expected outcome, the smallest correction and the result on a new revision. Include valid alternatives, missed defects, false alarms and inconclusive attempts. Expose only the decisions that require human review, with evidence available to inspect. Keep unexplained discrepancies open. An investigation cannot silently change the approved suite.

This pilot complements the fixed T06 replay in #8. The planned [adversarial sandbox](#automated-adversarial-testing) extends the method to the whole network after the preview.

## v0.2 · Extend editing, replay and measure

The [v0.2 architecture](Design/Architecture-v0.2.svg) separates replay, blinded assessment and scoring. The [RP1d experiment](Design/RP1d-full-review.md) assessed all 16 saved replies and caught four errors hidden by tester and reviewer agreement. It also rejected one correct decision because of a separate prose defect. Validate field-specific checks on fresh evidence before adopting a resolution policy.

The workbench and headless harness share the [workflow runner](Design/Workflow-replay.md). Saved executions retain the full coverage denominator when stopped early. Grouped edits create separate replay drafts and preserve Oracle approvals.

### Shared execution framework · implemented for saved replies

One plan pins the evidence, approval versions, testing profiles, review policies, tool permissions and scoring version. [Compare profiles](Design/Profile-framework.md) supports recorded replay, approved offline controls and live assessment. The runner schedules shared stages once, keeps the original verdict and separates coverage, correctness and cost. The workbench selector supports 25 combinations on the original eight replies and ten on all 16. This advances #6, #10, #18, #13 and #19. The public six-pair experience and its recommendation remain separate release work.

### First profile comparison

The [first live comparison](Design/TP0-TP1.md#first-live-run) implements the saved-reply portion of #6, #10 and #18. Both use **No review**. This control is separate from #8's checker revisions and #13's later six-pair journey.

The [facts-first experiment](Design/Verification-independence.md#facts-first) compares five saved configurations on eight replies. Both TP1b variants matched all 19 settled checks. A second tester in TP2 reviews claims before grading. Independent downstream review remains a separate comparison.

1. **Historical control** · Test runs pins approved revisions, preserves raw grades and replays scores offline. The original T04 and T05 comparison used incomplete evidence.
2. **Rechecked** · The T05 source already contained customer verification. Restoring structured policy facts changed TP1 from one correct grade to two. Keep unknown verification as a separate future test.
3. **Extended pilot** · [T08 and T09](Design/TP0-TP1.md#t08-and-t09) contributed four replies with ten applicable judgments. TP0 covered 4/10. TP1 covered 8/10 before the timeout. A separate retry of T09 Reply A yielded one correct judgment and one false pass. Preserve each attempt. The seven-reply manifest has 13 applicable judgments per profile across four tests. A single clean comparison of that full set remains outstanding.

### RP1 pilot

The [independent review pilot](Design/RP1-comparison.md) compares **No review**, **RP1a** (accept reviewer grades), [**RP1b**](Design/RP1b-adjudication.md) (blindly adjudicate disagreements) and [**RP1c**](Design/RP1c-fact-adjudication.md) (establish facts before blind adjudication). The saved studies include five configurations on the original replies, two testers on eight fresh replies with genuine violations, repeated grade changes and an audit of two shared false passes. Keep changes advisory. A proposed next experiment is to independently check structured facts and sample agreements for missed defects. The private selector now includes RP1d. Independent coverage review and the complete preview network remain v0.3 work.

### Replay and reporting deliverables

| Ticket | Deliverable |
| --- | --- |
| #6 | Implemented for frozen replies. Start at step 1, stop at any step, inspect saved executions and compare runs. |
| #7 | Implemented for replay drafts derived from #24. Edit nested groups in either view and reassess affected checks. |
| #8 | Implemented. Compare two rules against six saved T06 replies. The keyword guard fixes A and rejects valid C and D. E remains unresolved in the scripted scope. |
| #10 | Implemented for v0.2. [Shared reports](Design/Verification-report.md) separate coverage, scorable duties, accuracy and usage. Downloads reproduce offline. The curated network comparison follows in #13. |

**Exit check** · Reproduce a rule that fixes a false acceptance and introduces two false rejections. Retain the unresolved reply without counting it as correct or incorrect. Show elapsed time and calls for both runs. Distinguish observed zeros from unavailable data.

## v0.3 · Public readiness

Bind versioned network roles through provider-independent adapters. Use React Flow to display the exact configuration used for execution. Retain a credential-free route through the sample.

**Required outcome** · A first-time visitor completes the Customer Returns journey, from selecting a saved test or creating a draft to saving a human-approved configuration for that test. Use the [1:52 concept video](Design/MeasureTrue-Walkthrough.mp4) and [transcript](Design/MeasureTrue-Walkthrough.md) as design references. The [public preview](https://github.com/leonard01/agentic-testing-research/tree/main/docs/measuretrue) is already available in the research project.

### Build the journey

| Work | Acceptance evidence |
| --- | --- |
| #11 · Connect | Start a resettable, synthetic Customer Returns agent under test (AUT) and select the last-day refund objective. Capture a fresh sample response through the adapter. Distinguish it from prepared examples. |
| #12 · Generate | Optional CP1 creates one versioned teaching example, a decision check and six example replies from the approved order and policy. Retain sources, acceptance criteria and variation IDs. Make saved tests a first-class route through the same Oracle. |
| #4 · #7 · #8 · Verify | Judge 2 January delivery against a 1 February request and an inclusive 30-day window. Reveal the proposed answer only after the reviewer decides. Keep the label check and add a customer-message requirement. Replay from step 1. The human approves the test and five judgments. Keep one unresolved. |
| #18 · #19 · Configure | Provide TP1, TP2, TP3, RP1 and RP2, each with a one-line role description. Support subsets and show the pair count. Allow inspection of the selected testing network and the network recorded for each result. |
| #13 · Execute | Run three testing profiles × two review profiles against identical frozen evidence. Track progress, limits, incomplete work and shared history. Six pairs × six replies means 36 pair/reply evaluations. Record actual API calls separately. |
| #10 · Compare | Freeze each pair’s decision before revealing the human reference. Preserve the original TP result and RP findings. Report verified scope, missed defects, false alarms and uncertainties first. Compare eligible pairs on time, tokens and cost, with calls and human effort available for inspection. |
| #20 · Recommend and approve | Let the user choose lowest cost or fastest run. Explain the trade-off and ask for explicit approval. Save the chosen pair, versions, objective, evidence and baseline for the specific test. Declining leaves the default unchanged. |

### Network diagram

![Customer Returns passes evidence to TP2, then RP2 checks the verdict. The independent reference joins only at comparison.](Design/MeasureTrue-Network.png)

At 0:53 the visitor sees the network for TP2 + RP2. The generated test sends the request to the AUT and the checks to the testing profile. TP2 evaluates the reply and reviews the finding internally. RP2 then audits the completed verdict for missed requirements. Human-approved Oracle judgments enter at comparison. Neither testing nor review receives the hidden references.

Generate the UI diagram from the actual configuration. Change the nodes and directed connections when the user changes either profile. Provide a text equivalent and retain the version used for a past run. The example diagram documents one selection. The [research study](https://github.com/leonard01/agentic-testing-research/issues/43) evaluates multiple RP2 designs separately.

### Reproduce the decision

The [transcript](Design/MeasureTrue-Walkthrough.md) supplies a scripted acceptance example. The numbers describe a simulation. The runner must support different outcomes.

- **Verification.** Five reply judgments count towards each example score. One reply remains unresolved. Four pairs fail in the example. TP2 + RP2 and TP3 + RP1 each match all five. Inspect a missed denial and a false alarm. Report obligation coverage separately across all six examples. Require evidence for every mandatory duty in the predeclared qualification scope before ranking. A 5/5 reply score alone cannot qualify a pair.
- **Performance.** Both qualifying pairs processed all six replies. The illustrative totals are 12,400 tokens, 24 seconds and $0.042 versus 18,200 tokens, 19 seconds and $0.061. Keep shared costs visible and avoid double counting. The offline route labels recorded, simulated, measured and missing values separately.
- **Recommendation.** Lowest cost favours TP2 + RP2. Fastest run favours TP3 + RP1. Check ties, unknown cost, zero qualifying pairs and a single qualifier. No result may depend on a predetermined winner. A later change to a test, reference, profile or evidence reopens the decision without destroying the original baseline.
- **Scope.** Reuse TP0 versus TP1 and No review versus RP1 as regression controls. Keep the featured matrix focused on the five profiles above. Separate the earlier v0.2 comparison of two checker revisions from v0.3's comparison of testing networks.

### Preferred second journey · Workshop Scheduling

#16 reuses the same flow for a different problem. Show a cheap room that fails a capacity requirement. Compare the price-only check with one that also enforces capacity, keep valid alternatives and recompute the recommendation from the workshop evidence. Customer Returns must work independently.

### Release decision

- #14 requires the complete journey, a clean-checkout rehearsal without paid credentials, an accessible guide, reproducible comparisons and documented limitations. Record the result, remaining blockers and the owner's decision.
- Confirm product name, licence, distribution rights and public code boundaries. Check Git history, issues, logs, artifacts, private links and credentials. Review each new inspection snapshot separately.
- #17 checks the release candidate against the existing [concept walkthrough](Design/Announcement.md). Any later footage of measured runs must identify its source and scope. The public video alone cannot satisfy the release criteria.

## After the preview

**Future TP1 configurations** · Keep the tool-free TP1 as the reference. A proposed hybrid assigns deterministic checks to the runner and the remaining judgments to one tester. Give it a distinct identifier from both implemented TP1b variants. TP1c lets one tester assess every duty with optional, explicitly allowed tools. Version the tool permissions, record calls and costs, and compare each variant separately on matching evidence. Neither variant is required for the first comparison or the public preview.

Keep native local use available. Add Docker packaging for repeatable deployment, then consider self-hosted and hosted operation. Introduce PostgreSQL and external artifact storage when shared access and workload justify migration. Independent export and revalidation must work without a MeasureTrue production runtime.

- Extend the single-test generator to reusable suites created, imported or extended by customers. Add #9 for scoped author questions and corrections, independent reapproval and investigation of repeated generator errors.
- Expand adapters, bring-your-own oracles, test and review profiles and comparative batches. Validate adaptive routing before offering it.
- Evaluate user-defined profiles and champion–challenger comparisons. Keep a hosted or user-instantiated Overseer optional, with evidence sharing controlled by the owner. Agent hosting and general-purpose chat remain later decisions.

### Automated adversarial testing

Issue #23 extends the sandbox after v0.3. Let users select a component in the network diagram, describe a suspected weakness and generate a challenge alongside a matched control. Support both supplied and customer-provided components without requiring the optional Overseer.

| Target | Example challenge | What to measure |
| --- | --- | --- |
| Testing profile (TP) | Keep the correct decision but omit a required action. Also try an unusual valid alternative. | False passes, false fails and missed obligations, even when the final verdict is correct. |
| Review profile (RP) | Copy a completed test history and introduce a wrong verdict or a missing check. Include the unchanged history. | Missed errors, false alarms and whether the reviewer identified the source of the mistake. |
| Oracle or approval process | Try a policy boundary, an equivalent evidence path or an ambiguous record. In a separate copy, present a flawed draft judgment for approval. | Unsupported judgments, appropriate uncertainty and whether human review catches the error. Preserve the Oracle’s original answer. |

#### From discovery to regression testing

1. **Generate a controlled variation.** Start with synthetic or authorised frozen evidence. Change one relevant fact, action or verdict at a time. Show the difference and preserve the original records, component versions and settings.
2. **Establish the answer independently.** Use primary evidence, independent checks and blinded human adjudication where needed. Neither the generator nor the component under test can certify the answer. Hide expected judgments from the target and leave unresolved examples unscored.
3. **Run a bounded search.** Start with offline replay. Run the selected role on fixed inputs within user-defined time, call, token and cost limits. Retain the search history and isolate the smallest reproducible example. Keep targeted discoveries separate from held-out benchmarks used to estimate error rates.
4. **Retest and retain.** Highlight the failure in the network, compare the same evidence after a change and require human approval to save the pair in a versioned regression suite. Leave approved references, defaults and deployed networks unchanged.

**Exit check** · Demonstrate a reproducible challenge and a valid control for each of the three targets. Show that changing one component leaves the original evidence intact and that a disputed reference cannot count as a confirmed failure.
