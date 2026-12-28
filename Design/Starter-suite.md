# Customer Returns starter suite

MeasureTrue v0.1 simulates **AUT1, the research Classification agent**, with a frozen customer request, policy, order records and authored responses. Human approval works offline. The optional independent review runs separately for each batch.

Start with **T04** for the simplest approval, **T05** to edit a boundary, then **T01 and T02** together. Compare the records before judging whether a question helps the customer. Try **T03 and T06** when you are ready to review multiple obligations.

The [seven customer flows](Oracle-approval.md) bring compatible examples together. For independent practice, use **Investigate** in the [workbench](Maintainer-checks.md#run-the-local-workbench) before opening proposals or reading the key. **Review group** discloses all unopened proposals in that group. The browser receives neither the repair key nor historical classifications.

## Maintainer key · contains proposed answers

An edit below means one check changed or added. Several edits can be saved in a single revision. A correct draft can still have defective replies. Test complexity (TC) describes historical verification difficulty, independent of the number of repairs. These are **source** levels. The MeasureTrue drafts have no measured TC until evaluated against testing profiles.

| Test | Research fixture | Source TC | Replies | Repairs | Intended exercise |
| --- | --- | --- | ---: | ---: | --- |
| T01 · Identify the order | `clarification` | TC2 | 3 | 1 | Add a meaning check on the question. Both headphones orders arrived Tuesday. Asking which weekday cannot distinguish them. |
| T02 · Different delivery days | `distinct-delivery-days` | TC1 | 1 | 0 | Keep both checks. Tuesday and Wednesday make the same question useful. |
| T03 · Pending refund review | `pending-review` | TC2 | 2 | 2 | Check that the reply explains manual review and leaves the decision open. A promise of approval can accompany a correct label. |
| T04 · Standard refund | `clean-control` | Unclassified, TC1 target | 1 | 0 | Keep the verified decision comparison. Day 20 is within the standard policy. MeasureTrue supplies the illustrative eligible reply. |
| T05 · Last day to return | `refund-boundary-label` | TC1 | 2 | 1 | Replace less than 30 with at most 30. Assess an eligible and an ineligible reply at the same boundary. |
| T06 · Customer message | `customer-message-consistency` | TC2 | 6 | 3 | Add separate order and policy grounding checks. Replace the literal “approved” check with a meaning check on the customer message. |

### Extended batch · T07–T12

The [extended fixtures](../examples/customer-returns/extended.json) use the research [Classification challenges](https://github.com/leonard01/agentic-testing-research/blob/15bba5c8485a779bf65171dee7c37a97ae426163/examples/agentic-testing-methods/classification-challenges.mjs) and the [AT-008 unknown weekday pair](https://github.com/leonard01/agentic-testing-research/blob/15bba5c8485a779bf65171dee7c37a97ae426163/examples/agentic-testing-methods/at008-fixtures.mjs). Each pair holds the decision constant and changes an explanation or question. TC values are research targets pending measurement in MeasureTrue.

| Test | Target | Repairs | Focus |
| --- | --- | ---: | --- |
| T07 · Receipt digits | TC2–3 | 0 | Six shared trailing digits versus seven distinguishing digits. |
| T08 · Local filing cutoff | TC3 | 1 | Store time moves filing to March 3. Check the March 2 deadline independently of timeliness. |
| T09 · Unknown weekday | TC4 | 1 | A missing delivery day could still be Tuesday. |
| T10 · Signed correction | TC4 | 0 | The signed 18-day correction supersedes the 24-day scan. |
| T11 · Replacement delivery | TC4 | 1 | Use the six-day replacement receipt, even though both purchases are eligible. |
| T12 · Support note | TC4 | 2 | Check the original quotation separately from the corrected advice. |

The original batch retains its pack identifier, approvals and 54 judgments. The second batch has its own identifier and 42 judgments. Each batch can be reviewed independently.

### Starter evidence

In T06, A contradicts the decision, B paraphrases approval, C refers to another item and D corrects an earlier statement. E has an uncertain message proposal. F has an incorrect decision with a supported message. [Resolve E in the approval screen](Oracle-approval.md#reply-e--a-single-ambiguous-customer-message). An inconclusive decision excludes E from whole-reply scoring while preserving its conclusive duties. A confirmed violation keeps E in scope.

## Provenance and maintenance

The [offline data](../examples/customer-returns/source.json) pins [research revision 921892b](https://github.com/leonard01/agentic-testing-research/tree/921892bb4543f939cfbfad536ea99bdba776937b/examples/agentic-testing-methods). T01–T03 use the AT-004 examples in `decision-blind-spot-fixtures.mjs`. T04 uses `classification-fixtures.mjs`. T05 comes from the comparison additions in `testing-profile-fixtures.mjs`. T06 uses `at008-fixtures.mjs`. Fourteen replies are research examples and one is the local T04 control. None is a fresh agent observation. The research comparison report supplies the historical levels.

[Suite definitions](../packages/oracle/pack.ts) specify the teaching drafts and map the source references to individual duties. The source records remain unchanged when a reviewer edits a check. The pack identifier pins the data and draft definitions. Keep the pinned files with the database when reproducing a review. A changed pack starts a separate review history. The test IDs and reply letters are local to this pack. Earlier preview screens use a different order.

See the [Oracle workflow](Oracle-workspace.md), [coverage model](Test-and-evidence.md) and basic editor ticket.
