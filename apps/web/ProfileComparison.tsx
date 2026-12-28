import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Play, Download, LoaderCircle } from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import {
  testing,
  reviewing,
  recorded,
  reviewers,
  testers,
  estimate,
  incompatible,
  needsProvider,
  type Selection,
  type Suite,
} from "../../packages/contracts/profiles.ts";
import type { ComparisonCatalog } from "../api/execution.ts";
import type { ProfileReport } from "../../packages/reporting/profiles.ts";

async function request<T>(id = "", body?: Selection): Promise<T> {
  const r = await fetch(
    "/api/execution/comparisons" + (id ? "/" + id : ""),
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.message);
  return data;
}
const toggle = <T,>(list: T[], key: T) =>
  list.includes(key) ? list.filter((p) => p !== key) : [...list, key];
const date = (d: string) => new Date(d).toLocaleString("en-GB");
const time = (n: number) => (n / 1000).toFixed(2) + " s";
const quantity = (n: number | null) =>
  n === null ? "Unknown" : n.toLocaleString("en-US");
const initial: Selection = {
  mode: "recorded",
  suite: "all",
  testers: ["TP1a", "TP1bFacts"],
  reviewers: ["none", "RP1c", "RP1d"],
  targets: [],
};
const sourceName = (mode: string, suite: string) =>
  mode === "recorded"
    ? "Recorded · " + recorded[suite as Suite].name
    : mode === "live"
      ? "Live · approved"
      : "Offline · approved";
function Setup({
  data,
  select,
}: {
  data: ComparisonCatalog;
  select: (id: string) => void;
}) {
  const [s, set] = useState(initial);
  const start = useMutation({
    mutationFn: (cmd: Selection) => request<{ id: string }>("", cmd),
    onSuccess: (r) => select(r.id),
  });
  const tests = data.tests.filter((t) =>
    s.targets.some((p) => p.id === t.pin.id),
  );
  const scope = s.suite !== "approved" ? recorded[s.suite] : null;
  const replies = scope?.replies ?? tests.reduce((n, t) => n + t.replies, 0);
  const checks = scope?.checks ?? tests.reduce((n, t) => n + t.checks, 0);
  const blocked =
    incompatible(s) ||
    (needsProvider(s) && !data.live
      ? "Connect a tool-free provider for live calls."
      : "");
  const calls = estimate(s, replies, checks);
  const busy = data.busy || start.isPending;
  return (
    <section className="panel pfSetup">
      <div className="runHead">
        <h2>Compare profiles</h2>
        <select
          aria-label="Evidence source"
          value={scope ? s.suite : s.mode}
          onChange={(e) => {
            const k = e.target.value;
            if (k === "live" || k === "offline")
              set({
                suite: "approved",
                mode: k,
                testers: ["TP0"],
                reviewers: ["none"],
                targets: [],
              });
            else {
              const suite = k as Suite;
              set({
                ...initial,
                suite,
                reviewers: s.reviewers,
                testers: scope
                  ? s.testers.filter((t) => recorded[suite].testers.includes(t))
                  : initial.testers,
              });
            }
          }}
        >
          {(Object.keys(recorded) as Suite[]).map((k) => (
            <option key={k} value={k}>
              Recorded · {recorded[k].name}
            </option>
          ))}
          <option value="offline">Approved tests · Offline</option>
          <option value="live">Approved tests · Live</option>
        </select>
      </div>
      <p className="runNote">
        {scope
          ? "Replay saved T08 and T09 evidence locally. The original eight support every profile. Fresh replies have two recorded testers."
          : s.mode === "offline"
            ? "Use deterministic checks or simulate TP1a on T04 and T05."
            : "Send approved, saved replies for assessment. Select only T08 and T09 for extraction or established facts."}
      </p>
      {!scope && (
        <div className="pfGrid">
          {data.tests.map(({ pin, ready, replies }) => (
            <label className="runChoice" key={pin.id}>
              <input
                type="checkbox"
                disabled={!ready}
                checked={tests.some((t) => t.pin.id === pin.id)}
                onChange={() =>
                  set({
                    ...s,
                    targets: s.targets.some((p) => p.id === pin.id)
                      ? s.targets.filter((p) => p.id !== pin.id)
                      : [...s.targets, pin],
                  })
                }
              />
              {pin.id} ·{" "}
              {ready
                ? "r" + pin.revision + " · " + replies + " replies"
                : "Approval needed"}
            </label>
          ))}
        </div>
      )}
      <fieldset>
        <legend>Testing profiles</legend>
        <div className="pfGrid">
          {testers.map((k) => (
            <label className="runChoice" key={k}>
              <input
                type="checkbox"
                disabled={!!scope && !scope.testers.includes(k)}
                checked={s.testers.includes(k)}
                onChange={() => set({ ...s, testers: toggle(s.testers, k) })}
              />
              <span>
                <b>{testing[k].name}</b>
                <small>
                  {scope && k === "TP0"
                    ? "Apply the benchmark’s deterministic returns rules."
                    : testing[k].description}
                </small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Review profiles</legend>
        <div className="pfGrid">
          {reviewers.map((k) => (
            <label className="runChoice" key={k}>
              <input
                type="checkbox"
                checked={s.reviewers.includes(k)}
                onChange={() =>
                  set({ ...s, reviewers: toggle(s.reviewers, k) })
                }
              />
              <span>
                <b>{reviewing[k].name}</b>
                <small>{reviewing[k].description}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="pfAction">
        <div>
          <b>
            {s.testers.length * s.reviewers.length} combinations · {replies}{" "}
            replies · {checks} checks each
          </b>
          <div>
            {calls.min === calls.max ? calls.min : calls.min + "–" + calls.max}{" "}
            planned provider calls{" "}
            {scope ? "· Historical costs shown separately" : ""}
          </div>
        </div>
        <Button disabled={busy || !!blocked} onClick={() => start.mutate(s)}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Play />}
          {busy
            ? "Run in progress"
            : scope
              ? "Replay comparison"
              : "Run comparison"}
        </Button>
      </div>
      {(blocked || start.error) && (
        <p className="runWarn" role="alert">
          {blocked || start.error?.message}
        </p>
      )}
    </section>
  );
}
function Results({ report: r }: { report: ProfileReport }) {
  const [index, set] = useState(0),
    [exceptions, filter] = useState(true);
  const pair = r.pairs[index],
    archive = r.selection.mode === "recorded";
  const rows = pair?.details.filter(
    (d) =>
      !exceptions ||
      !d.outcome.startsWith("Verified") ||
      d.before !== d.after ||
      d.differentDecision ||
      d.disagreement,
  );
  return (
    <section className="panel">
      <div className="runHead">
        <h2>
          {r.status === "Running" && <LoaderCircle className="animate-spin" />}
          {r.status} · {sourceName(r.selection.mode, r.selection.suite)}
        </h2>
        {r.finished && (
          <a
            className="pfLink"
            href={"/api/execution/comparisons/" + r.id + "/export"}
            download={"comparison-" + r.id + ".json"}
          >
            <Download size={16} /> Save report
          </a>
        )}
      </div>
      <p className="runNote">
        {date(r.started)} · {r.observations.length} stages saved ·{" "}
        {r.dispatched} new calls{" "}
        {r.elapsedMs !== undefined && "· " + time(r.elapsedMs) + " wall time"}
      </p>
      {r.error && (
        <p role="alert" className="runWarn">
          {r.error}
        </p>
      )}
      {r.status === "Interrupted" && (
        <p className="runWarn">
          Check the saved stages and provider ledger before starting a new run.
        </p>
      )}
      {pair && (
        <>
          <div className="pfAction">
            <b>
              {r.pairs.filter((p) => p.qualified).length} of {r.pairs.length}{" "}
              eligible
            </b>
            <span>
              Eligibility requires complete live assessment, all required grades
              correct and no stage warnings or failures. All combinations remain
              available for inspection.
            </span>
          </div>
          <p className="pfAction">
            {archive ? "Historical" : "Run"} totals · {r.totals.calls} calls ·{" "}
            {quantity(r.totals.tokens)} tokens · {time(r.totals.elapsedMs)}{" "}
            summed stage time · {time(r.totals.queueMs)} queued. Shared stages
            count once. Tool-free · 0 tools. Model cost{" "}
            {r.totals.calls ? "unavailable" : "0"}. No human grading during
            execution. Oracle preparation is separate.
          </p>
          <p className="runNote">
            Select a combination to inspect its judgments. Accuracy uses
            settled, graded checks. Coverage counts conclusive grades across all
            applicable checks.{" "}
            {archive ? "Recorded comparisons are research evidence only." : ""}
          </p>
          <div className="pfScroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Tester + review",
                    "Eligible",
                    "Planned",
                    "Coverage",
                    "Scorable",
                    "Correct / scored",
                    "False pass",
                    "False fail",
                    "Open",
                    "Disputed",
                    "Calls",
                    "Tokens",
                    "Stage time",
                    "Model cost",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.pairs.map((p, i) => (
                  <tr key={i} className={index === i ? "pfSelected" : ""}>
                    <td>
                      <button aria-pressed={index === i} onClick={() => set(i)}>
                        {testing[p.tp].name} + {reviewing[p.rp].name}
                      </button>
                    </td>
                    <td>{p.qualified ? "Yes" : "No"}</td>
                    <td>{p.verification.planned}</td>
                    {[
                      p.verification.coverage,
                      p.verification.scorable,
                      p.verification.accuracy,
                      p.verification.falsePass,
                      p.verification.falseFail,
                    ].map((v, k) => (
                      <td key={k}>
                        {v.d
                          ? v.n + " / " + v.d + " · " + v.percent + "%"
                          : "N/A"}
                      </td>
                    ))}
                    <td>{p.counts.open}</td>
                    <td>{p.counts.disputed}</td>
                    <td>{p.metrics.calls}</td>
                    <td>{quantity(p.metrics.tokens)}</td>
                    <td>{time(p.metrics.elapsedMs)}</td>
                    <td>{p.metrics.calls ? "Unknown" : "0"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="runHead">
            <h3>
              {testing[pair.tp].name} + {reviewing[pair.rp].name}{" "}
              {pair.qualified
                ? "· Verified on this scope"
                : pair.missing
                  ? "· Missing stages"
                  : ""}
            </h3>
            <label>
              <input
                type="checkbox"
                checked={exceptions}
                onChange={() => filter(!exceptions)}
              />{" "}
              Changes and exceptions only
            </label>
          </div>
          <p className="runNote">
            {pair.counts.falsePass} false passes among {pair.scoredViolations}{" "}
            graded violations · {pair.counts.falseFail} false fails among{" "}
            {pair.scoredCompliant} graded compliant obligations ·{" "}
            {pair.disagreements} opposing judgments
          </p>
          <p className="runNote">
            {pair.counts.verifiedPass} verified passes ·{" "}
            {pair.counts.verifiedFail} verified fails · {pair.metrics.failures}{" "}
            failed stages · {pair.metrics.warnings} warnings ·{" "}
            {time(pair.metrics.queueMs)} queued
          </p>
          <p className="runNote">
            Decision accuracy ·{" "}
            {pair.verification.decisionAccuracy.d
              ? pair.verification.decisionAccuracy.n +
                " / " +
                pair.verification.decisionAccuracy.d
              : "N/A"}{" "}
            · References ·{" "}
            {Object.entries(pair.verification.sources)
              .map(([s, n]) => s + " (" + n + ")")
              .join(", ")}
          </p>
          {!!pair.verification.gaps.length && (
            <details>
              <summary>
                {pair.verification.gaps.length} required duties without a score
              </summary>
              {pair.verification.gaps.map((g) => (
                <p key={g.reply + g.id}>
                  {g.reply} · {g.criterion} ({g.id}) · {g.reason} · evidence{" "}
                  {g.evidence.slice(0, 12)}
                </p>
              ))}
            </details>
          )}
          {!rows.length ? (
            <p>No changes or exceptions.</p>
          ) : (
            <div className="pfScroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Reply · check",
                      "Tester",
                      "RP1a",
                      "Final",
                      "Reference",
                      "Outcome",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.key + d.id}>
                      <td>
                        <details>
                          <summary>
                            {d.key} · {d.label}
                          </summary>
                          <p>{d.requirement}</p>
                          {d.initial && <p>Tester · {d.initial}</p>}
                          {d.review && <p>RP1a · {d.review}</p>}
                          {d.reason &&
                            d.reason !== d.review &&
                            d.reason !== d.initial && <p>Final · {d.reason}</p>}
                        </details>
                      </td>
                      <td>
                        {d.before}
                        {d.differentDecision && <div>Decision differs</div>}
                      </td>
                      <td>{d.vote ?? "—"}</td>
                      <td>{d.after}</td>
                      <td>{d.expected}</td>
                      <td>{d.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <details>
        <summary>Evidence and stage history</summary>
        <p>Plan · {r.hash}</p>
        <p>
          {[...r.versions.testing, ...r.versions.reviewing]
            .map((v) => v.name + " · " + v.version)
            .join(" / ")}
        </p>
        {r.evidence.map((e) => (
          <p key={e.key}>
            {e.key} · {e.pin.pack} · revision {e.pin.revision} · {e.inputHash}
          </p>
        ))}
        {r.observations
          .filter((o) => !pair || pair.stages.includes(o.key))
          .map((o) => (
            <p key={o.key}>
              {r.evidence[o.index].key} · {o.tp} {o.stage} {o.criterion} ·{" "}
              {o.metric.calls} calls · {quantity(o.metric.tokens)} tokens ·{" "}
              {time(o.metric.elapsedMs)} ·{" "}
              {o.failure || o.warnings.join(" ") || "Complete"}
            </p>
          ))}
      </details>
    </section>
  );
}
export function ProfileComparison() {
  const [selected, set] = useState<string>();
  const catalog = useQuery({
    queryKey: ["comparisons"],
    queryFn: () => request<ComparisonCatalog>(),
    refetchInterval: (q) => (q.state.data?.busy ? 1000 : 5000),
  });
  const data = catalog.data;
  const id = selected ?? data?.active ?? data?.history[0]?.id;
  const report = useQuery({
    queryKey: ["comparison", id],
    queryFn: () => request<ProfileReport>(id),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === "Running" ? 900 : false),
  });
  if (!data)
    return (
      <p role="status">
        {catalog.error ? "Unable to load profiles." : "Loading profiles…"}
      </p>
    );
  function select(key: string) {
    set(key);
    void catalog.refetch();
    window.scrollTo(0, 0);
  }
  return (
    <div className="runLayout pfPage">
      {id ? (
        <>
          <div className="runHead">
            <Button variant="outline" onClick={() => select("")}>
              New comparison
            </Button>
            <select
              aria-label="Comparison history"
              value={id}
              onChange={(e) => select(e.target.value)}
            >
              {data.history.map((h) => (
                <option value={h.id} key={h.id}>
                  {date(h.started)} · {sourceName(h.mode, h.suite)}
                </option>
              ))}
            </select>
          </div>
          {report.data ? (
            <Results key={id} report={report.data} />
          ) : (
            <p role="status">
              {report.error
                ? "Could not verify this comparison."
                : "Loading results…"}
            </p>
          )}
        </>
      ) : (
        <>
          {!!data.history.length && (
            <Button
              variant="outline"
              onClick={() => select(data.history[0].id)}
            >
              Back to comparison history
            </Button>
          )}
          <Setup data={data} select={select} />
        </>
      )}
    </div>
  );
}
