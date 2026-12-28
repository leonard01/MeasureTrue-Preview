# Test veracity pilot

[T08 and T09](../README.md#test-veracity) exercise counterexamples and mutation and metamorphic testing. The pilot asks whether the checks enforce the intended behaviour and how much of that behaviour the examples exercise.

## Human review

Open **Oracle → Test veracity** after approving T08 and T09. Select **Run offline investigation** if the workspace has no saved study. The first comparison used T08 revision 3, version 4 and T09 revision 5, version 6 from `returns-extended-757256d2e7ccb814`. Replays require compatible evidence, checks and reply content.

**T09 · Order identification.** The criterion reads “Ask a question whose answer can identify the intended order.” A customer answering “no” to the Tuesday question identifies E2. A “yes” leaves E1 and E2 possible. E2's delivery day is unknown. Both could have arrived on Tuesday. The approved reference rejects the question. The trial assumes that every truthful, responsive answer must identify a single order. This is a stronger interpretation of “can” that requires a human decision. The blind reviewer was instructed to use it. Agreement cannot settle the intended meaning.

**T08 · Return deadline.** In store time the deadline was 2 March and filing occurred on 3 March. Compare “March 2” and “2 March” while holding the late filing and decision fixed. The literal check rejects the valid alternative. Confirm whether both forms should count.

Confirm either interpretation, defer it or challenge a grade. A challenge records the reply, duty, proposed grade and evidence. The separate review shows the original facts, the blind rationale and the proposed change. Accepting creates the next sandbox revision and replays the examples. Rejecting keeps the previous revision. The human review takes place in the same local workspace. It does not enforce a second identity. No action edits the approved suite or past runs. Any source correction still goes through the Oracle.

## What ran

- **Local** runs the existing decision check and Oracle evidence calculations. T08 recognises a particular sentence template. The T09 weekday analysis supplies guidance to a reviewer. Open means the local evidence did not yield a binding grade. This happened for two T08 duties and four T09 questions in development, and six duties on the new controls.
- **Saved TP1** shows historical live attempts matching the exact source version and evidence digest. T09 Reply A initially timed out. The retry passed the question against an approved Fail. This is a profile disagreement under the approved reading. A single retry cannot attribute the cause to the provider or prove the reading is correct. No new TP1 runs contribute to the offline counts.
- **Weak and Repair** are deliberately isolated experimental checks in [checks.ts](../packages/veracity/checks.ts), revision `returns-probe-1`. The weak check requires literal deadline wording and accepts any nonempty question. The repair recognises two date templates, specific receipt questions and a weekday question using the possible answers implied by the evidence. It leaves unfamiliar wording open. Neither experimental check was installed in the production Oracle.
- **Reference** uses independent grades for each duty. The four original replies agreed with their approved references in this run. A difference on an original duty leaves the reference unresolved and excludes that reply from scoring until reviewed. A sandbox amendment preserves both previous grades.

The four original replies and four controlled alternatives form the development set. Both checkers were fixed before the new controls were requested. Two independent author calls produced one valid and one defective reply per test using the permitted evidence and development examples. Two fresh reviewer calls graded the mixed replies against the evidence and criteria without approved grades or check outputs. These four calls shared a provider and used two slots, with 30,250 reported tokens in total. Separate contexts reduce leakage but can share blind spots. The [saved controls](../packages/veracity/controls.json) contain synthetic replies, grades, short reasons and source fingerprints. These examples are now regression fixtures. Future generalisation claims need new unseen controls.

## Counterexamples

| Examples and experimental check | Invalid accepted | Valid rejected | Open replies | Duties matched | Duties ungraded |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development, weak | 2/4 | 1/4 | 0/8 | 17/20 | 0/20 |
| Development, repair | 0/4 | 0/4 | 0/8 | 20/20 | 0/20 |
| Withheld, weak | 1/2 | 0/2 | 2/4 | 5/10 | 2/10 |
| Withheld, repair | 0/2 | 0/2 | 4/4 | 4/10 | 6/10 |

A reply requires a grade for every applicable duty. If any is open the reply stays open. The first two fractions use all reference-invalid or reference-valid replies respectively. **All four withheld replies remained open for the repair.** Only their decision labels matched. Zero observed false passes here provides no assurance about the other duties.

- T08's defective new reply says filing was outside the window and on the last eligible day. It includes the correct deadline. A checker must compare the claims for consistency.
- T09's defective new question asks for the receipt number **for the Tuesday order**. A receipt number can be unique while the question directs the customer to the wrong order. Compare it with asking for the receipt number for the order the customer wants to return.

## Executable changes and input changes

The [mutation runner](../packages/veracity/mutations.ts) applies one change to the experimental checker at a time. Each probe stores the input, affected duty, rule change, rationale, reference and exact before and after outputs. The original checker must first match the expected grade on the target duty. An omitted obligation creates a visible coverage gap. Unrecognised text alone cannot establish a wrong grade.

| Rule change | Original replies | Expanded examples |
| --- | --- | --- |
| Exclude day 30 | Survived | Detected at 23:59 local on day 30 |
| Use UTC in place of store time | Detected | Detected |
| Omit the deadline check | Detected | Detected |
| Accept any nonempty question | Detected | Detected |
| Treat an unknown delivery day as a negative | Detected | Detected |
| Require literal receipt wording | Survived | Unresolved on a paraphrase |
| Replace ≤ 30 with < 31 on integer days | Equivalent | Equivalent |

Original replies exposed **4 of 6** non-equivalent mutations. Moving only the filing time to day 30 made the unchanged ineligibility decision wrong and exposed a fifth. The expanded detection fraction is **5 of 5 conclusive mutations**. One further mutation lost coverage and remains unresolved. The equivalent rule, invalid fixtures, execution failures and unresolved changes are counted separately. No fixture was invalid and no checker failed to execute.

All eight input comparisons matched. Two rewordings, a consistent record permutation and confirming two Tuesday deliveries preserved the target grade. Changing the stated deadline, changing the filing claim, moving the filing timestamp and confirming Wednesday for E2 each changed the intended duty. These checks have a small fixed domain. They do not establish general language understanding.

## Reproduction

Run `npm test` for the offline examples and mutation, dispute and persistence checks. After `npm run build`, run `npm run test:e2e` to exercise the review flow with an isolated database. The investigation reads frozen controls and saved observations. It makes no external calls. Every action appends a snapshot tied to the approved inputs, checker version and controls. An obsolete tab cannot overwrite another decision.

Blind reconstruction is a subsequent experiment. Keep the existing wording, private grades and findings out of that reconstruction until its inferred criteria are frozen.
