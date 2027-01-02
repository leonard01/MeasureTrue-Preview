# MeasureTrue · v0.2.9 inspection preview

MeasureTrue helps people evaluate the process they use to test an agent. The first question is whether a proposed verdict agrees with an independently checked reference and has enough evidence. Only then does it make sense to compare token consumption, elapsed time and other performance measures.

This release is for inspecting the source, synthetic evidence and local demonstration. It offers no hosted service or customer deployment. Use fictional records only. The inspection server runs on loopback with external provider loading and customer connections disabled.

## Explore the preview

1. **[Inspect seven simulated services](Design/Examples.md).** Choose **Browse AUT examples** to compare two saved histories per agent under test (AUT). The 14 pinned references were reviewed for these exact synthetic histories. They illustrate what to inspect. They do not establish accuracy on fresh cases.
2. **Review T06.** Choose **Start T06 walkthrough** in the example library, then **Review T06**. The Oracle presents the checks and proposed corrections for Customer Returns. Inspect the customer's order, confirm the date calculation and handle the ambiguous message separately. Applying fixes leaves approval to the human. **Investigate** offers the detailed path.
3. **Explore a network.** The Customer Returns project and Workshop Scheduling demonstrate assessment and comparison. A testing profile (TP) judges the observed behaviour. An optional review profile (RP) checks a tester's work. A Challenger can examine the test itself. Different combinations can make the same mistake.
4. **Read results in order.** Look for false passes, false fails, insufficient evidence, omitted duties and incomplete runs. Check the scope and number of observations before comparing cost or speed. A default needs a human decision. Simulated results and saved measurements apply only to their stated inputs.

The assisted review, seven-service inspection and project comparison are distinct routes. The remaining demo agents illustrate additional evidence types. They do not each implement the entire project workflow.

## Inspect the implementation

- [Architecture and boundaries](ARCHITECTURE.md)
- [Roadmap](ROADMAP.md)
- [Synthetic cases](apps/web/public/demo-cases.json)
- [Shared evidence contract](packages/contracts/observations.ts) and [reporting](packages/reporting/observations.ts)
- [Browser rehearsals](tests/e2e) and [unit checks](tests/unit)

## Local reproduction for maintainers

Use Node.js 24.12 or newer with npm. From the project root, run `npm ci`, `npm run demo:check`, `npm run check`, `npm test` and `npm run build`. Run `npm start`, open the loopback address printed by the server and choose **Browse AUT examples**. To reproduce the browser checks separately, install Playwright Chromium and run `npm run test:e2e`. The browser suite uses isolated databases.

The initial dependency installation requires a package source or populated local cache. Review decisions are stored locally under `.measuretrue`. This preview contains no live provider, credentials, private run ledger or user database. Controls that require an external model remain unavailable. The included reference fingerprints describe the example versions only and cannot approve another test.
