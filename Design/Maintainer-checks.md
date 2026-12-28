# Maintainer checks

These notes describe how the project team reproduces the synthetic examples and tests changes. The public preview is for inspection. The live service, credentials and private adapters are outside this release.

## Run the local workbench

Use Node.js 24.12 or newer and npm. From the repository root run

```sh
npm ci
npm run dev
```

Open [MeasureTrue on this computer](http://127.0.0.1:4289). Startup builds the UI and serves it with the API. After a build, use `npm start` to reopen it. A single local reviewer shares one history across browser tabs. Decisions stay in `.measuretrue/reviews.db`. Set `MT_DB` to a different file for a separate practice session. Use synthetic data only. Anyone with access to the checkout can inspect the answer key.

### Start on the approval dashboard

**Oracle** (`/#paired`) shows approved revisions, outstanding decisions and fixes, reviews in progress, tests ready to approve and tests on hold. Work through one outstanding test at a time. Expand the reasoning or history to inspect the evidence. **Review by customer flow** opens grouped review.

For a repeated dispute, answer the question or choose **Insufficient evidence · Put on hold**. Resume when you have enough evidence. A ruling saves the decision. A check repair starts a new review. **Approve** is a separate action. The dashboard offers **Continue to Test runs** when all revisions are approved and review work is clear.

Open **Activity** on any screen to see running and queued calls, elapsed time and interruptions. Time includes waiting for provider capacity. The indicator covers this workbench server and survives navigation and browser refresh. See [how the Oracle guides the rest of the interface](./Interface-principles.md).

### Compare approved tests

1. In **Test suite**, check the approved revision and availability for each test. The pilot supports T04, T05, T08 and T09. The other eight tests are for Oracle evaluation. **Review log** opens the newest event first, with the recorded evidence available underneath. For a first run, approve T04 and T05 in the return window group, applying the T05 boundary fix if needed.
2. Open **Test runs**. If you have a saved result, select **New run**. Choose approved tests and profiles, then check the metered call count. TP0 runs locally. **Run offline** simulates TP1 for T04 and T05 only. With a connected tester, explicitly select **Live tester** to make one metered call per reply. All profiles use saved replies. The agent under test receives no new requests.
3. Start with false passes, false fails and coverage gaps. **Inspect** opens the first affected reply. Compare the approved answer, findings and reasoning before comparing time and tokens. Simulations and historical runs with missing evidence are labelled. **Saved runs** and **Replay scores** use local snapshots without spending tokens or changing approvals. A fresh checkout has no private run history.
4. In a run with a linked recheck, open **Two blind passes** to see the assumptions and citations. Under each profile’s findings, open **Failure classification** to record one or more causes and the supporting evidence. This appends a note without changing the measured result.

### Independent blind review

For **T07–T12 · Extended**, connect a [reviewer](./Oracle-approval.md#independent-blind-review) before starting the drafts and open **Oracle** (`/#paired`) or the detailed **Blind review** (`/#investigate`). Run two blind passes before human approval. Each pass assesses the expectation and saved replies in separate requests. The full batch uses 24 metered requests for 42 paired judgments.

Each distinct answer appears once, alongside the draft or reviewers who support it. Expand **Reasoning** for individual explanations and citations. Missing evidence opens automatically. Use **Review history** to compare earlier votes. Select the action beside an answer to resolve a dispute.

Each test edit reruns both passes for that test alone (four requests). A [human ruling](./Oracle-approval.md#human-rulings-and-calculations) settles a repeated dispute without a new call. Approve ready tests individually or together. Agreement never grants approval. Expand **Review metrics and cost** for agreement, contradictions, rulings, amendments, rounds, time and tokens.

- **T08** shows the local calendar calculation and its effect on each grade. Inspect any contradictions within a reviewer's answers. **Use calculated result** records the displayed values together.
- **T09** shows which orders a yes or no answer could identify. Answer the dashboard question or open the detailed comparison. **Rule as Met** or **Rule as Violated** records the human judgment. Apply any missing check separately. The ruling survives that recheck.

Both actions leave approval pending. **Reopen ruling** restores the original comparison before approval.

**T01–T06 · Starter** retains the original optional post-approval audit of 54 judgments in 12 requests. Offline workspaces without paired runs and previously started legacy batches retain the original manual and assisted routes.

Resolve linked reply grades once under the expected decision. Inspect differences and internal contradictions first, or open **All judgments**. **Keep approved judgment** retains the current decision and asks for a reason only after a reversal. **Apply reviewer change & re-review** saves the reviewer’s explanation, approves the displayed change in a new revision and requests another independent review for that test. The screen shows the number of linked decision grades that will change. **Flag for amendment** leaves the issue for manual work. A saved report remains readable offline. Agreement alone cannot establish correctness.

### Try a group review

Choose **Review by customer flow** (`/#flows`) on the Oracle dashboard to see seven customer flows. Each group shows one shared path and the facts that vary across tests. The default **Assisted** path uses proposals from the saved suite. You decide which revisions to approve.

1. In **Return window**, compare T04 at day 20 with T05 at day 30. Choose **Review T04** for just the standard refund or **Review group** for both. To judge independently, choose **Investigate** before revealing any proposals.
2. Inspect the expected outcome, test check, saved replies and proposed assessments together. **Approve T04** accepts the displayed judgments in one action. There are no required assessment forms on this path.
3. To practise group approval, leave T04 unapproved, open both proposals and use **Exceptions only**. For T05 read the suggestion to include day 30 and choose **Apply suggested fix**. This saves revision 2. **Edit** remains available for manual changes. Check the selection of T04 revision 1 and T05 revision 2. **Approve selected** accepts only the listed revisions.
4. Open **Review log** for either test. Approvals are recorded per revision with the shared action ID. Uncertain references and open investigations require individual resolution.

For T03 and T06 you can apply one fix or all suggested changes for that test together. Each action creates one revision. The Oracle uses the predefined obligations and policy to suggest check changes.

### Resolve a message exception

Open **Customer communication → T06**. The decision on Reply E concerns only the customer message. Choose **Confirm violation** if the wording fails to convey the outcome, **Accept as inconclusive** to exclude E from whole-reply scoring, or **Investigate** to examine the evidence and record your own assessment. All other judgments stay in place. You can change the decision before selecting **Approve T06**. The full four-step review remains available under **Investigate entire test**.

### Oracle approval modes

| Mode | Where the human steps in |
| --- | --- |
| Manual · available | Start with **Investigate** for an independent judgment. |
| Assisted · v0.1 default | Review the saved proposal and approve individual or grouped revisions. |
| Supervised · planned | Approve criteria and variation limits, resolve exceptions and audit blind samples. |
| Delegated · planned | Authorise a bounded policy and monitor its decisions, expiry and suspension. |

See [Oracle approval modes](./Oracle-approval.md) for group membership, provenance and future experiments in supervised review. The [register](./Oracle-evaluation-register.md#recording-the-next-round) defines how to choose and record the next round.

### Investigate a test

Choose **Investigate** on a test to open the original workflow. If you have already seen its proposals, the review stays labelled assisted.

1. Open **T04 · Standard refund** for a short walkthrough or **T01 · Identify the order** for a repair. Read the request and records. Switch between English and Test code without losing your entries.
2. Choose an expectation for each obligation, select the supporting records and explain why. **Record and compare** reveals the proposal. Confirm, correct or put the review on hold with a reason.
3. Inspect **Checks**. Keep suitable checks. For a gap, choose **Edit checks**, select a compatible operation and field, inspect the change and save a new revision.
4. Review each saved reply independently. Record what it got right or wrong for each duty. Mark insufficient evidence when appropriate. Resolve disagreements before approval.
5. Check the scope and exclusions, give a rationale and approve the revision. Reopen **Review log** after restarting. Try T02 after T01 and explain how the delivery records change your judgment of the same question.

The [starter suite](./Starter-suite.md) includes sources and a maintainer key with spoilers. Approval establishes a reference for later use. It earns no test complexity level or execution score.

### Check a checkout

```sh
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser tests use a separate SQLite file on port 4199. The [OpenAPI description](http://127.0.0.1:4289/api/openapi.json) is available while the workbench runs. Installation needs access to packages and browser binaries. Human approval and viewing saved reports work offline. Live reviews and live profile comparisons require a separately configured provider. The inspection preview uses saved examples.

## Replay and edit a test

Open **Test runs → Workflow replay** (`/#replay/T01`) after verifying expectations in the Oracle. Select a definition and reply. Choose a step and **Run to here**, or **Run full test**. Every attempt begins at step 1 with frozen evidence and zero provider calls. Reopen a saved execution to inspect or compare it without running it again.

Select **Edit checks** to preview a change in English and Test code. A replay draft keeps the Oracle revision intact. Human meaning checks stay open until assessed separately. [Walk through T01 and T06](./Workflow-replay.md) to see how the workbench handles a missing check and a misleading keyword.

## Compare testing and review profiles

Open **Test runs → Compare profiles** (`/#profiles`). Choose **Recorded · Original eight** for all five testers × five review options including **No review**. Choose **All 16 replies** for TP1a and TP1b Facts first. Replay uses zero provider calls. Choose **Approved tests · Live** to assess current approved replies with the configured provider. T08 and T09 support the full matrix. The starter tests support a smaller set.

Read coverage alongside accuracy. On all 16 saved replies, TP1b Facts first with RP1c matched **39/39 settled checks**. RP1d matched **38/39**. The disputed T09A question is visible and unscored. These are controlled observations. They do not establish a preferred configuration for other tests.

Select a row for original, reviewed and final grades, then inspect the frozen versions and stage history or save the JSON report. Each row includes its dependencies. Run totals count shared work once. The original **Pilot runs** view retains classifications and history.
