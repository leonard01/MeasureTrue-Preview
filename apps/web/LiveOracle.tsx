import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type { LiveReport } from "../api/live-window.ts";

const key = ["live-oracle"];
async function request(start = false, archive = false) {
  const res = await fetch(
    "/api/oracle-profiles/live" + (archive ? "/archive" : ""),
    start
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "compare" }),
        }
      : {},
  );
  const body = await res.json();
  if (!res.ok) throw Error(body.message || "Unable to open the live study.");
  return body;
}
const seconds = (n: number) => (n / 1000).toFixed(1) + " s";
const profiles = ["OP1a", "OP2a"] as const;
const labels = {
  assertion: "Assertion",
  decision: "Reply decision",
  orderCitation: "Order citation",
  policyCitation: "Policy citation",
  message: "Message",
};

export default function LiveOracle() {
  const client = useQueryClient();
  const [archive, setArchive] = useState(false);
  const query = useQuery<LiveReport>({
    queryKey: [...key, archive],
    queryFn: () => request(false, archive),
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.active ? 1500 : false),
  });
  const launch = useMutation({
    mutationFn: () => request(true),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["activity"] }),
      ]);
    },
  });
  if (query.error)
    return (
      <p role="alert">
        Live history unavailable.{" "}
        <Button onClick={() => query.refetch()}>Refresh</Button>
      </p>
    );
  if (!query.data) return <p role="status">Checking live history…</p>;
  const { active, enabled, planned, failed, run, comparison } = query.data;
  const busy = launch.isPending || active;
  const missing = run?.calls.filter((c) => !c.answer).length ?? 0;
  return (
    <section className="opRule" aria-label="Live comparison">
      <div className="flex gap-3 flex-wrap items-center justify-between">
        <h2>{archive ? "Previous five-case comparison" : "Live comparison"}</h2>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => setArchive(!archive)}
        >
          {archive ? "Latest comparison" : "Original five cases"}
        </Button>
        {archive ? null : enabled ? (
          <Button disabled={busy} onClick={() => launch.mutate()}>
            {busy ? "Comparing…" : "Run both profiles · " + planned + " calls"}
          </Button>
        ) : (
          <span>Connect a reviewer to run live</span>
        )}
      </div>
      <p className="muted">
        {archive
          ? "Historical scoring · B02-v2 used a provisional day-7 reference."
          : "B02-v2 to v5 · Two blind passes per profile. Three policy readings. The last eligible day needs explicit support."}
      </p>
      {archive && !run && <p>No five-case comparison has been saved.</p>}
      {launch.error && <p role="alert">{launch.error.message}</p>}
      {busy && (
        <div role="status">
          <progress
            className="w-full mt-3 accent-teal-700"
            value={launch.isPending ? 0 : (run?.calls.length ?? 0)}
            max={planned}
          />
          {launch.isPending
            ? "Starting…"
            : (run?.calls.length ?? 0) + " of " + planned + " calls recorded"}
        </div>
      )}
      {failed && (
        <p role="alert">
          Could not save this comparison. Check the last recorded call.
        </p>
      )}
      {run && !busy && !comparison && (
        <p role="alert">
          Comparison unavailable · {run.calls.length} of {run.planned} calls
          recorded · {missing} invalid.{" "}
          {run.stopped ?? "Check for missing evidence or a changed protocol."}
        </p>
      )}
      {comparison && run && !busy && (
        <>
          {run.endpoints && (
            <p className="text-amber-800">
              <b>Policy decision needed for B02-v2 and v5</b> · Can a customer
              still return an order on 2 July if it arrived on 25 June? Version
              3 explicitly allows it. Version 4 ends on 1 July. The original
              policy remains unresolved.
            </p>
          )}
          {run.recovery && (
            <p role="status">
              Retried {run.recovery.failures.length} incomplete reply checks.
              Calls include the original attempts. Token totals include only
              reported usage. Elapsed time includes the gap before retry.
            </p>
          )}
          <p>
            Recorded{" "}
            {new Date(run.recovery?.started ?? run.started).toLocaleString()} ·{" "}
            {seconds(comparison.elapsedMs)} elapsed. The offline checks are
            comparison references. They have no human approval.
          </p>
          <div className="opScroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Profile",
                    "Matches",
                    "Failed checks",
                    "Pending",
                    "Policy questions",
                    "Pass disagreements",
                    "Rule challenges",
                    "Calls",
                    "Tokens",
                    "Setup tokens",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => {
                  const m = comparison[p].metrics;
                  return (
                    <tr key={p}>
                      <th>{p}</th>
                      <td>
                        {m.matches}/{m.checks}
                      </td>
                      <td>{m.failed}</td>
                      <td>{m.pending}</td>
                      <td>{m.questions}</td>
                      <td>{m.splits}</td>
                      <td>{m.challenges}</td>
                      <td>{m.attempts}</td>
                      <td>{m.tokens.toLocaleString()}</td>
                      <td>{m.setupTokens.toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <details>
            <summary>What changed when the shared reading was applied?</summary>
            <p>
              Offline replay holds each pair of live reviews fixed and switches
              only the policy check. No extra calls.
            </p>
            {comparison.replay.map((r) => (
              <div key={r.profile}>
                <p>
                  <b>{r.profile} reviews</b> · {r.without} matches without the
                  reading · {r.withRule} with it
                </p>
                {r.changed.length === 0 ? (
                  <p>No judgments changed.</p>
                ) : (
                  r.changed.map((c) => (
                    <p key={c.test + c.key}>
                      {c.test} · {labels[c.key]} · {c.from} → {c.to} · offline
                      reference {c.control}
                    </p>
                  ))
                )}
              </div>
            ))}
          </details>
          <details>
            <summary>
              Compare all {run.endpoints ? "four" : "five"} cases and reviewer
              reasoning
            </summary>
            <p>
              Matches include matching deferrals. Failures are proposed findings
              about the assertion or response. Pass disagreements count
              differences between reviewers A and B before resolution.
            </p>
            {profiles.map((p) => {
              const m = comparison[p].metrics;
              return (
                <p key={p}>
                  <b>{p}</b> · {m.rawMatches}/{2 * m.checks} raw matches ·{" "}
                  {m.falsePass} passes against offline failures · {m.falseFail}{" "}
                  failures against offline passes · {m.overreach} decisions on
                  unresolved checks · {m.extraHolds} extra deferrals ·{" "}
                  {seconds(m.callMs)} summed call time including{" "}
                  {seconds(m.queueMs)} queue time
                </p>
              );
            })}
            {comparison.OP1a.rows.map((row, i) => {
              const other = comparison.OP2a.rows[i];
              const sample = run.fixtures[i];
              return (
                <details key={row.id}>
                  <summary>
                    {row.id} ·{" "}
                    {
                      row.checks.filter(
                        (c, n) => c.grade !== other.checks[n].grade,
                      ).length
                    }{" "}
                    profile differences
                  </summary>
                  {!run.endpoints && row.id === "B02-v2" && (
                    <p className="text-amber-800">
                      Review the endpoint. The offline reference includes day 7.
                      The policy names the first day but leaves the last
                      eligible date implicit.
                    </p>
                  )}
                  {row.frozen && (
                    <>
                      <p>
                        Delivery day {row.frozen.first} · Requested on day{" "}
                        {row.frozen.elapsed} ·{" "}
                        {row.frozen.last === null
                          ? "Last eligible day unresolved. Ask the policy owner whether day 7 is included."
                          : "Eligible through day " +
                            row.frozen.last +
                            " inclusive."}
                      </p>
                      {[row, other].map((item, n) => (
                        <p key={n}>
                          <b>{profiles[n]}</b> · {item.expected} ·{" "}
                          {item.conflicts.join(" ") ||
                            "No consistency conflicts."}
                        </p>
                      ))}
                    </>
                  )}
                  <p>
                    {sample.source.text} Delivered {sample.delivered}.{" "}
                    {sample.request}
                  </p>
                  <p>
                    Proposed assertion · {sample.proposed}. Reply ·{" "}
                    {sample.reply.decision} · {sample.reply.grounding}{" "}
                    {sample.reply.message}
                  </p>
                  <div className="opScroll">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Check",
                            "Offline",
                            "OP1a A / B",
                            "OP1a final",
                            "OP2a A / B",
                            "OP2a final",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {row.checks.map((c, n) => {
                          const d = other.checks[n];
                          return (
                            <tr key={c.key}>
                              <th>{labels[c.key]}</th>
                              <td>{c.control}</td>
                              <td>
                                {c.A} / {c.B}
                              </td>
                              <td data-grade={c.grade}>{c.grade}</td>
                              <td>
                                {d.A} / {d.B}
                              </td>
                              <td data-grade={d.grade}>{d.grade}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {other.challenge && (
                    <p>
                      Shared interpretation challenged. Dependent judgments
                      held.
                    </p>
                  )}
                  {run.calls
                    .filter((c) =>
                      c.stage === "policy"
                        ? c.scope === other.scope
                        : c.test === row.id,
                    )
                    .sort((a, b) => a.index - b.index)
                    .map((c) => (
                      <p key={c.index}>
                        <b>
                          {c.profile} {c.pass} · {c.stage}
                        </b>{" "}
                        · {c.answer?.reason}
                      </p>
                    ))}
                </details>
              );
            })}
          </details>
        </>
      )}
      {run && !busy && (
        <details>
          <summary>Run evidence and usage</summary>
          <pre>{JSON.stringify(run, null, 2)}</pre>
        </details>
      )}
    </section>
  );
}
