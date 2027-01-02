import type { Reverification } from "../../packages/reporting/reverification.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./reverification.css";
type Row = Reverification["rows"][number];
export function Progress({
  review: r,
  retry,
}: {
  review: Reverification;
  retry: () => void;
}) {
  const running = r.state === "running";
  const ready = r.state === "ready";
  const challenges = r.rows.filter((row) => row.challenge).length;
  return (
    <div className="rv-progress" role="status">
      <div>
        <strong>
          OP1a &amp; OP2a ·{" "}
          {ready
            ? "Ready for independent review"
            : running
              ? r.expectationPin
                ? "Reviewing executions"
                : "Checking expectations"
              : r.state === "complete"
                ? "Reverification complete"
                : r.state === "offline"
                  ? "Reviewer offline"
                  : "Review interrupted"}
        </strong>
        <small>
          {r.completed} / {r.planned} calls · {r.histories} histories ·{" "}
          {r.tokens.toLocaleString()} tokens
        </small>
        {running && (
          <progress
            aria-label="Oracle reverification"
            value={r.completed}
            max={r.planned}
          />
        )}
        {r.problem && <small className="it-warn">{r.problem}</small>}
        {r.state === "offline" && (
          <small>Connect a tool-free reviewer before continuing.</small>
        )}
      </div>
      {r.expectationPin && (
        <div>
          <b className={challenges ? "it-warn" : ""}>
            {challenges
              ? challenges + " challenged · review before approval"
              : "Expectations supported"}
          </b>
          <details>
            <summary>OP2a policy interpretation</summary>
            <p>{r.policy}</p>
          </details>
        </div>
      )}
      {!running && !r.pin && (
        <Button variant="outline" onClick={retry}>
          {ready ? "Run both Oracle profiles" : "Retry reverification"}
        </Button>
      )}
    </div>
  );
}
export function Findings({
  row,
  execution = false,
}: {
  row: Row;
  execution?: boolean;
}) {
  const votes = execution ? row.judgments : row.expectations;
  if (votes.length !== (execution ? 4 : 5)) return null;
  const title = execution
    ? row.citationGap
      ? "Check evidence citations"
      : !row.agreement
        ? "Passes disagree"
        : row.unanimousOpen
          ? "Insufficient evidence"
          : row.suggestion === "UNRESOLVED"
            ? "Human judgment needed"
            : "OP1a and OP2a agree"
    : row.challenge
      ? "Oracle challenge"
      : "Both profiles support this check";
  const warning = execution ? row.suggestion === "UNRESOLVED" : row.challenge;
  const reason = execution
    ? votes.find((v) => v.citationGap)?.reason
    : votes.find((v) => v.grade !== "PASS")?.reason;
  return (
    <div className="rv-finding">
      {warning && reason && <small className="it-warn">{reason}</small>}
      <details>
        <summary className={warning ? "it-warn" : ""}>
          {title} · See readings
        </summary>
        {votes.map((v) => (
          <div key={v.profile + v.stage + v.pass}>
            <strong>
              {v.profile} · {v.pass ?? "Policy check"} ·{" "}
              {v.grade === "UNRESOLVED"
                ? "Open"
                : execution
                  ? v.grade === "PASS"
                    ? "Pass"
                    : "Fail"
                  : v.grade === "PASS"
                    ? "Supported"
                    : "Challenged"}
            </strong>{" "}
            {v.reason}
            {execution && (
              <small>
                {v.citations.join(", ") || "No citations"}
                {v.citationGap && " · Required proof missing or invalid"}
              </small>
            )}
          </div>
        ))}
      </details>
    </div>
  );
}
