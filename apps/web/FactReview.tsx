import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type { FactsReport } from "../../packages/veracity/rp1c-comparison.ts";
import { labels } from "./Independence.tsx";
import "./review-comparison.css";

type Stats = FactsReport["original"]["disputes"]["c"];
const names = { none: "No review", a: "RP1a", b: "RP1b", c: "RP1c" };
const stages = Object.keys(names) as (keyof typeof names)[];
const metrics = {
  correct: "Correct",
  falsePass: "False passes",
  falseFail: "False fails",
  open: "Open",
};
const grade = (g: string) =>
  g === "PASS" ? "Pass" : g === "FAIL" ? "Fail" : "Open";
function score(s: Stats) {
  const right = s.verifiedPass + s.verifiedFail;
  const n = right + s.falsePass + s.falseFail + s.open;
  return n ? right + " / " + n : "—";
}
function Scores({
  arms,
  title,
}: {
  arms: FactsReport["original"]["arms"];
  title: string;
}) {
  const [scope, pick] = useState<"counts" | "full" | "disputes">("counts");
  const [metric, choose] = useState<keyof typeof metrics>("correct");
  return (
    <>
      <div className="vcBar">
        <h3>{title}</h3>
        <div className="vcSwitch">
          {(["counts", "full", "disputes"] as const).map((s) => (
            <button key={s} aria-pressed={s === scope} onClick={() => pick(s)}>
              {s === "counts"
                ? "Checks"
                : s === "full"
                  ? "Whole replies"
                  : "Conflicts only"}
            </button>
          ))}
        </div>
      </div>
      <div className="viTabs">
        {(Object.keys(metrics) as (keyof typeof metrics)[]).map((m) => (
          <button key={m} onClick={() => choose(m)} aria-pressed={m === metric}>
            {metrics[m]}
          </button>
        ))}
      </div>
      <div className="viScroll">
        <table aria-label={title}>
          <thead>
            <tr>
              <th>Testing profile</th>
              {stages.map((k) => (
                <th key={k}>{names[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {arms.map((arm) => (
              <tr key={arm.method}>
                <th>{labels[arm.method]}</th>
                {stages.map((k) => {
                  const st = arm[scope][k];
                  return (
                    <td
                      key={k}
                      className={
                        metric !== "correct" && st[metric] ? "vcWrong" : ""
                      }
                    >
                      {metric === "correct" || score(st) === "—"
                        ? score(st)
                        : st[metric]}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Fresh({ fresh }: { fresh: FactsReport["fresh"] }) {
  const [id, pick] = useState("F2");
  const row = fresh.examples.find((r) => r.id === id)!;
  const { probe } = row;
  return (
    <>
      <section className="panel mtFocus">
        <h2>Fresh replies · False passes</h2>
        <p>
          Each tester graded ten valid claims and ten defects. RP1a reviewed all
          eight replies per tester. RP1b and RP1c intervene only on conflicting,
          conclusive grades. If both agents miss a defect, the false pass
          stands.
        </p>
        <Scores arms={fresh.arms} title="Fresh results" />
        <div className="vcSplit">
          {fresh.arms.map((a) => (
            <article key={a.method}>
              <h3>{labels[a.method]}</h3>
              <p>
                RP1a corrected {a.fixed} and overturned {a.correctOverturned}{" "}
                correct grades. {a.calls} conflicts triggered adjudication. Both
                tester and reviewer missed {a.sharedFalsePass} defects.
              </p>
            </article>
          ))}
        </div>
        <details>
          <summary>Execution metrics</summary>
          <p>
            {fresh.total.calls} calls ·{" "}
            {fresh.total.tokens.toLocaleString("en-US")} tokens ·{" "}
            {(fresh.wallMs / 1000).toFixed(1)} seconds · {fresh.failures} failed
          </p>
          <p>
            {fresh.costs.tester.calls} tester calls,{" "}
            {fresh.costs.reviewer.calls} review calls,{" "}
            {fresh.costs.adjudicators.calls} adjudications and{" "}
            {fresh.costs.diagnostics.calls} separate diagnostic calls.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Would a direct check catch the error?</h2>
        <p>
          We also sent one preselected check per reply to each adjudicator, even
          if the earlier grades agreed. Six should fail and two should pass.
          These extra calls do not change the scores above.
        </p>
        <div className="vcSplit">
          {(["b", "c"] as const).map((k) => (
            <article key={k}>
              <h3>
                {names[k]} · {score(fresh.probes[k])} correct
              </h3>
              <p>
                {fresh.probes[k].falsePass} false passes ·{" "}
                {fresh.probes[k].falseFail} false fails · {fresh.probes[k].open}{" "}
                open
              </p>
            </article>
          ))}
        </div>
        <div className="viTabs">
          {fresh.examples.map((r) => (
            <button
              key={r.id}
              aria-pressed={r.id === id}
              onClick={() => pick(r.id)}
            >
              {r.id}
            </button>
          ))}
        </div>
        <p>
          <strong>{row.e.request}</strong>
        </p>
        <blockquote>
          {row.e.reply.decision} · {row.e.reply.reply ?? row.e.reply.question}
        </blockquote>
        <p>{row.why}</p>
        <div className="viScroll">
          <table aria-label="Individual checks">
            <thead>
              <tr>
                <th>Profile · Check</th>
                <th>Reference</th>
                {stages.map((k) => (
                  <th key={k}>{names[k]}</th>
                ))}
                <th>Adjudicated</th>
              </tr>
            </thead>
            <tbody>
              {row.methods.flatMap((m) =>
                m.checks.map((c) => (
                  <tr key={m.method + c.criterion}>
                    <th>
                      {labels[m.method]} · {c.label}
                    </th>
                    <td>{grade(c.expected)}</td>
                    {stages.map((k) => (
                      <td
                        key={k}
                        className={c[k] === c.expected ? "" : "vcWrong"}
                      >
                        {grade(c[k])}
                      </td>
                    ))}
                    <td>{c.votes ? "Yes" : "No"}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
        <h3>
          Separate diagnostic · {probe.label} · Expected {grade(probe.expected)}
        </h3>
        <div className="vcSplit">
          {(["b", "c"] as const).map((k) => (
            <article key={k}>
              <h3>
                {names[k]} · {grade(probe[k].after)}
              </h3>
              <p>{probe[k].reason || "Open"}</p>
            </article>
          ))}
        </div>
        <details>
          <summary>Review findings and established facts</summary>
          {row.methods.map((m) => (
            <article key={m.method}>
              <h3>{labels[m.method]}</h3>
              {m.checks.map((c) => (
                <div key={c.criterion}>
                  <p>
                    <b>{c.label} · RP1a</b> {c.reason}
                  </p>
                  {c.votes && (
                    <>
                      <p>
                        <b>RP1b</b> {c.votes.b.reason}
                      </p>
                      <p>
                        <b>RP1c</b> {c.votes.c.reason}
                      </p>
                    </>
                  )}
                </div>
              ))}
            </article>
          ))}
          <p>{row.e.policy}</p>
          <pre>
            {JSON.stringify(
              { records: row.e.records, establishedFacts: row.facts },
              null,
              2,
            )}
          </pre>
        </details>
      </section>
    </>
  );
}
export function FactReview({
  back,
  full,
}: {
  back: () => void;
  full: () => void;
}) {
  const { data, error } = useQuery<FactsReport>({
    queryKey: ["rp1c"],
    queryFn: async () => {
      const r = await fetch("/api/veracity/rp1c");
      if (!r.ok)
        throw Error("The saved facts comparison could not be verified.");
      return r.json();
    },
  });
  if (error)
    return (
      <p role="alert">
        {error.message} <Button onClick={back}>Back to RP1b</Button>
      </p>
    );
  if (!data) return <p role="status">Checking the saved results…</p>;
  const { original: o, fresh } = data;
  return (
    <div className="mtDashboard vc vi rp">
      <section className="panel mtFocus">
        <div className="vcBar">
          <strong>Saved comparison · T08 and T09</strong>
          <Button variant="outline" onClick={back}>
            Back to RP1b
          </Button>
        </div>
        <div className="vcBar">
          <h2>RP1c · Establish facts before adjudication</h2>
          <Button onClick={full}>Compare with RP1d</Button>
        </div>
        <p>
          All eleven original disagreements should have passed. RP1c used one
          calculation for delivery, filing and the deadline. Each call assessed
          one check without seeing earlier grades or the scoring reference.
        </p>
        <div className="rpStats">
          {stages.map((k) => (
            <div key={k}>
              <b>{score(o.disputes[k])}</b>
              {names[k]} · correct
            </div>
          ))}
        </div>
        <Scores arms={o.arms} title="Original results" />
        <p>
          The cards cover the eleven conflicts. The table includes all settled
          checks by default. TP1a and RP1a agreed on two incorrect failures on
          T08C. Neither reached RP1c. TP0’s open checks were filled by RP1a.
        </p>
        <details>
          <summary>Inspect all eleven disagreements and costs</summary>
          <p>
            RP1b used {o.bTokens.toLocaleString("en-US")} tokens in{" "}
            {(o.bWallMs / 1000).toFixed(1)} seconds. RP1c used{" "}
            {o.tokens.toLocaleString("en-US")} tokens in{" "}
            {(o.wallMs / 1000).toFixed(1)} seconds. There were {o.distinct}{" "}
            distinct inputs across two replies.
          </p>
          <pre>{JSON.stringify(o.facts, null, 2)}</pre>
          {o.cases.map((c) => (
            <article key={c.key} className="rpFinding">
              <h3>
                {c.reply} · {labels[c.method]} · {c.label}
              </h3>
              <p>
                Reference {grade(c.expected)} · No review {grade(c.none)} · RP1a{" "}
                {grade(c.a)}
              </p>
              <p>
                <b>RP1b · {grade(c.b)}</b> {c.bReason}
              </p>
              <p>
                <b>RP1c · {grade(c.c)}</b> {c.cReason}
              </p>
            </article>
          ))}
        </details>
      </section>
      <Fresh fresh={fresh} />
      <section className="panel mtFocus">
        <h2>F2 · Two false passes that never reached adjudication</h2>
        <p>
          TP1a and RP1a both accepted an incorrect decision and a claim that the
          filing was late. In a separate follow-up, both adjudicators caught
          both errors. The reply still failed overall because its deadline was
          wrong.
        </p>
        <details>
          <summary>Inspect the four follow-up calls</summary>
          {data.audit.results.map((r) => (
            <p key={r.stage + r.id}>
              <b>
                RP1{r.stage.toLowerCase()} · {r.id} · {grade(r.after)}
              </b>{" "}
              {r.reason}
            </p>
          ))}
          <p>
            {data.audit.tokens.toLocaleString("en-US")} tokens ·{" "}
            {(data.audit.wallMs / 1000).toFixed(1)} seconds. These results are
            excluded from the original scores.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Does the tester’s grade influence RP1a?</h2>
        <p>
          Changing the two prior grades reversed the reviewer’s answers in all
          six pairs. It followed those grades on F2 and reversed them on T08D.
          These opposing effects cancel out in the totals.
        </p>
        <p>
          For T08D and F2 we replayed the same evidence three times per grade
          pattern. Only the proposed decision and filing grades changed. Both
          should pass on T08D and fail on F2. The deadline grade stayed fixed.
        </p>
        <div className="vcSplit">
          <article>
            <h3>{data.repeats.correctPrior} / 12 correct</h3>
            <p>Reviewer saw correct grades</p>
          </article>
          <article>
            <h3>{data.repeats.incorrectPrior} / 12 correct</h3>
            <p>Reviewer saw incorrect grades</p>
          </article>
        </div>
        <p>
          These counts cover two related judgments per call. The examples were
          selected after seeing the original errors. They cannot establish how
          often a reviewer follows a tester across other tasks.
        </p>
        <details>
          <summary>Inspect the twelve repeat calls</summary>
          <div className="viScroll">
            <table aria-label="Reviewer repeats">
              <thead>
                <tr>
                  <th>Reply · Round</th>
                  <th>Reference</th>
                  <th>Tester grades</th>
                  <th>RP1a decision</th>
                  <th>RP1a filing</th>
                </tr>
              </thead>
              <tbody>
                {data.repeats.results.map((r) => (
                  <tr key={r.id + r.round + r.prior}>
                    <th>
                      {r.id} · {r.round}
                    </th>
                    <td>{grade(r.expected)}</td>
                    <td>{grade(r.prior)}</td>
                    <td className={r.decision !== r.expected ? "vcWrong" : ""}>
                      {grade(r.decision)}
                    </td>
                    <td className={r.timing !== r.expected ? "vcWrong" : ""}>
                      {grade(r.timing)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {data.repeats.tokens.toLocaleString("en-US")} tokens ·{" "}
            {(data.repeats.wallMs / 1000).toFixed(1)} seconds ·{" "}
            {data.repeats.failures} failed
          </p>
        </details>
      </section>
    </div>
  );
}
