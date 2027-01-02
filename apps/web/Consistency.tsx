import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, History } from "lucide-react";
import {
  compare,
  matchedTesters,
  type Analysis,
} from "../../packages/reporting/consistency.ts";
import type { MatrixCatalog } from "../api/matrix.ts";
import "./consistency.css";

type Props = { id: string; data: MatrixCatalog };
const labels = {
  verifiedPass: "Verified pass",
  verifiedFail: "Verified fail",
  falsePass: "False pass",
  falseFail: "False fail",
  missing: "Missing",
  technical: "Technical failure",
  uncertain: "Uncertain",
  invalid: "Invalid evidence",
};
type Pair = Analysis["pairs"][number];
const rate = (v: Pair["post"]) => v.correct + " / " + v.planned;
const number = (v: number | null) =>
  v === null ? "Unknown" : v.toLocaleString("en-GB");
function useStudy(id: string) {
  return useQuery({
    queryKey: ["networkRun", id, "consistency"],
    enabled: !!id,
    queryFn: async () => {
      const res = await fetch(
        "/api/matrix/" + encodeURIComponent(id) + "/consistency",
      );
      if (!res.ok)
        throw Error("Cannot verify this history. Reopen the original run.");
      return (await res.json()) as Analysis;
    },
  });
}
function HistoryPanel({ a, data }: { a: Analysis; data: MatrixCatalog }) {
  const [prior, set] = useState("");
  const old = useStudy(prior);
  const diff = old.data ? compare(old.data, a) : undefined;
  const started = data.history.find((h) => h.id === a.id)?.started;
  const options = data.history.filter(
    (h) => started && h.started < started && h.status !== "running",
  );
  return (
    <section className="panel pad consistency">
      <div className="netLine">
        <h2>
          <History />
          Compare with history
        </h2>
        <select
          aria-label="Previous comparison"
          value={prior}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">Select an earlier run</option>
          {options.map((h) => (
            <option key={h.id} value={h.id}>
              {data.defaults.some((d) => d.run === h.id)
                ? "Saved baseline · "
                : ""}
              {h.test} · {new Date(h.started).toLocaleString("en-GB")} ·{" "}
              {h.mode} · {h.status}
            </option>
          ))}
        </select>
      </div>
      {!options.length && <p>No earlier comparisons available.</p>}
      {prior && !diff && (
        <p role="status">
          {old.error?.message ?? "Checking the frozen scopes…"}
        </p>
      )}
      {diff && old.data && (
        <>
          <p>
            {old.data.rounds} previous → {a.rounds} current rounds per test.{" "}
            {diff.matches.length} matched test and profile combinations.
          </p>
          <p className={diff.changes.length ? "netWarn" : "batchGood"}>
            {diff.changes.length
              ? "Changes · " + diff.changes.join(" · ")
              : "Same evidence, approvals, versions and round count."}
          </p>
          {!diff.matches.length ? (
            <p>
              No comparable results. Different modes and changed test or profile
              versions stay separate.
            </p>
          ) : (
            <>
              <p>
                Only matched rows appear below. Rates use all planned checks,
                including gaps. This comparison cannot change a default.
              </p>
              <div className="netTable">
                <table>
                  <thead>
                    <tr>
                      <th>Matched test</th>
                      <th>Network</th>
                      <th>Previous</th>
                      <th>Current</th>
                      <th>Correct rate</th>
                      <th>False passes</th>
                      <th>False fails</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.matches.map((m) => (
                      <tr key={m.test + m.id}>
                        <td>{m.test}</td>
                        <td>{m.id}</td>
                        <td>{rate(m.before)}</td>
                        <td>{rate(m.after)}</td>
                        <td>{m.trend}</td>
                        <td>
                          {m.before.falsePass} → {m.after.falsePass}
                        </td>
                        <td>
                          {m.before.falseFail} → {m.after.falseFail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <details>
            <summary>Compare frozen versions</summary>
            {[old.data, a].map((r) => (
              <div key={r.id}>
                <h3>
                  {r === a ? "Current" : "Previous"} · {r.mode} · {r.id}
                </h3>
                {r.tests.map((t) => (
                  <div key={t.test}>
                    <b>
                      {t.title} · revision {t.revision}
                    </b>
                    <p>
                      Approval {t.approval} · Evidence {t.evidence} · Model{" "}
                      {t.model} · Tools {t.tools} · Scoring {t.scoring} ·
                      Prompts {t.prompts} · Network {t.network}
                    </p>
                  </div>
                ))}
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

function Counts({ test }: { test: Pair["tests"][number] }) {
  return (
    <div className="netTable">
      <table>
        <thead>
          <tr>
            <th>Stage</th>
            <th>Correct</th>
            {Object.values(labels).map((label) => (
              <th key={label}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[test.pre, test.post].map((v, i) => (
            <tr key={i}>
              <td>{i ? "Reviewed" : "Tester"}</td>
              <td>{rate(v)}</td>
              {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
                <td key={key}>{v[key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Findings({
  a,
  pairId,
  setPair,
}: {
  a: Analysis;
  pairId: string;
  setPair: (id: string) => void;
}) {
  const pair =
    a.pairs.find((p) => p.id === pairId) ??
    a.pairs.find((p) => !p.qualified) ??
    a.pairs[0];
  const [testId, setTest] = useState("");
  const test =
    pair.tests.find((t) => t.test === testId) ??
    pair.tests.find((t) => t.post.correct < t.post.planned) ??
    pair.tests[0];
  const priority = (r: (typeof test.rows)[number]) =>
    r.excluded
      ? 3
      : r.post.correct < r.post.planned
        ? 0
        : r.pre.correct < r.pre.planned
          ? 1
          : 2;
  const rows = test.rows.toSorted((x, y) => priority(x) - priority(y));
  return (
    <section className="panel pad consistency">
      <div className="netLine">
        <h2 id="consistency-details" tabIndex={-1}>
          Judgments by obligation
        </h2>
        <select
          aria-label="Inspect network consistency"
          value={pair.id}
          onChange={(e) => {
            setPair(e.target.value);
            setTest("");
          }}
        >
          {a.pairs.map((p) => (
            <option key={p.id}>{p.id}</option>
          ))}
        </select>
      </div>
      <div className="dutyTests">
        {pair.tests.map((t, i) => (
          <button
            key={t.test}
            aria-pressed={test === t}
            onClick={() => setTest(t.test)}
          >
            {t.test} · {a.tests[i].title} · r{a.tests[i].revision} ·{" "}
            {t.clean.filter(Boolean).length}/{a.rounds} clean
          </button>
        ))}
      </div>
      <Counts test={test} />
      <p>
        Review effects · {test.repairs} repairs · {test.regressions} regressions
        · {test.shared} shared errors · {test.gaps} correct judgments lost to
        gaps · {test.hidden} errors hidden by a matching reply verdict.
      </p>
      <p>
        Excluded replies processed · {test.excluded} / {test.excludedPlanned} ·{" "}
        {test.flags} reply evaluations with execution or evidence issues.
      </p>
      <div key={pair.id + test.test} className="dutyRows">
        {rows.map((r, i) => (
          <details key={i} open={i === 0 && priority(r) < 2}>
            <summary>
              <span>
                {r.reply} · {r.duty}
              </span>
              <span>
                {r.excluded
                  ? "Excluded from scoring"
                  : rate(r.post) + " · " + r.status}
              </span>
            </summary>
            <p>
              Oracle reference <b>{r.reference ?? "Unknown"}</b>
              {!r.excluded && (
                <>
                  {" "}
                  · Tester {rate(r.pre)} · {r.testerStatus}
                </>
              )}
            </p>
            {!!r.testerChanges.length && (
              <p>Tester changes · {r.testerChanges.join(" · ")}</p>
            )}
            {!!r.changes.length && (
              <p>Reviewed changes · {r.changes.join(" · ")}</p>
            )}
            <div className="netTable">
              <table>
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Tester</th>
                    <th>Reviewed</th>
                    <th>Effect</th>
                  </tr>
                </thead>
                <tbody>
                  {r.observations.map((o) => (
                    <tr
                      key={o.round}
                      className={
                        !r.excluded && (o.effect || o.issues || !o.trial)
                          ? "highlightFinding"
                          : undefined
                      }
                    >
                      <td title={o.trial}>
                        {o.round}
                        {!o.trial ? " · Not started" : ""}
                      </td>
                      <td>
                        {o.tester ?? "—"}
                        {!r.excluded && " · " + labels[o.before]}
                      </td>
                      <td>
                        {o.review ?? "—"}
                        {!r.excluded && " · " + labels[o.after]}
                      </td>
                      <td>
                        {r.excluded ? "Unscored" : o.effect || "—"}
                        {o.hidden ? " · Whole reply matched" : ""}
                        {o.issues ? " · Flagged" : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function Ranking({ a }: { a: Analysis }) {
  const [by, setBy] = useState<"tokens" | "elapsedMs" | "cost">("tokens");
  const eligible = a.pairs
    .filter((p) => p.qualified && p.metrics)
    .sort(
      (x, y) => (x.metrics![by] ?? Infinity) - (y.metrics![by] ?? Infinity),
    );
  const best = eligible[0]?.metrics?.[by];
  const known = eligible.every((p) => p.metrics![by] !== null);
  const winners = eligible.filter((p) => p.metrics![by] === best);
  return (
    <section className="panel pad consistency">
      <div className="netLine">
        <h2>Performance after verification</h2>
        <select
          aria-label="Prioritise performance"
          value={by}
          onChange={(e) => setBy(e.target.value as typeof by)}
        >
          <option value="tokens">Fewest tokens</option>
          <option value="elapsedMs">Fastest</option>
          <option value="cost">Lowest cost</option>
        </select>
      </div>
      {!eligible.length ? (
        <p>
          No recommendation. No configuration qualified across the full scope.
        </p>
      ) : (
        <>
          <p>
            <strong>
              {!known
                ? "No recommendation for this metric. Some measurements are unavailable."
                : (a.mode === "simulation"
                    ? "Illustrative choice"
                    : winners.length > 1
                      ? "Joint leaders"
                      : "Suggested configuration") +
                  " · " +
                  winners.map((w) => w.id).join(", ")}
            </strong>
          </p>
          <p>
            Medians per round across all tests. Pair totals overlap because
            reviewers share tester work. This view leaves human-approved
            defaults unchanged.
          </p>
          <div className="netTable">
            <table>
              <thead>
                <tr>
                  <th>Qualified pair</th>
                  <th>Tokens</th>
                  <th>Elapsed</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {eligible.map((p) => (
                  <tr key={p.id}>
                    <td>{p.id}</td>
                    <td>{number(p.metrics!.tokens)}</td>
                    <td>
                      {p.metrics!.elapsedMs === null
                        ? "Unknown"
                        : (p.metrics!.elapsedMs / 1000).toFixed(2) + " s"}
                    </td>
                    <td>
                      {p.metrics!.cost === null
                        ? "Unknown"
                        : "$" + p.metrics!.cost.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
export function Consistency({ id, data }: Props) {
  const [pairId, setPair] = useState("");
  const report = useStudy(id);
  const a = report.data;
  if (!a)
    return (
      <p role="status">{report.error?.message ?? "Checking judgments…"}</p>
    );
  const recorded = id === "day30-live";
  return (
    <>
      <section className="panel pad consistency">
        <div className="netLine">
          <h2>
            <Activity />
            {recorded ? "Day 30 · Live recording" : "Verification consistency"}
          </h2>
          <strong>
            {a.status === "complete"
              ? a.pairs.filter((p) => p.qualified).length +
                " of " +
                a.pairs.length +
                " qualify"
              : "Incomplete batch"}
          </strong>
          <span className="netTag">
            {a.tests.length} {a.tests.length === 1 ? "test" : "tests"} ·{" "}
            {a.rounds} {a.rounds === 1 ? "round" : "rounds"} · {a.mode}
          </span>
        </div>
        {recorded && (
          <p>
            <a href="https://github.com/leonard01/MeasureTrue-Preview/actions/runs/52532885647">
              29 December 2026 · Revision 2
            </a>{" "}
            · Read-only hosted grades. The archive omits raw answers, model
            identity and prompts.
          </p>
        )}
        <p>
          {a.rounds === 1
            ? "One round cannot establish repeatability. "
            : a.mode === "simulation"
              ? "Simulated repetitions cannot establish live consistency. "
              : "These results apply only to the observed examples. "}
          {a.calls} calls · {number(a.tokens)}{" "}
          {a.mode === "simulation" ? "illustrative " : ""}tokens counted once.
        </p>
        <div className="netTable">
          <table>
            <thead>
              <tr>
                <th>Network</th>
                <th>Clean rounds</th>
                <th>Tester correct</th>
                <th>Reviewed correct</th>
                <th>False passes</th>
                <th>False fails</th>
                <th>Gaps</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {a.pairs.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button
                      className="inspectPair"
                      onClick={() => {
                        setPair(p.id);
                        const heading = document.getElementById(
                          "consistency-details",
                        );
                        heading?.focus();
                        heading?.scrollIntoView({ block: "center" });
                      }}
                    >
                      {p.id}
                    </button>
                  </td>
                  <td>
                    {p.clean} / {a.rounds}
                  </td>
                  <td>{rate(p.pre)}</td>
                  <td>{rate(p.post)}</td>
                  <td>{p.post.falsePass}</td>
                  <td>{p.post.falseFail}</td>
                  <td>
                    {p.post.planned -
                      p.post.correct -
                      p.post.falsePass -
                      p.post.falseFail}
                  </td>
                  <td className={p.qualified ? "batchGood" : ""}>
                    {p.qualified
                      ? "Qualified"
                      : a.status === "complete"
                        ? "Excluded"
                        : "Incomplete"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Matched a={a} />
      <MethodComparison a={a} />
      <Findings a={a} key={pairId} pairId={pairId} setPair={setPair} />
      {!recorded && <HistoryPanel a={a} data={data} />}
      {(a.rounds > 1 || id.startsWith("batch-")) && <Ranking a={a} />}
    </>
  );
}
function MethodComparison({ a }: { a: Analysis }) {
  if (!a.pairs.some((p) => p.id.includes("TP3b") || p.id.includes("RP3")))
    return null;
  const testers = Array.from(
    new Set(a.pairs.map((p) => p.id.split(" ")[0])),
  ).map((t) => a.pairs.find((p) => p.id.startsWith(t + " + "))!);
  return (
    <section className="panel pad consistency">
      <h2>Independent assessments</h2>
      <p>
        Each tester runs once per reply and round. The same result goes to every
        selected reviewer. Usage includes excluded replies.
      </p>
      <div className="netTable">
        <table>
          <thead>
            <tr>
              {[
                "No review",
                "Correct",
                "Shared false passes",
                "Shared false fails",
                "Disputed",
                "Resolver errors",
                "Unclear inputs",
                "Calls",
                "Tokens",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {testers.map((p) => (
              <tr key={p.id}>
                <td>{p.id.split(" ")[0]}</td>
                <td>
                  {p.pre.correct} / {p.pre.planned}
                </td>
                {Object.values(p.branches).map((v, i) => (
                  <td key={i}>{p.id.startsWith("TP3") ? v : "—"}</td>
                ))}
                <td>{p.testerWork.calls ?? "—"}</td>
                <td>{p.testerWork.tokens ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>
          Reviewer corrections, regressions and additional usage
        </summary>
        <div className="netTable">
          <table>
            <thead>
              <tr>
                {[
                  "Pair",
                  "Correct",
                  "Fixed",
                  "Introduced",
                  "Persistent",
                  "Additional calls",
                  "Additional tokens",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.pairs.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>
                    {p.post.correct} / {p.post.planned}
                  </td>
                  {(["repairs", "regressions", "shared"] as const).map((k) => (
                    <td key={k}>{p.tests.reduce((n, t) => n + t[k], 0)}</td>
                  ))}
                  <td>{p.reviewWork.calls ?? "—"}</td>
                  <td>{p.reviewWork.tokens ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
function Matched({ a }: { a: Analysis }) {
  const stages = matchedTesters(a);
  if (!stages.length) return null;
  const work = ["TP1", "TP1b"].map((tp) => ({
    tp,
    ...a.pairs.find((p) => p.id.startsWith(tp + " + "))!.testerWork,
  }));
  return (
    <section className="panel pad consistency">
      <div className="netLine">
        <h2>TP1b compared with TP1</h2>
        <span className="netTag">
          {a.mode === "simulation" ? "Illustrative results" : "Live results"} ·{" "}
          {a.status}
        </span>
      </div>
      <p>
        Each row compares the same approved duties in the same rounds. Gains and
        regressions count conclusive judgments only. Both reviewers received the
        same tester findings.
      </p>
      <div className="netTable">
        <table>
          <thead>
            <tr>
              <th>Stage</th>
              <th>TP1 correct</th>
              <th>TP1b correct</th>
              <th>Both conclusive</th>
              <th>Gains</th>
              <th>Regressions</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((t) => (
              <tr key={t.label}>
                <td>{t.label}</td>
                <td>{rate(t.left)}</td>
                <td>{rate(t.right)}</td>
                <td>
                  {t.matched} / {t.left.planned}
                </td>
                <td>{t.gains}</td>
                <td>{t.regressions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stages.some((s) => s.differences.length) ? (
        <details>
          <summary>Changed judgments and coverage</summary>
          <div className="netTable">
            <table>
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Test · round</th>
                  <th>Duty</th>
                  <th>Oracle</th>
                  <th>TP1 → TP1b</th>
                  <th>Effect</th>
                </tr>
              </thead>
              <tbody>
                {stages.flatMap((t) =>
                  t.differences.map((d, i) => (
                    <tr key={t.label + i}>
                      <td>{t.label}</td>
                      <td>
                        {d.test} · {d.round}
                      </td>
                      <td>
                        {d.reply} · {d.duty}
                      </td>
                      <td>{d.reference}</td>
                      <td>
                        {labels[d.from]} → {labels[d.to]}
                      </td>
                      <td>{d.effect}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </details>
      ) : a.status === "complete" ? (
        <p>Both profiles produced the same grades on the required duties.</p>
      ) : null}
      <details>
        <summary>Tester workload before review</summary>
        <p>
          Includes excluded replies. Each tester is counted once per reply,
          regardless of the number of reviewers.
        </p>
        {work.map((w) => (
          <p key={w.tp}>
            {w.tp} · {number(w.calls)} calls · {number(w.tokens)} tokens ·{" "}
            {w.elapsedMs == null
              ? "Unknown time"
              : (w.elapsedMs / 1000).toFixed(2) + " s"}
          </p>
        ))}
      </details>
    </section>
  );
}
