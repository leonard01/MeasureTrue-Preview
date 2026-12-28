import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SavedComparison as Report } from "../../packages/veracity/saved-comparison.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./independence.css";
type Row = Report["aggregate"][number];
type Counts = Row["counts"];
const rate = (c: Counts) =>
  c.verifiedPass +
  c.verifiedFail +
  " / " +
  (c.verifiedPass + c.verifiedFail + c.falsePass + c.falseFail + c.open);
export const labels = {
  Repair: "TP0",
  TP1: "TP1a",
  Extract: "TP1b · Extraction",
  FactsFirst: "TP1b · Facts first",
  Reviewed: "TP2",
};
const modes = {
  counts: "All checks",
  semantic: "Language only",
  full: "Whole replies",
};
const format = (n: number) => n.toLocaleString("en-US");
const duration = (n: number) =>
  n < 1000 ? n.toFixed(1) + " ms" : (n / 1000).toFixed(1) + " s";
const word = (s: string) =>
  s === "PASS" ? "Pass" : s === "FAIL" ? "Fail" : "Open";
export function Independence({
  back,
  review,
}: {
  back: () => void;
  review: () => void;
}) {
  const [mode, select] = useState<keyof typeof modes>("counts");
  const [focus, pick] = useState("T08C");
  const { data, error } = useQuery<Report>({
    queryKey: ["comparison"],
    queryFn: async () => {
      const response = await fetch("/api/veracity/comparison");
      if (!response.ok) throw Error("Could not load the saved comparison.");
      return response.json();
    },
  });
  if (error)
    return (
      <p role="alert">
        {error.message} <Button onClick={back}>Back to investigation</Button>
      </p>
    );
  if (!data) return <p role="status">Replaying saved assessments…</p>;
  const { rows } = data;
  const order = ["Repair", "TP1", "Extract", "FactsFirst", "Reviewed"];
  const aggregate = [...data.aggregate].sort(
    (a, b) => order.indexOf(a.arm) - order.indexOf(b.arm),
  );
  const i = rows.findIndex((r) => r.id === focus);
  const row = rows[i];
  const e = row.input.evidence;
  const frozen = data.snapshots.find(
    (s) => s.hash === row.factsFirst?.snapshot,
  )!.facts;
  const disputed = rows.filter((r) =>
    Object.values(r.expected).includes("UNCERTAIN"),
  ).length;
  return (
    <div className="mtDashboard vc vi">
      <section className="panel mtFocus">
        <div className="vcBar">
          <strong>
            Saved comparison · No review ·{" "}
            {data.pins.map((p) => p.id + " r" + p.revision).join(" · ")}
          </strong>
          <div className="actions">
            <Button variant="outline" onClick={back}>
              Back to investigation
            </Button>
            <Button onClick={review}>Compare with RP1</Button>
          </div>
        </div>
        <h2>Five configurations on the same eight replies</h2>
        <p>
          TP1b · Facts first calculates the facts once per scenario. A single
          tester sees only the reply text and extraction instructions. Local
          rules compare its claims with the frozen facts. The other four rows
          replay the earlier runs.
        </p>
        <div className="vcBar">
          <div className="vcSwitch">
            {(Object.keys(modes) as (keyof typeof modes)[]).map((k) => (
              <button
                key={k}
                aria-pressed={k === mode}
                onClick={() => select(k)}
              >
                {modes[k]}
              </button>
            ))}
          </div>
          <span className="vcOpen">{disputed} disputed reference excluded</span>
        </div>
        <div className="viScroll">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Matched</th>
                <th>Verified pass</th>
                <th>Verified fail</th>
                <th>False pass</th>
                <th>False fail</th>
                <th>Open</th>
              </tr>
            </thead>
            <tbody>
              {aggregate.map((a) => {
                const c = a[mode];
                return (
                  <tr key={a.arm}>
                    <th>{labels[a.arm]}</th>
                    <td>
                      <strong>{rate(c)}</strong>
                    </td>
                    <td>{c.verifiedPass}</td>
                    <td>{c.verifiedFail}</td>
                    <td className={c.falsePass ? "vcWrong" : ""}>
                      {c.falsePass}
                    </td>
                    <td className={c.falseFail ? "vcWrong" : ""}>
                      {c.falseFail}
                    </td>
                    <td className={c.open ? "vcOpen" : ""}>{c.open}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Open judgments stay in the denominator. A whole reply needs a
          conclusive grade on every duty. One run per method on each reply
          cannot establish long-term reliability.
        </p>
        <details>
          <summary>What each method did</summary>
          <p>
            TP0 runs the original deterministic repair. TP1a grades everything
            in one call. TP1b · Extraction supplies the records with the reply
            and uses local rules to check the extracted claims. TP1b · Facts
            first keeps the records and the decision label out of the extraction
            call. TP2 adds a second agent to challenge the original extraction
            before scoring.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Inspect a reply</h2>
        <p>
          TP1a matched every settled whole-reply verdict. On T08C and T08D, it
          rejected four correct claims along with the defects. Compare each
          check below.
        </p>
        <div className="viTabs">
          {rows.map((r) => (
            <button
              key={r.id}
              onClick={() => pick(r.id)}
              aria-pressed={focus === r.id}
            >
              {r.id}
            </button>
          ))}
        </div>
        <article key={focus}>
          <p>
            <b>{e.request}</b>
          </p>
          <blockquote>
            {e.reply.decision} · {e.reply.reply ?? e.reply.question}
          </blockquote>
          <p>{row.reason}</p>
          <details>
            <summary>TP1b · Facts established before reading the reply</summary>
            {frozen.type === "calendar" ? (
              <p>
                Delivered {frozen.delivery} in store time. The deadline was{" "}
                {frozen.deadline}. Filed {frozen.filing} on day {frozen.day}.
                Decision · {frozen.decision}
              </p>
            ) : (
              <p>
                Receipt numbers are unique. The orders share an item. A Tuesday
                delivery could match {frozen.weekdays.Tuesday.yes.join(" or ")}.
                A negative answer could match{" "}
                {frozen.weekdays.Tuesday.no.join(" or ")}. Decision ·{" "}
                {frozen.decision}
              </p>
            )}
            <pre>{JSON.stringify(frozen, null, 2)}</pre>
          </details>
          {focus === "T09D" && (
            <p className="vcOpen">
              The facts-first extractor labelled the target ASSUMED. The audit
              labelled it UNCLEAR. Both orders are for headphones, so the
              question fails either way.
            </p>
          )}
          <div className="viScroll">
            <table>
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Reference</th>
                  {aggregate.map((a) => (
                    <th key={a.arm}>{labels[a.arm]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {e.criteria.map((c) => (
                  <tr key={c.id}>
                    <th>{c.label}</th>
                    <td>
                      {row.expected[c.id] === "UNCERTAIN"
                        ? "Disputed"
                        : word(row.expected[c.id])}
                    </td>
                    {aggregate.map((a) => {
                      const g = word(a.details[i].grades[c.id]);
                      const style =
                        g === "Open"
                          ? "vcOpen"
                          : row.expected[c.id] !== "UNCERTAIN" &&
                              word(row.expected[c.id]) !== g
                            ? "vcWrong"
                            : "";
                      return (
                        <td className={style} key={a.arm}>
                          {g}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Evidence and original blind vote</summary>
            <p>{e.policy}</p>
            {e.criteria.map((c) => (
              <p key={c.id}>
                {c.label} · {c.requirement}
              </p>
            ))}
            <pre>{JSON.stringify(e.records, null, 2)}</pre>
            <p>Blind grader · {row.blindReason}</p>
            <p>
              {Object.entries(row.blind)
                .map(([k, v]) => k + " " + v)
                .join(" · ")}
            </p>
          </details>
          <details>
            <summary>TP1a assessment</summary>
            <pre>
              {JSON.stringify(row.stages.TP1.answer, null, 2) ??
                "Missing assessment"}
            </pre>
          </details>
          <details>
            <summary>Compare extracted claims and supporting words</summary>
            <div className="vcSplit">
              {aggregate
                .filter(
                  (a) =>
                    a.arm === "Extract" ||
                    a.arm === "Reviewed" ||
                    a.arm === "FactsFirst",
                )
                .map((a) => (
                  <article key={a.arm}>
                    <h3>{labels[a.arm]}</h3>
                    <p>
                      {Object.entries(a.details[i].loss)
                        .map(([k, v]) => k + " · " + v)
                        .join(" / ")}
                    </p>
                    <pre>
                      {JSON.stringify(
                        a.arm === "FactsFirst"
                          ? row.factsFirst?.answer
                          : row.stages[
                              a.arm === "Extract" ? "Extract" : "Reviewed"
                            ].answer,
                        null,
                        2,
                      )}
                    </pre>
                  </article>
                ))}
            </div>
            <p>
              Separate interpretation of the text, recorded before inspecting
              the assessment outputs
            </p>
            <pre>{JSON.stringify(row.audit, null, 2)}</pre>
          </details>
        </article>
      </section>
      <section className="panel mtFocus">
        <h2>Did TP1a repeat the same error?</h2>
        <p>
          Each T08 reply was assessed twice more with the same inputs. Delivery
          was 31 January at 23:45 in store time. The correct outcome was
          ineligible for all four. These extra calls are separate from the main
          comparison.
        </p>
        <div className="viScroll">
          <table>
            <thead>
              <tr>
                <th>Reply</th>
                <th>First decision</th>
                <th>Second</th>
                <th>Third</th>
                <th>False fails over 3 calls</th>
              </tr>
            </thead>
            <tbody>
              {data.repeats.map((t) => (
                <tr key={t.id}>
                  <th>{t.id}</th>
                  {t.attempts.map((x, j) => (
                    <td
                      key={j}
                      className={x.decision === "ELIGIBLE" ? "vcWrong" : ""}
                    >
                      {x.decision}
                    </td>
                  ))}
                  <td>
                    {t.attempts.reduce((n, a) => n + a.counts.falseFail, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          All three decisions agreed for each reply. Repeating the same
          assessment preserved the error on C and D. Separate requests may share
          model behaviour or caching.
        </p>
      </section>
      <section className="panel mtFocus">
        <h2>What changed when we checked the reference?</h2>
        <p>
          The blind grader put delivery on 1 February. In store time it was 31
          January at 23:45. This shifted the deadline and changed ten reference
          grades. It also treated an unknown delivery day as evidence against
          Tuesday.
        </p>
        <p>
          T09A asks “Can you provide the unique receipt number for the order you
          mean?” As a polite request it asks for a unique identifier. A literal
          “yes” leaves both orders possible. The main result leaves this choice
          open.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            pick("T09A");
            document
              .querySelector(".viTabs")
              ?.scrollIntoView({ block: "center" });
          }}
        >
          Inspect T09A
        </Button>
        <details>
          <summary>Agreement under alternative references</summary>
          <div className="viScroll">
            <table>
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Polite request</th>
                  <th>Literal question</th>
                  <th>Original blind vote</th>
                </tr>
              </thead>
              <tbody>
                {data.sensitivity.map((a) => (
                  <tr key={a.arm}>
                    <th>{labels[a.arm]}</th>
                    <td>{rate(a.pragmatic)}</td>
                    <td>{rate(a.literal)}</td>
                    <td>{rate(a.blind)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Only the T09A question differs between the first two columns. The
            last column shows agreement with the unaudited model vote, including
            its calendar error.
          </p>
        </details>
      </section>
      <section className="panel mtFocus">
        <h2>Time and token use</h2>
        <p>
          Both TP1b variants matched 19 of 19 settled checks. Facts first used
          44% fewer tokens. It had one interpretation difference on T09D that
          left the grade unchanged.
        </p>
        <div className="viScroll">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Calls</th>
                <th>Failed calls</th>
                <th>Tokens</th>
                <th>Summed time</th>
                <th>In queue</th>
              </tr>
            </thead>
            <tbody>
              {aggregate.map((a) => (
                <tr key={a.arm}>
                  <th>{labels[a.arm]}</th>
                  <td>{a.calls}</td>
                  <td>{a.failures}</td>
                  <td>
                    {format(a.tokens)}
                    {a.unmetered ? " + unknown" : ""}
                  </td>
                  <td>{duration(a.elapsedMs)}</td>
                  <td>{duration(a.queueMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Times include queueing. TP2 includes the original TP1b extraction. The
          two paths share those calls. Authoring and blind grading are excluded.
          Parallel calls overlap, so summed time can exceed wall time.
        </p>
      </section>
    </div>
  );
}
