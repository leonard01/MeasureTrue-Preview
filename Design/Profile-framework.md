# Comparing testing and review profiles in v0.2

Open **Test runs → Compare profiles** (`/#profiles`). A comparison asks how each testing profile (TP) and review profile (RP) graded the **same replies** against the **same reference**. Changing a reviewer never changes the original tester's verdict or the Oracle approval.

## Choose the evidence

| Source | Testing profiles | Review options | Reference |
| --- | --- | --- | --- |
| Recorded · Original eight | All five | All five | 19 settled checks, one disputed |
| Recorded · Fresh eight | TP1a, TP1b Facts first | All five | 20 synthetic control checks |
| Recorded · All 16 | TP1a, TP1b Facts first | All five | 39 settled checks, one disputed |
| Approved · Live · T08 or T09 | All five | All five | Current human-approved revision of each selected test |
| Approved · Live · includes T04 or T05 | TP0, TP1a | No review, RP1a, RP1b | Current human-approved revisions |
| Approved · Offline | TP0 on any pilot test, TP1a simulation on T04 and T05 only | No review | Current human-approved revisions |

The matrix is the Cartesian product of the selected profiles. The workbench shows the planned provider calls before launch. The upper bound includes every possible disagreement. An interruption can reduce dispatches. Reads, simulations and archived comparisons never call an agent. Missing recordings cannot trigger live execution.

## How the stages work

| ID | Inputs and responsibility |
| --- | --- |
| TP0 | The approved pilot uses the bound deterministic decision check. Other duties remain open. The archived study uses the original returns rule probe, pinned separately. |
| TP1a | One tool-free tester assesses a reply against policy, records and applicable criteria. Older pilot runs call this TP1. |
| TP1bExtract | Extract claims with the supporting records visible, then evaluate them locally. |
| TP1bFacts | Calculate and bind policy facts first. Send only the reply prose and extraction instructions to the model. Compare locally. |
| TP2 | Have a second tester review the extraction before evaluating claims. TP2 shares the initial extraction with TP1bExtract. |
| none | **No review** uses the TP verdict. Historical pilot data retains RP0. |
| RP1a | Reassess the complete reply with the tester grades visible. Keep both judgments. |
| RP1b | Use RP1a, then send each opposing conclusive grade to a blind adjudicator. |
| RP1c | Use the same routing as RP1b with calculated facts attached to the blind request. |
| RP1d | Independently assess every obligation with calculated facts and no prior grades. Share one assessment per reply and obligation across testers. |

No review is the control. RP1b and RP1c reuse the same RP1a observations even if RP1a is not selected for display. Neither the disagreement router nor the blind adjudicator reads the reference. The archive preserves the original exclusion of the T09A question from conflict routing. RP1d still assesses it. Missing, invalid or uncertain judgments remain visible. A reviewer can fill an open judgment. The tester's coverage remains visible in the control.

## From selection to report

1. [Contracts](../packages/contracts/profiles.ts) define the profile IDs, versions, descriptions, mode restrictions and call estimate. The server validates the same selection. A live run only accepts approved pilot pins. The caller cannot submit a reference or a prompt.
2. [Planning](../packages/execution/plan.ts) copies the evidence and reference once, checks evidence digests and criterion bindings, then records an execution plan digest. SQLite checks current approval versions in the same statement that creates the run. Synthetic controls retain separate provenance.
3. [Execution](../packages/execution/framework.ts) schedules up to two calls at a time through the managed provider. [Recorded transport](../packages/veracity/recordings.ts) validates the archive and supplies saved answers to the same graders. An unknown provider outcome halts new work. Check the ledger before starting another attempt.
4. [Persistence](../packages/persistence/index.ts) stores the plan, raw observations, request and fact digests, timings and final result digest in `comparison_runs`. Live stages checkpoint as they finish. Completed runs reject updates. A restart leaves unfinished runs interrupted. The original pilot API uses the same scheduler and retains `profile_runs`, classifications and its original scoring convention.
5. [Reporting](../packages/reporting/profiles.ts) verifies the stored digests and joins grades to the reference after completion. The JSON download includes stage metadata, evidence identifiers, judgments and reasons. Raw model responses remain local to storage. Treat the report as private because reasons can cite evidence.

The API uses `GET /api/execution/comparisons` for eligibility and history, `POST /api/execution/comparisons` to launch and `GET /api/execution/comparisons/:id` for progress and results. A recorded request can use this body.

```json
{
  "mode": "recorded",
  "suite": "all",
  "targets": [],
  "testers": ["TP1a", "TP1bFacts"],
  "reviewers": ["none", "RP1a", "RP1b", "RP1c", "RP1d"]
}
```

For current approvals choose `suite` = `approved`, supply exact test pins from the catalogue and select `live` or `offline`.

## Read verification first

Coverage is conclusive grades divided by applicable obligations. Accuracy is correct grades divided by conclusive grades with settled references. An empty denominator means no accuracy measurement. A disputed obligation can have a conclusive grade and still be excluded from accuracy. A verified fail correctly identifies an actual violation. A false fail rejects a correct response. A false pass accepts a violation.

For example, the archived TP0 control matches **8 of 8 scored** with **8 of 20 covered**. On all 16 replies TP1a alone accepts two of 14 graded violations and rejects four of 25 graded compliant obligations. The following counts reproduce the [saved full review](RP1d-full-review.md).

| Tester | No review | RP1a | RP1b | RP1c | RP1d |
| --- | ---: | ---: | ---: | ---: | ---: |
| TP1a | 33/39 | 32/39 | 31/39 | 35/39 | 38/39 |
| TP1b Facts first | 37/39 | 37/39 | 37/39 | 39/39 | 38/39 |

The ten rows together reuse **122 historical calls** with **zero new calls**. Row costs include dependencies. Do not add rows together. The overall total counts each stage once. Summed stage duration can exceed wall time. Queue time is shown separately. Missing usage stays unknown. A recorded or simulated run cannot qualify. Live qualification requires a complete run, correct grades on every applicable obligation and no missing stages, warnings or failures in that combination. This is a result for the selected scope. It never promotes a default or changes an approval.

## Release boundary

The current implementation evaluates frozen Customer Returns replies. The policy calculations and extraction schema are specific to this adapter. The [v0.2 exit check](../ROADMAP.md#replay-and-reporting-deliverables) is covered by the [T06 six-reply checker study](Verification-report.md) using [workflow replay and grouped editing](Workflow-replay.md). The v0.3 preview adds the curated three-by-two network, coverage review and a human-approved choice.
