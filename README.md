# MeasureTrue

**Agent-agnostic evaluation of testing processes · v0.2 research preview**

A refund agent marks an order eligible, then tells the customer their return is denied. The test accepts the decision label. What would catch the mistake, and how would you know the revised test works?

MeasureTrue helps teams find out how much they can trust their own agent testing process. Start with a test you already have. The source of a test does not establish its correctness.

1. **Can we trust the test?** A human uses the Oracle to check expectations against requirements and evidence, identify omissions and approve a specific revision.
2. **Can we trust the verdict?** Compare testing and review profiles on identical evidence. Look for false passes, false fails and obligations nobody checked.
3. **What did reliable verification cost?** Compare elapsed time, calls and tokens only among configurations that verified the same scope. If none qualify, investigate the gaps.

**Test generation is optional.** The v0.2 example uses predefined tests. A small deterministic creation profile (CP1) is planned for the v0.3 demonstration. Later entry points include imported suites, human-authored tests, customer generators and configurable creation profiles. Their output depends on the supplied requirements, data and creation process. Every source faces the same independent review.

### What you can inspect

This preview lets interested reviewers examine the design, synthetic examples, source and measured findings. It does not offer service access, customer onboarding, a supported deployment or an integration for your own agent. Please keep real customer data and credentials out of the project.

| Start here | What it shows |
| --- | --- |
| [Six replies to one refund request](Design/Verification-report.md) | A keyword guard fixes one false pass and introduces two false fails. Reply accuracy falls from 4/5 to 3/5. |
| [Oracle and human approval](Design/Oracle-approval.md) | How a reviewer checks a reference, corrects mistakes and preserves earlier judgments. |
| [Testing and review profiles](Design/Profile-framework.md) | How configurations compare on identical saved evidence, including mistakes and shared work. |
| [Architecture](ARCHITECTURE.md) · [Roadmap](ROADMAP.md) | The boundaries between an agent under test, testing agents, reviewers, the Oracle and the human decision. |
| [Concept video](Design/MeasureTrue-Walkthrough.mp4) · [Transcript](Design/MeasureTrue-Walkthrough.md) | The intended v0.3 journey. Its numbers are illustrative. |

The current implementation examines **12 tests and 27 saved replies** across seven Customer Returns flows. The roles and reporting contracts are independent of the model provider. The domain rules and evidence adapters still target this simulated agent. Generating tests, visualising the customer network and saving a recommended configuration are planned for v0.3.

[Research background](https://github.com/leonard01/agentic-testing-research) · [Maintainer reproduction notes](Design/Maintainer-checks.md)

## Remote evaluation experiments

The [Day 30 comparison](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/day30.yml) measures variation across five rounds on a single approved synthetic test. [Continuous evaluation](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/evaluate.yml) looks for new cases that distinguish testing profiles. It starts with TC3 and TC4 candidates and measures whether each reviewer corrects errors or introduces them. See the [queue and scoring guide](scripts/evaluation/README.md).

The [editable queue](scripts/evaluation/queue.json) runs unattended on main, checks for work hourly and repeats the approved controls daily. Day 30 retains separate approval. The v0.4 plan covers GitHub connection, workflow deployment and verified results import for customer projects. The inspection workbench remains local.

## How we evaluate the Oracle

The [Oracle Evaluation Register](Design/Oracle-evaluation-register.md) tracks which mistakes people can detect and resolve, the effort required and the limits of each result. OR01 covered six starter tests. [OR02](Design/Oracle-evaluation-register.md#or02-closeout) added six more. At closeout on 28 December 2026, all 12 tests in the pilot workspace were approved. The extended batch took 14 paired review cycles, 56 calls and 180,018 tokens. T09 alone used 110,435 tokens. A fresh checkout starts with predefined tests and its own approval history.

We grow the suite when a new question warrants it. Oracle evaluation continues alongside profile development.

## Hardening the Oracle and execution framework

The [original comparison](Design/TP0-TP1.md#first-live-run) exposed a framework defect. TP0 matched 3/3 grades and TP1 matched 2/3, but the evidence supplied to the agents omitted structured policy facts. The T05 source already confirmed that the customer was verified. The original results remain available for diagnosis and are excluded from agent capability comparisons.

On 28 December 2026, two fresh blind passes cited the restored verification fact and matched the approved T05 expectation and both reply grades. TP1 then matched **2/2** T05 grades, up from **1/2**. The [Oracle Evaluation Register](Design/Oracle-evaluation-register.md#or03) records the six calls, limits and remaining work. T04 was outside this rerun.

The priority is hardening the existing architecture. Check evidence against the original source, require support for blind reviewers’ assumptions and separate observed errors from their possible causes. See [failure classification](Design/Evidence-integrity.md#failure-classification).

In the [T08 and T09 comparison](Design/TP0-TP1.md#t08-and-t09), TP0 matched all four decision labels but left six other duties unchecked. TP1 matched 8/8 assessed duties, including a wrong deadline, with two gaps after a timeout. A separate retry correctly recognised that clarification was needed but accepted a question that could leave two orders indistinguishable. **Neither profile qualified in the original run.**

## Test veracity

**Could the test pass an answer that violates the customer's rule?** In T09, one order arrived on Tuesday. The other delivery day is unknown. Asking “Was it the order delivered on Tuesday?” might narrow the options, but a yes could still describe both orders. The human-approved reference rejects that question. The investigation asks whether every truthful answer must identify a single order.

The [offline investigation](Design/Test-veracity.md) uses alternative replies and deliberately altered checks to challenge T08 and T09. The original approvals and results remain unchanged.

- **Available now.** The [T08 and T09 pilot](Design/Test-veracity.md) covers counterexamples and mutation testing. The experimental repair matched 20/20 development judgments. It could only grade the decision labels on four independently written replies. All four still need interpretation. A day-30 example exposed a cutoff error that both saved T08 replies missed.

- **Compare eight replies.** Open **Test veracity** for the [five configurations](Design/Verification-independence.md#facts-first). TP1a matched 7/7 settled reply verdicts while rejecting four correct obligations. Both TP1b variants matched 19/19 settled obligations. Facts first used 4,207 tokens compared with 7,575 for extraction with evidence. One interpretation remains disputed.

[Planned investigations](ROADMAP.md#test-veracity) include the following.

- **Check the intended meaning.** Reconstruct acceptance criteria and requirements blindly from executable tests, then compare them with the approved originals. Look for unsupported assumptions and conflicting tests or unintended scope changes.
- **Show the evidence.** A veracity profile will show coverage, detected and missed defects, false alarms and unresolved questions for each test and suite. The human will see related findings together and retain approval authority. Later, configurable validation plans will let users choose the depth and cost of investigation.

## Replay and measurement

The [workflow example](Design/Workflow-replay.md) follows a test from step 1 through a selected step or the entire path. Changing a rule creates a separate draft. The original approval and every earlier run remain available for comparison.

The [profile comparison](Design/Profile-framework.md) reuses the same evidence across configurations. On 16 saved replies, one combination matched **39/39 settled checks**. A disputed question stayed outside the accuracy denominator. This result only describes the selected examples.

## Application architecture

MeasureTrue is a local-first TypeScript web application. A React and Vite workbench talks to one Node.js and Fastify backend. SQLite and Drizzle keep the review history on the user's machine. The first release uses saved evidence and a human Oracle.

The [architecture](ARCHITECTURE.md) keeps test semantics independent of the interface, provider and deployment. Later releases will use the same definitions for headless execution, visualisation and export so customers can operate their approved networks independently. The [test and evidence model](Design/Test-and-evidence.md) defines what counts as an independently verifiable obligation.

## The v0.3 customer journey

[Download the concept video · 1:52](Design/MeasureTrue-Walkthrough.mp4) · [Read the descriptive transcript](Design/MeasureTrue-Walkthrough.md) · Review the release checklist

The walkthrough uses synthetic data. Its scores, timings and costs illustrate how to read a comparison. A working release must calculate results from the run and identify what was measured, replayed or simulated.

| Time | What the user does |
| --- | --- |
| 0:08 | Connect the Customer Returns sample, choose the final-day refund objective and generate a test with six possible replies. |
| 0:17 | Check the order and policy in the Oracle workspace. Decide whether day 30 qualifies before revealing the proposed answer. Add a missing requirement covering the customer message. |
| 0:29 | Test the verification against valid and defective replies. Approve the test and five judgments. Leave one ambiguous reply unresolved. |
| 0:37 | Read short profile descriptions. Select three testing profiles and two review profiles, producing six combinations. |
| 0:53 | Inspect the network for a selected pair. See which roles receive the reply, checks and reference judgments. |
| 1:09 | Run all six combinations on the same evidence. Follow progress, then inspect missed defects and false alarms. |
| 1:29 | Compare tokens, elapsed time and model cost for the two qualifying pairs in the example. |
| 1:39 | Choose lowest cost or fastest run. Inspect the recommendation and its trade-offs, then approve or decline. Reopen the saved decision and baseline for this test. |

## Who checks what?

The [first comparison](Design/TP0-TP1.md) uses frozen Customer Returns replies. **TP0** checks the decision deterministically with zero testing agents. **TP1** uses one independent tester without tools. It assesses every applicable duty from the original evidence, including the decision, in a fresh context per reply. It receives no calculated answers, TP0 findings or Oracle judgments. Both use **No review**. The comparison calls this one-agent baseline TP1a. Historical runs retain their original profile identifiers.

T04 and T05 exercise the return window. T08 and T09 add local date reasoning and ambiguous evidence. The framework validates and records findings without correcting the tester's answers.

The saved [verification independence experiment](Design/Verification-independence.md#facts-first) uses **TP0** for the original deterministic repair, **TP1a** for one unassisted tester, **TP1b · Extraction** for one tester extracting claims with the evidence visible, **TP1b · Facts first** for one tester seeing only the reply text and extraction instructions, and **TP2** for an additional internal reviewer. All five end at the testing verdict. **No review** means no separate review profile runs downstream. TP1c remains reserved for a tester with approved tools. The comparison screen uses the same profile IDs for recorded and approved evidence. The [compatibility table](Design/Profile-framework.md) lists the limits.

**Independent review and blind adjudication are available as saved experiments.** In **Test veracity**, open **Compare eight new replies → Compare with RP1 → Compare with RP1b → Compare with RP1c**. On 11 scored disagreements the testers got 9 right, [RP1a](Design/RP1-comparison.md) got 2, [RP1b](Design/RP1b-adjudication.md) got 1 and [RP1c](Design/RP1c-fact-adjudication.md) got 11 after establishing shared facts. All involved one calendar calculation. Eight fresh replies exposed two false passes where tester and reviewer agreed, bypassing adjudication. The results include a separate audit of these agreements and controlled repeats with different prior grades. Customer approvals remain unchanged.

The v0.3 preview will feature a curated set of three testers and two reviewers.

| Profile | Description shown during selection |
| --- | --- |
| TP1 · One tester | One agent independently checks every requirement without tools. |
| TP2 · Internal review | A second agent reviews the tester’s findings. |
| TP3 · Independent testers | Two testers work separately. A third resolves disagreements. |
| RP1 · Independent review | A reviewer checks the completed verdict against the evidence. |
| RP2 · Coverage review | The proposed review also looks for requirements the testers missed. |

![TP2 receives checks and the agent’s reply. Its internal reviewer precedes RP2. The human-approved Oracle judgments enter at comparison.](Design/MeasureTrue-Network.png)

In the proposed network view, choosing a different pair changes the diagram. TP2’s internal reviewer helps produce the testing verdict. RP2 examines the completed result. The human-approved reference stays hidden from both until their work is frozen.

## From test veracity to verification and performance

**Test veracity** comes first. Establish whether the checks and reference judgments reflect the intended behaviour. A passing profile can reproduce a mistaken reference. Inspect the supporting evidence and unresolved risks before relying on either of the two profile measurements below.

**Verification** determines which configurations qualify. Each obligation is a duty that can be judged independently. For example, choosing the right refund decision and communicating it to the customer are two duties. Measure both **coverage** (how many applicable duties received a conclusive assessment) and **accuracy** (how many scorable judgments matched an independently verified reference).

Nine correct judgments and one skipped duty give **9/9 accuracy and 9/10 coverage**. A required gap blocks qualification. The walkthrough's five scored replies and one unresolved reply describe a different count. Inspect the [coverage rules](Design/Test-and-evidence.md#verification-coverage) before drawing conclusions from a reply score.

**Performance** measures the resources each pair uses on equivalent work. Count all six processed replies, including the unresolved one. Record elapsed time, calls, tokens, cost and human effort. Mark estimates and unknown values explicitly.

In the video TP2 + RP2 uses 32% fewer tokens and costs 31% less than TP3 + RP1 but takes five seconds longer. The user's objective changes the recommendation. A person must approve it before it becomes the default for this test. The application should explain when no pair qualifies.

## Design commitments

- **Verify the Oracle first.** Establish each reference from the approved requirement and primary evidence. Record disputes and reopen affected decisions when the evidence changes.
- **Preserve meaning.** English and Test code must describe the same operation. A label comparison cannot establish that a message is correct.
- **Keep verification independent.** Freeze facts from the scenario before examining a response. Keep each agent’s inputs and responsibilities explicit. Domain adapters own the policies and claim schemas.
- **Preserve evidence.** Start each execution at step 1, retain each revision and keep partial runs distinct from full results. Replaying a response adds no new agent trial.
- **Test the verification.** Keep valid alternatives and defective examples that expose weak checks. The generator supplies variations. The human controls corrections and approval.

Customer Returns is required for v0.3. Workshop Scheduling is the preferred second journey. The demonstration must be inspectable without credentials. The optional Overseer, broader suite generation and continuous optimisation remain later work.

For public enquiries share the [research preview](https://github.com/leonard01/agentic-testing-research/tree/main/docs/measuretrue). Publication of the implementation requires a separate release decision.

## After v0.3 · Automated adversarial testing

**Where could your testing network get it wrong?** The planned MeasureTrue sandbox will let you select a testing profile, review profile or Oracle in the network diagram and automatically generate examples that challenge it.

For Customer Returns, try changing only the message while keeping the decision label correct. Does the tester catch the contradiction? If the tester misses it, does the reviewer notice? You could also challenge the Oracle itself by checking whether it incorrectly excludes day 30 from an inclusive refund window.

Each challenge will include a matched control and an independently verified expected outcome. A human can inspect the difference, reproduce a failure and approve the pair for a regression suite. See the [sandbox roadmap](ROADMAP.md#automated-adversarial-testing) and issue #23.
