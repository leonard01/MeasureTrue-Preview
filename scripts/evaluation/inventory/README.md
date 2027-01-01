# Inventory overnight evaluation

A one-time research workflow runs on main in the continuous-evaluation environment. It uses the two shared evaluation slots, with one 12-hour deadline across sequential hosted jobs. Each job resumes the preceding job's authenticated checkpoint. A fresh dispatch starts a new campaign.

- Start with matched planning pairs. Run TP3, TP4a, TP4b, TP1c, TP1d, TP4c and TP4d without review. Prioritise the first two pairs plus any I11v1, I12v1 and I12v8 regression controls. Queue five rounds for both calculator variants at both levels on these pairs before the broader screen. A deadline can leave partial rounds.
- The d profiles ask for specific challenges to inputs, formulation and assumptions. Save the raw decision and version in the encrypted checkpoint. The private scorer replays the stages, applies the pinned arithmetic rule to the original evidence and records any correction or referral before scoring. Raw readings alone cannot establish a verdict.
- Give additional matched pairs a TP3 screen before spending time on follow-ups.
- Interleave four additional rounds of the approved cancellation histories using TP1, TP2 and TP3 with no review, RP1, RP2 and RP3a/b/c. RP3 alternatives share their independent reading and adjudication.
- Collect two blind passes of OP1a and OP2a for the five recovery scenarios. Keep the independent policy interpretation separate. These readings require human review.
- Favour repeats when a tester assigns the same grade to both members of a matched pair or the two readings disagree. A screen alone does not establish a complexity level.

The queue is bounded by time. The last job may leave pending comparisons. Jobs stop dispatching before the deadline to allow the final requests to return. A timeout gets one delayed replacement with the original outcome retained separately. Unconfirmed delivery, persistent errors or a changed input stop the run.

Run `node scripts/evaluation/inventory/test.mjs` without credentials. The workflow defaults to this check. A live dispatch requires an operator-supplied digest and matching compressed synthetic input from the protected environment. No reference grades are included in the input. Public summaries show aggregate counts only. The encrypted checkpoint must be scored locally against the original evidence. Only a complete matched round counts towards a baseline.
