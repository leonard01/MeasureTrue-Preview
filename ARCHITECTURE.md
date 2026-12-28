# MeasureTrue application architecture

## Testing process and trust boundaries

MeasureTrue evaluates a testing process independently of which agent, model or generator produced its inputs. The core owns revision identity, evidence, review, comparison and eligibility. A project identifies the objective, the agent under test (AUT), its capabilities and approved evidence sources. A connection describes observable behaviour and limits. A successful probe cannot establish correctness.

- **Test sources** supply a versioned definition, criterion bindings, example identities and provenance. A saved test bypasses creation. A creation profile may propose checks and judgments. Only the Oracle and a human can establish the approved reference. Keep the source criteria independent of generated checks so omitted obligations remain visible.
- **Domain definitions** own policy interpretation, fields and sample data. A transport adapter handles connectivity and capture. The AUT connection is independent of the providers used by the Oracle, testing profiles and review profiles. Unknown capabilities and unavailable evidence must remain visible.
- **Execution and evaluation** distinguish fresh AUT responses, generated examples and recorded evidence. Freeze each selected scope before comparing configurations. Keep verification errors visible even when a profile is fast. Only compare resource use for eligible configurations on equivalent evidence.

The v0.3 goal is a reusable boundary with a single Customer Returns demonstration. CP1 is optional and deterministic. Future human, imported and customer-generated suites enter through the same boundary. The current domain-specific rules limit claims about portability. A second domain should exercise these contracts before making broader claims.

## v0.2 target · Replay and measure

![Local workbench, Oracle approval, shared replay engine, isolated assessments and scoring](Design/Architecture-v0.2.svg)

The v0.2 workbench supports [full and partial replay with grouped editing](Design/Workflow-replay.md). The [T06 study](Design/Verification-report.md) pins six replies once and runs each definition from step 1. Its text signals stay separate from semantic grades. Both the checker and profile reports use the same coverage and accounting rules. The dashed branch illustrates optional [RP1d review](Design/RP1d-full-review.md). The configurable customer network is planned for v0.3.

**Implemented for saved replies** · [Profile execution](Design/Profile-framework.md) uses one typed selection, an immutable plan, a two-worker scheduler and one check-level comparison report. Both the compatibility API and comparison API run the same stages. A recorded request can only read archived observations. Approved runs pin the current evidence and reference locally. RP1a receives grades. RP1b and RP1c receive a single disputed obligation without prior votes. RP1d receives every obligation independently and can run alongside testing. Only reporting joins the original and final judgments to the reference.

**Oracle decision boundary** · The paired review derives [evidence checks and human rulings](Design/Oracle-approval.md#human-rulings-and-calculations) after blind voting. The calculation reads policy, records and replies. Consistency checks compare expectation and reply grades within each pass. A human can resolve linked findings in one versioned decision without editing the source or invoking the provider. The approval event stores the effective judgments including any rulings. Scoring must read those approved judgments instead of the original draft references.

**Extended batch pre-approval review** · [Two blind passes](Design/Oracle-approval.md#two-passes-before-approval) supersede the post-approval flow below for new connected T07–T12 drafts. The server checkpoints calls by fixture pack, test, revision, pass and phase in `paired_rounds`. A read never starts a call. `GET /api/paired` returns comparisons only on complete pairs. `POST /api/paired` accepts pinned selections and server-defined choices. Original review routes reject writes for this batch while paired review is active.

Judgment changes are stored separately from the immutable source. An edit advances the revision and requires a fresh pair. A saved edit without a run remains pending and unapprovable. Approval rechecks coverage, unresolved findings and revision pins before committing the selection in one database statement. The starter approval history and its original audit remain separate.

**Accepted design · Local v0.1 workbench.** The [roadmap](ROADMAP.md) defines release scope. The [test and evidence model](Design/Test-and-evidence.md) records the agreed unit of verification and coverage rules. The broader runner and adapter design describes future releases.

## Four commitments

1. **Provider independence.** A role describes the job, inputs, permissions and outputs. A binding chooses the agent, provider, model and settings. Replacing a binding creates a new configuration revision.
2. **Semantic fidelity.** Execution, deterministic English, Test code, editing, diagrams and export must agree about the selected revision. Keep the requirement, checks actually performed and supporting evidence distinct.
3. **Deployment independence.** The sandbox helps customers design and validate a network. A customer can later operate an exported design without a MeasureTrue service in the production path. Revalidate that implementation against the approved baseline before claiming equivalent behaviour.
4. **Verification independence.** A check should recognise the required behaviour across changes of wording, format and examples. Exact wording or structure matters only when the approved requirement makes it part of the behaviour. A correct answer in unfamiliar language and a defective answer in familiar language both belong in the evaluation.

### Verification independence

Freeze the requirement, allowed evidence, profile instructions and scoring rules before generating unseen examples. Separate authorship, reference grading and assessment. Assessors receive the same applicable criteria and evidence. Keep private grades and other profiles' verdicts outside their inputs. A reviewer may see the specified upstream output. Record that dependency. A second context using the same model can share the first model's blind spots.

Evaluate obligations independently. Verify structured facts with deterministic rules where possible. For prose, preserve each extracted claim and its supporting words, including contradictory statements. Test the interpretation separately from the rule that grades it. A quotation establishes where the words came from. Whether the interpretation is correct still requires validation. Escalate unsupported interpretations and disputed references for human review. Avoid treating missing coverage as a successful check.

Use equivalent replies, minimally changed defects and fresh controls. Report false passes, false fails, verified passes, verified fails, unresolved judgments and execution failures separately. Compare time and tokens only alongside that evidence. An inspected control becomes a regression example. A small successful run does not establish a profile's long-term reliability. The [T08 and T09 comparison](Design/Verification-independence.md) exercises these boundaries.

### Facts before replies

The [facts-first profile](packages/execution/facts-first.ts) takes a domain adapter, projects the scenario onto permitted fields, derives and freezes a versioned set of facts and only then loads the replies. An extraction request contains instructions and prose. A deterministic comparison receives the frozen facts, reply and extracted claims. Bind each observation to its source, facts, input and extraction request. Reject mismatched bindings before scoring. Fresh evidence requires new facts. The saved [T08 and T09 trial](Design/Verification-independence.md#facts-first) keeps one snapshot for each set of four replies.

The [Customer Returns adapter](packages/veracity/facts-first.ts) owns the calendar, candidate-order rules, claim formats and supporting quote checks. The profile owns the order of operations. An unrelated stock-count unit test exercises the same contract. This is a portability check on one workflow. Other profile implementations and the live runner still have returns-specific bindings.

### Independent review after testing

[RP1](packages/execution/rp1.ts) starts after the testing profile has committed its findings. A review job includes the permitted scenario, one reply, its criteria and the original grade for each listed obligation. The reviewer sees no Oracle judgments, testing profile name, previous rationale, neighboring replies or other profile outcomes. A fresh context is independent of the tester's conversation. A visible prior verdict and a shared model can still influence the result.

The first [paired comparison](Design/RP1-comparison.md) uses a declared rule for evaluating the reviewer's proposed changes. A conclusive review with an explanation and recognized record citations supplies the experimental pair grade. Preserve the original, the vote and the pair result separately. Invalid or uncertain findings stay open. A listed open check can be assessed. Discovering requirements missing from the list belongs to RP2. A recommendation to override an active verdict in a customer workflow still needs a separately authorized resolution policy.

The runner pins the review protocol, request hashes, evidence versions and original grades before dispatch. It saves each outcome before comparing it with the reference. Reports separate corrections, new errors, open checks filled correctly and incorrectly, unresolved results, missing findings and disputed references. Replaying the stored observations never starts live work.

### Blind adjudication of a disputed check

The original review policy is **RP1a**. [RP1b](Design/RP1b-adjudication.md) adds one fresh call for each selected conflict between conclusive tester and reviewer grades. The [adjudicator](packages/execution/rp1b.ts) receives a single obligation with the original request, policy, records and full reply. Both prior grades and rationales, profile identities, sibling checks and the reference stay outside the call. Keep the link to the original grade pair in the local job record. Preserve the adjudicator's finding separately and leave unsupported or inconclusive findings open. Retain RP1a grades on all other checks for this controlled comparison.

The [pilot](packages/veracity/rp1b-pilot.ts) excludes the previously disputed T09A question from the scored cohort. The report validates the frozen findings before joining the scoring reference. Independent calls can repeat the same factual error or disagree about a shared fact within one reply. A fresh context alone cannot establish independence of reasoning.

### Establishing facts before blind adjudication

[RP1c](Design/RP1c-fact-adjudication.md) reuses the single-obligation RP1b contract. A [source-bound calculation](packages/execution/rp1c.ts) supplies the same objective policy facts to every dependent check. Only the request, policy, policy facts and records enter the adapter. Reject a mismatched source, keep the reply out of derivation and withhold all previous judgments from the adjudicator. The adapter can supply a policy outcome but cannot grade the reply. A blind agent still performs that comparison.

The returns pilot shares a calculation adapter with TP1b Facts first. Its deterministic results need independent reference checks. Keep disagreement routing, probes of selected obligations and follow-up audits of agreements separate in reports. RP1a can react to the tester’s prior grades. RP1b and RP1c receive no grades, but earlier stages determine which checks they see.

### Blind review of all obligations

[RP1d](Design/RP1d-full-review.md) schedules one independent finding per listed obligation regardless of previous grades. Establish facts before reading the reply. Commit the blind findings before joining them to tester results and the approved reference. This profile can run on the same permitted evidence independently of the tester. Preserve each original grade, identify shared errors, and report errors introduced by the proposed change separately. The saved comparison scores RP1d's own judgments. It has no authority to change the approval.

## Local first, one backend

Start with one local web application and a modular monolith. A reviewer can use the saved examples without a provider, registration or a hosted dependency. Keep module boundaries explicit so the same logic can later serve a headless runner, self-hosted teams and a hosted service. Split out processes only when execution isolation, throughput or deployment needs justify it.

```mermaid
flowchart TB
    web["React workbench"] <-->|"REST / OpenAPI"| api["Fastify API"]
    subgraph local["Local application"]
        api --> oracle["Oracle and review workflow"]
        oracle --> core["Test semantics and evidence rules"]
        oracle --> store["Persistence interface"]
        api --> runner["Execution engine · v0.2+"]
        runner --> core
        runner --> store
        runner --> adapters["Role adapters · v0.3+"]
    end
    cli["CLI / CI · later"] --> runner
    store --> db[("SQLite and local artifacts")]
    adapters --> services["Sample or customer services"]
```

Arrows show calls between modules. The diagram spans multiple releases. The [testing network](Design/MeasureTrue-Network.png) is a separate customer-defined arrangement of roles and evidence flows.

## Stack and rationale

| Area | Decision | Why it fits |
| --- | --- | --- |
| Codebase | TypeScript, Node.js and an npm workspaces monorepo | Share typed contracts, keep one development entry point and reuse suitable research logic behind tested boundaries. |
| Workbench | React, Vite, Tailwind CSS and shadcn/ui | Build the evidence panel, queue, judgments and comparison views from reusable, accessible components. Follow the [visual identity](Design/Oracle-workspace.md#visual-identity). |
| Server data | TanStack Query | Manage loading, retries and invalidation in the UI. The server decides which fields a review may see. |
| HTTP | Fastify, REST and OpenAPI | Give the browser and later integrations explicit, testable request and response contracts. |
| Definitions | Versioned JSON documents validated against application-owned JSON Schema | Keep portable definitions independent of TypeScript, UI state and storage. Validate data at import and API boundaries. |
| Local persistence | SQLite and Drizzle ORM with versioned migrations | Give one reviewer durable history without a database service. Keep storage-specific queries behind repositories. |
| Network view | React Flow, starting in v0.3 | Draw the selected network revision and show role dependencies. Layout is presentation metadata. |
| Verification of MT | Vitest, Playwright and GitHub Actions | Check semantics, API and persistence in isolation and rehearse the user journey in a browser. |
| Distribution | Native local execution first, Docker packaging later | Keep the first checkout simple and retain a route to repeatable self-hosting. |

## Code ownership and dependencies

Create workspaces as their capabilities arrive. The paths below are planned boundaries.

| Workspace | Responsibility | First needed |
| --- | --- | --- |
| `apps/web`, `packages/ui` | Workbench, presentation components, accessible controls and API client. No access to private fixture files or database modules. | v0.1 |
| `apps/api` | Compose the application, expose documented routes, validate inputs and return only permitted fields. | v0.1 |
| `packages/contracts` | Portable schemas, version identifiers and corresponding TypeScript types. Separate browser-safe contracts from internal records. | v0.1 |
| `packages/core` | Operation definitions, evidence bindings, semantic validation, deterministic descriptions and revision rules. | v0.1 |
| `packages/oracle` | Review state, disclosure policy, decisions, disputes and dependent approvals. | v0.1 |
| `packages/persistence` | SQLite repositories, migrations, transactions and artifact references. | v0.1 |
| `packages/execution`, `packages/reporting` | Headless runner and comparable results from frozen evidence. | v0.2 |
| `packages/adapters` | Bind agent roles to local samples, provider APIs or customer endpoints. | v0.3 |
| `apps/cli` | Command-line access to the shared runner for automation. | When a headless entry point is needed |

Keep the core independent of React, HTTP, database drivers and provider SDKs. Application workflows depend on interfaces for persistence and external calls. The composition layer supplies implementations. Share selected definitions and safe types with the web app. Never import server bundles or answer-bearing fixtures into it. Keep synthetic examples under `examples/` and cross-module tests under `tests/`.

## Obligations and verification coverage

An **obligation** is the smallest independently verifiable duty. Trace each one to a requirement and acceptance criterion. Give it a stable identity, revision, applicability rule and evidence needs. Preserve obligations even when a test omits their checks. A step orders work. An assertion implements a check. Neither determines how many duties exist.

The core resolves applicable obligations from approved scope and source evidence. The Oracle records expectations and reply assessments at that granularity. The runner preserves which obligations each check actually assessed. The reporting package derives [verification coverage and accuracy](Design/Test-and-evidence.md#verification-coverage) separately from the frozen inputs.

For each configuration, show which applicable obligations received a conclusive assessment, which can be scored against an independent reference and which were judged correctly. A coverage gap cannot disappear because a profile omitted its check. Preserve gaps, exclusions and their reasons when comparing configurations, approving defaults and exporting results.

## Interface design

The [Oracle interface principles](Design/Interface-principles.md) guide every screen. Present status, the outstanding decision and its evidence before optional detail. The approval dashboard combines saved suite, flow, paired review and audit records. The server enforces revision checks, holds and approval eligibility. A hold preserves existing judgments. Only an explicit approval can finish a paired test.

The API shares an in-memory activity tracker across paired review, independent audits and live testing. The header reads it independently of the current screen. Its counters describe work in this server process. The persistent records determine review results, approvals and eligibility. Display unavailable status when progress cannot be confirmed.

## Approval modes and grouping

The [approval design](Design/Oracle-approval.md) separates the unit of human interaction from the unit of evidence. A flow template shows ordered steps, a criterion and variable inputs. Each underlying test keeps its own obligations and evidence. Grouping by surface similarity can hide differences such as the message obligation in T06. v0.1 therefore uses explicit versioned membership.

**Assisted** is the default. The initial group index withholds fresh proposals. An explicit preview commits exposure for the requested members before releasing their answers. A one-click approval accepts the displayed proposals. Existing investigations, missing checks and unresolved references require separate handling. One SQLite insert records the whole selection, with unique pack, test and review version keys. Recheck the membership, versions and eligibility server-side. Preserve a shared action ID and individual records. Changes to one test reopen only its approval.

**Manual** starts through Investigate. Entering after disclosure retains the assisted marker. The original path below applies to untouched members. The proposed **Supervised** mode adds approved criteria, variation limits, escalation and blind sampling. **Delegated** adds policy enforcement, monitoring, suspension and expiry. Neither is enabled in this build.

## Independent review boundary

In v0.1 one reviewer works locally on the [Customer Returns starter suite](Design/Starter-suite.md). A static snapshot represents AUT1, the customer support classifier. The application prevents accidental exposure during normal use. A person with direct access to the local files can still read them. Stronger separation would require a separately trusted deployment.

1. **Open.** Fastify returns the request, instructions, policy, permitted source records and obligation to judge. For execution review, include the selected reply. Use neutral identifiers. Exclude imported answers, revealing metadata, previous verdicts and rationales.
2. **Inspect.** Derive English and Test code from the same permitted operation. Show withheld values as withheld. Switching views must neither expose hidden bindings nor lose draft work.
3. **Commit.** Persist the independent judgment, rationale, cited evidence, reviewer, revision and time together. Reject stale revisions. A failed write leaves the reference hidden. Repeated submissions must not create conflicting first judgments.
4. **Reveal.** Only after commit, make the comparison available for the exact reviewed obligation. Require an explicit decision to verify, dispute or request evidence. Agreement alone grants no approval.
5. **Resume.** Preserve history across restarts. Track prior exposure and assisted review. Invalidate affected cached data when changing review context. Check direct API requests, errors, logs, identifiers and exports as well as visible screens.

## Definitions, evidence and storage

In v0.1 the server owns the immutable examples and references. The basic editor changes only compatible typed operations on a child revision. The same operation definitions drive English, Test code and validation. Check bindings against the approved obligations and permitted evidence fields. Reassess changed mappings and preserve unaffected independent judgments. Approval pins the revision, scope, evidence and human decision for later execution. Validation never counts as a run. Keep the teaching key, historical TC and revealing fixture IDs out of blind review.

- **One meaning per operation.** Pin the operation version, inputs, conditions, evidence source, missing-data behaviour and comparison semantics. JSON Schema checks structure. Domain validation checks bindings and supported semantics. Conformance examples check behaviour. Treat imported fixtures as data. Never execute supplied code to inspect a test.
- **Keep history reproducible.** Store project metadata, revisions, judgments, approval history, execution links and usage in the database. Retain exact evidence snapshots. Keep large traces, files and responses in a versioned artifact store with integrity checks and explicit references. Missing evidence stays visible.
- **Keep secrets separate.** Resolve credentials through local secret configuration or a deployment secret store. Use placeholders in definitions and exports. Record usage provenance and distinguish unavailable values from measured zeros.
- **Scale deliberately.** Start with local files and short SQLite transactions. Move to PostgreSQL when concurrent writers or shared deployments warrant it. Plan explicit migrations and parity tests for identity, history and transactions. A hosted artifact store can implement the same storage interface.

## Execution and portability

### Evidence integrity and attribution

The [evidence contract](Design/Evidence-integrity.md) is shared by the Oracle, workbench and execution service. Keep structured facts alongside the policy text, validate projections against the original input and preserve links when masking record IDs. Keep approval identity separate from the evidence transformation version. Historical grades and reviewer calls remain immutable when an input mapping changes.

Fresh blind verdicts require claims and source citations by duty. An unsupported prerequisite makes the affected judgment uncertain. A separate two-pass recheck can be linked to a TP1 execution only when both passes agree with the exact approval and input fingerprints. The stored reviewer inputs are identified by hash. The approved answer key stays outside reviewer and tester requests.

SQLite stores standalone rechecks in `evidence_reviews` and append-only assessment annotations in `classifications`. A classification never overwrites a measured outcome. The local app records classification history without authenticated reviewer identities.

### Saved reply execution

The [first implementation](Design/TP0-TP1.md) assesses saved replies. The Test runs screen reads the catalogue and submits exact pack, revision and approval versions to `POST /api/execution`. The service rechecks eligibility and freezes the selected evidence and approved references in SQLite before starting. Stale selections and unresolved approvals cannot run. Execution never writes Oracle judgments.

`packages/execution` constructs a separate input for each reply. TP0 uses the bound decision check. The live TP1 adapter checks that its request contains only the allowed instructions and evidence, with no tools, sibling replies, answer key or TP0 findings. Two workers share the existing call pool. The local simulation has its own version and supports only T04 and T05. The absence of downstream review is displayed as **No review**. The storage value `RP0` remains readable. TP0 executes deterministic checks. A TP2 internal reviewer participates in producing the verdict. Grade-aware review receives the completed verdict only after it has been frozen. Blind review never receives that verdict.

The pilot adapter checkpoints observations in `profile_runs`. Matrix runs use `comparison_runs` with plan, event and result digests. Once assessment ends, `GET /api/execution/:id` scores the frozen observations against the pinned references without a model call. Replay preserves the original time and usage. Missing findings remain gaps, and an interrupted run cannot qualify. A different expected answer is flagged even when the grade matches. The [headless workflow runner](packages/execution/replay.ts) starts from step 1 and shares the Oracle revision pins, evidence validation and operation definitions. It has no provider transport. SQLite appends each trace to `workflow_replays` and stores separate drafts and per-reply mapping confirmations in `workflow_edits`. Writes require a current source version. Reads never execute checks or create runs.

The execution engine must run without the browser or a Fastify server. The API, CLI and CI use the same operation semantics. Start a replay at step 1, distinguish saved and live evidence and preserve incomplete results. Record per-stage calls, tokens, timing, cost, versions and evidence permissions when available. Keep shared work identifiable.

A network revision defines roles, allowed inputs, dependencies, conditional execution, budgets, error handling and bindings. Validate it before execution. Draw the graph and export from that revision. Preserve a frozen copy with the results. Changing a diagram layout cannot change the execution plan.

Customer adapters may use any implementation language. Require explicit capabilities, supported evidence, version information and failure behaviour. Never silently switch providers. Keep hidden Oracle judgments out of testing and review inputs. Treat the optional Overseer as another permissioned adapter. No core workflow depends on it.

After the preview, #21 covers export of the approved manifest, permitted instructions, evidence, limitations and conformance checks. #22 and #23 cover optional advice and isolated adversarial testing.

## Delivery and verification

| Stage | What must work |
| --- | --- |
| v0.1 | One local project, one reviewer, seven groups, two independently versioned batches, 12 tests and 27 replies. Review proposals together or investigate individually. Edit checks, approve selected revisions and reopen the history offline. Optionally run an [independent blind review](Design/Oracle-approval.md#independent-blind-review) through the managed provider adapter. SQLite stores audit checkpoints and finding decisions separately from approvals, keyed to the fixture pack, approved versions, checks and judgments. |
| v0.2 | Grouped and conditional editing, saved replay, automated variation checks and reporting through the shared engine. |
| v0.3 | Generation, adapter, profile selection, network diagram, measured comparison and human-approved configuration. |
| Later | Self-hosting and hosted deployment, independent export, network editing, optional advice and adversarial discovery. |

Follow the [local setup and verification commands](Design/Maintainer-checks.md#run-the-local-workbench). The server binds to loopback. It serves only the compiled browser assets and the API. The trusted local user can read the repository and SQLite file. Independent review protects the normal workflow against early disclosure. Shared deployments will need separate identities and access controls.

The current store appends a review snapshot per accepted command. A unique pack, test and version key rejects stale writes. A check edit advances the test revision and requires fresh approval. A judgment correction advances the review version and preserves prior exposure. Decisions for the same set of related duties are collected together before revealing any reference. The application retains the original evidence in the pinned suite. Keep the matching checkout with the database.

Use GitHub Actions for credential-free checks. Exercise the same operation in both views, invalid bindings, missing records, first-judgment disclosure, transaction failures, restart and correction history. Rehearse the Tuesday matched control end to end. Keep live provider experiments separate from routine CI. Add container packaging after native startup is repeatable.
