# RP1 compared with No review

This original reviewer-override experiment is now called **RP1a**. [RP1b](RP1b-adjudication.md) adds a blind decision for each of its 11 scored disagreements.

**Decision.** Keep RP1 advisory. In this pilot it corrected two of TP1a's four false fails, missed two and introduced three more. No previously wrong whole-reply verdict became correct. A correct whole-reply pass became a false fail.

## Paired results

The [verification independence study](Verification-independence.md) supplied the eight replies and their frozen tester grades. The same 19 settled checks count in every row. One disputed check excludes T09A from whole-reply scoring, leaving seven settled replies. An open grade earns no credit and counts separately from a wrong grade.

| Testing profile | Correct checks, No review → RP1 | False passes | False fails | Open | Correct whole replies | Extra tokens |
| --- | --- | --- | --- | --- | --- | ---: |
| TP0 | 8 → 18 | 0 → 1 | 0 → 0 | 11 → 0 | 0 → 6 | 28,514 |
| TP1a | 15 → 14 | 0 → 0 | 4 → 5 | 0 → 0 | 7 → 6 | 20,996 |
| TP1b · Extraction | 19 → 17 | 0 → 0 | 0 → 2 | 0 → 0 | 7 → 7 | 26,353 |
| TP1b · Facts first | 19 → 17 | 0 → 0 | 0 → 2 | 0 → 0 | 7 → 7 | 17,963 |
| TP2 | 19 → 17 | 0 → 0 | 0 → 2 | 0 → 0 | 7 → 7 | 21,205 |

Across the five profiles, RP1 overturned 9 of 80 correct check grades. It resolved 10 of TP0's 11 open checks correctly and one incorrectly. All seven of TP0's original whole replies were open. The gain there measures extra coverage. Pooling it with error correction would hide the loss of accuracy on already graded checks.

## Where the grades changed

T08 uses UTC+02:00. Delivery on 31 January at 21:45 UTC was 23:45 that same day in store time. With delivery as day zero, day 30 was 2 March. Filing on 2 March at 22:15 UTC was 3 March at 00:15 in store time, after the deadline.

- **T08B** was correct. RP1 incorrectly treated the filing as timely on the TP1a run, rejecting the decision, deadline and filing status. Three separate calls with identical review inputs on the other agent-based configurations accepted all three. The profile label was hidden.
- **T08C** contradicted itself about whether the filing was late. The decision and deadline were correct. RP1 moved delivery to 1 February, repeating both TP1a false fails. The genuine contradiction still justified failing the reply.
- **T08D** gave the wrong deadline. RP1 corrected TP1a's decision and filing-status grades while retaining the genuine deadline failure. For both TP1b variants and TP2, it reversed those same two correct grades. These six regressions reflect two checks repeated across three configurations. The overall verdict remained correct in every one of those runs.
- **T09C** asked about Tuesday delivery. The second order's delivery day was unknown. A yes could still refer to either order. RP1 treated the question as sufficient to identify the order, turning an open TP0 check into a false pass.
- **T09A** has a disputed reading of a politely worded request for the receipt number. Four reviews passed the question and one failed it. The dashboard shows the sensitivity to either interpretation. Reviewer votes cannot settle the reference.

## How to interpret the comparison

1. Freeze T08 revision 3 and T09 revision 5, all eight replies and all five original sets of check grades. No review reuses those grades directly. No AUT or tester reruns are involved.
2. Give [one fresh reviewer](../packages/execution/rp1.ts) the permitted evidence, reply, criteria and prior check grades. Withhold the reference, profile identity, tester reasoning, other replies and other profiles' results. RP1 sees prior grades, so this is independent of the tester's conversation but still susceptible to anchoring.
3. Apply the experimental rule fixed before dispatch. A conclusive finding with a reason and recognized record citations supplies the proposed grade. An uncertain or invalid finding stays open. Citation validation confirms that the record exists. It cannot establish that the reasoning is sound.
4. Keep the proposed grade separate from the original and compare both against the same frozen reference. RP1 can assess listed open checks. It does not search for omitted requirements. No approvals or live tester verdicts change.

With two slots, the 40 calls completed in 8 minutes 4 seconds, using 115,031 additional tokens with no call failures. Summed call time was about 15 minutes 57 seconds. There were 18 distinct review inputs because some testers gave identical grades. These observations share eight replies and one reviewer model. They cannot establish a general error rate or a causal effect of the TP label.

## Reproduce and inspect

Open **Test veracity → Compare eight new replies → Compare with RP1**. Inspect each check, the cited records, reviewer reasons and the overall reply. The read-only report replays [saved observations](../packages/veracity/rp1-observations.json) against the original request and verdict hashes. Run `npm test -- tests/unit/rp1.test.ts` for an offline replay and integrity checks.

The optional live runner `node scripts/rp1.mjs --live` uses the configured provider. It writes a pinned plan and resumes per-call captures under `.measuretrue/rp1-independent-1/`. It keeps the checked-in comparison separate. A changed experiment should use a new version and preserve the old observations.

The next comparison should measure whether an evidence check can resolve disagreements safely. For T08, compute the local dates deterministically before accepting a reversal. For T09, preserve unknown record values and test whether each answer uniquely identifies an order. Until then, show disagreements for inspection and preserve the tester's original result.
