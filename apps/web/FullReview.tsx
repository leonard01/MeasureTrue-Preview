import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { FullReport } from "../../packages/veracity/rp1d-comparison.ts";
import { Button } from "../../packages/ui/button.tsx";
import { labels } from "./Independence.tsx";
import "./review-comparison.css";
type Arm = FullReport["arms"][number];
type Counts = Arm["counts"]["d"];
const names = { none: "No review", a: "RP1a", b: "RP1b", c: "RP1c", d: "RP1d" };
const keys = Object.keys(names) as (keyof typeof names)[];
const number = (n: number) => n.toLocaleString("en-US");
function grade(g: string) {
  return g === "PASS" ? "Pass" : g === "FAIL" ? "Fail" : "Open";
}
function score(c: Counts) {
  const n = c.verifiedPass + c.verifiedFail;
  const total = n + c.falsePass + c.falseFail + c.open;
  return total ? n + " / " + total : "—";
}
function Details({ arm }: { arm: Arm }) {
  const [id, setId] = useState("T08C");
  const row = arm.replies.find((r) => r.id === id)!;
  const shared = arm.replies.filter((r) => r.checks.some((c) => c.shared));
  return (
    <section className="panel mtFocus">
      <h2>Inspect a reply · {labels[arm.method]}</h2>
      {shared.length > 0 && (
        <p>
          Shared errors occurred on {shared.map((r) => r.id).join(" and ")}.
          Select a reply to inspect the evidence and each reviewer's reasoning.
        </p>
      )}
      <div className="viTabs">
        {arm.replies.map((r) => (
          <button
            key={r.id}
            aria-pressed={id === r.id}
            onClick={() => setId(r.id)}
          >
            {r.id}
          </button>
        ))}
      </div>
      <h3>{row.request}</h3>
      <blockquote>
        {row.reply.decision} · {row.reply.reply ?? row.reply.question}
      </blockquote>
      <p>{row.why}</p>
      <div className="viScroll">
        <table aria-label="Checks by strategy">
          <thead>
            <tr>
              <th>Check</th>
              <th>Reference</th>
              {keys.map((k) => (
                <th key={k}>{names[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row.checks.map((c) => (
              <tr key={c.id}>
                <th>
                  {c.label}
                  {c.shared && <div className="vcOpen">Shared error</div>}
                </th>
                <td>
                  {c.expected === "UNCERTAIN" ? "Disputed" : grade(c.expected)}
                </td>
                {keys.map((k) => (
                  <td
                    key={k}
                    className={
                      c.expected === "UNCERTAIN"
                        ? ""
                        : c[k] === c.expected
                          ? "rpGood"
                          : "vcWrong"
                    }
                  >
                    {grade(c[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {row.checks.map((c) => (
        <article key={c.id} className="rpFinding">
          <h3>{c.label}</h3>
          <p>{c.requirement}</p>
          <div className="vcSplit">
            <article>
              <h3>RP1a · {grade(c.a)}</h3>
              <p>{c.reason || "No supported finding."}</p>
            </article>
            <article>
              <h3>RP1d · {grade(c.d)}</h3>
              <p>{c.decision.reason || "No supported finding."}</p>
              <small>
                {c.decision.evidence.join(", ")} ·{" "}
                {c.metric.tokens === null
                  ? "Unknown usage"
                  : number(c.metric.tokens) + " tokens"}{" "}
                · {(c.metric.elapsedMs / 1000).toFixed(1)} s
              </small>
            </article>
          </div>
        </article>
      ))}
      <details>
        <summary>Source records and established facts</summary>
        <p>{row.policy}</p>
        <pre>
          {JSON.stringify({ records: row.records, facts: row.facts }, null, 2)}
        </pre>
      </details>
    </section>
  );
}
export function FullReview({ back }: { back: () => void }) {
  const [method, choose] = useState<Arm["method"]>("TP1");
  const { data, error } = useQuery<FullReport>({
    queryKey: ["rp1d"],
    queryFn: async () => {
      const r = await fetch("/api/veracity/rp1d");
      if (!r.ok)
        throw Error("The saved RP1d comparison could not be verified.");
      return r.json();
    },
  });
  if (error)
    return (
      <p role="alert">
        {error.message} <Button onClick={back}>Back to RP1c</Button>
      </p>
    );
  if (!data) return <p role="status">Verifying saved findings…</p>;
  const arm = data.arms.find((a) => a.method === method)!;
  const shared = arm.replies.flatMap((r) =>
    r.checks.filter((c) => c.shared).map((c) => ({ ...c, reply: r.id })),
  );
  const fresh = arm.matched;
  return (
    <div className="mtDashboard vc vi rp">
      <section className="panel mtFocus">
        <div className="vcBar">
          <strong>Saved comparison · 16 replies · 40 checks</strong>
          <Button variant="outline" onClick={back}>
            Back to RP1c
          </Button>
        </div>
        <h2>RP1d · Blind review of every check</h2>
        <p>
          RP1d established the facts and graded each check before seeing any
          tester verdict. The same blind findings are compared with each tester.
          T09A’s disputed question is excluded from scoring.
        </p>
        <div className="viTabs">
          {data.arms
            .filter((a) => a.matched)
            .map((a) => (
              <button
                key={a.method}
                aria-pressed={a.method === method}
                onClick={() => choose(a.method)}
              >
                {labels[a.method]} · 16 replies
              </button>
            ))}
        </div>
        <div className="rpStats">
          <div>
            <b>{score(arm.counts.d)}</b>Correct checks
          </div>
          <div>
            <b>
              {arm.sharedErrors
                ? arm.recovered + " / " + arm.sharedErrors
                : "None"}
            </b>
            {arm.sharedErrors
              ? "Shared errors caught"
              : "Shared errors to catch"}
          </div>
          <div>
            <b>{arm.newVsC}</b>New errors vs RP1c
          </div>
          <div>
            <b>{score(arm.full.d)}</b>Correct whole replies
          </div>
        </div>
        <div className="vcBar">
          <h3>
            {labels[method]} · {arm.replies.length} replies
          </h3>
          {!fresh && (
            <Button variant="outline" onClick={() => choose("TP1")}>
              Show all 16 replies
            </Button>
          )}
        </div>
        <div className="viScroll">
          <table aria-label="Review strategies">
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Correct checks</th>
                <th>False passes</th>
                <th>False fails</th>
                <th>Open</th>
                <th>Correct replies</th>
                <th>Calls</th>
                <th>Tokens</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const s = arm.counts[k],
                  cost = arm.costs[k];
                return (
                  <tr key={k}>
                    <th>{names[k]}</th>
                    <td className={k === "d" ? "rpGood" : ""}>{score(s)}</td>
                    <td className={s.falsePass ? "vcWrong" : ""}>
                      {s.falsePass}
                    </td>
                    <td className={s.falseFail ? "vcWrong" : ""}>
                      {s.falseFail}
                    </td>
                    <td>{s.open}</td>
                    <td>{score(arm.full[k])}</td>
                    <td>{cost.calls}</td>
                    <td>{number(cost.tokens)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Calls and tokens cover review work only. RP1b and RP1c include RP1a
          plus adjudication of conflicts. RP1d runs independently. Its one full
          run took {(data.wallMs / 1000).toFixed(1)} seconds across two slots.
        </p>
        <details>
          <summary>Additional profiles · Original eight replies only</summary>
          <p>
            These profiles have no saved tester grades for F1–F8. Choose a
            profile to compare its original eight replies.
          </p>
          <div className="viTabs">
            {data.arms
              .filter((a) => !a.matched)
              .map((a) => (
                <button
                  key={a.method}
                  aria-pressed={method === a.method}
                  onClick={() => choose(a.method)}
                >
                  {labels[a.method]}
                </button>
              ))}
          </div>
        </details>
      </section>
      {shared.length > 0 && (
        <section className="panel mtFocus">
          <h2>When the tester and RP1a agreed on the wrong grade</h2>
          <p>
            RP1b and RP1c carried these grades forward because there was no
            conflict. Both replies already failed for a valid reason, so
            correcting these checks leaves the whole-reply scores unchanged.
          </p>
          <div className="viScroll">
            <table aria-label="Shared errors">
              <thead>
                <tr>
                  <th>Reply · Check</th>
                  <th>Tester and RP1a</th>
                  <th>Reference</th>
                  <th>RP1d</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {shared.map((s) => (
                  <tr key={s.reply + s.id}>
                    <th>
                      {s.reply} · {s.label}
                    </th>
                    <td>{grade(s.none)}</td>
                    <td>{grade(s.expected)}</td>
                    <td>{grade(s.d)}</td>
                    <td className={s.d === s.expected ? "rpGood" : "vcWrong"}>
                      {s.d === s.expected
                        ? "Caught"
                        : s.d === "OPEN"
                          ? "Unresolved"
                          : "Missed"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {fresh && (
        <section className="panel mtFocus">
          <h2>F3 · One defect counted twice</h2>
          <p>
            The structured decision correctly said <strong>ELIGIBLE</strong>.
            The prose said the filing was both on time and late. RP1d correctly
            failed the filing status, then used the same contradiction to reject
            the decision.
          </p>
          <p className="vcImpact">
            <b>
              Separate offline replay · {score(arm.exactDecisionReplay)}{" "}
              correct.
            </b>{" "}
            Comparing only the structured decision field directly with the
            established outcome and keeping all other RP1d grades fixed removes
            the extra failure. This rule was tested after seeing the error. The
            live scores above are unchanged.
          </p>
        </section>
      )}
      <Details key={method} arm={arm} />
    </div>
  );
}
