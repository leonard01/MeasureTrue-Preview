import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { InventoryMatrix } from "../../packages/reporting/inventory-matrix.ts";
import { specialistLabels as originalLabels } from "../../packages/execution/inventory-aids.ts";
import { authorityLabels } from "../../packages/execution/inventory-aids.ts";
const specialistLabels = { ...originalLabels, ...authorityLabels };
import "./inventory-baseline.css";

type Summary = InventoryMatrix["matrix"][number];
type Data = { report?: InventoryMatrix; rounds: string[]; stale?: boolean };
const label = (s: Summary) => (s.rp === "none" ? "No review" : s.rp);
const errors = (s: Summary) =>
  s.falseFail + s.falsePass + s.unsupportedConclusion;
const correct = (s: Summary) => s.verifiedPass + s.verifiedFail;
const fmt = (n: number) => n.toLocaleString("en-GB");
export function InventoryBaseline({ test }: { test: string }) {
  const [round, setRound] = useState("");
  const url =
    "/api/inventory/baseline/" + test + "?round=" + encodeURIComponent(round);
  const result = useQuery<Data>({
    queryKey: ["inventory-baseline", test, round],
    queryFn: async () => {
      const res = await fetch(url);
      if (!res.ok) throw Error("Could not verify the baseline.");
      return res.json();
    },
    refetchInterval: (q) =>
      q.state.data?.report && !q.state.data.report.finished ? 20000 : false,
  });
  const [expanded, setExpanded] = useState(false);
  const data = result.data;
  if (result.error)
    return <p role="alert">Profile comparison unavailable. Reload to retry.</p>;
  if (!data?.report)
    return data?.stale ? (
      <p>The saved comparison belongs to an earlier approval.</p>
    ) : null;
  const r = data.report;
  return (
    <section className="im-panel">
      <button
        className="im-header"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          <strong>Testing and review profiles</strong>
          <small>
            {r.finished ? "Live round complete" : "Live round in progress"} ·{" "}
            {r.complete}/{r.planned} tester and review groups · {r.plans.length}{" "}
            histories
          </small>
        </span>
        <b>
          {expanded ? "Hide comparison" : "Compare results"}{" "}
          {expanded ? "−" : "+"}
        </b>
      </button>
      {expanded && (
        <div className="im-body">
          <div className="im-links">
            <span>
              Round{" "}
              {data.rounds.length < 2 ? (
                r.round
              ) : (
                <select
                  aria-label="Round"
                  value={r.round}
                  onChange={(e) => setRound(e.target.value)}
                >
                  {data.rounds.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              )}
            </span>
            <a href={url + "&format=csv"}>Matrix CSV</a>
            <a href={url + "&format=json"}>Full evidence JSON</a>
          </div>
          <Comparison key={r.scope} r={r} />
        </div>
      )}
    </section>
  );
}
function Comparison({ r }: { r: InventoryMatrix }) {
  const [selected, setSelected] = useState(0);
  const x = r.matrix[selected];
  const results = r.results.filter((y) => y.tp === x.tp && y.rp === x.rp);
  const [history, setHistory] = useState("");
  const visible =
    results.find((y) => y.key === history) ??
    results.find((y) =>
      y.rows.some((z) => z.error || z.change !== "unchanged" || !z.verified),
    ) ??
    results[0];
  const plan = r.plans.find((p) => p.key === visible?.key);
  const tps = [...new Set(r.matrix.map((x) => x.tp))];
  const headings = r.matrix.filter((s) => s.tp === tps[0]);
  const correctCount = x.verifiedPass + x.verifiedFail;
  return (
    <>
      <p>
        {r.screen
          ? "Discovery screen without review"
          : "Live assessments of simulated histories"}{" "}
        · Response, State and Trace. Each cell shows verified judgments out of
        duties with sufficient evidence.
      </p>
      <div className="im-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Tester</th>
              {headings.map((s) => (
                <th scope="col" key={s.rp}>
                  {label(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tps.map((tp) => (
              <tr key={tp}>
                <th scope="row">{tp}</th>
                {r.matrix.map((s, i) =>
                  s.tp !== tp ? null : (
                    <td key={s.rp}>
                      <button
                        aria-label={tp + " with " + label(s)}
                        disabled={!s.histories}
                        aria-pressed={selected === i}
                        data-state={
                          errors(s)
                            ? "error"
                            : s.evidence !== correct(s) || s.work.errors
                              ? "check"
                              : "ok"
                        }
                        onClick={() => {
                          setSelected(i);
                          setHistory("");
                        }}
                      >
                        {s.histories ? (
                          <>
                            <b>
                              {correct(s)}/{s.evidence}
                            </b>
                            <small>
                              {errors(s)
                                ? errors(s) + " errors"
                                : s.histories < r.plans.length
                                  ? s.histories +
                                    (s.histories === 1
                                      ? " history"
                                      : " histories")
                                  : s.evidence !== correct(s)
                                    ? "Check gaps"
                                    : s.work.errors
                                      ? "Stage errors"
                                      : "Matched"}
                            </small>
                          </>
                        ) : (
                          "Pending"
                        )}
                      </button>
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>
        {x.tp} · {label(x)}
      </h3>
      <div className="im-stats">
        <span>
          <b>
            {x.evidence}/{x.applicable}
          </b>
          Evidence coverage
        </span>
        <span>
          <b>
            {x.verification}/{x.applicable}
          </b>
          Verification coverage
        </span>
        <span>
          <b>{correctCount}</b>
          {x.verifiedPass} verified passes · {x.verifiedFail} verified fails
        </span>
        <span>
          <b>{x.recognised}</b>Recognised evidence gaps
        </span>
      </div>
      <p>
        {x.falsePass} false passes · {x.falseFail} false fails ·{" "}
        {x.unsupportedConclusion} unsupported conclusions · {x.unsupported}{" "}
        citation gaps · {x.omitted} omissions · {x.referrals} referrals
      </p>
      {x.rp !== "none" && (
        <p>
          <strong>Review impact</strong> · {x.repaired} errors repaired ·{" "}
          {x.introduced} introduced · {x.recovered} gaps recovered · {x.lost}{" "}
          correct judgments lost
        </p>
      )}
      {!x.eligible && (
        <p className="im-note">
          Performance ranking withheld. {x.reasons.join(" · ")}
        </p>
      )}
      {visible && plan && (
        <>
          <label>
            Inspect history{" "}
            <select
              aria-label="Inspect history"
              value={visible.key}
              onChange={(e) => setHistory(e.target.value)}
            >
              {results.map((z) => (
                <option key={z.key}>{z.key}</option>
              ))}
            </select>
          </label>
          {x.tp in specialistLabels && (
            <p>{specialistLabels[x.tp as keyof typeof specialistLabels]}</p>
          )}
          {visible.authority && (
            <div className="im-note">
              <strong>Arithmetic check · {visible.authority.action}</strong>
              <p>{visible.authority.reason}</p>
              {visible.authority.challenge && (
                <p>
                  Referred by {visible.authority.challenge.role} ·{" "}
                  {visible.authority.challenge.kind}
                </p>
              )}
              {visible.authority.original.map((f) => (
                <details key={f.duty}>
                  <summary>Original assessment · {f.grade}</summary>
                  <p>{f.reason}</p>
                </details>
              ))}
            </div>
          )}
          {visible.aid && (
            <details>
              <summary>
                Inspect tester computation ·{" "}
                {"kind" in visible.aid ? visible.aid.kind : visible.aid.status}
              </summary>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {JSON.stringify(visible.aid, null, 2)}
              </pre>
            </details>
          )}
          <div className="im-rows">
            {visible.rows.map((d, i) => {
              const expected =
                d.requiredProof
                  .find((path) => path.every(Array.isArray))
                  ?.flat() ?? [];
              const missing = expected.filter(
                (id) => !d.citations.includes(id),
              );
              const ids = new Set([
                ...d.priorCitations,
                ...d.citations,
                ...expected,
              ]);
              const facts = [
                ...plan.view.records,
                ...plan.view.events,
                ...(plan.view.state ?? []),
                ...(plan.view.windows ?? []),
                ...(plan.view.response ? [plan.view.response] : []),
              ].filter((e) => ids.has(e.id));
              const prior = r.results.find(
                (y) =>
                  y.key === visible.key && y.tp === x.tp && y.rp === "none",
              )!.rows[i];
              return (
                <details key={d.alias}>
                  <summary>
                    <span>{plan.view.duties[i].requirement}</span>
                    <b>
                      {d.change !== "unchanged" ? d.before + " → " : ""}
                      {d.label}
                    </b>
                  </summary>
                  <p>Approved reference · {d.reference ?? "Unscored"}</p>
                  <p>
                    {x.tp} · {prior.reason ?? "No valid finding"}{" "}
                    {prior.citations.join(", ")}
                  </p>
                  {x.rp !== "none" && (
                    <p>
                      {x.rp} · {d.reason ?? "No valid finding"}{" "}
                      {d.citations.join(", ")}
                    </p>
                  )}
                  {d.selection && (
                    <p>
                      Agreed verdict · complete finding from {d.selection.to}.
                      Previous citations · {d.selection.prior.join(", ")}
                    </p>
                  )}
                  {d.witness && (
                    <p>
                      Counterexample · {d.witness} shows a remaining stock hold.
                    </p>
                  )}
                  {d.gap && <p>{d.gap}</p>}
                  {missing.length > 0 && d.label === "unsupported evidence" && (
                    <p className="im-note">
                      Required evidence missing from citations ·{" "}
                      {missing.join(", ")}
                    </p>
                  )}
                  {facts.map((f) => (
                    <pre key={f.id}>
                      {f.id} · {JSON.stringify(f)}
                    </pre>
                  ))}
                </details>
              );
            })}
          </div>
        </>
      )}
      <details>
        <summary>Run details and unsupported profiles</summary>
        <p>
          Evidence method ·{" "}
          {r.evidenceMethod === "combined"
            ? "Reconciliation and outcome-specific proof"
            : (r.evidenceMethod ?? "Original")}
        </p>
        <p>
          {r.work.requests} dispatched calls · {r.work.errors} stage errors ·{" "}
          {r.work.retries} retries · {fmt(r.work.tokens)} measured tokens ·{" "}
          {r.work.unmetered} unmetered calls · {r.work.notDispatched} attempts
          never dispatched
        </p>
        {r.calls
          .filter((c) => c.error)
          .map((c) => (
            <p key={c.tp + c.key + c.id + c.started}>
              {c.key} · {c.tp} · {c.id} · {c.error}
            </p>
          ))}
        <p>
          {r.plans.length} different histories in this round. The “No review”
          column shows the original tester assessment.{" "}
          {!r.screen &&
            "RP3a, RP3b and RP3c share blind findings and adjudication. Reviewer field checks do not apply here."}
        </p>
        {r.unsupported.map((t) => (
          <p key={t.tp}>
            {t.tp} · {t.reason}
          </p>
        ))}
        <p>
          Selected path · {x.work.attempts} attempts including {x.work.retries}{" "}
          retries. Shared work overlaps across paths.
        </p>
      </details>
    </>
  );
}
