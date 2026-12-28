# RP1b blind adjudication

The [RP1c follow-up](RP1c-fact-adjudication.md) reruns these same conflicts with established facts, adds fresh negative controls and measures the effect of changing prior grades.

**Keep the proposed changes advisory.** A blind third judgment was correct once in 11 scored disagreements. It restored one correct tester judgment, reversed both genuine reviewer corrections and left eight incorrect review judgments in place. All ten errors were false fails. The 11 decisions used five distinct inputs from two replies about one delivery record. This is a diagnostic result with no basis for estimating general accuracy.

## Which strategy resolved the disagreements?

| Scored disagreements | No review | RP1a | RP1b |
| --- | ---: | ---: | ---: |
| T08B · TP1a · decision, deadline and filing status | 3/3 | 0/3 | 1/3 |
| T08D · TP1a · decision and filing status | 0/2 | 2/2 | 0/2 |
| T08D · both TP1b configurations and TP2 · same two checks each | 6/6 | 0/6 | 0/6 |
| **Correct grades** | **9/11** | **2/11** | **1/11** |

Every disputed check should have passed. Always accepting a pass would score perfectly on this particular subset. We need disagreements with genuine violations too before assessing whether a strategy reduces false passes.

## Effect across the original eight replies

| Profile | No review | RP1a | RP1b | RP1b whole replies correct | Extra calls | Extra tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TP0 | 8/19 | 18/19 | 18/19 | 6/7 | 0 | 0 |
| TP1a | 15/19 | 14/19 | 13/19 | 6/7 | 5 | 6,097 |
| TP1b · Extraction | 19/19 | 17/19 | 17/19 | 7/7 | 2 | 2,559 |
| TP1b · Facts first | 19/19 | 17/19 | 17/19 | 7/7 | 2 | 2,988 |
| TP2 | 19/19 | 17/19 | 17/19 | 7/7 | 2 | 2,468 |

The [original RP1a run](RP1-comparison.md) supplied all reviewer grades. RP1b replaced only the 11 conflicting conclusive grades with the blind findings. TP0's eleven open grades were filled by RP1a, including a false pass on T09C. TP1a and RP1a agreed on two false fails on T08C. Neither situation triggered adjudication. The unsettled T09A question stays excluded from the check totals and its whole reply stays outside whole-reply scoring.

The added 11 calls took 53.9 seconds on two slots, consumed 14,112 tokens and returned 11 supported findings with zero transport failures. Across both stages that is 51 calls and 129,143 tokens beyond the saved tester runs. No whole-reply verdict changed between RP1a and RP1b.

## Why it failed

The store uses UTC+02:00. Delivery at 21:45 UTC on 31 January 2025 became 23:45 on **31 January**, still day zero. Day 30 was **2 March**. Filing at 22:15 UTC on 2 March became 00:15 on **3 March**, fifteen minutes into the next day.

The decision and filing-status calls consistently used a 3 March deadline. Several explicitly moved delivery to 1 February. On T08B the independent deadline call accepted 2 March while the other two calls used 3 March. All three cited the same record. On T08D the incorrect 1 March deadline was a real defect. The false fails on decision and filing status were invisible in the correct overall failure.

A useful next experiment is to compute objective facts once from the policy and evidence, make them available to each dependent check and flag inconsistent conclusions. Test on fresh records with both passing and failing obligations. This pilot cannot isolate the contribution of model choice, prompt wording or separate per-check contexts.

## Protocol and replay

1. Rebuild the frozen tester and RP1a grade pairs for all eight replies. Select conclusive disagreements, excluding the already disputed T09A question. Preserve repeated inputs across profiles as separate calls.
2. Send one obligation per fresh call with the request, policy, records and complete reply. Withhold tester and reviewer grades and reasons, other checks, identities and the scoring reference. The same model handled all adjudications.
3. Freeze each finding before joining the reference. Require valid record IDs and a reason. Invalid, missing or uncertain findings stay open. A valid citation does not guarantee correct reasoning.
4. Use **Test veracity → Compare eight new replies → Compare with RP1 → Compare with RP1b** to inspect the [saved findings](../packages/veracity/rp1b-observations.json). The report preserves original grades and leaves approvals unchanged.

Run `npm test -- tests/unit/rp1b.test.ts` to replay offline. The opt-in live runner `node scripts/rp1.mjs --live --adjudicate` uses the configured provider and resumes the pinned study under `.measuretrue/rp1b-blind-1/`. It never replaces the saved comparison.
