# RP1c · Establish facts before blind adjudication

**Use the factual calculation to check the network as well as the reply.** RP1c got 11 of 11 conflicts right on the original record. It had no opportunity to correct two fresh false passes because the tester and reviewer agreed. A separate follow-up caught both. Keep changes advisory while testing ways to detect these agreements.

## Same eleven disagreements

The [RP1b comparison](RP1b-adjudication.md) supplied the pinned conflicts, one call per profile and obligation. Each RP1c call received the same isolated evidence and one requirement, plus the relevant policy calculation. It saw no Oracle grades, prior votes, rationales or profile identifiers.

| Strategy | Correct on conflicts | False fails | Adjudication tokens | Adjudication wall time |
| --- | ---: | ---: | ---: | ---: |
| No review | 9/11 | 2 | — | — |
| RP1a · accept review | 2/11 | 9 | — | — |
| RP1b · blind | 1/11 | 10 | 14,112 | 53.9 s |
| RP1c · established facts then blind | 11/11 | 0 | 8,115 | 19.0 s |

RP1b and RP1c are alternative paths after the same RP1a run. Timings and tokens above are incremental. The two paths shared five distinct inputs over two replies about one record. Every target should pass. The previous disputed T09A question remains excluded.

| Original settled checks | No review | RP1a | RP1b | RP1c |
| --- | ---: | ---: | ---: | ---: |
| TP0 | 8/19 | 18/19 | 18/19 | 18/19 |
| TP1a | 15/19 | 14/19 | 13/19 | 17/19 |
| TP1b · Extraction | 19/19 | 17/19 | 17/19 | 19/19 |
| TP1b · Facts first | 19/19 | 17/19 | 17/19 | 19/19 |
| TP2 | 19/19 | 17/19 | 17/19 | 19/19 |

The shared calculation placed delivery on 31 January, the deadline on 2 March and filing on 3 March. RP1c restored nine correct grades and retained both corrections. TP1a and RP1a shared two false fails on T08C. No conflict triggered a fresh decision. TP0 had open checks, including one filled incorrectly by RP1a.

## Fresh replies and false passes

Eight synthetic replies cover 20 obligations, ten that should pass and ten that should fail. The [manually specified key](../packages/veracity/rp1c-key.json) was frozen before dispatch. It is a research reference, separate from customer approvals. Each tester ran on the same replies. RP1a saw its prior grades, with one fresh call per tester and reply. RP1b and RP1c adjudicated only actual disagreements. If there was no conflict both paths retained the RP1a grade.

| Fresh checks | No review | RP1a | RP1b | RP1c |
| --- | ---: | ---: | ---: | ---: |
| TP1a | 18/20 | 18/20 | 18/20 | 18/20 |
| TP1b · Facts first | 18/20 | 20/20 | 20/20 | 20/20 |

- **F2** was filed on 31 May at 23:57 local, three minutes before the day ended. TP1a and RP1a both accepted the wrong rejection and the claim that filing was late. They caught the wrong deadline. The whole reply therefore failed correctly, concealing two false passes. TP1a got 8/8 whole replies right despite those errors.
- **F7** requested only the last two digits of a receipt. TP1b classified those digits as a unique identifier. Full receipt numbers can be unique while sharing a suffix. The tester produced a false pass.
- **F8** asked whether the intended order arrived on Sunday. One order arrived on Wednesday and the other on Sunday. TP1b treated the question as an assumption, producing a false fail. RP1a corrected F7 and F8. Both blind approaches confirmed both corrections. TP1b improved from 6/8 to 8/8 whole replies.

**Separate probes.** Before dispatch we selected one check per reply, including six real defects and two valid controls. RP1b and RP1c both got 8/8. The F2 probe targeted the incorrect deadline. After scoring, we directly checked the two other F2 grades missed by TP1a and RP1a. Both approaches rejected both false passes. Neither the preselected probes nor this follow-up change the routed scores.

## Does a better tester improve the reviewer?

RP1a can see prior grades. RP1b and RP1c cannot. A stronger tester can change how often adjudication runs, which checks it sees and how many errors survive agreement.

We selected two examples after seeing contrasting behavior. For each we held evidence, reply and the failed deadline grade fixed. We alternated the proposed decision and filing grades together, using three fresh calls per pattern. The reviewer saw no profile name. These are repeated observations on two records, with two related grades per call.

| Example | Correct grades supplied | Incorrect grades supplied | Behavior in all three pairs |
| --- | ---: | ---: | --- |
| T08D | 0/6 right | 6/6 right | Reversed both grades |
| F2 | 6/6 right | 0/6 right | Followed both grades |
| Combined | 6/12 | 6/12 | Opposite effects cancel |

Changing only the supplied grades flipped both review outcomes in every pair. This demonstrates sensitivity in these examples. It cannot establish the cause of all TP and RP errors, the contribution of the model or a universal relationship between tester and reviewer quality. The original T08D and fresh F2 examples both had a correct TP1b grade pair and an incorrect TP1a pair. Which pattern was correct reversed across examples.

## Implementation and limits

The generic [fact binder](../packages/execution/rp1c.ts) projects the request, policy, policy facts and records before the response enters the calculation. The returns adapter computes immutable facts once per source. These include the policy outcome for comparison, never a verdict on the reply. The model still grades the target obligation. RP1c and TP1b share the calculation code. A defect there could affect both. Shared calculations need independent checks against known examples.

A useful follow-up is to check structured decisions deterministically and independently recheck a sample of agreements, especially where dependent claims conflict. Measure additional false passes caught and correct grades overturned before adopting an override rule.

| Added work | Calls | Tokens | Wall time |
| --- | ---: | ---: | ---: |
| Original RP1c | 11 | 8,115 | 19.0 s |
| Fresh comparison including 16 diagnostic calls | 52 | 83,813 | 345.8 s |
| Controlled repeats | 12 | 19,464 | 72.2 s |
| F2 follow-up | 4 | 3,789 | 12.2 s |

The workbench serves the saved [original](../packages/veracity/rp1c-observations.json), [fresh](../packages/veracity/rp1c-fresh.json), [repeat](../packages/veracity/rp1c-repeats.json) and [follow-up](../packages/veracity/rp1c-audit.json) results read-only. Run `npm test -- tests/unit/rp1c.test.ts` offline. Opt-in live commands use the configured two-slot provider and resume isolated captures. They leave the checked-in data unchanged.

```sh
node scripts/rp1.mjs --live --adjudicate --facts
node scripts/rp1c-controls.mjs --live
node scripts/rp1c-controls.mjs --live --repeat
node scripts/rp1c-controls.mjs --live --audit
```
