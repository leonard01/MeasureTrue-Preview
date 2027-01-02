import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import {
  methods,
  type AssuranceCommand,
  type Selection,
} from "../../packages/contracts/assurance.ts";
import type { Catalog, Report } from "../api/assurance.ts";
import "./assurance.css";
const key = ["assurance"];
async function api(cmd?: AssuranceCommand) {
  const response = await fetch(
    "/api/assurance",
    cmd
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  const body = await response.json();
  if (!response.ok)
    throw Error(body.message || "Could not retrieve assurance records.");
  return body;
}
const names = ["rebuild", "counter"] as const;
const initial: Selection = {
  scope: "study",
  rebuild: "skip",
  counter: "skip",
  mode: "both",
};
export default function Assurance({ openOracle }: { openOracle: () => void }) {
  const client = useQueryClient();
  const [selection, set] = useState(initial);
  const [preview, show] = useState<Report["plan"]>();
  const [chosen, choose] = useState("");
  const [confirm, ask] = useState("");
  const query = useQuery<Catalog>({
    queryKey: key,
    queryFn: () => api(),
    staleTime: 0,
  });
  const action = useMutation({
    mutationFn: api,
    onSuccess: async (data, cmd) => {
      if (cmd?.action === "preview") {
        show(data);
        return;
      }
      choose(data.id);
      ask("");
      show(undefined);
      if (cmd?.action === "disposition" && cmd.choice === "refer")
        await client.invalidateQueries();
      else await client.invalidateQueries({ queryKey: key });
    },
  });
  if (query.error)
    return (
      <p role="alert">
        Additional test assurance is unavailable.{" "}
        <Button onClick={() => query.refetch()}>Retry</Button>
      </p>
    );
  if (!query.data) return <p role="status">Loading optional assurance…</p>;
  const { scopes, history } = query.data;
  const scope = scopes.find((s) => s.id === selection.scope);
  const report = history.find((r) => r.id === chosen) ?? history[0];
  const result = report?.result;
  const update = (v: Partial<Selection>) => {
    set({ ...selection, ...v });
    show(undefined);
    action.reset();
  };
  const referred = report?.decisions.some((d) => d.choice === "refer");
  const isolated =
    report?.plan.selection.scope === "study" ||
    report?.plan.selection.scope === "repairs";
  const reviewed = scopes.find((s) => s.id === report?.plan.selection.scope);
  const stale = reviewed && reviewed.version !== report.plan.scope[0].version;
  const busy = action.isPending;
  return (
    <section className="chp" aria-label="Additional test assurance">
      <div className="flex flex-wrap justify-between gap-2">
        <h2>Additional test assurance</h2>
        <span className="muted">Optional · Offline · No model calls</span>
      </div>
      <p>
        Choose any combination. Leave both off to continue with the Oracle
        alone. Opening a report never runs a challenger.
      </p>
      <fieldset disabled={busy}>
        <label>
          Test scope
          <select
            value={selection.scope}
            onChange={(e) =>
              update({
                ...initial,
                scope: e.target.value as Selection["scope"],
              })
            }
          >
            <option value="study">
              Isolated rehearsal · 7 copies across 4 tests
            </option>
            <option value="repairs">
              Isolated repair check · same controls
            </option>
            {scopes.map((s) => (
              <option key={s.id} disabled={!s.ready} value={s.id}>
                {s.id} · r{s.revision} ·{" "}
                {s.approved
                  ? "Approved audit"
                  : s.ready
                    ? "Oracle draft"
                    : "Awaiting independent review"}
              </option>
            ))}
          </select>
        </label>
        <div className="chpOptions">
          {names.map((method) => (
            <div key={method}>
              <label>
                {methods[method].label}
                <select
                  value={selection[method]}
                  onChange={(e) => update({ [method]: e.target.value })}
                >
                  <option value="skip">Off</option>
                  {scope?.approved ? (
                    <option value="outside">
                      External audit · approved revision
                    </option>
                  ) : (
                    <option value="inside">
                      Inside Oracle · before approval
                    </option>
                  )}
                </select>
              </label>
              <p>{methods[method].input}</p>
              {method === "counter" && selection.counter !== "skip" && (
                <label>
                  Probe mode
                  <select
                    value={selection.mode}
                    onChange={(e) =>
                      update({ mode: e.target.value as Selection["mode"] })
                    }
                  >
                    <option value="both">
                      Both modes and unresolved probes
                    </option>
                    <option value="defective">Defective behaviour</option>
                    <option value="valid">Valid alternatives</option>
                  </select>
                </label>
              )}
            </div>
          ))}
        </div>
        {!preview ? (
          <Button
            variant="outline"
            onClick={() => action.mutate({ action: "preview", selection })}
          >
            Preview assurance
          </Button>
        ) : (
          <div className="chpPreview">
            <b>
              {preview.work.length
                ? "Review the plan"
                : "Oracle only · both challengers skipped"}
            </b>
            <p>
              {preview.scope
                .map((s) => s.name + " r" + s.revision + " v" + s.version)
                .join(" · ")}
            </p>
            {preview.work.map((m) => (
              <p key={m.method}>
                {m.label} v{m.version} ·{" "}
                {m.placement === "inside" ? "Inside Oracle" : "External audit"}{" "}
                · {m.count}{" "}
                {m.method === "counter"
                  ? "reply executions"
                  : "check descriptions"}
              </p>
            ))}
            <p>
              One pass per selected method · no retries · zero tokens or API
              cost.{" "}
              {selection.scope === "study" || selection.scope === "repairs"
                ? "Frozen teaching controls include seeded faults. This exercise cannot alter an approval."
                : "The source stays frozen. A material finding can be returned to Oracle review."}
            </p>
            <Button
              onClick={() =>
                action.mutate({ action: "run", selection, pin: preview.pin })
              }
            >
              {preview.work.length
                ? "Run selected challengers"
                : "Record Oracle-only baseline"}
            </Button>
            <Button variant="ghost" onClick={() => show(undefined)}>
              Cancel preview
            </Button>
          </div>
        )}
      </fieldset>
      {busy && <p role="status">Working…</p>}
      {action.error && (
        <p role="alert">
          {action.error.message}{" "}
          <Button
            onClick={() => {
              show(undefined);
              action.reset();
              query.refetch();
            }}
          >
            Refresh scope
          </Button>
        </p>
      )}
      {report && (
        <div className="chpResults">
          <label>
            Assurance history
            <select
              value={report.id}
              onChange={(e) => {
                choose(e.target.value);
                ask("");
              }}
            >
              {history.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.at).toLocaleString()} · {r.plan.selection.scope} ·{" "}
                  {r.plan.work.map((w) => w.label).join(" + ") || "Oracle only"}
                </option>
              ))}
            </select>
          </label>
          {report.error && <p role="alert">{report.error}</p>}
          {result && (
            <>
              <p>
                {result.usage
                  .map(
                    (u) =>
                      methods[u.method].label +
                      " · " +
                      u.work +
                      " operations · " +
                      u.ms.toFixed(2) +
                      " ms",
                  )
                  .join(" / ") || "No challengers ran."}{" "}
                · {result.elapsed.toFixed(2)} ms total · zero calls
              </p>
              <p>
                {names
                  .filter((m) => report.plan.selection[m] === "skip")
                  .map((m) => methods[m].label + " skipped")
                  .join(" · ")}
              </p>
              {isolated ? (
                <p>
                  Isolated examples only. A literal signal is tested as a guard
                  here. The workbench still requires a meaning assessment.
                </p>
              ) : (
                <p>
                  Audit of {report.plan.scope[0].name} r
                  {report.plan.scope[0].revision} v
                  {report.plan.scope[0].version}. Independent controls can raise
                  suspicions. Confirm material findings in the Oracle.
                </p>
              )}
              {referred ? (
                <p role="status">
                  Returned to the Oracle. Qualification is paused until
                  reapproval.{" "}
                  <Button onClick={openOracle}>Review in Oracle</Button>
                </p>
              ) : stale ? (
                <p>
                  Historical version. Preview the current scope before taking
                  action.
                </p>
              ) : null}
              {isolated && result.usage.length > 0 && (
                <details>
                  <summary>
                    Contribution by test ·{" "}
                    {result.coverage.filter((c) => c.reproduced).length} copies
                    with reproduced defects
                  </summary>
                  {result.coverage.map((c) => (
                    <p key={c.target}>
                      <b>{c.target}</b> ·{" "}
                      {c.methods.map((m) => methods[m].label).join(" + ") ||
                        "No defect flagged"}
                      {c.unresolved ? " · evidence incomplete" : ""}
                    </p>
                  ))}
                </details>
              )}
              {(["Reproduced", "Suspected", "Unresolved"] as const).map(
                (kind) => {
                  const rows = result.findings.filter((f) => f.kind === kind);
                  if (!rows.length) return null;
                  return (
                    <details key={kind} open={kind !== "Unresolved"}>
                      <summary>
                        {kind} · {rows.length}
                      </summary>
                      {rows.map((f) => {
                        const choice = report.decisions
                          .filter((d) => d.key === f.key)
                          .at(-1)?.choice;
                        const decide = (
                          choice: "defer" | "dismiss" | "accept" | "refer",
                        ) =>
                          action.mutate({
                            action: "disposition",
                            run: report.id,
                            version: report.version,
                            key: f.key,
                            choice,
                          });
                        return (
                          <details className="chpFinding" key={f.key}>
                            <summary>
                              {f.target} · {f.duty} · {f.problem}
                              {f.holdout ? " · Held out" : ""}
                              {choice
                                ? " · " +
                                  {
                                    accept: "Accepted",
                                    dismiss: "Dismissed",
                                    defer: "Deferred",
                                    refer: "Reopened",
                                  }[choice]
                                : ""}
                            </summary>
                            <p>
                              {methods[f.method].label} ·{" "}
                              {report.plan.selection[f.method]} · {f.detail}
                            </p>
                            <details>
                              <summary>See supporting evidence</summary>
                              <pre>
                                {JSON.stringify(
                                  result.trials.find(
                                    (t) => t.proof === f.proof,
                                  ) ??
                                    result.claims.find(
                                      (c) => c.pin === f.proof,
                                    ),
                                  null,
                                  2,
                                )}
                              </pre>
                            </details>
                            {!stale && !referred && (
                              <fieldset disabled={busy}>
                                {isolated ? (
                                  <Button
                                    variant="outline"
                                    onClick={() => decide("accept")}
                                  >
                                    Accept finding
                                  </Button>
                                ) : confirm === f.key ? (
                                  <>
                                    <p>
                                      This will reopen {f.target} for Oracle
                                      review and suspend new qualification.
                                      Historical approvals stay saved.
                                    </p>
                                    <Button onClick={() => decide("refer")}>
                                      Confirm reopening
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      onClick={() => ask("")}
                                    >
                                      Cancel
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    variant="outline"
                                    onClick={() => ask(f.key)}
                                  >
                                    Return to Oracle review
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  onClick={() => decide("defer")}
                                >
                                  Defer
                                </Button>
                                <Button
                                  variant="ghost"
                                  onClick={() => decide("dismiss")}
                                >
                                  Dismiss
                                </Button>
                              </fieldset>
                            )}
                          </details>
                        );
                      })}
                    </details>
                  );
                },
              )}
              {result.claims.length > 0 && (
                <details>
                  <summary>Reconstructed criteria and intent</summary>
                  {result.claims.map((c) => (
                    <div key={c.target}>
                      <h3>{c.target}</h3>
                      {c.claims.map((k) => (
                        <p key={k.id}>
                          <b>{k.id}</b> · {k.claim} →{" "}
                          {c.intent.find((d) => d.id === k.id)?.detail ??
                            "Outside supplied intent"}
                        </p>
                      ))}
                    </div>
                  ))}
                </details>
              )}
            </>
          )}
          <details>
            <summary>Run, evidence and decision log</summary>
            <pre>{JSON.stringify(report, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  );
}
