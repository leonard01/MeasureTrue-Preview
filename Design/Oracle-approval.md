# Oracle approval modes and review groups

A customer can review one shared flow, see how the examples differ and accept several exact revisions in one action. Every obligation retains its own reference, evidence and history. The first implementation uses local saved proposals. No agent makes approval decisions.

## Independent blind review

### Two passes before approval

You can apply fixes on other tests while a review runs. The server saves each change immediately and queues its recheck in submission order. Two calls can run at once. Only the affected revision waits for both passes. If the server stops before a queued review starts, the saved draft remains pending for manual resume.

For untouched T07–T12 with a configured reviewer, open **Blind review → Extended**. Use `node apps/api/paired-cli.ts --run` for the initial six drafts or omit the flag to read status. Use the same `MT_DB` as the workbench. After checking the shared ledger for unknown outcomes, use `--resume` to request missing phases only. Run one operator at a time.

Each revision gets two fresh passes. A and B each derive expectations without replies, then assess saved replies in a separate request. Neither sees any suggested answers, check implementation, earlier result, reviewer identity or adjudication. With a single configured model this samples repeatability. Independent requests can share the same error.

After both passes finish, compare each obligation with the draft. Check bindings are validated separately. Retain the draft or accept an available alternative with its evidence-based reason. Changing the decision recomputes dependent decision grades. A reversal is flagged. Keeping the current draft resolves that finding for the revision without a rerun. Any amendment requires four fresh calls on that test and a new human decision. No result auto-approves a test.

Agreement counts matching, conclusive judgments over all judgments on current complete pairs. Compare both passes separately to the current draft. Count a test once for intervention when a person retains a disputed judgment or applies a change. Amendment acceptance counts accepted suggestions over accepted plus declined suggestions, excluding automatic dependent updates. Pending suggestions are separate. Per-approved-test averages include every completed round and all recorded call costs on approved tests only. First-batch elapsed time spans the first call start through the last finish. Combined call time includes queueing and overlaps.

### Human rulings and calculations

The paired review retains each raw vote and its reason. After both passes complete, compare each reviewer's reply grades with that same reviewer's expectation. A reviewer who expects Ineligible and fails a matching decision contradicts their own expectation. A reviewer can also be consistent and wrong. The evidence check runs separately from both passes and can flag unanimous errors. Agreement metrics always use the raw votes.

The fixed-offset calendar rule converts each UTC timestamp to store time, subtracts local calendar dates and includes the last allowed day. It compares structured decisions and the supported deadline and timing statements in the saved replies. T08 has day 0 on 31 January, day 30 on 2 March and filing on day 31. T10 and T12 also compare a verified delivery age with a stated inclusive threshold. Rules are limited to recognized records, policy formats and reply structures. Unrecognized free text remains for review. Invalid calendar evidence blocks a ruling and approval.

On T09, an unknown delivery day is compatible with either answer. The possible matches are deterministic. Judging the usefulness of the question remains a human choice. The screen presents prior votes when the reviewers split repeatedly or suggest reversing an amendment.

**Rule as** and **Use calculated result** save a versioned adjudication on the reviewed evidence. The server derives the permissible values and linked grades. No extra justification or reviewer call is required. The ruling leaves the draft, votes and source evidence intact. A check repair changes only the mapping, starts a fresh pair and preserves the ruling on the same evidence. A new fixture pack has its own history. Reopen a ruling before changing the underlying judgments. Approval requires complete reviews, full check coverage and no unresolved decisions. Approval records the effective answers, evidence and reasons in the immutable revision history.

### Original post-approval audit

The optional v0.1 audit uses two isolated reviewer contexts per approved test. The first sees the original request, policy, records, criteria and allowed labels. Save that expectation before sending the second request. The second sees the same inputs plus the raw reply fields with neutral letters. Neither sees proposed or approved answers, checks, earlier judgments, test titles, reviewer notes or edit history. Both calls use the same model, so correlated mistakes remain possible.

Live research uses a trusted, server-side provider adapter. The server receives a managed client with a preview function and a bounded single-call operation. The adapter owns credentials and keeps private transport records outside the project. Browser requests cannot select modules. The research pool limits concurrent calls to two. The inspection preview needs neither an adapter nor credentials.

Select the starter or extended batch in **Blind review**. Each has its own fixture version and six approvals. Add `--extended` for the second batch in the CLI. For the starter batch run `node apps/api/review.ts --run` with the same `MT_DB`. Omit `--run` to inspect saved results. Each call requests one completion with no automatic retry. A failed validation leaves the batch incomplete. Check unknown outcomes against the shared provider ledger before resuming. Resume issues only missing requests and retains the original attempts and usage. Queue time is included in each elapsed time. Calls may overlap.

The comparison uses the approved judgments for each duty. Check required field bindings and the policy cutoff against the independent expectation. Flag uncertainty and any reply decision grades that contradict the independent expectation. For example, if one pass expects ineligibility but the other accepts an eligible decision, surface the conflicting grades together under the expectation. Count each duty once when computing exact agreement. Withhold comparisons until every required result validates.

**Keep approved judgment**, **Flag for amendment** and **Reopen finding** append human decisions to the audit. An amendment flag leaves work outstanding. Original approvals, provider judgments and measurements remain intact. A completed audit belongs to its precise suite and approvals. Reopening the screen never dispatches a request.

### Linked findings and reversals

A disagreement about an expectation owns a reply decision difference only when each side’s grade follows exactly from its own expected decision. Independent obligations remain separate, including message quality in the same reply. Expand the linked grades to see the evidence. The agreement metric counts every judgment once. The number awaiting review counts independent decisions.

When a recommendation changes an approved answer from A to B and a fresh reviewer recommends A again, the workbench shows the earlier revision and both outcomes. Applying the suggestion saves the independent reviewer’s existing explanation automatically. Only keeping the current judgment after a reversal requires a new reason. The human can flag an ambiguous rule for amendment without choosing an outcome. Reused results, unrelated edits and neighboring tests do not constitute new recommendations.

### Apply and repeat

**Apply reviewer change & re-review** is a human approval of the displayed replacement. The server retrieves it from the saved comparison and records a new revision. A change to the expected decision recalculates any linked equality grades. Other obligations remain unchanged. Show the count before applying. For example, changing T06 from eligible to ineligible reverses six decision grades. The message assessments remain separate. Uncertainty, a contradictory equality grade or a conflict with a policy check requires investigation when there is no valid replacement to apply.

Save the revision and its pending review together. Each changed test gets two fresh requests with the same blind inputs. Keep the earlier judgments and human responses for untouched tests. After the initial review, manual changes enter this loop when all tests have been approved again. An offline amendment waits for a connected reviewer. Only the current round contributes to its time and token totals. Agreement still covers the entire suite.

Repeat after each human-approved change. Finish when all assessments have returned and no finding or amendment request remains open. A reviewer can retain an approved judgment even if it differs from the independent result. A new disagreement never authorises another change on its own.

## Where the human intervenes

| Mode | Human responsibility | Decision source | Availability |
| --- | --- | --- | --- |
| Manual | Choose **Investigate** before opening proposals. Decide what should happen, inspect the checks, assess the replies and approve the revision. | Human judgment before disclosure, with later corrections identified separately | v0.1 |
| Assisted | Inspect the proposal, repair checks or investigate exceptions, then explicitly approve one or several eligible revisions. | Human acceptance of a displayed proposal | v0.1 default |
| Supervised | Approve the requirement, acceptance criterion, shared flow and limits on variation. Resolve exceptions and audit blind samples. | Approved deterministic rules or permitted agent judgments, recorded separately | Proposed for scale |
| Delegated | Authorise a bounded policy, monitor audits and intervene when limits are reached. | Decisions within a versioned, revocable policy | Proposed, explicit opt-in |

Manual investigation remains available after disclosure. The system records that the reviewer has already seen the proposed answers. A real blind audit requires an unexposed reviewer and evidence context. A fresh database cannot make a person forget an answer.

## The template shows what stays the same

A template is a short description of the customer's path through the service. The steps are a reading aid. Only the specific revision contains the actual checks. The [pinned examples](Starter-suite.md) define seven groups.

| Flow | Shared path | Variation or exception |
| --- | --- | --- |
| Return window · T04, T05 | Request a return → match one order → compare delivery age with policy → decide | Day 20 and day 30. Inspect the exact cutoff and both boundary replies. |
| Order identification · T01, T02 | Request a refund → find matching orders → compare details → ask a useful question | Two Tuesday deliveries versus Tuesday and Wednesday. The same question can receive different judgments. |
| Partial refunds · T03 | Request a refund → check prior refunds → read status → explain next steps | A promise of approval can contradict a pending decision. |
| Customer communication · T06 | Request a return → link order and policy → decide eligibility → explain it | The message introduces duties beyond eligibility. Resolve one ambiguous message in the approval screen. |
| Receipt clarification · T07, T09 | Compare purchases → identify evidence → ask a distinguishing question | Partial receipt numbers and an unknown delivery day. |
| Local filing deadline · T08 | Convert timestamps → count calendar days → explain the filing decision | One filing with two different cutoff explanations. |
| Delivery evidence · T10–T12 | Identify the item → compare records → establish delivery age → explain eligibility | Signed corrections, replacements and corrected notes. |

T06 stays separate from T05 even though both involve day 30. A shared input value is insufficient grounds for shared approval. The template cannot override an individual test's records, mappings or references.

## Reviewing a group in v0.1

1. Open **Oracle**. Inspect the shared path, variant facts, revision numbers and reply counts. For an independent judgment, choose **Investigate** on an untouched member.
2. Choose **Review T04** to reveal just that proposal, or **Review group** to reveal the group's unopened proposals. A disclosure is recorded before answers appear. The summary shows the expected outcome, actual check, saved responses and proposed assessments. Expand **Evidence and Test code** for the source details.
3. Use **Exceptions only** to examine missing or inadequate checks, unresolved references and ongoing investigations. A conclusive negative reply can legitimately be part of an approved test. Resolve the customer message exception directly or use the full investigation for other uncertainties.
4. **Apply suggested fix** saves the proposed check change in one click. For multiple suggestions choose one or apply all for that test in one revision. **Edit** allows manual changes. **Investigate** opens the detailed workflow for disagreements or uncertain references and offers the same fixes after expectation verification. Once a judgment is recorded there, finish that review there.
5. **Approve T04** accepts the displayed checks, expectation and reply assessments together. When several revisions qualify, check the proposed selection, deselect any that need separate review and use **Approve selected**. No new rationale is required for acceptance as displayed. The original rationale is retained as proposal evidence.
6. **Review log** shows which revisions were accepted together. A later check edit reopens only that test. Previous approvals remain historical. Approval never propagates to new members or future revisions.

## Reply E · A single ambiguous customer message

Develop the Oracle one concrete case at a time. Here the evidence establishes eligibility. The outstanding question is whether the words “We might be able to help with this order” clearly communicate that decision.

- **Confirm violation** records a violated message obligation and keeps the reply in scope.
- **Accept as inconclusive** keeps the message uncertain, explicitly excludes E from whole-reply scoring and retains its three conclusive duties.
- **Investigate** opens the criterion, evidence, reply and original assessment on the same page. Opening it saves nothing. The reviewer can choose an assessment with a reason or return to either quick choice.

Saving the decision advances the review version and preserves the test revision. It leaves the other 23 reply judgments and expected behaviour unchanged. The reviewer can change the resolution before approval. The original proposal remains available as evidence. Only **Approve T06** accepts the remaining proposals together with the human decision. Other blockers still apply. Uncertain policy, order or decision evidence needs its own design and cannot use this shortcut.

## Storage and disclosure

The server owns versioned [flow definitions](../packages/oracle/flows.ts). The data pack identifier stays stable across this UI change so existing reviews can reopen. The flow ID carries the template version. Update that version if membership, steps or scope changes.

- `GET /api/flows` returns group templates and member metadata. Only explicitly exposed, unstarted members include proposals. A blind member stays hidden even if a neighbour was opened.
- `POST /api/flows/:id` accepts preview, edit, fix, resolve and approve with a pack ID and explicit member IDs, test revisions and review versions. Resolve accepts only a single disclosed customer message exception. The audit trail links its original assessment, outcome, reviewer, method and reason. The server combines it with the other saved proposals during the separate approval action.
- For a fix, the server derives the replacement from the existing obligation, field and policy. It offers only a compatible check that resolves the gap against the same evidence and decision. The optional duty ID limits a fix to one check. A fix preserves the prior revision and logs the before and after values. It never resolves a reference dispute, judges a reply or grants approval.
- The server validates group membership, stale versions, duplicates, check bindings, completeness and prior investigations. It rechecks the saved references and rejects a blocked selection in full. SQLite appends all selected snapshots in one statement. A collision or failed write rolls back the selection.
- The shared action ID, reviewed members, local reviewer, timestamp, checks and accepted judgments are linked from each test's log. The exposure flag persists when a person enters Investigate. The separate manual view still withholds each proposal until the associated judgment is recorded.

## Evaluating larger suites

The 12-test suite uses explicit membership. The [Oracle Evaluation Register](Oracle-evaluation-register.md) tracks the six starter tests separately from the six paired-review additions. Choose further examples for a specific decision about grouping, exceptions or review effort. #26 tracks the following longer-term options without setting a scale target.

- Group by requirement and criterion revision, ordered business flow, applicable obligations, evidence requirements and risk. Declare variable fields and valid ranges. Split incompatible branches and quarantine unmapped tests.
- Show one representative path, boundaries and an exception count per group. Collapse exceptions by cause. Preview which tests a correction affects and revalidate them before approval. Use paging and immutable server-side selection snapshots.
- Keep new interpretations, conflicting or missing evidence, scope changes, high-risk decisions and disagreements with a human. Sample independently before revealing proposals. Track audit disagreement, uncertainty, escalation and reviewer time by group and risk. Model confidence alone cannot authorise approval.
- Preserve independent human, assisted human, deterministic, agent and unresolved provenance in comparison reports. Keep references hidden from testers and reviewers during execution. Never treat acceptance of an existing proposal as an independent validation of the proposing Oracle.
- Expire or suspend delegation when evidence, rules, risk limits or audit performance change. Identify affected decisions and require revalidation. A sample cannot certify every unexamined test.

See #25 for v0.1, the [workspace](Oracle-workspace.md) for the detailed investigation and the [evidence model](Test-and-evidence.md) for verification coverage.
