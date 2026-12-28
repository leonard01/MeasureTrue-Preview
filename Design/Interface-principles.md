# The Oracle as the interface reference

Every MeasureTrue screen should help someone answer three questions in order.

1. **Where am I?** Name the project, the current task and the relevant revision or run.
2. **What needs my attention?** Count outcomes separately from work in progress. Bring outstanding decisions and errors forward. Keep completed items available for inspection.
3. **What happens if I act?** Put the evidence and consequences beside the action. Say when the system is waiting, when a person must decide and when work is complete.

## Apply the pattern across the service

| Screen | Lead with | Keep close to the decision | Open for detail |
| --- | --- | --- | --- |
| Oracle | Approved revisions and outstanding work | One question, the saved reply, relevant facts and possible outcomes | Reviewer reasoning, original checks, citations and history |
| Test suite | Which revisions can be used | Why a selected revision is blocked and how to resolve it | Flow membership, variations and versions |
| Test runs | Selected tests and profiles, then saved results and remaining calls | Whether a verdict matches the approved reference, including missing coverage | Execution evidence, time, tokens and individual assessments |
| Review log | Decision, actor and revision | What changed and which evidence supported it | Earlier events and related revisions |
| Future comparisons | Which configurations verified correctly | Performance of those configurations and the reason for any recommendation | Individual failures, costs and repeat runs |

These are design criteria for each screen as it evolves. The approval dashboard is the first full example. Reuse the information hierarchy even when the screen needs a table or a group of tests.

## Protect the decision

- Keep the wording faithful to the saved evidence. Show the actual question or reply and preserve uncertainty. Group equivalent answers and keep the supporting reviewers identifiable.
- Show one decision at a time. When only one test remains, omit the list that would duplicate it. A hold must be resumable. Preserve the previous review and make any new call explicit.
- On paired tests a ruling, a check repair and a human approval have different effects. Name each separately. A completed call or a majority vote cannot approve a test.
- Only show completion when the relevant work and its status are confirmed. Offer a clear next destination and a route back to the evidence.

## Shared components and activity

Use [the shared components](../apps/web/Activity.tsx) for labelled progress, status and work in progress. The sticky header remains visible across views. Pair colour and motion with text. Keep choices usable with a keyboard and on a phone. Respect reduced motion.

Count completed units against a known total. A paired round has four saved assessments across two passes. Approval progress counts approved tests. A spinner indicates activity when duration is unknown. Elapsed time includes the wait for provider capacity and is never a completion estimate.

The [workbench tracker](../apps/api/activity.ts) reports queued, running, complete, failed and stopped steps through `GET /api/activity`. Its scope is one running server, including work started from other tabs on that server. It excludes external scripts and other processes. A browser refresh reads the current state. A server restart clears the live tracker. Saved review and run records remain authoritative.

Only expose operation names, test IDs, states, timing and counters in activity. Keep credentials, prompts, answers and provider branding out of the header. Polling is read-only. Opening a view, refreshing, reconnecting or inspecting a failure must never start or replay a paid call.

## Check each new screen

Exercise empty, active, interrupted, unavailable and completed states with isolated data. Navigate away and back during a call. Check that a reader can identify the outstanding work, the next action and its effect without opening the history. Verify that detail remains accessible and that saving an action cannot silently broaden its scope.
