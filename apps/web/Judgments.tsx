import type { ReactNode } from "react";
import type { Assumption } from "../../packages/contracts/blind.ts";
import { options } from "../../packages/contracts/index.ts";
import { Assumptions } from "./Evidence.tsx";
import "./judgments.css";

type Position = {
  source: string;
  value: string;
  reason?: string;
  assumptions?: Assumption[];
};
const answerLabel = (value: string) => options[value] ?? value;
export function groupAnswers(positions: Position[], choices: string[] = []) {
  const values = [...new Set([...positions.map((p) => p.value), ...choices])];
  return values.map((value) => {
    const members = positions.filter((p) => p.value === value);
    const names = members.map((m) => m.source);
    const sources =
      names.includes("Reviewer A") && names.includes("Reviewer B")
        ? [
            ...names.filter((n) => n !== "Reviewer A" && n !== "Reviewer B"),
            "Reviewers A and B",
          ].join(" + ")
        : names.join(" + ");
    return { value, members, sources };
  });
}
export function Judgments({
  positions,
  choices,
  action,
}: {
  positions: Position[];
  choices?: string[];
  action?: (v: string) => ReactNode;
}) {
  return (
    <div className="judgments">
      {groupAnswers(positions, choices).map(({ value, members, sources }) => {
        const missing = members.some((m) =>
          m.assumptions?.some((a) => !a.evidence.length),
        );
        return (
          <div className="judgment" key={value}>
            <div className="judgmentLine">
              <div className="judgmentValue">
                <strong>{answerLabel(value)}</strong>
                <span>{sources || "Human ruling only"}</span>
              </div>
              {action?.(value)}
            </div>
            {members.length > 0 && (
              <details open={missing || value === "UNCERTAIN"}>
                <summary>
                  {missing ? "Missing evidence" : "Reasoning"}
                  {members.length > 1 ? " (" + members.length + ")" : ""}
                </summary>
                {members.map((m) => (
                  <div key={m.source} className="judgmentReason">
                    <b>{m.source}</b>
                    <p>{m.reason}</p>
                    <Assumptions items={m.assumptions} />
                  </div>
                ))}
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
