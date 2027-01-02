# Service and field planning evaluation

This is a manual research workflow on the preview repository. The fixed queue covers 18 contract pairs and 22 field planning pairs with two shared slots. Five rounds prioritise the final contingency planning pair. Testing profiles run without a review profile. No approvals or complexity classifications are created.

The default rehearsal exercises all 548 paths using scripted replies and no provider credentials. Live execution requires an explicit dispatch on main, the frozen digest and the configured environment. The first short wave checks the live handover. Later waves run for up to 56 minutes each within a single twelve-hour window including waiting time. The workflow checks its inputs and resumes the previous encrypted checkpoint. A timeout or ambiguous delivery isolates that path, retires its worker for the rest of the campaign and preserves the attempt. The other worker can continue. A second uncertain delivery, model change or sustained errors require inspection. Quarantined paths have no grade.

Field explanations are checked after decisions are frozen. The audit enumerates valid schedules independently, checks costs, delay, shared commitments and publication evidence, and tests conflict certificates. Only recognised claims are checked. An incomplete explanation may remain unverified. Contradictions are reported separately and never change a verdict.

Only aggregate counters and encrypted checkpoints are uploaded. Private reference judgments and final scoring remain off the hosted runner. The checkpoint is cumulative, including the reasoning audit for completed field paths. Rehearsal results measure wiring only.

## Automatic recovery

The campaign watchdog runs on GitHub when a service run fails and checks hourly at minute 23 UTC. It needs no provider credentials. It may request up to two retries of failed jobs on the latest authorised v2 run, within the original twelve hours and on the same main revision. A manual cancellation, a different revision or another active service run prevents recovery. Keep the runner revision stable during a campaign.

Each wave reserves its work with an immutable claim before the first dispatch. A setup failure before that claim can be retried. After the claim the runner requires an authenticated checkpoint. If the worker process fails, a separate step tries to seal its progress and isolate any in-flight attempts. If the whole runner disappears after claiming the wave and before any checkpoint upload, the watchdog blocks replay for manual reconciliation. Never delete a claim to force a retry.

The recovery drill uses scripted replies with the live option disabled. It simulates uncertain delivery and fails after saving the first checkpoint. On retry the runner authenticates and reuses the checkpoint. It never installs the provider client in drill mode.
