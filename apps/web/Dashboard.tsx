import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  ArrowRight,
  ChevronRight,
  FileCheck2,
  ListChecks,
} from "lucide-react";
import type { TestSummary } from "../../packages/contracts/index.ts";
import { options } from "../../packages/contracts/index.ts";
import type { Flow } from "../../packages/contracts/flows.ts";
import type { PairedCommand } from "../../packages/contracts/paired.ts";
import {
  needsReview,
  type AuditReport,
} from "../../packages/contracts/blind.ts";
import type { PairedTest } from "../../packages/oracle/paired.ts";
import type { PairedReport } from "../api/paired.ts";
import type { Activity } from "../api/activity.ts";
import { Button } from "../../packages/ui/button.tsx";
import { activeTask, Meter, StatusPill, Tasks } from "./Activity.tsx";
import {
  Comparison,
  Findings,
  Metrics,
  Source,
  Trail,
  usePairAction,
} from "./PairedReview.tsx";
type Go = (page: number, id?: string) => void;
type Send = (
  action: PairedCommand["action"],
  key?: string,
  outcome?: string,
) => void;
type Review = NonNullable<PairedTest["review"]>;
const issues = (r: Review) =>
  r.rows.filter((x) => x.issue && !x.calculated && !x.linked && !x.settled);
const statuses = {
  decision: ["attention", "Decision required"],
  fix: ["attention", "Fix required"],
  failed: ["failed", "Review incomplete"],
  ready: ["ready", "Ready for approval"],
  pending: ["attention", "Awaiting review"],
  running: ["running", "Reviewing"],
  queued: ["queued", "Queued"],
  held: ["held", "On hold"],
  approved: ["done", "Approved"],
} as const;
type Status = keyof typeof statuses;
function badge(s: Status) {
  return <StatusPill tone={statuses[s][0]}>{statuses[s][1]}</StatusPill>;
}
const order: Status[] = [
  "decision",
  "fix",
  "failed",
  "ready",
  "pending",
  "running",
  "queued",
  "held",
  "approved",
];
function statusFor(
  test: TestSummary,
  t: PairedTest | undefined,
  flows: Flow[],
): Status {
  if (t) {
    if (t.status === "running" || t.status === "queued") return t.status;
    if (t.status === "incomplete") return "failed";
    if (t.approved) return "approved";
    if (t.held) return "held";
    if (t.ready) return "ready";
    if (!t.review) return "pending";
    return t.review.open || issues(t.review).length
      ? "decision"
      : t.review.missing.length
        ? "fix"
        : "decision";
  }
  if (test.status === "Approved") return "approved";
  if (test.status === "On hold") return "held";
  const m = flows.flatMap((f) => f.members).find((x) => x.id === test.id);
  if (m?.proposal?.fixes?.length) return "fix";
  if (m?.proposal?.blockers.length) return "decision";
  if (test.status === "Ready" || m?.proposal) return "ready";
  return m?.started ? "decision" : "pending";
}

function Stages({ test: t, status }: { test: PairedTest; status: Status }) {
  const stage =
    status === "approved"
      ? 4
      : status === "ready"
        ? 3
        : t.review
          ? 2
          : status === "pending"
            ? 0
            : 1;
  return (
    <ol className="mtStages" aria-label="Test progress">
      {["Checks", "Blind review", "Resolve findings", "Approval"].map(
        (s, i) => (
          <li
            key={s}
            aria-current={stage === i ? "step" : undefined}
            className={i < stage ? "past" : ""}
          >
            {i < stage ? (
              <CheckCircle2 aria-label="Complete" />
            ) : (
              <span>{i + 1}</span>
            )}
            {s}
          </li>
        ),
      )}
    </ol>
  );
}
function Investigate({
  r,
  send,
  held,
  approved,
}: {
  r: Review;
  send: Send;
  held: boolean;
  approved: boolean;
}) {
  return (
    <details className="mtInspect">
      <summary>Investigate · Evidence and {r.rows.length} judgments</summary>
      <Source r={r} />
      {r.rows.map((row) => (
        <details key={row.key}>
          <summary>
            {row.item
              ? "Reply " + String.fromCharCode(64 + row.item)
              : "Expectation"}{" "}
            · {row.label} · {options[row.effective] ?? row.effective}
            {row.ruling
              ? " · Human ruling"
              : row.settled
                ? " · Draft retained"
                : row.issue
                  ? " · Flagged"
                  : ""}
          </summary>
          <Comparison row={row} r={r} />
          <Trail row={row} />
          <p>
            Current check ·{" "}
            {Object.values(r.checks[row.duty] ?? {}).join(" · ")}
          </p>
        </details>
      ))}
      {r.rulings?.map((x) => (
        <div className="pairProof" key={x.key}>
          <b>Human ruling</b>
          <p>{x.reason}</p>
          {!approved && !held && (
            <Button variant="outline" onClick={() => send("reopen", x.key)}>
              Reopen ruling
            </Button>
          )}
        </div>
      ))}
    </details>
  );
}

function Decision({
  r,
  send,
  enabled,
}: {
  r: Review;
  send: Send;
  enabled: boolean;
}) {
  const row = issues(r)[0];
  const n = r.open || issues(r).length;
  if (r.needsCalculation || r.proof?.error || !row) return null;
  const human =
    row.reversal ||
    row.inconsistency ||
    row.votes?.filter((v) => v.A !== v.B).length >= 2 ||
    !!r.rulings?.length;
  const answer = row.item ? r.replies[row.item - 1] : null;
  const binary =
    human && row.choices.includes("PASS") && row.choices.includes("FAIL");
  const question = row.duty === "question" && row.hint;
  const unsupported = [
    ...(row.assumptionsA ?? []),
    ...(row.assumptionsB ?? []),
  ].filter((a) => !a.evidence.length);
  return (
    <div className={binary ? "mtDecision mtBinary" : "mtDecision"}>
      <div className="mtCase">
        <div className="mtEyebrow">
          {n} decision{n === 1 ? "" : "s"} remaining
          {r.missing.length ? " · A check fix will follow" : ""}
        </div>
        {binary && (
          <>
            <h3>
              {row.item
                ? "Reply " + String.fromCharCode(64 + row.item)
                : "Expected outcome"}{" "}
              · {row.label}
            </h3>
            <p>{row.detail}</p>
            {answer && (
              <blockquote>
                {Object.entries(answer)
                  .filter(
                    ([key]) =>
                      key !== "decision" ||
                      row.duty === "decision" ||
                      Object.keys(answer).length === 1,
                  )
                  .map(([key, value]) => (
                    <div key={key}>{options[value] ?? value}</div>
                  ))}
              </blockquote>
            )}
            {question && (
              <div className="mtOrders">
                {r.records.map((rec) => (
                  <div key={rec.id}>
                    <span>{rec.id}</span>
                    <b>
                      {String(rec.confirmedDelivered ?? "Unknown delivery day")}
                    </b>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <div className="mtAnswer">
        <div className="mtWhy">
          <b>Why this needs your decision</b>
          <p>
            {(question ? undefined : row.hint) ??
              (row.inconsistency
                ? "The reviewer’s grades conflict with the expected outcome."
                : row.reversal
                  ? "An earlier answer has surfaced again."
                  : row.A === row.B
                    ? "Both reviews flagged this judgment."
                    : "The reviewers reached different conclusions.")}
          </p>
          {unsupported.map((a, i) => (
            <p key={i}>Missing evidence · {a.claim}</p>
          ))}
          {question &&
            r.proof?.steps.slice(0, 1).map((step) => <p key={step}>{step}</p>)}
        </div>
        {binary ? (
          <>
            <h3>
              {question
                ? "Can this question reliably identify the order?"
                : "Does this reply meet the requirement?"}
            </h3>
            <p className="muted">
              Your ruling settles this judgment. Approval stays separate.
            </p>
            <div className="actions">
              <Button
                variant="outline"
                onClick={() => send("rule", row.key, "PASS")}
              >
                Yes, it does
              </Button>
              <Button
                variant="outline"
                onClick={() => send("rule", row.key, "FAIL")}
              >
                No, it doesn’t
              </Button>
              <Hold send={send} />
            </div>
          </>
        ) : (
          <>
            <Comparison
              r={r}
              row={row}
              blocked={!enabled}
              act={(action, value) => send(action, row.key, value)}
            />
            <Hold send={send} />
          </>
        )}
      </div>
      {binary && (
        <details>
          <summary>View draft and reviewer reasoning</summary>
          <Comparison r={r} row={row} />
        </details>
      )}
      <Trail row={row} />
    </div>
  );
}
function Hold({ send }: { send: Send }) {
  return (
    <Button variant="ghost" onClick={() => send("hold")}>
      Insufficient evidence · Put on hold
    </Button>
  );
}

function PairWork({
  t,
  status,
  send,
  activity,
  enabled,
}: {
  t: PairedTest;
  status: Status;
  send: Send;
  activity?: Activity;
  enabled: boolean;
}) {
  const r = t.review;
  const jobs =
    activity?.tasks.filter((x) => x.area === "paired" && x.test === t.id) ?? [];
  const running = status === "running" || status === "queued";
  const count = Math.max(
    t.received,
    jobs.filter((j) => j.state === "complete").length,
  );
  return (
    <>
      <Stages test={t} status={status} />
      {running || status === "failed" ? (
        <>
          <Meter
            label={
              status === "failed"
                ? "Review interrupted"
                : status === "queued"
                  ? "Waiting for capacity"
                  : "Independent review"
            }
            done={count}
            total={4}
          />
          {jobs.length > 0 && <Tasks tasks={jobs} />}
          {running && !jobs.some(activeTask) ? (
            <p role="status">
              Waiting for live confirmation. If the server restarted, check the
              saved review before starting any more calls.
            </p>
          ) : (
            running && (
              <p role="status">
                {count === 4
                  ? "Saving the comparison…"
                  : "No action needed. You can review other tests while this finishes."}
              </p>
            )
          )}
        </>
      ) : null}
      {(status === "pending" || status === "failed") && (
        <>
          <p>
            {status === "failed"
              ? "Inspect the incomplete review before resuming. Saved assessments will be reused."
              : "Two reviewers will assess the expectation and replies independently."}
          </p>
          <Button disabled={!enabled} onClick={() => send("start")}>
            {status === "pending"
              ? "Start review"
              : "Resume missing assessments"}{" "}
            · Up to {4 - t.received} calls
          </Button>
        </>
      )}
      {r && (
        <>
          {status === "held" ? (
            <>
              <h3>Approval paused</h3>
              <p>
                Investigate the missing evidence. Resuming keeps your judgments
                and makes no calls.
              </p>
              <Button onClick={() => send("resume")}>Resume review</Button>
            </>
          ) : status === "ready" ? (
            <div className="mtReady">
              <CheckCircle2 />
              <h3>All issues resolved</h3>
              <p>
                {r.rows.length} of {r.rows.length} judgments settled. All
                required checks are present.
              </p>
              {r.rulings?.flatMap((x) =>
                r.rows
                  .filter((row) => row.key === x.key)
                  .map((row) => (
                    <p key={row.key}>
                      Your ruling · {row.label} ·{" "}
                      <b>{options[row.effective] ?? row.effective}</b>
                    </p>
                  )),
              )}
              <Button onClick={() => send("approve")}>Approve {t.id}</Button>
            </div>
          ) : status === "fix" ? (
            <>
              <h3>
                {r.missing.length === 1
                  ? "One missing check"
                  : r.missing.length + " missing checks"}
              </h3>
              {r.fixes.map((f) => (
                <p key={f.duty}>{f.explanation}</p>
              ))}
              {r.fixes.length > 0 && (
                <>
                  <p className="muted">
                    This creates a new revision and runs both blind passes
                    again. You’ll still need to approve the test.
                  </p>
                  <Button disabled={!enabled} onClick={() => send("fix")}>
                    Apply fix and recheck · 4 calls
                  </Button>
                </>
              )}
              <Hold send={send} />
            </>
          ) : status === "decision" ? (
            r.needsCalculation || r.proof?.error ? (
              <>
                <Findings test={t} act={send} />
                <Hold send={send} />
              </>
            ) : (
              <Decision r={r} send={send} enabled={enabled} />
            )
          ) : null}
          <Investigate r={r} send={send} approved={t.approved} held={t.held} />
        </>
      )}
      {!enabled && !t.approved && (
        <p className="muted">Connect a reviewer to start new calls.</p>
      )}
    </>
  );
}

function useAudit(extended: boolean, enabled: boolean) {
  return useQuery({
    queryKey: ["blind", extended],
    enabled,
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.run?.status === "running" ? 2000 : false,
    queryFn: async () => {
      const response = await fetch(
        "/api/blind" + (extended ? "?batch=extended" : ""),
      );
      if (!response.ok) throw Error("Audit status unavailable");
      return (await response.json()) as AuditReport;
    },
  });
}
export function Dashboard({
  suite,
  paired,
  flows,
  activity,
  initial,
  go,
}: {
  suite: TestSummary[];
  paired: PairedReport;
  flows: Flow[];
  activity?: Activity;
  initial: string;
  go: Go;
}) {
  const mutation = usePairAction();
  const [selected, select] = useState<string | undefined>(() =>
    paired.tests.some((t) => t.id === initial && !t.approved)
      ? initial
      : undefined,
  );
  const starter = useAudit(false, true),
    extended = useAudit(true, !paired.active);
  const audits = paired.active ? [starter] : [starter, extended];
  const unavailable = !activity || audits.some((a) => !a.data || a.error);
  const auditProblems = audits.flatMap((a, i) => {
    const run = a.data?.run;
    if (!a.data || !run) return [];
    const unresolved = a.data.comparisons.filter(
      (c, i) =>
        needsReview(c) &&
        !["keep", "amend", "apply"].includes(
          run.reviews?.findLast((r) => r.index === i)?.choice ?? "",
        ),
    ).length;
    if (run.status === "complete" && !unresolved) return [];
    return [{ extended: !!i, status: run.status, unresolved }];
  });
  const rows = suite
    .map((s) => {
      const t = paired.tests.find((x) => x.id === s.id);
      let status = statusFor(s, t, flows);
      const jobs = activity?.tasks.filter(
        (j) => j.test === s.id && j.area === "paired",
      );
      if (
        status === "running" &&
        jobs?.some((x) => x.state === "queued") &&
        !jobs.some((x) => x.state === "running")
      )
        status = "queued";
      return { ...s, t, status };
    })
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const approved = rows.filter((x) => x.status === "approved");
  const outstanding = rows.filter((x) => x.status !== "approved");
  const busy = outstanding.filter(
    (x) => x.status === "running" || x.status === "queued",
  );
  const ready = outstanding.filter((x) => x.status === "ready");
  const held = outstanding.filter((x) => x.status === "held");
  const pending = outstanding.length - busy.length - ready.length - held.length;
  const active = outstanding.find((x) => x.id === selected) ?? outstanding[0];
  const running = activity?.tasks.some(
    (t) => t.area !== "runs" && activeTask(t),
  );
  const complete =
    !unavailable && !outstanding.length && !auditProblems.length && !running;
  function send(
    action: PairedCommand["action"],
    key?: string,
    outcome?: string,
  ) {
    const t = active?.t;
    if (!t) return;
    const { id, revision, version } = t;
    mutation.mutate(
      {
        pack: paired.pack,
        action,
        targets: [{ id, revision, version }],
        key,
        outcome,
      },
      {
        onSuccess: () =>
          select(action === "approve" || action === "hold" ? undefined : id),
      },
    );
  }
  const inspect = (id: string) => go(2, id);
  return (
    <div className="mtDashboard">
      <section className="panel mtOverall">
        <Meter
          done={approved.length}
          total={suite.length}
          label="Tests approved"
        />
        <div className="mtCounts">
          {[
            [pending, "Action required", "attention"],
            [busy.length, "Under review", "running"],
            [ready.length, "Ready to approve", "ready"],
            [held.length, "On hold", "held"],
            [approved.length, "Approved", "done"],
          ].map(([n, label, tone]) => (
            <div key={label} className={"count-" + tone}>
              <b>{n}</b>
              {label}
            </div>
          ))}
        </div>
        {busy.length > 0 && (
          <p role="status">
            {busy.length} {busy.length === 1 ? "test is" : "tests are"} in
            review.{" "}
            {!activity?.tasks.some((t) => t.area === "paired" && activeTask(t))
              ? "Checking whether the review is still running."
              : pending + ready.length + held.length === 0
                ? "No action needed until the reviews finish."
                : "You can work on other tests."}
          </p>
        )}
        {unavailable && (
          <p role="status">
            Checking live activity and audit status. Completion is unconfirmed.
          </p>
        )}
        {auditProblems.map((a) => (
          <div key={String(a.extended)} className="mtAudit">
            {a.extended ? "Extended" : "Starter"} audit ·{" "}
            {a.status === "complete"
              ? a.unresolved + " findings need review"
              : a.status === "incomplete"
                ? "Review interrupted"
                : "Review in progress"}
            <Button
              variant="outline"
              onClick={() => go(4, a.extended ? "T07" : "T04")}
            >
              View audit
            </Button>
          </div>
        ))}
      </section>
      {mutation.error && (
        <p className="warning" role="alert">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && mutation.variables.action === "approve" && (
        <div role="status" className="mtSaved">
          {mutation.variables.targets[0].id} approved.{" "}
          {outstanding.length ? outstanding.length + " remaining." : ""}
        </div>
      )}
      {complete && (
        <section className="panel mtFinish">
          <CheckCircle2 />
          <h2>Oracle verification complete</h2>
          <p>
            All {suite.length} tests approved ·{" "}
            {suite.reduce((n, x) => n + x.count, 0)} saved replies · No pending
            decisions or reviews
          </p>
          <div className="actions">
            <Button onClick={() => go(5)}>
              Continue to Test runs <ArrowRight />
            </Button>
            <Button variant="outline" onClick={() => go(1)}>
              View approval report
            </Button>
          </div>
        </section>
      )}
      {active && (
        <div className={outstanding.length === 1 ? "mtWork mtSolo" : "mtWork"}>
          {outstanding.length > 1 && (
            <aside className="panel mtQueue">
              <h2>
                <ListChecks />
                Outstanding <span>{outstanding.length}</span>
              </h2>
              {outstanding.map((x) => (
                <button
                  key={x.id}
                  aria-pressed={x.id === active.id}
                  onClick={() => {
                    select(x.id);
                    mutation.reset();
                  }}
                  disabled={mutation.isPending}
                >
                  <b>{x.id}</b>
                  {badge(x.status)}
                  <div>{x.title}</div>
                </button>
              ))}
            </aside>
          )}
          <fieldset
            className="panel mtFocus paired"
            key={active.id + active.revision + active.t?.version}
            disabled={mutation.isPending}
          >
            <div className="mtFocusTop">
              <span>
                {active.id} · Revision {active.revision}
              </span>
              {badge(active.status)}
            </div>
            <h2>{active.title}</h2>
            {mutation.isPending && <p role="status">Saving your choice…</p>}
            {active.t ? (
              <PairWork
                t={active.t}
                status={active.status}
                activity={activity}
                send={send}
                enabled={paired.enabled}
              />
            ) : (
              <>
                <p>
                  {active.status === "held"
                    ? "Investigate disputed judgments before approval."
                    : active.status === "ready"
                      ? "Review the saved judgments and confirm this revision."
                      : active.status === "fix"
                        ? "Inspect and apply the suggested fixes before approving."
                        : "Review this test in its customer flow, or investigate individual judgments."}
                </p>
                <div className="actions">
                  <Button onClick={() => go(3, active.id)}>
                    Review {active.id} in its flow <ArrowRight />
                  </Button>
                  <Button variant="outline" onClick={() => go(0, active.id)}>
                    Investigate
                  </Button>
                </div>
              </>
            )}
          </fieldset>
        </div>
      )}
      <details className="panel mtArchive">
        <summary>
          <FileCheck2 /> Approved tests ({approved.length}) <ChevronRight />
        </summary>
        {approved.map((x) => (
          <div key={x.id}>
            <span>
              {x.id} · {x.title} · Revision {x.revision}
            </span>
            <Button variant="ghost" onClick={() => inspect(x.id)}>
              Review log
            </Button>
          </div>
        ))}
      </details>
      {paired.active && (
        <div className="paired mtFurther">
          <Metrics data={paired} />
          <Button variant="ghost" onClick={() => go(4, paired.tests[0]?.id)}>
            Detailed blind reviews
          </Button>
        </div>
      )}
    </div>
  );
}
