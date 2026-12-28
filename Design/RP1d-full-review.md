# RP1d · Blind review of every check

**RP1d caught all four errors shared by TP1a and RP1a.** It also introduced one false fail on a previously correct check. The experiment compares proposed grades. It never changes approvals or overwrites a tester's result.

## Matched comparison

Only TP1a and TP1b Facts first have saved tester and reviewer results for all 16 replies. The other profiles remain available for the original eight only. We reviewed all 40 checks, excluding the disputed T09A question from scoring. Its whole reply is excluded too. That leaves 25 checks that should pass and 14 that should fail.

| Strategy | TP1a correct | False passes / fails | TP1b Facts first correct | False passes / fails |
| --- | ---: | ---: | ---: | ---: |
| No review | 33/39 | 2 / 4 | 37/39 | 1 / 1 |
| RP1a | 32/39 | 2 / 5 | 37/39 | 0 / 2 |
| RP1b | 31/39 | 2 / 6 | 37/39 | 0 / 2 |
| RP1c | 35/39 | 2 / 2 | 39/39 | 0 / 0 |
| RP1d | 38/39 | 0 / 1 | 38/39 | 0 / 1 |

The [RP1c comparison](RP1c-fact-adjudication.md) reused RP1a outcomes when the tester and reviewer agreed. RP1d removed this condition. Its input has no tester identity or verdict. The same 40 frozen findings appear in both comparisons. The two RP1d columns are one observation per check. RP1d and TP1b Facts first share the returns calculation adapter and may share errors in it.

## What changed

- **T08C** · Both earlier assessments rejected the correct decision and deadline. RP1d accepted them and still failed the contradictory filing status.
- **F2** · Both earlier assessments accepted the wrong eligibility decision and filing status. RP1d rejected both. The filing met the 31 May deadline by three minutes.
- **F3** · RP1d rejected the correct structured decision because the prose contradicted itself. The same defect correctly failed the filing-status check. All four other strategies graded the decision correctly.

All three replies contained a real defect. TP1a with no review, RP1c and RP1d each got 15/15 whole replies right. That metric conceals the check-level differences. RP1d caught no shared errors for TP1b because none were present.

**Offline diagnostic.** We subsequently compared the structured decision field directly with the established policy outcome on every reply, holding all other RP1d grades fixed. This scored 39/39. The rule was selected after observing F3. Validate it on new examples before using it to resolve disagreements.

## Cost and replay

| Strategy | Calls with TP1a | Tokens | Calls with TP1b Facts first | Tokens |
| --- | ---: | ---: | ---: | ---: |
| No review | 0 | 0 | 0 | 0 |
| RP1a | 16 | 39,163 | 16 | 39,266 |
| RP1b | 21 | 45,260 | 20 | 43,887 |
| RP1c | 21 | 43,021 | 20 | 42,774 |
| RP1d | 40 | 44,607 | 40 | 44,607 |

Only review calls are counted. RP1b and RP1c include the original RP1a pass plus routed adjudications. The earlier probes, repeats and audits are excluded. RP1d completed in 239.4 seconds across two slots, with 40 fresh calls, no call failures and no missing usage. Neither the testers nor the AUT were rerun.

The [profile](../packages/execution/rp1d.ts) establishes facts from the source before loading the response. The [runner](../scripts/rp1.mjs) records the plan and each isolated result. The [report](../packages/veracity/rp1d-comparison.ts) validates the [saved findings](../packages/veracity/rp1d-observations.json) before joining them with previous grades and reference judgments. A missing or uncertain judgment stays open. The scored RP1d result uses its proposed grade, with the original tester grade preserved for inspection.

Open **Test veracity → Compare eight new replies → Compare with RP1 → Compare with RP1b → Compare with RP1c → Compare with RP1d** or use the local route `/#rp1d`. Run `npm test -- tests/unit/rp1d.test.ts` for offline verification. The opt-in live command `node scripts/rp1.mjs --live --full-review` uses the configured provider and resumes pinned local captures under `.measuretrue/rp1d-all-1/`.
