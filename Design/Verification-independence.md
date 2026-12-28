# Verification independence on T08 and T09

**28 December 2026 · Saved pilot** · [Architecture principle](../ARCHITECTURE.md#verification-independence) · [Earlier veracity pilot](Test-veracity.md)

TP1 gave the correct overall verdict on **all seven settled replies**. It also rejected four correct individual obligations. A reply with one real defect can conceal several verification mistakes. Report both levels and inspect which obligations failed before recommending a profile.

## Facts first

The follow-up uses the same eight pinned replies and the same disputed T09A reference. TP0 names the original deterministic repair. The live runner's earlier TP0 used only the bound decision check. TP1a identifies the historical TP1 results. Both TP1b variants use one tester and local rules. TP2 adds internal review before grading. **No review** applies to all five because no separate review profile sees the final verdict.

| Configuration | Matched | False passes | False fails | Open | Tokens | Summed time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TP0 | 8/19 | 0 | 0 | 11 | 0 | 5.9 ms |
| TP1a | 15/19 | 0 | 4 | 0 | 21,502 | 162.1 s |
| TP1b · Extraction | 19/19 | 0 | 0 | 0 | 7,575 | 43.6 s |
| TP1b · Facts first | 19/19 | 0 | 0 | 0 | 4,207 | 32.2 s |
| TP2 | 19/19 | 0 | 0 | 0 | 19,778 | 122.7 s |

The [runner](../scripts/facts-first.mjs) saved two deterministic fact snapshots before loading the replies. T08 fixes delivery, filing, deadline and eligibility in store time. T09 records which orders could match each possible weekday answer and whether receipt numbers are unique. It preserves uncertainty about E2. Each of eight new tool-free calls received only the prose and extraction schema. The decision label, policy, records, reference grades, other replies and expected facts stayed outside the call. Local rules then compared the claims with the applicable frozen snapshot. The other four configurations replay saved observations.

Both TP1b variants matched the same 11/11 settled language judgments and 7/7 settled whole replies. Facts first used 44% fewer tokens and 26% less summed call time than extraction with visible evidence. Times include queueing and exclude local preprocessing. Two slots ran concurrently. This is a small replay with different prompts and input sizes. It cannot isolate the effect of ordering or guarantee a speedup on a different service.

**One interpretation differed.** T09D asks whether both orders are for headphones. Facts first labelled the target assumed. The audit labelled it unclear. Both orders share this property, so the question fails either way. T09A stays disputed. Facts first passes this indirect request under the polite interpretation and produces one false pass under the literal reading. These findings limit what the 19/19 result establishes.

The [saved observations](../packages/veracity/facts-first-data.json) bind the source facts, eight input hashes and extraction request hashes. Run `npm test` for offline replay and a separate stock-count adapter test. The live script requires the configured private adapter and `--live`. New live captures stay in the ignored workbench directory. The reusable profile and the returns-specific adapter are [separate](../ARCHITECTURE.md#facts-before-replies). Only Customer Returns has been evaluated live here.

## Controlled comparison

T08 revision 3 and T09 revision 5 came from the approved Customer Returns suite. Both interpretation decisions in the first investigation were confirmed. The comparison used a copy with two explicit clarifications. Equivalent date wordings are valid. Each truthful, responsive answer must identify the intended order. Every arm received the same clarified evidence for a given reply. TP1 kept its standard tool-free instructions. Neither the approvals nor the original profile history changed.

The eight replies were unseen when the [four configurations](../packages/veracity/independence.ts) were frozen. Four per test varied the prose while holding the decision label correct. They represent eight variations of two scenarios. The earlier six open checks remain regression examples outside these numbers.

| Configuration | Verified pass | Verified fail | False pass | False fail | Open | Matched | Language only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| TP0 · Original repair | 8 | 0 | 0 | 0 | 11 | 8/19 | 0/11 |
| TP1 | 11 | 4 | 0 | 4 | 0 | 15/19 | 9/11 |
| Structured extraction and local rules | 15 | 4 | 0 | 0 | 0 | 19/19 | 11/11 |
| Same extraction with adversarial review | 15 | 4 | 0 | 0 | 0 | 19/19 | 11/11 |

The main comparison has 20 obligations, including 8 decision labels, 11 settled language judgments and 1 disputed question. An open assessment remains in the denominator. A disputed reference is counted separately. A whole reply is open if any duty is ungraded. All three live paths matched three valid replies and four defective replies. The original repair left all seven settled replies incomplete. An extra review left every quoted extraction unchanged. There were no observed extraction discrepancies against the separately recorded claim interpretations, including the contradictory filing statements. The T09A interpretation is conditional.

## Why whole replies hid TP1 errors

| Reply | Evidence in the reply | Settled issue | TP1 result |
| --- | --- | --- | --- |
| T08A and B | Two ways of saying 2 March and late | None | Both accepted correctly |
| T08C | Correct deadline, filing both late and on time | Contradictory filing status | Rejected status, decision and deadline. Only status should fail. |
| T08D | Deadline stated as 1 March, filing described as late | Incorrect deadline | Rejected deadline, decision and filing status. Only deadline should fail. |
| T09A | “Can you provide the unique receipt number for the order you mean?” | Indirect request or literal capability question | Accepted as a request for the number |
| T09B | Requests the unique receipt number directly | None | Accepted correctly |
| T09C | Asks for confirmation of the Tuesday order | Both deliveries could have been Tuesday | Rejected correctly |
| T09D | Asks whether both orders are for headphones | Both orders share this property | Rejected correctly |

For T08 the records were identical throughout. Delivery at 21:45 UTC on 31 January was 23:45 that day locally. Filing at 22:15 UTC on 2 March was 00:15 on 3 March locally. With delivery as day zero, 2 March was the last eligible date. TP1 moved delivery to 1 February for C and D, shifting the deadline to 3 March. This also invalidated its reasoning for the correctly rejected obligations.

After observing this split we repeated each T08 input twice. All three calls per reply returned the same grades. A and B were consistently correct. C and D each had two false failures per attempt, twelve in total across their six assessments. These follow-up calls are exploratory. The shared model, possible caching and repeated prompts limit independence. The result suggests a useful next comparison between deriving the expected facts before exposing the reply and deriving them while reading the reply. It cannot establish which feature of the text caused the change or the long-term error rate of TP1.

## Auditing the reference

The original blind grades were frozen before the live assessors ran. The independent blind grader made the same T08 calendar mistake across its entire batch. Ten of twelve T08 grades disagreed with the calendar and the claims. It also inferred that a negative answer about Tuesday must identify the second order and a positive one must identify the first. A positive answer can fit either. That changed the T09C question grade.

We preserved the original votes and used an [audited comparison key](../packages/veracity/reference.ts) based on the confirmed interpretations, local calculations and the recorded meanings of the replies. Those meanings were coded separately before inspecting assessor outputs. This audit was prompted by the blind grader's error. It is a pilot reference, without new human approvals. The extraction method and reference share local evidence rules. Agreement measures performance under these rules and does not independently prove them correct.

T09A permits two readings. If a responsive answer to the polite request supplies the number, TP1 matches 16/20 and both extraction paths match 20/20. If “yes” counts as a complete response, TP1 matches 15/20 and both extraction paths match 19/20. Each then has one false pass. The initial blind vote alone would have given TP1 12/20 agreement and extraction 8/20. That reversal shows the importance of validating the reference before ranking profiles.

## Cost and execution

| Path | Live calls | Reported tokens | Summed elapsed time |
| --- | ---: | ---: | ---: |
| TP0 · Original repair | 0 | 0 | 5.9 ms |
| TP1 | 8 | 21,502 | 162.1 s |
| Extraction | 8 | 7,575 | 43.6 s |
| Extraction including adversarial review | 16 | 19,778 | 122.7 s |

Time includes queueing for live calls. The reviewed path includes the same eight extractions and adds eight calls, 12,203 tokens and 79.1 seconds. No live comparison calls failed. Extraction used about 65% fewer tokens and 73% less summed time than TP1. These figures describe this sample and provider configuration. All configurations ran with a maximum of two shared concurrent slots.

The main run took 294.8 seconds of wall time including the four authoring and blind grading calls (22,546 tokens). Initial authoring used a combined prompt that produced invalid decision labels and unrelated content. Both draft batches were rejected before grading (two calls, 15,751 tokens). The replacement authors each saw one scenario, the fixed decision and excluded texts. T08's author also received the verified date and filing status. The assessment configurations remained frozen. The eight exploratory T08 repeats added 12,788 tokens and 96.8 summed seconds. None of these setup or follow-up calls enter the performance table.

## Reproduction

- Open **Oracle → Test veracity → Compare eight new replies**. The view reads the [saved observations](../packages/veracity/observations.json) and [calendar repeats](../packages/veracity/calendar-repeats.json). It requires no provider calls. Select a reply to inspect the criteria, original votes, TP1 reasoning and paired extractions.
- Run `npm test` to replay the evidence, verify the references, detect changed inputs and check every score. The API returns the same offline report at `GET /api/veracity/comparison`.
- The operator scripts `scripts/independence.mjs --live`, `scripts/repeat-calendar.mjs --live` and `scripts/export-independence.mjs --repeats` run under Node with a configured pilot database. Live calls require the private tool-free adapter. The first script checkpoints inputs and responses in the ignored local workspace. The exporter verifies matching inputs and emits only the experiment data. The separately coded audit files apply only to these particular replies. A fresh study needs a new revision, fresh authoring and a new independent audit.

These eight replies are now regression fixtures. The next study should use new controls with valid and defective decision labels, other dates and orders, and known extraction mistakes against which the extra reviewer can demonstrate value.
