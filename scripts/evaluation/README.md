# Continuous evaluation

The [scheduled workflow](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/evaluate.yml) checks for work daily at 01:00 Philippines time (17:00 UTC the previous day). GitHub may delay starts. Routine evaluation runs unattended on main. The separate Day 30 workflow still requires owner approval. Both use the same concurrency group. When no tests are due the queue refreshes its checkpoint without live calls.

## Overnight profile discovery

The [separate discovery workflow](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/discovery-night.yml) uses [27 synthetic A/B pairs](night/pairs.json). Each pair changes one field. The first two passes compare all 25 combinations of TP1, TP1b, TP2, TP3 and TP3b with RP1, RP2, RP3a, RP3b and RP3c. Preserve pre-review grades and the offline TP0 label check separately. Each review uses the same tester history. RP3 variants share blind reviews and any common adjudication stages.

Later passes prioritise up to six TC3 and TC4 candidates with tester differences, unstable judgments or reviewer regressions. Run those on the relevant adjacent levels with all five review policies. Continue with other pairs while time permits. Four independent policy boundary controls compare OP1a and OP2a. The controls receive a time reserve near the end if the queue is busy. References are provisional. No automatic approvals or TC assignments.

Run `node scripts/evaluation/night/test.mjs` offline. The hosted job defaults to preflight only. Live work is main-only and uses the same two slots as the other campaigns. Set the optional UTC stop time as Unix seconds within eight hours. Up to eight serial waves checkpoint at approximately hourly intervals. Open the newest successful **discovery-N** artifact for cumulative history, status and the report. Earlier artifacts overlap. No raw responses or credentials are included. A failed stage is separate from a verification failure. Unknown transport errors stop the run. Isolated timeouts are recorded with a cooldown and no blind resubmission.

Continuous evaluation takes a checkpoint without making calls while discovery is active. The original interrupted N08 trial in run 52537507640 is preserved in quarantine. Only the five completed trials re-entered the active history. The exceptional recovery path checks the exact reviewed checkpoint and requires owner dispatch.

### Recovery for the 30 December overnight run

[Checkpoint recovery](../../.github/workflows/overnight-recovery.yml) is restricted to the original owner-dispatched [run](https://github.com/leonard01/MeasureTrue-Preview/actions/runs/52780496840) and commit. It reacts once to a failed or timed-out workflow. A manual dispatch only runs offline tests. Cancellation, reruns and unrelated runs cannot start recovery.

If setup failed before live work, use the prior completed wave. After live work starts, require that wave's own uploaded history and status. Keep interrupted and failed evidence. Never submit an attempted reply in the same round or repeat an attempted Oracle stage. A series of recorded timeouts or metered output failures receives a five-minute cooldown before unattempted work resumes. Unconfirmed transport, changed models, missing checkpoints or another terminal fault stop the recovery. The same main-only environment, two-slot limit and 23:25 UTC stop for new work apply. The newest recovered-N artifact includes the original measurements. Never sum separate snapshots.

## Review and change the queue

Open the latest run summary to see the next task, test descriptions, pending groups, confirmation counts and reviewer effects. Edit [queue.json](queue.json) on main to change what runs in the next batch. A run uses the commit selected when it was queued. Review changes before merging, especially workflow or executable code, because main can use live credentials.

| Setting | How it works |
|---|---|
| `enabled` | Set to false to pause new calls. Existing runs finish on their original revision. |
| `screen` | Reorder IDs to prioritise candidates. Remove an ID to park it, including outstanding confirmations. Reinsert it to resume. |
| `regression` and `regressionHours` | Choose approved controls and the minimum interval between runs. Default 24 hours. Use 0 for once per version, or 6 to 8760 hours for recurrence. |
| `confirmationRounds` | Default 5. Increase it to add trials without discarding earlier results. |
| `weights` | Positive relative call weights for screening, confirmation and regression. |
| `repeatVersion` | Set to `{"N01": 1}` to request a fresh N01 screen. Increment that ID again for a new series. Earlier observations remain in history. |

### Adding a test

Copy both N01 rows from [returns.json](returns.json) to [candidates.json](candidates.json). Give the new pair a unique group such as N23, keys N23A and N23B and a short risk description. Set the target, facts, requirements and replies. Remove the two inputHash fields to compute fresh hashes. Supply a proposed reference for every duty, with one valid and one invalid reply. Use synthetic data only. New entries cannot declare themselves approved.

Add N23 to `screen` in the same commit. Run `node scripts/evaluation/test.mjs` before publishing. Malformed or duplicate entries stop the preflight. Reordering existing tests preserves completed work. Changing evidence starts fresh work for the affected group.

## What runs

The synthetic collection has 22 provisional pairs and three approved controls. A pair contains a valid and an invalid response under the stated evidence. Some pairs change a fact while the response stays the same. No discovery result approves an Oracle reference or assigns a complexity level.

| Priority | Targets | First pass | Follow-up |
|---|---|---|---|
| 1 | TC3 · N01, N07, N15, N16, N02 | TP1 | TP1 and TP2 |
| 1 | TC4 · N03, N08, N17, N18, N10 | TP2 | TP2 and TP3 |
| 2 | TC2 · N14, N21, N22 | TP0 plus TP1 | Inspect coverage gaps separately |
| 3 | TC5+ · N05, N06, N11, N12, N19, N20 | TP3 | Hold misses for a future higher profile |
| Offline | TC1 · N04, N09, N13 | TP0 | Inspect label correctness |
| Regression | Approved T05, T08 and T09 | TP1 through TP3 | Every 24 hours by default |

The default first ten screens alternate TC3 and TC4. With work available in every queue, the scheduler targets 60% of calls for discovery, 30% for confirmation and 10% for regression. Unused capacity goes to pending work. It finishes each pair before switching queues. Each batch reserves at most 360 calls and stops admitting new trials after 95 minutes. It shares the two hosted slots with Day 30. Keep local clients idle during live runs.

A false pass or false fail before review on a TC3 or TC4 screen triggers five **additional** fresh comparisons on both adjacent testing profiles. Each confirmation checks both replies and every obligation. The lower profile must make an actual error and the higher profile must verify both replies completely to count as a separation. Missing checks, warnings, timeouts and inconclusive results cannot establish that finding. Both RPs independently receive the same TP history in each trial. Count corrected and introduced errors separately from the unreviewed result.

## Results and recovery

Open the Actions summary or download `evaluation-history-v1`. The artifact contains `report.md`, deterministic coverage in `tp0.json` and the cumulative `history.json` with fingerprints, per-duty comparisons and stage usage. Count the original TP result once per duty even though it is shown beside each RP. A stage appears once in usage. Free-text judgments, credentials and model traces stay out of the artifact.

Each run checks the preceding successful main workflow and checkpoint before using it. New or changed inputs receive fresh work. Retention is 30 days per artifact. After an interruption, investigate delivery and preserve partial results. Only after reconciliation, use the manual recovery field with a known successful run ID. This can repeat later work. Enter `new-campaign` only to start the entire queue again after inspecting past attempts. Never combine different model or network versions. Disable the workflow in Actions to pause all scheduling.

Run `node scripts/evaluation/test.mjs` from the preview root with its dependencies installed for the offline queue and scoring checks.

## One-off overnight comparison

[Overnight profile comparison](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/overnight.yml) runs a separate five-round experiment. Its default dispatch exercises the queue offline. The owner can enable live testing on main. Only the existing synthetic queue and pinned profiles are used. The continuous queue checkpoint and the Day 30 approval workflow remain independent.

Each round starts with TC3 and TC4, followed by the approved controls and the remaining candidates. TP0 is recorded offline. The live comparison pairs TP1, TP2 and TP3 with both RP1 and RP2. The two reviewers share a tester history. A complete round with 25 groups uses 550 to 600 calls depending on disagreements. Up to two calls run at once. Each round stops sending requests after 165 minutes or at the shared eight-hour deadline, whichever comes first. In-flight requests can finish. Each overnight request has a four-minute deadline. After an isolated timeout the runner saves the affected group as blocked, waits up to one minute and moves to the next group. It never retries the timed-out attempt. The provider may still have received it. Only completed groups enter comparisons. A later scheduled round is an independent observation.

Two consecutive timed-out groups, three timed-out calls in a round, or another unknown delivery halt the campaign for inspection. The runner checkpoints after each returned stage. A timeout can leave token usage and the number of calls unknown.

Download `overnight-comparison` for a cross-round report and individual round records. The report separates provisional and approved references. Check the count of complete group trials against the planned 125. An expired time window can leave some groups untested. Inspect partial artifacts before starting new work. Running this experiment never approves a reference or assigns a TC level.
