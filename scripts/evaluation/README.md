# Continuous evaluation

The [scheduled workflow](https://github.com/leonard01/MeasureTrue-Preview/actions/workflows/evaluate.yml) checks the queue at 00:17, 06:17, 12:17 and 18:17 UTC. GitHub may delay starts. Maintainers can also dispatch it on main. Each nonempty batch requires owner approval through the protected environment. An empty queue renews the checkpoint without calling the service.

## What runs

The synthetic collection has 22 provisional pairs and three approved controls. A pair contains a valid and an invalid response under the stated evidence. Some pairs change a fact while the response stays the same. No discovery result approves an Oracle reference or assigns a complexity level.

| Priority | Targets | First pass | Follow-up |
|---|---|---|---|
| 1 | TC3 · N01, N07, N15, N16, N02 | TP1 | TP1 and TP2 |
| 1 | TC4 · N03, N08, N17, N18, N10 | TP2 | TP2 and TP3 |
| 2 | TC2 · N14, N21, N22 | TP0 plus TP1 | Inspect coverage gaps separately |
| 3 | TC5+ · N05, N06, N11, N12, N19, N20 | TP3 | Hold misses for a future higher profile |
| Offline | TC1 · N04, N09, N13 | TP0 | Inspect label correctness |
| Regression | Approved T05, T08 and T09 | TP1 through TP3 | Once per version of each control |

The first ten screens alternate TC3 and TC4. With work available in every queue, the scheduler targets 60% of calls for discovery, 30% for confirmation and 10% for regression. Unused capacity goes to pending work. It finishes each pair before switching queues. Each batch reserves at most 360 calls and stops admitting new trials after 95 minutes. It shares the two hosted slots with Day 30. Keep local clients idle during live runs.

A false pass or false fail before review on a TC3 or TC4 screen triggers five **additional** fresh comparisons on both adjacent testing profiles. Each confirmation checks both replies and every obligation. The lower profile must make an actual error and the higher profile must verify both replies completely to count as a separation. Missing checks, warnings, timeouts and inconclusive results cannot establish that finding. Both RPs independently receive the same TP history in each trial. Count corrected and introduced errors separately from the unreviewed result.

## Results and recovery

Open the Actions summary or download `evaluation-history-v1`. The artifact contains `report.md`, deterministic coverage in `tp0.json` and the cumulative `history.json` with fingerprints, per-duty comparisons and stage usage. Count the original TP result once per duty even though it is shown beside each RP. A stage appears once in usage. Free-text judgments, credentials and model traces stay out of the artifact.

Each run checks the preceding successful main workflow and checkpoint before using it. New or changed inputs receive fresh work. Retention is 30 days per artifact. After an interruption, investigate delivery and preserve partial results. Only after reconciliation, use the manual recovery field with a known successful run ID. This can repeat later work. Enter `new-campaign` only to start the entire queue again after inspecting past attempts. Never combine different model or network versions. Disable the workflow in Actions to pause all scheduling.

Run `node scripts/evaluation/test.mjs` from the preview root with its dependencies installed for the offline queue and scoring checks.
