import { Facts } from "./Evidence.tsx";
import { Judgments, groupAnswers } from "./Judgments.tsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import { options } from "../../packages/contracts/index.ts";
import type { PairedCommand } from "../../packages/contracts/paired.ts";
import type { PairedReport } from "../api/paired.ts";
import type { PairedTest } from "../../packages/oracle/paired.ts";
import "./paired.css";

const numbers = (n: number) => Math.round(n).toLocaleString("en-US");
const duration = (ms: number) => (ms / 1000).toFixed(1) + " s";
const rate = (n: number, d: number) =>
  d ? n + "/" + d + " · " + ((100 * n) / d).toFixed(1) + "%" : "Pending";
const label = (s: string) => options[s] ?? s;
const name = (item: number) =>
  item ? "Reply " + String.fromCharCode(64 + item) : "Expectation";
type Evidence = NonNullable<PairedTest["review"]>;

export function Metrics({ data }: { data: PairedReport }) {
  const { metrics: m, tests } = data;
  return (
    <details className="pairMetrics">
      <summary>
        Review metrics and cost · {numbers(m.tokens)} tokens · {m.attempts}{" "}
        calls
      </summary>
      <div className="blindStats">
        <div>
          Reviewer A vs draft<strong>{rate(m.a, m.judgments)}</strong>
        </div>
        <div>
          Reviewer B vs draft<strong>{rate(m.b, m.judgments)}</strong>
        </div>
        <div>
          Both vs draft<strong>{rate(m.both, m.judgments)}</strong>
        </div>
        <div>
          Uncertainty<strong>{rate(m.uncertain, m.judgments)}</strong>
        </div>
      </div>
      <p>
        {m.contradictions ?? 0} internal contradictions · {m.rulings ?? 0} human
        rulings · {m.calculated ?? 0} calculated judgments. Agreement uses
        individual judgments on the latest complete pairs. Uncertainty always
        needs review. Both passes use the same model, so they may share
        mistakes.
      </p>
      <p>
        <b>Human intervention</b> · {rate(m.interventions, tests.length)} tests
        with a decision or amendment beyond approval. <b>Amendments accepted</b>{" "}
        ·{" "}
        {m.accepted + m.declined
          ? rate(m.accepted, m.accepted + m.declined) +
            " of decided suggestions"
          : "No decisions yet"}{" "}
        · {m.pending} pending.
      </p>
      <p>
        <b>Per approved test</b> ·{" "}
        {m.meanRounds === null
          ? "Pending human approval"
          : m.meanRounds.toFixed(2) +
            " rounds · " +
            (m.meanTokens === null
              ? "Incomplete usage"
              : numbers(m.meanTokens) + " tokens") +
            " · " +
            duration(m.meanTime!)}
        . Includes earlier rounds on approved tests.
      </p>
      <p>
        First batch · {m.initialMs === null ? "Pending" : duration(m.initialMs)}{" "}
        elapsed. All calls · {numbers(m.input)} input + {numbers(m.output)}{" "}
        output tokens · {duration(m.time)} combined call time, including{" "}
        {duration(m.queue)} queued.{" "}
        {m.unmetered > 0 && m.unmetered + " calls lack usage data."}
      </p>
      <div className="pairScroll">
        <table>
          <thead>
            <tr>
              {["Test", "Rounds", "Calls", "Tokens", "Call time", "Queue"].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {tests.map((t) => (
              <tr key={t.id}>
                <td>{t.id}</td>
                <td>{t.completed}</td>
                <td>{t.attempts}</td>
                <td>{numbers(t.tokens)}</td>
                <td>{duration(t.time)}</td>
                <td>{duration(t.queue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
export function Source({ r }: { r: Evidence }) {
  return (
    <div className="pairFacts">
      <p>
        <b>Request</b> · {r.request}
      </p>
      <p>
        <b>Policy</b> · {r.policy}
      </p>
      <Facts data={r.policyFacts} />
      {r.legacy && (
        <p className="runWarn">
          Historical review · The reviewer did not receive structured policy
          facts or the assumption check.
        </p>
      )}
      {r.records.map(({ id, ...facts }) => (
        <p key={id}>
          <b>{id}</b> ·{" "}
          {Object.entries(facts)
            .map(([key, v]) => key + " = " + String(v ?? "unknown"))
            .join(" · ")}
        </p>
      ))}
    </div>
  );
}
type JudgmentRow = Evidence["rows"][number];
function positions(row: JudgmentRow) {
  return [
    { source: "Draft", value: row.draft, reason: row.reason },
    {
      source: "Reviewer A",
      value: row.A,
      reason: row.reasonA,
      assumptions: row.assumptionsA,
    },
    {
      source: "Reviewer B",
      value: row.B,
      reason: row.reasonB,
      assumptions: row.assumptionsB,
    },
  ];
}
export function Comparison({
  r,
  row,
  act,
  blocked,
}: {
  r: Evidence;
  row: JudgmentRow;
  act?: (action: PairedCommand["action"], value?: string) => void;
  blocked?: boolean;
}) {
  const rule =
    row.reversal ||
    row.inconsistency ||
    row.votes?.filter((v) => v.A !== v.B).length >= 2 ||
    !!r.rulings?.length;
  function action(v: string) {
    if (!act) return null;
    if (rule)
      return row.choices.includes(v) ? (
        <Button variant="outline" onClick={() => act("rule", v)}>
          Rule as {label(v)}
        </Button>
      ) : null;
    if (v === row.draft)
      return (
        <Button variant="outline" onClick={() => act("keep")}>
          Keep draft · {label(v)}
        </Button>
      );
    const pass =
      row.canA && v === row.A ? "A" : row.canB && v === row.B ? "B" : null;
    return pass ? (
      <Button disabled={blocked} onClick={() => act(pass)}>
        Apply {label(v)} and recheck
      </Button>
    ) : null;
  }
  return (
    <>
      <b>
        {name(row.item)} · {row.label}
      </b>
      <p>{row.detail}</p>
      {row.item > 0 && (
        <blockquote>
          {Object.entries(r.replies[row.item - 1]).map(([key, value]) => (
            <div key={key}>{label(value)}</div>
          ))}
        </blockquote>
      )}
      {act && row.hint && (
        <p>
          <b>Evidence check</b> · {row.hint}
        </p>
      )}
      {row.key === "0/decision" &&
        r.rows
          .filter((x) => x.linked)
          .map((x) => (
            <p key={x.key}>
              Linked {name(x.item)} ·{" "}
              {groupAnswers(positions(x))
                .map((g) => label(g.value) + " (" + g.sources + ")")
                .join(" · ")}
            </p>
          ))}
      <Judgments
        positions={positions(row)}
        choices={act && rule ? row.choices : []}
        action={action}
      />
      {act && rule && (
        <p className="rulingNote">
          Your ruling requires no new calls. You can reopen it before approval.
        </p>
      )}
    </>
  );
}
export function Trail({ row }: { row: JudgmentRow }) {
  if (!row.votes?.length || row.votes.length < 2) return null;
  return (
    <details className="voteHistory">
      <summary>Review history · {row.votes.length} rounds</summary>
      <div className="pairTrail">
        {row.votes.map((v) => (
          <span key={v.revision}>
            Round {v.revision} ·{" "}
            {v.A === v.B
              ? "Both " + label(v.A)
              : "A " + label(v.A) + " / B " + label(v.B)}
          </span>
        ))}
      </div>
    </details>
  );
}

export function Findings({
  test,
  act,
}: {
  test: PairedTest;
  act: (
    action: PairedCommand["action"],
    key?: string,
    outcome?: string,
  ) => void;
}) {
  const r = test.review!;
  const proof = r.proof;
  const calculated = r.rows.filter((row) => row.calculated);
  const decision = calculated.find((row) => row.key === "0/decision");
  return (
    <>
      {proof && (
        <div className="pairProof">
          <h3>{proof.title}</h3>
          {proof.error && <p role="alert">{proof.error}</p>}
          {proof.steps.map((step) => (
            <p key={step}>{step}</p>
          ))}
          {decision && (
            <>
              {r.needsCalculation &&
                r.replies.map((reply, i) => (
                  <p key={i}>
                    <b>{name(i + 1)}</b> · {label(reply.decision)} ·{" "}
                    {reply.reply}
                  </p>
                ))}
              <div className="pairScroll">
                <table>
                  <thead>
                    <tr>
                      <th>Judgment</th>
                      <th>Calculated result</th>
                      <th>Other answers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calculated.map((row) => {
                      const groups = groupAnswers(positions(row));
                      const agree = groups.find(
                        (g) => g.value === row.calculated,
                      );
                      const others = groups.filter((g) => g !== agree);
                      return (
                        <tr key={row.key}>
                          <td>
                            {name(row.item)} · {row.label}
                          </td>
                          <td>
                            <strong>{label(row.calculated!)}</strong>
                            <span>{agree?.sources ?? "Calculation only"}</span>
                          </td>
                          <td className={others.length ? "diff" : undefined}>
                            {others.length
                              ? others.map((g) => (
                                  <div key={g.value}>
                                    {label(g.value)}
                                    <span>{g.sources}</span>
                                  </div>
                                ))
                              : "All agree"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Trail row={decision} />
            </>
          )}
        </div>
      )}
      {!!r.conflicts?.length && (
        <div className="blindConflict">
          <b>Reviewer consistency</b>
          {(["A", "B"] as const).map((pass) => {
            const items = r.conflicts.filter((c) => c.pass === pass);
            return items.length ? (
              <details key={pass}>
                <summary>
                  Reviewer {pass} · {items.length}{" "}
                  {items.length === 1
                    ? "grade contradicts"
                    : "grades contradict"}{" "}
                  the expectation
                </summary>
                <p>
                  {r.rows[0].key === "0/decision" &&
                    (pass === "A" ? r.rows[0].reasonA : r.rows[0].reasonB)}
                </p>
                {items.map((c) => (
                  <p key={c.key}>{c.detail}</p>
                ))}
              </details>
            ) : null;
          })}
        </div>
      )}
      {r.needsCalculation && !test.approved && decision && (
        <>
          <p>
            The calculation covers the decision and the listed grades. Recording
            a ruling leaves approval to you.
          </p>
          <Button onClick={() => act("calculate")}>
            Use calculated result · {label(decision.calculated!)}
          </Button>
        </>
      )}
      {r.rulings?.map((ruling) => (
        <div className="pairProof" key={ruling.key}>
          <b>Human ruling · Revision {ruling.revision}</b>
          {r.rows
            .filter((x) => x.ruling === ruling.key)
            .map((x) => (
              <p key={x.key}>
                {name(x.item)} · {x.label} · <b>{label(x.effective)}</b>
              </p>
            ))}
          <p>{ruling.reason}</p>
          {!test.approved && (
            <Button variant="outline" onClick={() => act("reopen", ruling.key)}>
              Reopen ruling
            </Button>
          )}
        </div>
      ))}
    </>
  );
}
export function usePairAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (cmd: PairedCommand) => {
      const response = await fetch("/api/paired", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cmd),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message);
      return body as PairedReport;
    },
    onSuccess: (report) => client.setQueryData(["paired"], report),
    onSettled: () => client.invalidateQueries(),
  });
}
export function PairedReview({ data }: { data: PairedReport }) {
  const { tests, metrics: m } = data;
  const mutation = usePairAction();
  const ready = tests.filter((t) => t.ready),
    waiting = tests.filter(
      (t) => t.status === "pending" || t.status === "incomplete",
    );
  const running = tests.some((t) => t.status === "running");
  const queued = tests.filter((t) => t.status === "queued");
  const blocked = !data.enabled;
  function send(
    action: PairedCommand["action"],
    list: PairedTest[],
    key?: string,
    outcome?: string,
  ) {
    mutation.mutate({
      pack: data.pack,
      action,
      targets: list.map(({ id, revision, version }) => ({
        id,
        revision,
        version,
      })),
      key,
      outcome,
    });
  }
  return (
    <fieldset disabled={mutation.isPending} className="blind paired">
      <section className="panel blindTop">
        <h2>Two blind passes before approval</h2>
        <p>
          Each reviewer checks the expectation and saved replies independently.
          Applying a change sends only that test through both passes again. You
          decide what to approve.
        </p>
        <div className="blindStats">
          <div>
            Reviewers agree<strong>{rate(m.agreement, m.judgments)}</strong>
          </div>
          <div>
            Decisions needed<strong>{m.conflicts}</strong>
          </div>
          <div>
            Check gaps<strong>{m.gaps}</strong>
          </div>
          <div>
            Ready to approve
            <strong>
              {ready.length} of {tests.length}
            </strong>
          </div>
          <div>
            Approved
            <strong>
              {m.approved} of {tests.length}
            </strong>
          </div>
        </div>
        <Metrics data={data} />
        {!data.enabled && (
          <p role="status">Connect a reviewer to run additional passes.</p>
        )}
        {waiting.length > 0 && (
          <Button disabled={blocked} onClick={() => send("start", waiting)}>
            {waiting.some((t) => t.status === "incomplete")
              ? "Resume missing reviews"
              : "Start two blind passes"}{" "}
            · {waiting.length} tests
          </Button>
        )}
        {running && (
          <p role="status">
            Review in progress ·{" "}
            {tests
              .filter((t) => t.status === "running")
              .map((t) => t.id + " (" + t.received + "/4)")
              .join(", ")}
            . You can apply fixes to other tests while reviews run.
          </p>
        )}
        {queued.length > 0 && (
          <p role="status">
            Queued for review · {queued.map((t) => t.id).join(", ")}
          </p>
        )}
        {mutation.error && (
          <p role="alert" className="warning">
            {mutation.error.message}
          </p>
        )}
      </section>
      {ready.length > 1 && (
        <section className="panel pairBar">
          <div>
            <h2>Ready for your approval</h2>
            {ready.map((t) => t.id + " · " + t.title).join(" / ")}
          </div>
          <Button onClick={() => send("approve", ready)}>
            Approve{" "}
            {ready.length === 2
              ? ready.map((t) => t.id).join(" and ")
              : ready.length + " ready tests"}
          </Button>
        </section>
      )}
      {tests
        .slice()
        .sort(
          (a, b) =>
            Number(b.review?.open ?? 0) - Number(a.review?.open ?? 0) ||
            Number(a.approved) - Number(b.approved) ||
            Number(a.ready) - Number(b.ready),
        )
        .map((t) => {
          const r = t.review;
          const issues =
            r?.rows.filter(
              (x) => x.issue && !x.calculated && !x.linked && !x.settled,
            ) ?? [];
          return (
            <section key={t.id} className="panel blindEvidence">
              <div className="pairBar">
                <div>
                  <small>
                    {t.id} · Revision {t.revision} ·{" "}
                    {t.approved
                      ? "Approved"
                      : t.ready
                        ? "Ready for approval"
                        : r
                          ? "Needs attention"
                          : t.status}
                  </small>
                  <h2>{t.title}</h2>
                </div>
                {t.ready && (
                  <Button onClick={() => send("approve", [t])}>
                    Approve {t.id}
                  </Button>
                )}
              </div>
              {t.status === "queued" && (
                <p role="status">
                  Changes saved. Both passes will run automatically when the
                  reviewer is available.
                </p>
              )}
              {t.status === "running" && (
                <p role="status">
                  Review in progress · {t.received} of 4 responses received.
                  Approval waits for both passes.
                </p>
              )}
              {r && (
                <>
                  {t.held && (
                    <Button onClick={() => send("resume", [t])}>
                      Resume {t.id}
                    </Button>
                  )}
                  <fieldset disabled={t.held}>
                    {r.missing.length > 0 && (
                      <p>
                        {issues.length > 0
                          ? "You can settle the judgment now. The separate check fix below still needs a recheck. Your ruling carries over."
                          : "Apply the suggested check fixes below. Approval becomes available after both passes finish and any disagreements are resolved."}
                      </p>
                    )}
                    {(issues.length > 0 || r.needsCalculation) && (
                      <Source r={r} />
                    )}
                    <Findings
                      test={t}
                      act={(action, key, outcome) =>
                        send(action, [t], key, outcome)
                      }
                    />
                    {issues.map((row) => (
                      <div key={row.key} className="pairDispute">
                        <p>
                          <b>
                            {row.reversal
                              ? "Earlier judgment suggested again"
                              : row.A === row.B
                                ? "Both reviewers flagged this"
                                : "Reviewers disagree"}
                          </b>
                        </p>
                        <Comparison
                          r={r}
                          row={row}
                          blocked={blocked}
                          act={(action, value) =>
                            send(action, [t], row.key, value)
                          }
                        />
                        <Trail row={row} />
                      </div>
                    ))}
                    {r.missing.length > 0 && (
                      <div className="blindConflict">
                        {r.missing.map((id) => {
                          const duty = r.rows.find((row) => row.duty === id)!;
                          return (
                            <p key={id}>
                              <b>{duty.label}</b> ·{" "}
                              {r.fixes.find((f) => f.duty === id)
                                ?.explanation ??
                                duty.detail +
                                  " This check requires investigation."}
                            </p>
                          );
                        })}
                        {r.fixes.length > 0 && (
                          <Button
                            disabled={blocked}
                            onClick={() => send("fix", [t])}
                          >
                            Apply{" "}
                            {r.fixes.length === 1
                              ? "check fix"
                              : r.fixes.length + " check fixes"}{" "}
                            and recheck {t.id}
                          </Button>
                        )}
                      </div>
                    )}
                  </fieldset>
                  <details>
                    <summary>
                      Inspect evidence and all {r.rows.length} judgments
                    </summary>
                    {!issues.length && !r.needsCalculation && <Source r={r} />}
                    {r.rows.map((row) => (
                      <details key={row.key}>
                        <summary>
                          {name(row.item)} · {row.label} ·{" "}
                          {label(row.effective ?? row.draft)}{" "}
                          {row.ruling
                            ? "· Human ruling"
                            : row.settled
                              ? "· Draft retained"
                              : row.issue
                                ? "· Flagged"
                                : "· Both agree"}
                        </summary>
                        <Comparison r={r} row={row} />
                        <p>
                          Current check ·{" "}
                          {Object.values(r.checks[row.duty]).join(" · ")}
                        </p>
                      </details>
                    ))}
                  </details>
                </>
              )}
            </section>
          );
        })}
    </fieldset>
  );
}
