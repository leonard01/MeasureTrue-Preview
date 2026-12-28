# Workflow replay and grouped assertions

Open **Test runs → Workflow replay** (`/#replay/T01`). Verify expectations first. This screen uses saved Customer Returns evidence only. There are no new agent responses or provider calls. The pilot and profile comparison screens continue to use the Oracle revisions.

## Try the Tuesday example

1. Select T01, **Original fixture**, **Reply C** and step 2. Choose **Run to here**. The records and request are available. The saved reply is outside the requested range. Both obligations remain in the denominator.
2. Choose **Run full test**. The fourth step checks the decision. The useful-question duty remains visible as skipped. A correct decision covers one of two obligations.
3. Select the saved Oracle revision with the wording correction. The fifth step checks whether the question distinguishes the orders. Run it and assess the meaning with a reason. The new attempt starts at step 1. The earlier execution stays in history.
4. Compare two saved executions of C. Then try A. Both candidate orders arrived on Tuesday. Asking for the order number distinguishes them. Asking whether the order arrived on Tuesday does not.
5. To see what a keyword would do, select **Return to checks → Edit checks**, choose **Contains text** for the useful question and enter **Tuesday**. Inspect **English** and **Test code**, then save the replay draft. A produces a negative text signal and C a positive one. Neither signal verifies usefulness. A meaning check needs its own human judgment.

## Add a missing customer-message check

For T06, start from the decision check and select **No check** for the message to simulate a missing mapping. Save a draft. Edit that draft, use **Add missing check** on the existing message obligation and inspect both views. The decision keeps its original Oracle binding. The new requirement to assess meaning is independent of any particular phrase. Grounding obligations remain in the denominator even if their assertions are absent.

Run the full draft on a saved reply. Inspect the records and reply, record the assessment and replay. A matching verified judgment permits confirmation of that mapping for that reply. A wrong reference belongs in **Review in Oracle**. A replay confirmation never approves an Oracle test or changes a testing profile. See [Test the verification](Verification-report.md) to compare rules across all six responses and inspect aggregate results.

## Execution rules

- A definition pins the fixture pack, test, revision, state version, evidence digest, reference digest, ordered steps and operation version. The API accepts only a server-known definition and reply index. Incompatible evidence requires a new capture and reference. Changing only the check allows reuse of the saved evidence.
- **Run to here** executes the inclusive prefix. **Run full test** executes all steps. Missing prerequisites block dependent steps. A partial result cannot pass the whole test. Skipped, missing, blocked, outside-range and inconclusive obligations contribute no assessed credit. An execution records actor, inputs, outputs, evidence, timing and status. A saved human reference enters comparison only after the applicable step evidence is available.
- Each group produces at most one assessment for its obligation. ALL fails on any failure. ANY passes on any pass. NONE fails on any pass. Otherwise an unresolved child keeps the result open until every needed child is conclusive. The trace preserves child outcomes. Empty groups are invalid. The v0.2 editor permits three nested group levels, eight children per group and 40 nodes per duty.
- Literal checks are case-sensitive. A deterministic text result cannot satisfy a semantic duty on its own. Human assessments are assisted judgments with a rationale, linked to their source run. They are separate from blind reviews. Starting an unrelated replay does not reuse an earlier assessment.
- The [assertions-v2 schema](../packages/contracts/replay.ts) validates the document shape. The [operation rules](../packages/core/replay.ts) validate supported fields, operators and parameters. Each draft retains its parent, original evidence and reference version. Changes invalidate the affected mapping across replies. Unchanged dependencies retain confirmation. An Oracle version change requires a fresh selection. Previous runs stay inspectable.
- Read the catalogue at `GET /api/replays`, the current definitions at `GET /api/replays/tests/:test` and an execution at `GET /api/replays/:id`. The [runner](../packages/execution/replay.ts) accepts separate POST commands for runs, drafts, assessments and confirmations. There is no automatic approval or live fallback.
