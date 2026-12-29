# Day 30 verification experiment

This standalone experiment uses six synthetic replies from the approved second revision of a final-day refund test. It leaves the v0.2 application unchanged. An eligible order can still receive an incorrect customer message. A correct message can also accompany an incorrect decision. Each has its own score. The ambiguous reply F is processed and excluded from scoring.

The offline check runs with Node 24.12 or later after installing the preview dependencies. Run `node scripts/day30/campaign.mjs check` from the repository root. It reproduces the simulation and checks five rounds, interrupted work and a deliberate change of judgment. Simulated performance and consistency are illustrative.

The live workflow requires maintainer dispatch on main and environment approval. It uses the same frozen evidence and approved references in all five rounds. TP1 uses one tester, TP2 includes an internal review, and TP3 uses two independent testers with conditional resolution. RP1 audits the verdict. RP2 also looks for omitted checks. Both receive the same tester history independently. Each round starts fresh. The runner allows two calls at once with a maximum of 72 per round.

The summary distinguishes false passes, false fails and individual check changes. The JSON artifact includes per-round scores, missing assessments and timing. A technical failure cannot qualify a configuration. No attempt replaces an earlier result. The runner stops on uncertain delivery. A single synthetic test cannot establish a general ranking or a test complexity level. The hosted experiment has no customer connection and accepts no external inputs.
