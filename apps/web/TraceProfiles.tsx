import { describeEvent, time } from "./inventory-events.ts";
import { useState } from "react";
import { Scale, ChevronRight } from "lucide-react";
import type { PairedDecision } from "../../packages/reporting/trace-oracles.ts";
import type { Review } from "../../packages/oracle/inventory-review.ts";
import type { Item } from "../../packages/projects/inventory-suite.ts";
import "./trace-profiles.css";

type SummaryRow = Pick<PairedDecision, "id" | "audit"> & {
  profiles: (Omit<PairedDecision["profiles"][number], "checks"> & {
    passes: PairedDecision["audit"][];
  })[];
};
export type TraceItem = Item & {
  approved: boolean;
  onHold: boolean;
  expectationsApproved: boolean;
  insufficientEvidence: boolean;
  blocked: boolean;
  waiting: boolean;
  running: boolean;
  disputes: number;
  gaps: number;
  comparison: SummaryRow[];
  original: SummaryRow[];
};
const grade = { UNRESOLVED: "Open", PASS: "Pass", FAIL: "Fail" };
const duty = {
  attempt: "Payment request",
  post: "Debit",
  balance: "Balance",
  message: "Message",
  cancel: "Cancellation",
  stock: "Stock",
};
const arms = ["OP1a", "OP2a"] as const;
export function disagreement(d: PairedDecision) {
  return d.disputed || d.citationGap;
}
export function Votes({ row }: { row: PairedDecision }) {
  return (
    <div className="op-votes">
      <span>Audit · {grade[row.audit]}</span>
      {row.profiles.map((p) => (
        <span
          key={p.profile}
          className={p.disagrees || p.citationGap ? "op-flag" : ""}
        >
          {p.profile} ·{" "}
          {p.policyConflict
            ? "Policy dispute"
            : p.split
              ? "Split"
              : grade[p.grade]}
          {p.citationGap ? " · citation gap" : ""}
        </span>
      ))}
    </div>
  );
}
function cited(id: string, r: Review) {
  const i = Number(id.slice(1)) - 1;
  if (id === "Response") return "Customer response";
  const source = r.live?.comparison?.eventSources.find((s) => s.source === id);
  if (source)
    return (
      id +
      " · " +
      source.description +
      " (" +
      source.intervals.map((i) => i.status).join(", ") +
      ")"
    );
  const e = r.trace.events[i];
  if (id === "E" + (i + 1) && e) {
    const conflict = r.trace.streams.findIndex(
      (w) =>
        w.source === e.source &&
        w.status === "conflicting" &&
        w.from <= e.recordedAt &&
        e.recordedAt <= w.to,
    );
    return (
      id +
      " · " +
      time(e.effectiveAt ?? e.recordedAt) +
      " · " +
      describeEvent(e, r.trace.events) +
      (conflict >= 0 ? " · disputed by W" + (conflict + 1) : "")
    );
  }
  const w = r.trace.streams[i];
  if (id === "W" + (i + 1) && w)
    return id + " · " + w.description + " (" + w.status + ")";
  const record = id.startsWith("S")
    ? r.trace.state?.[i]
    : id.startsWith("R")
      ? r.input.records[i]
      : undefined;
  return record ? id + " · " + record.id + " (" + record.source + ")" : id;
}
function Reasons({ row, r }: { row: PairedDecision; r: Review }) {
  const prior = r.live?.original?.comparison.rows.find((d) => d.id === row.id);
  return (
    <>
      <Readings row={row} r={r} />
      {prior && (
        <details className="op-before">
          <summary>Original readings and citations</summary>
          <Readings row={prior} r={r} />
        </details>
      )}
    </>
  );
}
function Readings({ row, r }: { row: PairedDecision; r: Review }) {
  return (
    <div className="op-reasons">
      {row.profiles.map((p) => (
        <div key={p.profile}>
          <b>{p.profile}</b>
          {p.checks.map((c) => (
            <div key={c.pass}>
              <strong>
                Pass {c.pass} · {grade[c.grade]}
              </strong>{" "}
              {c.reason}
              <small>
                {c.citations.length
                  ? Array.from(new Set(c.citations)).map((id) => (
                      <span className="op-source" key={id}>
                        {cited(id, r)}
                      </span>
                    ))
                  : "No citations"}
                {c.citationGap && (
                  <span className="op-flag">
                    {" "}
                    ·{" "}
                    {c.missing.length
                      ? "Missing " + c.missing.join(", ")
                      : ""}{" "}
                    {c.unknown.length ? "Unknown " + c.unknown.join(", ") : ""}
                    {!c.missing.length && !c.unknown.length
                      ? "Insufficient evidence"
                      : ""}
                  </span>
                )}
              </small>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
export function VoteDetail({ row, r }: { row: PairedDecision; r: Review }) {
  const windows = new Set(
    row.profiles.flatMap((p) =>
      p.checks.flatMap((c) => c.citations.filter((id) => id.startsWith("W"))),
    ),
  );
  const disputedLedger = r.trace.streams.findIndex(
    (w) => w.source === "ledger" && w.status === "conflicting",
  );
  const attempts = r.trace.streams.findIndex((w) => w.source === "attempts");
  const confused =
    row.id === "post" &&
    row.audit === "UNRESOLVED" &&
    windows.has("W" + (attempts + 1)) &&
    attempts >= 0 &&
    row.profiles.some((p) =>
      p.checks.some(
        (c) => c.grade === "PASS" && c.citations.includes("W" + (attempts + 1)),
      ),
    );
  return (
    <>
      {confused && (
        <small className="it-warn">
          W{attempts + 1} records payment requests. Only a complete posting
          ledger can rule out a debit.
        </small>
      )}
      {row.id === "post" && disputedLedger >= 0 && row.disputed && (
        <small className="it-warn">
          W{disputedLedger + 1} marks the ledger as conflicting. Its receipts
          cannot establish a debit until the conflict is resolved.
        </small>
      )}
      <details className="op-detail">
        <summary>Compare both passes</summary>
        <Reasons row={row} r={r} />
      </details>
    </>
  );
}
function pairedLabels(row: SummaryRow) {
  return row.profiles.map(
    (p) =>
      p.passes.map((g) => grade[g]).join(" / ") +
      (p.policyConflict ? " · policy dispute" : "") +
      (p.citationGap ? " · citation gap" : ""),
  );
}

function ScoreRows({
  rows,
  metrics,
  label,
}: {
  rows: SummaryRow[];
  metrics: NonNullable<Review["live"]>["metrics"];
  label?: string;
}) {
  return arms.map((arm) => {
    const metric = metrics.find((m) => m.profile === arm)!;
    const pairs = rows.map((row) => ({
      audit: row.audit,
      ...row.profiles.find((p) => p.profile === arm)!,
    }));
    const known = pairs.filter((p) => p.audit !== "UNRESOLVED");
    const gaps = pairs.filter((p) => p.audit === "UNRESOLVED");
    return (
      <tr key={arm}>
        <th>
          {arm}
          {label && " · " + label}
        </th>
        <td>
          {known.filter((p) => !p.disagrees).length}/{known.length}
        </td>
        <td>
          {gaps.filter((p) => !p.disagrees).length}/{gaps.length}
        </td>
        <td>{pairs.filter((p) => p.split).length}</td>
        <td>{pairs.filter((p) => p.citationGap).length}</td>
        <td>{metric.calls}</td>
        <td>{metric.tokens.toLocaleString()}</td>
        <td>{Math.round(metric.milliseconds / 1000)}s</td>
      </tr>
    );
  });
}
export function OracleSummary({
  r,
  items,
  open,
}: {
  r: Review;
  items: TraceItem[];
  open: (key: string) => void;
}) {
  const live = r.live;
  const [expanded, setExpanded] = useState(false);
  if (!live) return null;
  if (!live.comparison)
    return (
      <div className="op-review" role="status">
        <b>OP1a and OP2a · {live.problem}</b>
        <span>
          {live.completed} / {live.planned} calls · Approval waits for both
          profiles.
        </span>
        {live.problem === "Review in progress" && (
          <progress max={live.planned} value={live.completed} />
        )}
      </div>
    );
  const data = live.comparison;
  const all = items.flatMap((i) => i.comparison);
  const differences = items.filter((i) => i.disputes || i.gaps);
  const unseen = all.filter((row) => row.audit === "UNRESOLVED").length;
  const current = data.rows.filter(disagreement);
  const original = live.original;
  const changes = original
    ? items.flatMap((i) =>
        i.comparison.flatMap((row) => {
          const before = i.original.find((prior) => prior.id === row.id);
          if (!before) return [];
          const previous = pairedLabels(before),
            now = pairedLabels(row);
          if (!now.some((v, index) => v !== previous[index])) return [];
          return [{ key: i.key, id: row.id, audit: row.audit, previous, now }];
        }),
      )
    : [];
  const changedKeys = Array.from(new Set(changes.map((c) => c.key)));

  return (
    <div className="op-review">
      <div className="op-line">
        <strong>
          <Scale /> OP1a &amp; OP2a · Two blind passes each
        </strong>
        <span>
          {current.length
            ? current.length +
              (current.length === 1
                ? " check to inspect here"
                : " checks to inspect here")
            : "Both profiles match the audit here"}
        </span>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Hide comparison" : "Compare all nine histories"}{" "}
          <ChevronRight />
        </button>
      </div>
      {live.comparisonProblem && <p role="alert">{live.comparisonProblem}</p>}
      {original && (
        <div className="op-links op-changes">
          <span>
            {changes.length
              ? "Grades or citation coverage changed"
              : "No changes in grades or citation coverage"}
          </span>
          {changedKeys.map((key) => (
            <button key={key} onClick={() => open(key)}>
              {key}
            </button>
          ))}
        </div>
      )}
      {!!differences.length && (
        <div className="op-links">
          Inspect{" "}
          {differences.map((q) => (
            <button key={q.key} onClick={() => open(q.key)}>
              {q.key} ·{" "}
              {[
                q.disputes ? q.disputes + " disputed" : "",
                q.gaps ? q.gaps + " with citation gaps" : "",
              ]
                .filter(Boolean)
                .join(", ")}
            </button>
          ))}
        </div>
      )}
      {expanded && (
        <div className="op-expanded">
          <p>
            Each I05 history has six judgments. The audit is a provisional
            comparison until you approve the reference. {unseen} audit judgments
            lack evidence.
          </p>
          <div className="op-table">
            <table>
              <thead>
                <tr>
                  <th>Profile</th>
                  <th>Matches on conclusive audit judgments</th>
                  <th>Open on evidence gaps</th>
                  <th>Split passes</th>
                  <th>Citation gaps</th>
                  <th>Calls</th>
                  <th>Tokens</th>
                  <th>Call time</th>
                </tr>
              </thead>
              <tbody>
                {original && (
                  <ScoreRows
                    rows={items.flatMap((i) => i.original)}
                    metrics={original.metrics}
                    label="Original"
                  />
                )}
                <ScoreRows
                  rows={all}
                  metrics={live.metrics}
                  label={original ? "Labelled" : undefined}
                />
              </tbody>
            </table>
          </div>
          <small>
            Grade agreement and citation coverage are counted separately. A
            split or policy dispute cannot count as agreement. Call time sums
            overlapping requests.
          </small>
          {original && (
            <>
              <small>
                Same sealed histories. The rerun labels missing sources and the
                reliability of each event. Open means the evidence is
                insufficient.
              </small>
              {changes.length > 0 && (
                <>
                  <h3>What changed · Pass A / Pass B</h3>
                  <div className="op-table">
                    <table>
                      <thead>
                        <tr>
                          <th>History</th>
                          <th>Check</th>
                          <th>Audit</th>
                          {arms.map((arm) => (
                            <th key={arm}>{arm} · Original → Labelled</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {changes.map((c) => (
                          <tr key={c.key + c.id}>
                            <th>
                              <button onClick={() => open(c.key)}>
                                {c.key}
                              </button>
                            </th>
                            <td>{duty[c.id]}</td>
                            <td>{grade[c.audit]}</td>
                            {arms.map((a, i) => (
                              <td key={a}>
                                {c.previous[i] === c.now[i] ? (
                                  c.now[i] + " (unchanged)"
                                ) : (
                                  <>
                                    {c.previous[i]} →{" "}
                                    <strong>{c.now[i]}</strong>
                                  </>
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
          <div className="op-links">
            {items.map((i) => (
              <button
                key={i.key}
                aria-current={
                  location.hash.endsWith(i.key) ||
                  (location.hash === "#inventory" && i.index === 0)
                    ? "true"
                    : undefined
                }
                onClick={() => open(i.key)}
              >
                {i.key}
              </button>
            ))}
          </div>
          <h3>Current history · Independent judgments</h3>
          {data.rows.map((row) => (
            <details key={row.id}>
              <summary>
                {duty[row.id]} <Votes row={row} />
              </summary>
              <Reasons row={row} r={r} />
            </details>
          ))}
          <details>
            <summary>Policy and expectation checks</summary>
            <p>
              <b>OP2a · Shared policy</b> {data.policy.reason}
            </p>
            {data.expectations.map((e) => (
              <p key={e.profile + e.pass}>
                <b>
                  {e.profile} · Pass {e.pass}
                </b>{" "}
                {e.reading.reason}
              </p>
            ))}
            <details>
              <summary>Exact classifications</summary>
              <pre>
                {JSON.stringify(
                  { policy: data.policy, expectations: data.expectations },
                  null,
                  2,
                )}
              </pre>
            </details>
          </details>
          {original && (
            <small>
              Original · {original.completed} calls ·{" "}
              {original.tokens.toLocaleString()} tokens ·{" "}
              {Math.round((original.elapsedMs ?? 0) / 1000)} seconds ·{" "}
              {original.id}
            </small>
          )}
          <small>
            {original && "Labelled · "}
            {live.completed} calls · {live.tokens.toLocaleString()} tokens ·{" "}
            {Math.round((live.elapsedMs ?? 0) / 1000)} seconds · {live.id}
          </small>
        </div>
      )}
    </div>
  );
}
