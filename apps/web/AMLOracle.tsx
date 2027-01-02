import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { AMLResults } from "../../packages/reporting/aml.ts";
import type { AMLPair } from "../../packages/projects/aml.ts";
import { Meter } from "./Activity.tsx";
import "./aml-oracle.css";

type Item = AMLResults["items"][number];
type Stage = "expectation" | "execution";
type Arm = Item["rows"][number]["checks"][number];
const stateText = {
  waiting: "Queued behind Inventory",
  offline: "Awaiting Oracle run",
  blocked: "Queue paused · check the upstream job",
  running: "Blind reviews underway",
  complete: "Blind reviews complete",
  failed: "Review failed",
  interrupted: "Review interrupted",
};
const label = (grade: string) =>
  grade === "PASS" ? "Pass" : grade === "FAIL" ? "Fail" : "Unresolved";
function Readings({ arms }: { arms: Arm[] }) {
  return (
    <div className="aml-readings">
      {arms.map((a) => (
        <div key={a.profile + a.stage + a.pass}>
          <strong>
            {a.profile} · {a.pass ?? "Policy consistency"} · {label(a.grade)}
          </strong>
          <p>{a.reason}</p>
          {a.evidenceIssues?.map((issue) => (
            <b key={issue}>{issue}</b>
          ))}
          {a.citationGap && !a.evidenceIssues?.length && (
            <b>Incomplete or invalid evidence references</b>
          )}
          {a.citations.length > 0 && (
            <small>Evidence · {a.citations.join(", ")}</small>
          )}
        </div>
      ))}
    </div>
  );
}
function Approve({
  item,
  pair,
  names,
  stage,
}: {
  item: Item;
  pair: AMLPair;
  names: Map<string, string>;
  stage: Stage;
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [show, setShow] = useState(false);
  const client = useQueryClient();
  const first = stage === "expectation";
  const flagged = (row: Item["rows"][number]) =>
    first ? row.challenge : row.disputed;
  const grades = item.rows.map(
    (r, i) =>
      choices[r.alias] ?? (flagged(r) ? "" : first ? "PASS" : r.audit.status),
  );
  const resolved = Object.keys(choices).filter((a) => choices[a]);
  const submit = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/aml/" + item.key + "/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: stage,
          pin: first ? item.expectationPin : item.executionPin,
          grades,
          resolved,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message);
      return body as AMLResults;
    },
    onSuccess: (data) => {
      client.setQueryData(["aml", "oracle-results"], data);
    },
  });
  const flags = item.rows.filter(flagged).length;
  const remaining = grades.filter((x) => !x).length;
  return (
    <div className="aml-stage">
      <h3>
        {first
          ? "Do these checks reflect the policy?"
          : "Did the investigator meet each check?"}
        <small>
          {remaining
            ? remaining +
              (remaining === 1 ? " decision needed" : " decisions needed")
            : "Ready for approval"}
        </small>
      </h3>
      <p>
        {first
          ? "Approval covers " +
            item.group.map((k) => names.get(k) ?? k).join(", ") +
            "."
          : "This approval applies only to the selected simulated investigation."}
      </p>
      {first ? (
        <ul className="aml-checks">
          {item.rows.map(
            (r) => !flagged(r) && <li key={r.alias}>{r.requirement}</li>,
          )}
        </ul>
      ) : (
        <p>
          {item.rows
            .map(
              (r, i) =>
                pair.histories[2].findings[i].label +
                " · " +
                (grades[i] ? label(grades[i]) : "Decide"),
            )
            .join(" / ")}
        </p>
      )}
      {!flags && (
        <p>
          {first
            ? "Both profiles support all four checks."
            : "Both profiles agree with the provisional audit."}
        </p>
      )}
      {item.rows.map((r, i) => {
        const arms = first ? r.checks : r.readings;
        if (!show && !flagged(r)) return null;
        const id = r.alias;
        const exception = arms.find(
          (a) =>
            a.citationGap ||
            a.dependencyConflict ||
            a.grade !== (first ? "PASS" : r.audit.status),
        );
        return (
          <section key={id} className={flagged(r) ? "aml-flag" : "aml-agree"}>
            <b>{pair.histories[2].findings[i].label}</b>
            <p>{r.requirement}</p>
            {exception && (
              <p>
                <strong>
                  {exception.profile} · {exception.pass ?? "Policy consistency"}{" "}
                  · {label(exception.grade)}
                </strong>{" "}
                {exception.reason}
              </p>
            )}
            {exception?.evidenceIssues?.map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
            {!exception?.evidenceIssues?.length &&
              arms.some((a) => a.citationGap) && (
                <p>
                  The reviewer did not provide a complete set of valid evidence
                  references.
                </p>
              )}
            {!first && (
              <p>
                Audit · {label(r.audit.status)}. {r.audit.reason}
              </p>
            )}
            <label>
              {first ? "Expectation" : "Your judgment"}{" "}
              <select
                disabled={submit.isPending}
                aria-label={stage + " " + id}
                value={grades[i]}
                onChange={(e) =>
                  setChoices({ ...choices, [id]: e.target.value })
                }
              >
                <option value="">Leave open</option>
                <option value="PASS">
                  {first ? "Keep this check" : "Pass"}
                </option>
                {!first && (
                  <>
                    <option value="FAIL">Fail</option>
                    <option value="UNRESOLVED">Insufficient evidence</option>
                  </>
                )}
              </select>
            </label>
          </section>
        );
      })}
      <div className="aml-buttons">
        {flags < 4 && (
          <button type="button" onClick={() => setShow(!show)}>
            {show ? "Hide agreed checks" : "Review agreed checks"}
          </button>
        )}
        <button
          type="button"
          className="aml-save"
          disabled={!!remaining || submit.isPending}
          onClick={() => submit.mutate()}
        >
          {submit.isPending
            ? "Saving…"
            : first
              ? "Approve expectations"
              : "Approve execution"}
        </button>
      </div>
      {submit.error && <p role="alert">{submit.error.message}</p>}
    </div>
  );
}
export function useOracleResults() {
  return useQuery({
    queryKey: ["aml", "oracle-results"],
    queryFn: async () => {
      const res = await fetch("/api/aml/oracles");
      if (!res.ok) throw Error("Unable to load AML Oracle progress.");
      return (await res.json()) as AMLResults;
    },
    refetchInterval: (q) => (q.state.data?.state === "complete" ? false : 8000),
  });
}

export function OracleEvidence({
  item,
  data,
}: {
  item: Item;
  data: AMLResults;
}) {
  return (
    <section className="aml-stage">
      <h3>Oracle evidence · Simulated investigator</h3>
      <small>
        {data.completed} of {data.planned} calls ·{" "}
        {data.tokens.toLocaleString()} tokens across all investigations
      </small>
      {item.evidence?.length ? (
        <details>
          <summary>Evidence considered by each reviewer</summary>
          {item.evidence.map((e) => (
            <p key={e.profile + e.pass}>
              {e.profile} · {e.pass} ·{" "}
              {e.complete ? "Complete list" : "Check list"} ·{" "}
              {e.considered.join(", ")}
            </p>
          ))}
        </details>
      ) : null}
      {item.policy && (
        <details>
          <summary>Independent OP2a policy interpretation</summary>
          <p>{item.policy}</p>
        </details>
      )}
      {item.rows.map((r) => (
        <details key={r.alias}>
          <summary>
            {r.alias} · {r.requirement}
          </summary>
          <h4>Expectation readings</h4>
          <Readings arms={r.checks} />
          <h4>Execution readings</h4>
          <Readings arms={r.readings} />
        </details>
      ))}
    </section>
  );
}

function Reason({ pair }: { pair: AMLPair }) {
  const h = pair.histories[2];
  const proof = h.proof as
    | { kind: string; violations: number[]; limit: number; totals?: number[] }
    | undefined;
  const minute = proof?.violations[0];
  const missing = h.inquiries.find((x) => x.result === "missing");
  const issue =
    proof?.kind === "occupancy" && minute !== undefined && proof.totals
      ? "The window starting at minute " +
        minute +
        " used " +
        proof.totals[minute] +
        " crate-minutes, above the limit of " +
        proof.limit +
        ". The investigator skipped the required dispatch check."
      : missing
        ? missing.trigger +
          ". The investigator stopped before checking dispatch."
        : h.findings.find((f) => f.status === "FAIL")?.reason;
  return (
    <p className="aml-reason">
      <strong>Provisional audit · </strong>
      {issue ?? "All four checks passed."}
    </p>
  );
}

export default function AMLOracle({
  data,
  item,
  pair,
  names,
}: {
  data: AMLResults;
  item?: Item;
  pair?: AMLPair;
  names: Map<string, string>;
}) {
  const done = data.state === "complete";
  const held = ["failed", "blocked", "interrupted"].includes(data.state);
  if (!item)
    return (
      <p className="aml-oracle">
        This scenario is outside the current Oracle review. Open Investigate to
        compare the simulated histories.
      </p>
    );
  if (!pair) return null;
  if (item.seal !== pair.histories[2].seal)
    return (
      <p role="alert">
        The reviewed evidence has changed. Reload before approving.
      </p>
    );
  return (
    <section className="aml-oracle">
      {!done ? (
        <>
          <b>{stateText[data.state]} · OP1a and OP2a</b>
          <p role="status">
            {held
              ? "Approval is blocked until the review completes."
              : "No decision needed yet. Approvals open after both blind reviews finish."}
          </p>
          <Meter
            label="Oracle calls"
            done={data.completed}
            total={data.planned}
          />
          {data.problem && <p role="alert">{data.problem}</p>}
          <Reason pair={pair} />
        </>
      ) : item.judgment ? (
        <>
          <b>Approved · No further action required</b>
          <p>
            {item.judgment.grades
              .map(
                (g, i) =>
                  pair.histories[2].findings[i].label + " · " + label(g),
              )
              .join(" / ")}
          </p>
        </>
      ) : (
        <>
          {item.approved && <Reason pair={pair} />}
          <Approve
            key={item.approved ? item.executionPin : item.expectationPin}
            item={item}
            pair={pair}
            names={names}
            stage={item.approved ? "execution" : "expectation"}
          />
        </>
      )}
    </section>
  );
}
