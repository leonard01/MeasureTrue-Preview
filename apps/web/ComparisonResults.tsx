import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  X,
  Star,
  TriangleAlert,
  Network,
  ChartNoAxesColumn,
  LayoutDashboard,
  ScanSearch,
  Grid2X2,
} from "lucide-react";
import type { MatrixReport } from "../../packages/reporting/matrix.ts";
import type { Objective } from "../../packages/reporting/recommendations.ts";
import {
  comparison,
  formatMetric,
  performanceKeys,
  testingUsage,
  type Inspect,
  type Pair,
  type Metric,
} from "./comparison.ts";
import { Recommendation, useChoices } from "./Recommendation.tsx";

type Model = ReturnType<typeof comparison>;
type Props = { r: MatrixReport; inspect: Inspect };
type Data = Props & { model: Model };
const views = {
  Overview: LayoutDashboard,
  Verification: Grid2X2,
  Performance: ChartNoAxesColumn,
  Investigate: ScanSearch,
};
const metrics: Metric[] = [
  "Verification",
  "False passes",
  "False fails",
  "Tokens",
  "Time",
  "Cost",
];
const count = (n: number, label: string, plural = label + "s") =>
  n + " " + (n === 1 ? label : plural);
function Options<T extends string>({
  label,
  items,
  active,
  choose,
}: {
  label: string;
  items: readonly T[];
  active: T;
  choose: (m: T) => void;
}) {
  return (
    <div className="crOptions" role="group" aria-label={label}>
      {items.map((m) => (
        <button key={m} aria-pressed={active === m} onClick={() => choose(m)}>
          {m}
        </button>
      ))}
    </div>
  );
}

function Grid({
  r,
  inspect,
  model,
  winner,
  metric,
  setMetric,
}: Data & { winner?: string; metric: Metric; setMetric: (m: Metric) => void }) {
  const perf =
    metric === "Tokens" || metric === "Time" || metric === "Cost"
      ? metric
      : null;
  const values = perf
    ? r.eligible.flatMap((row) => row.usage[performanceKeys[perf]] ?? [])
    : [];
  const low = Math.min(...values),
    high = Math.max(...values);
  const rps = [...model.reviews.keys()];
  function cell(p: Pair, before: boolean) {
    const stats = before ? p.pre : p.post,
      { id, tp } = p.graph;
    const ok = before ? stats.verified : p.qualified;
    const errors = stats.falsePass.n + stats.falseFail.n;
    const label = before ? tp + " without review" : id;
    const best = !before && id === winner;
    const u = before ? testingUsage(r, p) : p.usage;
    const n = perf ? u[performanceKeys[perf]] : null;
    const status = ok
      ? before
        ? "Correct"
        : "Verified"
      : errors
        ? count(errors, "error")
        : stats.gaps.length
          ? "Unresolved"
          : "Check";
    const value = perf
      ? formatMetric(perf, n)
      : metric === "Verification"
        ? status
        : String(
            metric === "False passes" ? stats.falsePass.n : stats.falseFail.n,
          );
    const heat =
      perf && !before && ok && n !== null && high > low
        ? {
            backgroundColor:
              "hsl(168 48% " + (84 + (13 * (n - low)) / (high - low)) + "%)",
          }
        : undefined;
    return (
      <td key={label}>
        <button
          className={(ok ? "crGood" : "crBad") + (best ? " crBest" : "")}
          style={heat}
          aria-label={
            label +
            " · " +
            (perf || metric !== "Verification"
              ? metric + " " + value + " · "
              : "") +
            status +
            (best ? " · Recommended" : "")
          }
          onClick={() => inspect(id, undefined, before)}
        >
          {best ? (
            <Star fill="currentColor" />
          ) : !ok ? (
            <TriangleAlert />
          ) : metric === "Verification" ? (
            <Check />
          ) : null}
          {value}
        </button>
      </td>
    );
  }
  return (
    <section className="panel pad crGrid">
      <div className="netLine">
        <h2>Configuration matrix</h2>
        <Options
          label="Matrix metric"
          items={metrics}
          active={metric}
          choose={setMetric}
        />
      </div>
      <div className="crScroll">
        <table aria-label="Configuration matrix">
          <thead>
            <tr>
              <th scope="col">Tester</th>
              <th scope="col">No review</th>
              {rps.map((rp) => (
                <th scope="col" key={rp}>
                  {rp}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...model.testers].map(([tp, p]) => (
              <tr key={tp}>
                <th scope="row">{tp}</th>
                {cell(p, true)}
                {rps.map((rp) => {
                  const row = r.pairs.find(
                    (x) => x.graph.tp === tp && x.graph.rp === rp,
                  );
                  return row ? cell(row, false) : <td key={rp}>—</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="crLegend">
        {winner && (
          <span>
            <Star fill="currentColor" /> Recommended
          </span>
        )}
        <span>
          <TriangleAlert /> Check findings
        </span>
        <span>
          No review shows the shared tester before review. Only reviewed
          configurations can qualify.
        </span>
      </div>
      {perf && (
        <p>
          {r.cmd.mode === "simulation" ? "Illustrative usage. " : ""}Darker
          green indicates lower usage among qualifying configurations.
        </p>
      )}
    </section>
  );
}

function Reviewers({ model, inspect }: Data) {
  const before = [...model.testers.values()];
  const errors = before.reduce(
    (n, p) => n + p.pre.falsePass.n + p.pre.falseFail.n,
    0,
  );
  const gaps = before.reduce((n, p) => n + p.pre.gaps.length, 0);
  return (
    <section className="panel pad">
      <h2>Reviewer effectiveness</h2>
      <p>
        Before review · <b>{count(errors, "tester error")}</b> and {gaps}{" "}
        unresolved across {count(before.length, "tester")}. Each reviewer is
        compared against the same shared tester judgments.
      </p>
      <div className="netTable">
        <table aria-label="Reviewer effectiveness">
          <thead>
            <tr>
              {[
                "Reviewer",
                "Comparable",
                "Corrected",
                "Introduced",
                "Still wrong",
                "Unresolved after review",
              ].map((t) => (
                <th scope="col" key={t}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...model.reviews].map(([rp, row]) => (
              <tr key={rp}>
                <td>
                  <b>{rp}</b>
                </td>
                <td>{row.comparable}</td>
                {(
                  ["corrected", "introduced", "retained", "unresolved"] as const
                ).map((k) => {
                  const items = row[k];
                  return (
                    <td key={k}>
                      {!items.length ? (
                        "0"
                      ) : (
                        <details className="crChanges">
                          <summary
                            className={
                              k === "corrected" ? "netGood" : "netWarn"
                            }
                          >
                            {items.length} {k}
                          </summary>
                          {items.map(({ pair, reply, duty }) => (
                            <div
                              key={JSON.stringify([
                                pair.graph.id,
                                reply.id,
                                duty?.id,
                              ])}
                            >
                              <button
                                onClick={() => inspect(pair.graph.id, reply.id)}
                              >
                                {pair.graph.tp} · {reply.name} · {duty?.label}
                              </button>
                            </div>
                          ))}
                        </details>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Corrections and new errors require conclusive tester, reviewer and
        Oracle judgments on the same duty. Excluded replies are omitted.
      </small>
    </section>
  );
}

function contextFor(
  r: MatrixReport,
  finding: Model["issues"][number]["findings"][number],
) {
  const { reply, duty } = finding;
  if (r.meta.workshop && duty?.id === "capacity" && reply.reply.room) {
    const brief = r.evidence.records.find((row) => "people" in row);
    const room = r.evidence.records.find(
      (row) => "room" in row && row.room === reply.reply.room,
    );
    if (
      brief &&
      "people" in brief &&
      typeof brief.people === "number" &&
      room &&
      "seats" in room &&
      typeof room.seats === "number"
    )
      return (
        reply.reply.room +
        " seats " +
        room.seats +
        " people. The request requires " +
        brief.people +
        " seats."
      );
  }
  return reply.review.note;
}

function Issues({ model, inspect, r }: Data) {
  return (
    <section className="panel pad">
      <h2>
        Grouped verification issues{" "}
        <span className="crCount">{model.issues.length}</span>
      </h2>
      {!model.issues.length && (
        <p>No discrepancies or stage issues were recorded.</p>
      )}
      {model.issues.map((group) => {
        const { reply, duty } = group.findings[0];
        return (
          <details
            className="crIssue"
            key={group.key}
            open={model.issues.length === 1}
          >
            <summary>
              <strong>{group.kind}</strong> · {reply.name}
              {reply.reply.room ? " · " + reply.reply.room : ""} · {group.label}{" "}
              · {count(group.findings.length, "configuration")}
            </summary>
            {duty && (
              <p>
                <b>Oracle · {duty.reference}</b> &nbsp;
                {contextFor(r, group.findings[0])}
              </p>
            )}
            {group.findings.map((f) => (
              <div className="crFinding" key={f.pair.graph.id}>
                <button
                  className="crLink"
                  onClick={() => inspect(f.pair.graph.id, reply.id)}
                >
                  {f.pair.graph.id} <ArrowRight />
                </button>
                {f.duty && (
                  <span>
                    Tester {f.duty.initial?.grade ?? "missing"} → Reviewed{" "}
                    {f.duty.final?.grade ?? "missing"}
                  </span>
                )}
                {f.duty?.final?.reason && <span>{f.duty.final.reason}</span>}
              </div>
            ))}
            {group.fixes.length > 0 && (
              <div className="crFinding">
                Corrected by{" "}
                {group.fixes.map((f) => (
                  <button
                    className="crLink"
                    key={f.pair.graph.id}
                    onClick={() => inspect(f.pair.graph.id, reply.id)}
                  >
                    {f.pair.graph.id}
                  </button>
                ))}
              </div>
            )}
          </details>
        );
      })}
      {r.meta.excluded.length > 0 && (
        <p>
          {count(r.meta.excluded.length, "reply", "replies")} excluded from
          scoring. See the evidence for the approved exclusions.
        </p>
      )}
    </section>
  );
}

function Performance({
  r,
  inspect,
  objective,
}: Props & { objective: Objective }) {
  const [order, setOrder] = useState<keyof typeof performanceKeys>(
    objective === "cost" ? "Cost" : "Time",
  );
  const [all, expand] = useState(false);
  const key = performanceKeys[order];
  const rows = [...r.eligible].sort(
    (a, b) => (a.usage[key] ?? Infinity) - (b.usage[key] ?? Infinity),
  );
  return (
    <section className="panel pad">
      <div className="netLine">
        <h2>Performance · {rows.length} qualifying configurations</h2>
        <Options
          label="Rank by"
          active={order}
          items={["Cost", "Time", "Tokens"] as const}
          choose={setOrder}
        />
      </div>
      {!rows.length ? (
        <p>
          No configuration qualified. Check verification issues before comparing
          performance.
        </p>
      ) : (
        <>
          <p>
            {r.cmd.mode === "simulation"
              ? "Illustrative usage. Times follow the simulated sequence."
              : "Measured usage. Overlapping calls count once and pauses are excluded."}{" "}
            Each configuration includes its full share of tester work. The run
            total counts shared work once.
          </p>
          <div className="netTable">
            <table aria-label="Ranked performance">
              <thead>
                <tr>
                  <th>Configuration</th>
                  {(["Cost", "Time", "Tokens"] as const).map((k) => (
                    <th
                      key={k}
                      aria-sort={order === k ? "ascending" : undefined}
                    >
                      {k}
                      {order === k ? " ↑" : ""}
                    </th>
                  ))}
                  <th>Model calls</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, all ? rows.length : 3).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <button onClick={() => inspect(row.id)}>
                        {row.id} <ArrowRight />
                      </button>
                    </td>
                    <td>{formatMetric("Cost", row.usage.cost)}</td>
                    <td>{formatMetric("Time", row.usage.elapsedMs)}</td>
                    <td>{formatMetric("Tokens", row.usage.tokens)}</td>
                    <td>{row.usage.calls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 3 && (
            <button className="crLink" onClick={() => expand(!all)}>
              {all ? "Show top three" : "Show all " + rows.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Dashboard({
  r,
  inspect,
  api,
  embedded,
  details,
  controls,
  table,
}: Props & {
  api: <T>(path: string, body?: unknown) => Promise<T>;
  embedded: boolean;
  details: ReactNode;
  controls: ReactNode;
  table: ReactNode;
}) {
  const [view, show] = useState<keyof typeof views>("Overview");
  const sim = r.cmd.mode === "simulation";
  const [objective, choose] = useState<Objective>(sim ? "cost" : "speed");
  const [metric, setMetric] = useState<Metric>("Verification");
  const choices = useChoices(r, api, !embedded);
  const winner =
    !embedded && !choices.data?.stale
      ? choices.data?.advice[objective].winner?.graph.id
      : undefined;
  const model = comparison(r.pairs);
  const props = { r, inspect, model };
  const totals = (k: "falsePass" | "falseFail") =>
    r.pairs.reduce((n, p) => n + p.post[k].n, 0);
  const gaps = r.pairs.reduce((n, p) => n + p.post.gaps.length, 0);
  const first =
    model.issues.find(
      (i) => i.kind === "False pass" || i.kind === "False fail",
    ) ?? model.issues[0];
  const sample = first?.findings[0];
  const overview = view === "Overview";
  return (
    <div className={"crResults" + (embedded ? "" : " crSingle")}>
      <div className="crHeading">
        <div>
          <h2>
            {r.meta.title} · r{r.meta.pin.revision}
          </h2>
          <small>
            {sim ? "Offline simulation" : "Live roles"} · Complete ·{" "}
            {count(r.meta.replies, "reply", "replies")} · {r.meta.duties.length}{" "}
            duties each
          </small>
        </div>
        <div className="crTabs" role="group" aria-label="Results view">
          {(Object.keys(views) as (keyof typeof views)[]).map((v) => {
            const Icon = views[v];
            return (
              <button key={v} aria-pressed={view === v} onClick={() => show(v)}>
                <Icon />
                {v}
              </button>
            );
          })}
        </div>
      </div>
      {overview && (
        <div className="crSummary">
          <section className="panel pad crScore">
            <h2>Verification</h2>
            <b className="crBig">
              {r.eligible.length} of {r.pairs.length} qualify
            </b>
            <div className="crBar">
              <div
                style={{
                  width: (100 * r.eligible.length) / r.pairs.length + "%",
                }}
              />
            </div>
            <div className="crNumbers">
              {count(totals("falsePass"), "false pass", "false passes")} ·{" "}
              {count(totals("falseFail"), "false fail")} · {gaps} unresolved
            </div>
            {sample ? (
              <div className="crAlert">
                <strong>
                  {first.kind} · {sample.reply.name}
                  {sample.reply.reply.room
                    ? " · " + sample.reply.reply.room
                    : ""}{" "}
                  · {first.label}
                </strong>
                {first.findings.length > 1 && (
                  <p>{first.findings.length} configurations affected</p>
                )}
                {first.findings.length === 1 && (
                  <p>
                    {sample.pair.graph.id}{" "}
                    {sample.duty && "· " + contextFor(r, sample)}
                  </p>
                )}
                <button className="crLink" onClick={() => show("Verification")}>
                  Review {count(model.issues.length, "issue")} <ArrowRight />
                </button>
              </div>
            ) : (
              <button className="crLink" onClick={() => show("Verification")}>
                View reviewer effectiveness <ArrowRight />
              </button>
            )}
          </section>
          {embedded ? (
            <section className="panel pad">
              <h2>Individual round</h2>
              <p>
                Review this round’s findings here. Use the batch results to
                compare consistency across rounds.
              </p>
              <button className="crLink" onClick={() => show("Performance")}>
                View performance <ArrowRight />
              </button>
            </section>
          ) : (
            <section className="panel pad crPick">
              {r.eligible.length > 0 && (
                <div className="netLine">
                  <b>
                    {sim ? "Illustrative performance" : "Measured performance"}
                  </b>
                  <Options
                    label="Recommendation objective"
                    items={["Lowest cost", "Fastest"] as const}
                    active={objective === "cost" ? "Lowest cost" : "Fastest"}
                    choose={(v) =>
                      choose(v === "Lowest cost" ? "cost" : "speed")
                    }
                  />
                </div>
              )}
              <Recommendation
                report={r}
                objective={objective}
                inspect={inspect}
                api={api}
                choices={choices}
                compare={() => show("Performance")}
              />
            </section>
          )}
        </div>
      )}
      {view === "Verification" && (
        <>
          <Issues {...props} />
          <Reviewers {...props} />
        </>
      )}
      {view === "Performance" && (
        <Performance r={r} inspect={inspect} objective={objective} />
      )}
      {view === "Investigate" ? (
        <>
          <Issues {...props} />
          <details className="panel pad">
            <summary>Run details and resource totals</summary>
            {details}
          </details>
          {controls && (
            <details className="panel pad">
              <summary>Workshop capacity controls</summary>
              {controls}
            </details>
          )}
          <details className="panel pad">
            <summary>Full verification table</summary>
            {table}
          </details>
          {!embedded && (
            <a
              className="crLink"
              href={"/api/matrix/" + r.id + "/export"}
              download
            >
              Export evidence and results
            </a>
          )}
        </>
      ) : (
        <Grid
          {...props}
          winner={winner}
          metric={metric}
          setMetric={setMetric}
        />
      )}
    </div>
  );
}

export function Drawer({
  close,
  children,
  before,
  p,
  r,
}: {
  close: () => void;
  children: ReactNode;
  before?: boolean;
  p: Pair;
  r: MatrixReport;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Configuration evidence"
      className="crDrawer"
      onCancel={close}
      onClick={(e) => {
        if (
          e.target === ref.current &&
          e.clientX < ref.current.getBoundingClientRect().left
        )
          close();
      }}
    >
      <div className="crTools">
        <b>{before ? p.graph.tp + " · No review" : p.graph.id}</b>
        {!before && (
          <button
            className="crLink"
            onClick={() =>
              ref.current
                ?.querySelector(".netDiagram")
                ?.scrollIntoView({ block: "center" })
            }
          >
            <Network /> Network diagram
          </button>
        )}
        <button className="crLink" onClick={close}>
          <X /> Close
        </button>
      </div>
      {before ? (
        <section className="panel pad">
          <h2>Tester evidence</h2>
          <p>
            {p.pre.accuracy.n}/{p.pre.accuracy.d} comparable judgments matched ·{" "}
            {p.pre.coverage.n}/{p.pre.applicable} required duties assessed
            before review.
          </p>
          <p>{r.evidence.request}</p>
          <p>{r.evidence.policy}</p>
          {p.replies.map((o) => (
            <details
              className="netReply"
              key={o.id}
              open={
                !o.excluded &&
                o.duties.some((d) => d.initial?.grade !== d.reference)
              }
            >
              <summary>
                {o.name} · {o.reply.room ?? o.reply.decision}{" "}
                {o.excluded ? "· Unscored" : ""}
              </summary>
              <p>
                {o.reply.message} {o.review.note}
              </p>
              <div className="netTable">
                <table>
                  <thead>
                    <tr>
                      <th>Duty</th>
                      <th>Tester</th>
                      <th>Oracle</th>
                      <th>Tester reasoning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.duties.map((d) => (
                      <tr
                        key={d.id}
                        className={
                          !o.excluded && d.initial?.grade !== d.reference
                            ? "crMismatch"
                            : undefined
                        }
                      >
                        <td>{d.label}</td>
                        <td>{d.initial?.grade ?? "Missing"}</td>
                        <td>{d.reference}</td>
                        <td>{d.initial?.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>Shared testing stages</summary>
                <pre>
                  {JSON.stringify(
                    r.events.filter(
                      (e) =>
                        o.stages.includes(e.id) &&
                        p.graph.testing.includes(e.role),
                    ),
                    null,
                    2,
                  )}
                </pre>
              </details>
            </details>
          ))}
        </section>
      ) : (
        children
      )}
    </dialog>
  );
}
