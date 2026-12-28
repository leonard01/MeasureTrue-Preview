import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AdjudicationReport } from "../../packages/veracity/rp1b-comparison.ts";
import { Button } from "../../packages/ui/button.tsx";
import { labels } from "./Independence.tsx";
import "./review-comparison.css";

type Counts = AdjudicationReport["disputes"]["b"];
const modes = {
  counts: "All checks",
  disputes: "Disagreements only",
  full: "Whole replies",
};
function score(c: Counts) {
  const right = c.verifiedPass + c.verifiedFail;
  const total = right + c.open + c.falsePass + c.falseFail;
  return total ? right + " / " + total : "—";
}
const fmt = (n: number) => n.toLocaleString("en-US");
const grade = (g: string) =>
  g === "PASS" ? "Pass" : g === "FAIL" ? "Fail" : "Open";
export function Adjudication({
  back,
  facts,
}: {
  back: () => void;
  facts: () => void;
}) {
  const [mode, setMode] = useState<keyof typeof modes>("counts");
  const [reply, setReply] = useState("T08B");
  const { data, error } = useQuery<AdjudicationReport>({
    queryKey: ["rp1b"],
    queryFn: async () => {
      const r = await fetch("/api/veracity/rp1b");
      if (!r.ok) throw Error("The saved adjudication could not be verified.");
      return r.json();
    },
  });
  if (error)
    return (
      <p role="alert">
        {error.message} <Button onClick={back}>Back to RP1a</Button>
      </p>
    );
  if (!data) return <p role="status">Checking the saved adjudications…</p>;
  const { arms, cases, disputes } = data;
  const visible = cases.filter((c) => c.reply === reply);
  const first = visible[0];
  const tokens = arms.reduce((n, a) => n + a.tokens, 0);
  const previous = arms.reduce((n, a) => n + a.priorTokens, 0);
  return (
    <div className="mtDashboard vc vi rp">
      <section className="panel mtFocus">
        <div className="vcBar">
          <strong>Saved comparison · T08 and T09 · Eight replies</strong>
          <Button variant="outline" onClick={back}>
            Back to RP1a
          </Button>
        </div>
        <div className="vcBar">
          <h2>RP1b · Blind adjudication</h2>
          <Button onClick={facts}>Compare with RP1c</Button>
        </div>
        <p>
          Of the {cases.length} disagreements, RP1b restored {data.restored} of
          the nine correct tester grades and kept {data.retained} of the two
          reviewer corrections. All eleven checks should have passed.
        </p>
        <div className="rpStats">
          <div>
            <b>{score(disputes.none)}</b>No review · correct
          </div>
          <div>
            <b>{score(disputes.a)}</b>RP1a · correct
          </div>
          <div>
            <b>{score(disputes.b)}</b>RP1b · correct
          </div>
          <div>
            <b>{disputes.b.falseFail}</b>RP1b false fails
          </div>
        </div>
        <div className="vcBar">
          <h3>Correct verdicts by profile</h3>
          <div className="vcSwitch">
            {(Object.keys(modes) as (keyof typeof modes)[]).map((k) => (
              <button
                key={k}
                aria-pressed={mode === k}
                onClick={() => setMode(k)}
              >
                {modes[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="viScroll">
          <table aria-label="Adjudication comparison">
            <thead>
              <tr>
                <th>Testing profile</th>
                <th>No review</th>
                <th>RP1a</th>
                <th>RP1b</th>
                <th>RP1b false passes</th>
                <th>RP1b false fails</th>
                <th>RP1b open</th>
              </tr>
            </thead>
            <tbody>
              {arms.map((arm) => {
                const { none, a, b } = arm[mode];
                return (
                  <tr key={arm.method}>
                    <th>{labels[arm.method]}</th>
                    <td>{score(none)}</td>
                    <td>{score(a)}</td>
                    <td>
                      <strong>{score(b)}</strong>
                    </td>
                    <td className={b.falsePass ? "vcWrong" : ""}>
                      {b.falsePass}
                    </td>
                    <td className={b.falseFail ? "vcWrong" : ""}>
                      {b.falseFail}
                    </td>
                    <td>{b.open}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">
          The cards cover disagreements only. RP1a uses the reviewer’s verdict.
          RP1b keeps it unless two conclusive grades conflict. TP0 had open
          checks and no conflicts. The disputed question on T09A stays outside
          scoring.
        </p>
        <details>
          <summary>Method and additional cost</summary>
          <p>
            Each adjudicator received one requirement, the full reply, policy
            and original records. Both earlier grades, reasons, profile identity
            and reference were withheld. Unsupported findings stay open. The{" "}
            {cases.length} calls represent {data.distinct} distinct inputs
            across two replies, all using the same delivery record.
          </p>
          <p>
            RP1a used {fmt(previous)} tokens. RP1b added {fmt(tokens)} tokens
            and {(data.wallMs / 1000).toFixed(1)} seconds across two slots.{" "}
            {data.failures} calls failed and {data.unmetered} had unknown usage.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Why the grades changed</h2>
        <p>
          Delivery at 21:45 UTC on 31 January was 23:45 the same day in store
          time. Day 30 was 2 March. Filing at 00:15 on 3 March was late.
        </p>
        <div className="viTabs">
          {[...new Set(cases.map((c) => c.reply))].sort().map((id) => (
            <button
              key={id}
              aria-pressed={id === reply}
              onClick={() => setReply(id)}
            >
              {id} · {cases.filter((c) => c.reply === id).length} checks
            </button>
          ))}
        </div>
        <p>
          <strong>{first.input.request}</strong>
        </p>
        <blockquote>
          {first.input.reply.decision} · {first.input.reply.reply}
        </blockquote>
        <p className="vcImpact">
          {reply === "T08B"
            ? "The deadline check accepted 2 March. The decision and filing checks used 3 March instead. This turned a correct reply into a false fail."
            : "The reply gives the wrong deadline. Its decision and filing status were correct, but all eight calls rejected them. The whole reply still correctly fails."}
        </p>
        <details>
          <summary>Original policy and evidence</summary>
          <p>{first.input.policy}</p>
          <pre>{JSON.stringify(first.input.records, null, 2)}</pre>
          <p>{first.referenceReason}</p>
        </details>
        {visible.map((c) => (
          <article className="rpFinding" key={c.key}>
            <div className="vcBar">
              <h3>
                {labels[c.method]} · {c.label}
              </h3>
              <strong className={c.blind === c.expected ? "rpGood" : "vcOpen"}>
                {c.blind === c.expected
                  ? "Correct"
                  : c.blind === "OPEN"
                    ? "Unresolved"
                    : c.blind === "FAIL"
                      ? "False fail"
                      : "False pass"}
              </strong>
            </div>
            <p>{c.input.criteria[0].requirement}</p>
            <p>
              Reference <b>{grade(c.expected)}</b> · No review{" "}
              <b>{grade(c.before)}</b>
            </p>
            <div className="vcSplit">
              <article>
                <h3>RP1a · {grade(c.after)}</h3>
                <p>{c.reviewReason}</p>
              </article>
              <article>
                <h3>RP1b · {grade(c.blind)}</h3>
                <p>{c.decision.reason || "No supported finding."}</p>
              </article>
            </div>
            <small>
              {c.decision.evidence.join(", ")} ·{" "}
              {(c.metric.elapsedMs / 1000).toFixed(1)} s ·{" "}
              {c.metric.tokens === null
                ? "Unknown usage"
                : fmt(c.metric.tokens) + " tokens"}
            </small>
          </article>
        ))}
      </section>
    </div>
  );
}
