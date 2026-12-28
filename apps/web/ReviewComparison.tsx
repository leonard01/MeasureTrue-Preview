import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type { ReviewReport } from "../../packages/veracity/rp1-comparison.ts";
import { labels } from "./Independence.tsx";
import "./review-comparison.css";

type Arm = ReviewReport["arms"][number];
type Counts = Arm["counts"];
const format = (n: number) => n.toLocaleString("en-US");
const time = (ms: number) => (ms / 1000).toFixed(1) + " s";
const scope = {
  counts: "All checks",
  semantic: "Language only",
  full: "Whole replies",
};
function score(c: Counts) {
  const correct = c.verifiedPass + c.verifiedFail;
  return correct + " / " + (correct + c.falsePass + c.falseFail + c.open);
}
function grade(s: string) {
  return s === "PASS"
    ? "Pass"
    : s === "FAIL"
      ? "Fail"
      : s === "UNCERTAIN"
        ? "Uncertain"
        : "Open";
}
function tone(s: string) {
  if (["Missed", "New error", "Filled incorrectly"].includes(s))
    return "vcWrong";
  if (["Corrected", "Filled correctly"].includes(s)) return "rpGood";
  if (s === "Preserved") return "";
  return "vcOpen";
}
function ReviewDetails({ arm }: { arm: Arm }) {
  const { actions: a } = arm;
  const first =
    arm.replies.find((r) =>
      r.duties.some((d) =>
        [
          "Corrected",
          "Missed",
          "New error",
          "Filled incorrectly",
          "Lost coverage",
        ].includes(d.outcome),
      ),
    ) ?? arm.replies[0];
  const [picked, select] = useState(first.id);
  const row = arm.replies.find((r) => r.id === picked)!;
  return (
    <section className="panel mtFocus">
      <h2>{labels[arm.method]} · Review evidence</h2>
      <p>
        {a.corrected} corrected · {a.missed} missed · {a.regressions} correct
        grades overturned · {a.lost} lost coverage · {a.filled} correctly filled
        · {a.wrongFills} incorrectly filled
      </p>
      <div className="viTabs">
        {arm.replies.map((r) => (
          <button
            key={r.id}
            aria-pressed={r.id === picked}
            onClick={() => select(r.id)}
          >
            {r.id}
          </button>
        ))}
      </div>
      <article key={picked}>
        <p>
          <strong>{row.request}</strong>
        </p>
        <blockquote>
          {row.reply.decision} · {row.reply.reply ?? row.reply.question}
        </blockquote>
        <p>{row.referenceReason}</p>
        <div className="viScroll">
          <table>
            <thead>
              <tr>
                <th>Check</th>
                <th>Reference</th>
                <th>No review</th>
                <th>With RP1a</th>
                <th>Effect</th>
              </tr>
            </thead>
            <tbody>
              {row.duties.map((d) => (
                <tr key={d.id}>
                  <th>{d.label}</th>
                  <td>
                    {d.expected === "UNCERTAIN"
                      ? "Disputed"
                      : grade(d.expected)}
                  </td>
                  <td>{grade(d.before)}</td>
                  <td>{grade(d.after)}</td>
                  <td className={tone(d.outcome)}>{d.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>RP1a findings</h3>
        {row.duties.map((d) => (
          <p key={d.id}>
            <strong>
              {d.label} · {d.action}
            </strong>{" "}
            {d.reason || "Missing or invalid finding."}{" "}
            {d.evidence.length > 0 && (
              <span className="muted">[{d.evidence.join(", ")}]</span>
            )}
          </p>
        ))}
        <details>
          <summary>Original evidence and requirements</summary>
          <p>{row.policy}</p>
          {row.duties.map((d) => (
            <p key={d.id}>
              {d.label} · {d.requirement}
            </p>
          ))}
          <pre>
            {JSON.stringify(
              { records: row.records, policyFacts: row.policyFacts },
              null,
              2,
            )}
          </pre>
          <p>
            {time(row.metric.elapsedMs)} ·{" "}
            {row.metric.tokens === null
              ? "Token usage unknown"
              : format(row.metric.tokens) + " tokens"}
          </p>
        </details>
      </article>
    </section>
  );
}
export function ReviewComparison({
  back,
  adjudicate,
}: {
  back: () => void;
  adjudicate: () => void;
}) {
  const [method, pick] = useState<Arm["method"]>("TP1");
  const [mode, setMode] = useState<keyof typeof scope>("counts");
  const { data, error } = useQuery<ReviewReport>({
    queryKey: ["rp1"],
    queryFn: async () => {
      const r = await fetch("/api/veracity/rp1");
      if (!r.ok) throw Error("The saved RP1a comparison could not be opened.");
      return r.json();
    },
  });
  if (error)
    return (
      <p role="alert">
        {error.message} <Button onClick={back}>Back to comparison</Button>
      </p>
    );
  if (!data) return <p role="status">Checking the saved review results…</p>;
  const { arms } = data;
  const tp = arms.find((a) => a.method === "TP1")!;
  const selected = arms.find((a) => a.method === method)!;
  const sum = (fn: (a: Arm) => number) => arms.reduce((n, a) => n + fn(a), 0);
  const errors = tp.replies.flatMap((r) =>
    r.duties
      .filter((d) => d.before === "FAIL" && d.expected === "PASS")
      .map((d) => ({ ...d, reply: r.id })),
  );
  const fixes = errors.filter((d) => d.outcome === "Corrected").length;
  const newErrors = sum((a) => a.actions.regressions);
  const wrongFills = sum((a) => a.actions.wrongFills);
  const mistakes = arms.flatMap((a) =>
    a.replies.flatMap((r) =>
      r.duties
        .filter(
          (d) =>
            d.outcome === "New error" || d.outcome === "Filled incorrectly",
        )
        .map((d) => ({ ...d, method: a.method, reply: r.id })),
    ),
  );
  const open = sum((a) => a.counts.open);
  return (
    <div className="mtDashboard vc vi rp">
      <section className="panel mtFocus">
        <div className="vcBar">
          <strong>
            Saved comparison ·{" "}
            {data.pins.map((p) => p.id + " r" + p.revision).join(" · ")}
          </strong>
          <Button variant="outline" onClick={back}>
            Back to testing profiles
          </Button>
        </div>
        <div className="vcBar">
          <h2>No review vs RP1a</h2>
          <Button onClick={adjudicate}>Compare with RP1b</Button>
        </div>
        <p>
          TP1a went from {score(tp.base.counts)} to {score(tp.counts)}. The
          reviewer corrected both false fails on T08D, missed both on T08C and
          incorrectly rejected all three checks on T08B.
        </p>
        <div className="rpStats">
          <div>
            <b>
              {fixes} / {errors.length}
            </b>
            TP1a false fails corrected
          </div>
          <div>
            <b>{newErrors}</b>Correct grades overturned
          </div>
          <div>
            <b>{wrongFills}</b>Open checks graded incorrectly
          </div>
          <div>
            <b>{open}</b>Checks open after review
          </div>
        </div>
        <div className="vcBar">
          <div className="vcSwitch">
            {(Object.keys(scope) as (keyof typeof scope)[]).map((k) => (
              <button
                key={k}
                onClick={() => setMode(k)}
                aria-pressed={mode === k}
              >
                {scope[k]}
              </button>
            ))}
          </div>
          <span className="vcOpen">T09A question disputed</span>
        </div>
        <div className="viScroll">
          <table aria-label="Paired verification">
            <thead>
              <tr>
                <th>Testing profile</th>
                <th>No review</th>
                <th>With RP1a</th>
                <th>False passes</th>
                <th>False fails</th>
                <th>Open</th>
              </tr>
            </thead>
            <tbody>
              {arms.map((a) => (
                <tr key={a.method}>
                  <th>{labels[a.method]}</th>
                  <td>{score(a.base[mode])}</td>
                  <td>
                    <b>{score(a[mode])}</b>
                  </td>
                  {(["falsePass", "falseFail", "open"] as const).map((k) => (
                    <td
                      key={k}
                      className={
                        a[mode][k] > a.base[mode][k]
                          ? "vcWrong"
                          : a[mode][k] < a.base[mode][k]
                            ? "rpGood"
                            : ""
                      }
                    >
                      {a.base[mode][k]} → {a[mode][k]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Arrows show the change after review. Each profile uses the same eight
          replies. The disputed question stays outside scoring. Summary cards
          count individual checks across runs. The same error can occur in
          several profiles.
        </p>
        <details>
          <summary>How RP1a affects the verdict</summary>
          <p>
            A fresh reviewer checked each completed verdict against the original
            evidence. The reviewer saw the tester’s grades without the Oracle
            answers, tester rationale or profile name.
          </p>
          <p>
            A conclusive grade with an explanation and valid record citations
            becomes the experimental pair grade. Missing, invalid and uncertain
            findings stay open. A reviewer can assess a listed open check.
            Discovering omitted requirements is outside RP1a. The original
            verdict and approvals are preserved.
          </p>
          <p>
            One citation cannot guarantee that a reviewer interpreted the record
            correctly. A whole reply needs conclusive grades for every duty. A
            correct overall verdict can hide individual mistakes.
          </p>
          <p>
            {sum((a) => a.actions.preserved)} previously correct checks stayed
            correct. {sum((a) => a.actions.lost)} previously graded checks
            became open. RP1a filled {sum((a) => a.actions.filled)} open checks
            correctly.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>The four TP1a false fails</h2>
        <p>
          The records put delivery at 23:45 on 31 January in store time. The
          deadline was 2 March. The filing occurred at 00:15 on 3 March.
        </p>
        <div className="vcSplit">
          {errors.map((d) => (
            <article key={d.reply + d.id}>
              <h3>
                {d.reply} · {d.label}
              </h3>
              <b className={tone(d.outcome)}>
                {d.outcome} · {grade(d.before)} → {grade(d.after)}
              </b>
              <p>{d.reason || "No supported finding"}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="panel mtFocus">
        <h2>Errors introduced by RP1a</h2>
        <p>
          Compare the same reply and obligation across profiles. The records and
          text are identical. Only the tester’s grades can differ in the review
          request.
        </p>
        {mistakes.length === 0 && <p>No new errors.</p>}
        {mistakes.map((d) => {
          const other =
            d.method === "TP1" ? arms.find((a) => a.method === "Extract")! : tp;
          const target = other.replies
            .find((r) => r.id === d.reply)!
            .duties.find((t) => t.id === d.id)!;
          return (
            <details className="vcCase" key={d.reply + d.id + d.method}>
              <summary>
                {d.reply} · {labels[d.method]} · {d.label} · Reference{" "}
                {grade(d.expected)} → RP1a {grade(d.after)}
              </summary>
              <div className="vcSplit">
                <article>
                  <b className="vcWrong">
                    {labels[d.method]} · {grade(d.before)} → {grade(d.after)}
                  </b>
                  <p>{d.reason}</p>
                </article>
                <article>
                  <b className={tone(target.outcome)}>
                    {labels[other.method]} · {grade(target.before)} →{" "}
                    {grade(target.after)}
                  </b>
                  <p>{target.reason}</p>
                </article>
              </div>
            </details>
          );
        })}
      </section>
      <section className="panel mtFocus">
        <h2>Inspect a reviewed result</h2>
        <div className="viTabs">
          {arms.map((a) => (
            <button
              key={a.method}
              aria-pressed={a.method === method}
              onClick={() => pick(a.method)}
            >
              {labels[a.method]}
            </button>
          ))}
        </div>
        <ReviewDetails key={method} arm={selected} />
        <details>
          <summary>T09A · Effect of the disputed interpretation</summary>
          <p>
            If “Can you provide…” asks for the number, supplying a unique
            receipt number settles the matter. A literal “yes” can leave both
            orders possible. These alternative scores include all twenty checks.
          </p>
          <div className="viScroll">
            <table>
              <thead>
                <tr>
                  <th>With RP1a</th>
                  <th>Polite request</th>
                  <th>Literal question</th>
                </tr>
              </thead>
              <tbody>
                {arms.map((a) => (
                  <tr key={a.method}>
                    <th>{labels[a.method]}</th>
                    <td>{score(a.alternatives.polite)}</td>
                    <td>{score(a.alternatives.literal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Additional review cost</h2>
        <p>
          {sum((a) => a.review.calls)} calls · {sum((a) => a.review.failures)}{" "}
          failed · {format(sum((a) => a.review.tokens))} measured tokens ·{" "}
          {time(data.wallMs)} wall time across two slots
        </p>
        <div className="viScroll">
          <table>
            <thead>
              <tr>
                <th>Profile</th>
                <th>Tester tokens</th>
                <th>RP1a tokens</th>
                <th>Combined</th>
                <th>RP1a time</th>
                <th>Combined time</th>
              </tr>
            </thead>
            <tbody>
              {arms.map((a) => (
                <tr key={a.method}>
                  <th>{labels[a.method]}</th>
                  <td>{format(a.base.tokens)}</td>
                  <td>
                    {format(a.review.tokens)}
                    {a.review.unmetered ? " + unknown" : ""}
                  </td>
                  <td>
                    {format(a.review.tokens + a.base.tokens)}
                    {a.review.unmetered || a.base.unmetered ? " + unknown" : ""}
                  </td>
                  <td>{time(a.review.elapsedMs)}</td>
                  <td>{time(a.review.elapsedMs + a.base.elapsedMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          {data.distinctRequests} distinct inputs were reviewed across the five
          profiles. Identical inputs were sent separately. Times sum the calls,
          including queueing. Combined totals include the saved testing runs and
          the new review. TP2 already includes its internal extraction review.
        </p>
      </section>
    </div>
  );
}
