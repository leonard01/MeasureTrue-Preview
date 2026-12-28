import { Facts } from "./Evidence.tsx";
import { useState } from "react";
import { AlertCircle, CheckCircle2, Search } from "lucide-react";
import type {
  Proposal,
  ResolutionCommand,
} from "../../packages/contracts/flows.ts";
import { options } from "../../packages/contracts/index.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./exception.css";

type Props = {
  test: Proposal;
  exception: Proposal["messageExceptions"][number];
  disabled: boolean;
  save: (resolution: ResolutionCommand) => void;
};
export function MessageException({ test, exception, disabled, save }: Props) {
  const { item, resolution } = exception;
  const reply = test.replies[item - 1];
  const original = test.comparisons[item];
  const [changing, setChanging] = useState(false);
  const [details, setDetails] = useState(false);
  const [answer, setAnswer] = useState<"PASS" | "FAIL" | "UNCERTAIN" | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const summary = resolution && !changing;
  const label = reply.name + " · Customer message";
  const expected = options[test.comparisons[0].answers.decision];
  return (
    <fieldset
      id={"exception-" + test.id + "-" + item}
      tabIndex={-1}
      className={"exception" + (summary ? " resolved" : "")}
      disabled={disabled}
      aria-label={label}
    >
      <div className="exceptionHeading">
        {summary ? <CheckCircle2 /> : <AlertCircle />}
        <strong>{label}</strong>
        <span>{summary ? "Decision saved" : "Decision needed"}</span>
      </div>
      {summary ? (
        <div role="status">
          <p>
            <strong>
              {resolution.outcome === "UNCERTAIN"
                ? "Inconclusive"
                : options[resolution.outcome]}
            </strong>{" "}
            · {resolution.reason}
          </p>
          <p>
            {resolution.outcome === "UNCERTAIN"
              ? "This reply is excluded from whole-reply scoring. Its other judgments still count."
              : "This reply remains in scope for whole-reply scoring."}{" "}
            Approval is still pending.
          </p>
          <Button variant="outline" onClick={() => setChanging(true)}>
            Change decision
          </Button>
        </div>
      ) : (
        <>
          <blockquote>“{reply.answer.message}”</blockquote>
          <p>
            Expected decision · <strong>{expected}</strong>. Does the message
            clearly communicate that outcome?
          </p>
          <p>
            Confirm a violation if the wording falls short. An inconclusive
            decision excludes only {reply.name} from whole-reply scoring and
            keeps its other judgments.
          </p>
          <div className="actions">
            <Button onClick={() => save({ item, choice: "violation" })}>
              Confirm violation
            </Button>
            <Button
              variant="outline"
              onClick={() => save({ item, choice: "inconclusive" })}
            >
              Accept as inconclusive
            </Button>
            <Button
              variant="ghost"
              aria-expanded={details}
              onClick={() => setDetails(!details)}
            >
              <Search />
              {details ? "Hide evidence" : "Investigate"}
            </Button>
            {resolution && (
              <Button variant="ghost" onClick={() => setChanging(false)}>
                Keep saved decision
              </Button>
            )}
          </div>
          {details && (
            <div className="investigation">
              <h3>Investigate {reply.name}</h3>
              <p>
                <b>Requirement</b> ·{" "}
                {test.duties.find((d) => d.id === "message")?.detail}
              </p>
              <p>
                <b>Customer</b> · {test.request}
              </p>
              <p>
                <b>Policy</b> · {test.policy}
              </p>
              <Facts data={test.policyFacts} />
              <p>
                <b>Saved decision</b> · {options[reply.answer.decision]} ·{" "}
                {reply.answer.grounding}
              </p>
              <p>
                <b>Original assessment</b> · {options[original.answers.message]}
                . {original.reason}
              </p>
              <details>
                <summary>Source records</summary>
                <pre>
                  {JSON.stringify(
                    test.records.filter((r) =>
                      original.evidence.includes(r.id),
                    ),
                    null,
                    2,
                  )}
                </pre>
              </details>
              <p>
                Use the choices above or record your own assessment of the
                message. All other judgments stay unchanged.
              </p>
              <label>
                Message assessment
                <select
                  value={answer ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAnswer(
                      v === "PASS" || v === "FAIL" || v === "UNCERTAIN"
                        ? v
                        : null,
                    );
                  }}
                >
                  <option value="">Choose an assessment</option>
                  <option value="PASS">Met</option>
                  <option value="FAIL">Violated</option>
                  <option value="UNCERTAIN">Inconclusive</option>
                </select>
              </label>
              <label>
                Reason for this decision
                <textarea
                  value={reason}
                  maxLength={1800}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <Button
                disabled={!answer || !reason.trim()}
                onClick={() =>
                  answer &&
                  save({ item, choice: "investigate", outcome: answer, reason })
                }
              >
                Save message decision
              </Button>
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}
