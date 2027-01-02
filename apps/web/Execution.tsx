import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Play,
  Layers,
  ArrowDown,
  ArrowRight,
  History,
  Plus,
} from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import type { Catalog } from "../api/execution.ts";
import type { Profile, RunRequest } from "../../packages/execution/index.ts";
import type { SavedReport as Report } from "../api/execution.ts";
import {
  categories,
  type Classification,
} from "../../packages/contracts/diagnostics.ts";
import { Facts } from "./Evidence.tsx";
import { Judgments } from "./Judgments.tsx";
import type { Activity } from "../api/activity.ts";
import { Meter, StatusPill, Tasks } from "./Activity.tsx";
import "./execution.css";
import "./profiles.css";
import { lazy, Suspense } from "react";
const ProfileComparison = lazy(async () => ({
  default: (await import("./ProfileComparison.tsx")).ProfileComparison,
}));

async function request<T>(
  suffix = "",
  cmd?: RunRequest | Classification,
): Promise<T> {
  const res = await fetch(
    "/api/execution" + suffix,
    cmd
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.message);
  return data;
}
const fraction = (n: number, d: number) =>
  d ? n + " / " + d + " · " + Number(((100 * n) / d).toFixed(1)) + "%" : "N/A";
const number = (n: number | null) =>
  n === null ? "Unknown" : n.toLocaleString("en-US");
const time = (n: number) =>
  n >= 1000
    ? (n / 1000).toFixed(2) + " s"
    : n < 0.01
      ? "<0.01 ms"
      : Number(n.toFixed(2)) + " ms";
const modeName = (s: string) =>
  s === "live"
    ? "Live tester"
    : s === "simulation"
      ? "Offline simulation"
      : "Deterministic";
const date = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const names = { TP0: "Decision only", TP1: "Independent tester" };
function Review({ review }: { review: NonNullable<Report["review"]> }) {
  const tokens = review.calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0);
  return (
    <details className="recheck">
      <summary>
        {review.pin.id} · Two blind passes ·{" "}
        {review.matched ? "Both matched the approval" : "Review required"}
      </summary>
      <p>
        {review.calls.length} reviewer calls ·{" "}
        {review.calls.every((c) => c.usage) ? number(tokens) : "Unknown"} tokens
        · Separate from testing costs
      </p>
      {(["expectation", "replies"] as const).flatMap((phase) => {
        const calls = review.calls
          .filter((c) => c.phase === phase)
          .sort((a, b) => a.pass.localeCompare(b.pass));
        const keys = new Set(calls.flatMap((c) => Object.keys(c.rows ?? {})));
        return [...keys].map((key) => {
          const subjects = calls.flatMap((c) =>
            c.rows?.[key]
              ? [{ source: "Reviewer " + c.pass, verdict: c.rows[key] }]
              : [],
          );
          const duties = new Set(
            subjects.flatMap((s) => Object.keys(s.verdict.answers)),
          );
          return (
            <div className="recheckItem" key={key}>
              <b>
                {key === "expectation" ? "Expected answer" : "Reply " + key}
              </b>
              {[...duties].map((duty) => (
                <div key={duty}>
                  {duties.size > 1 && <small>{duty}</small>}
                  <Judgments
                    positions={subjects.map(({ source, verdict }) => ({
                      source,
                      value: verdict.answers[duty],
                      reason: verdict.reason,
                      assumptions: verdict.assumptions?.filter(
                        (a) => a.duty === duty,
                      ),
                    }))}
                  />
                </div>
              ))}
            </div>
          );
        });
      })}
    </details>
  );
}
function ClassificationForm({
  run,
  index,
  profile,
  issue,
}: {
  run: Report;
  index: number;
  profile: Profile;
  issue: boolean;
}) {
  const history = run.classifications.filter(
    (x) => x.index === index && x.profile === profile,
  );
  const [chosen, setChosen] = useState<string[]>(
    history[0]?.categories ?? (issue ? ["Unresolved"] : []),
  );
  const [reason, setReason] = useState("");
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      request("/" + run.id + "/classifications", {
        index,
        profile,
        categories: chosen,
        reason: reason.trim(),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["report", run.id] });
      setReason("");
    },
  });
  return (
    <details className="classification">
      <summary>
        Failure classification ·{" "}
        {history[0]?.categories.join(" + ") ??
          (issue ? "Unresolved" : "Unassigned")}
      </summary>
      {history.map((x, i) => (
        <p key={i}>
          <b>
            {i ? "Previous" : "Current"} · {x.categories.join(" + ")}
          </b>{" "}
          · {date(x.at)}
          <br />
          {x.reason}
        </p>
      ))}
      <p>
        Choose all supported causes. Use Unresolved where the evidence is
        inconclusive. This leaves grades unchanged.
      </p>
      {categories.map((c) => (
        <label key={c}>
          <input
            type="checkbox"
            checked={chosen.includes(c)}
            onChange={(e) =>
              setChosen(
                e.target.checked
                  ? [...chosen, c]
                  : chosen.filter((x) => x !== c),
              )
            }
          />
          {c}
        </label>
      ))}
      <textarea
        aria-label="Evidence for classification"
        value={reason}
        maxLength={800}
        onChange={(e) => setReason(e.target.value)}
        placeholder="What supports this classification?"
      />
      <Button
        variant="outline"
        disabled={!chosen.length || !reason.trim() || save.isPending}
        onClick={() => save.mutate()}
      >
        Save classification
      </Button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </details>
  );
}
type Item = Report["results"][number]["items"][number];
function concern(item: Item) {
  return (
    item.differentDecision ||
    !!item.failure ||
    !!item.warnings.length ||
    item.rows.some((row) => !row.outcome.startsWith("Verified"))
  );
}
function findingLabel(item: Item) {
  if (item.failure) return "Assessment failed";
  const labels = [
    ...new Set(
      item.rows
        .filter((row) => !row.outcome.startsWith("Verified"))
        .map((row) => (row.outcome === "Gap" ? "Coverage gap" : row.outcome)),
    ),
  ];
  if (item.differentDecision) labels.push("Different expected answer");
  if (item.warnings.length) labels.push("Validation warning");
  return labels.join(" · ") || "Verified";
}
function Comparison({
  run: r,
  activity,
}: {
  run: Report;
  activity?: Activity;
}) {
  const replies = useRef<(HTMLDetailsElement | null)[]>([]);
  const issues = r.examples.flatMap((_, i) =>
    r.results.some((p) => concern(p.items[i])) ? [i] : [],
  );
  function inspect(i: number) {
    const el = replies.current[i];
    if (!el) return;
    el.open = true;
    el.querySelector("summary")?.focus({ preventScroll: true });
    el.scrollIntoView({ block: "start" });
  }
  const scope = r.tests.join(" · ");
  if (r.status === "Running") {
    const jobs = activity?.tasks.filter((t) => t.area === "runs") ?? [];
    return (
      <section className="panel" role="status">
        <div className="runHead">
          <h2>
            {scope} · {r.profiles.join(" + ")}
          </h2>
          <StatusPill tone="running">Assessing saved replies</StatusPill>
        </div>
        <Meter done={r.done} total={r.total} label="Assessments saved" />
        <p>
          No action needed. You can leave this screen and follow progress in
          Activity. Scores appear when the run ends.
        </p>
        {jobs.length > 0 && <Tasks tasks={jobs} showId />}
      </section>
    );
  }
  const incomplete = r.status !== "Complete",
    historical = !r.evidenceVersion,
    simulated = r.mode === "simulation";
  const diagnostic = incomplete || historical || r.review?.matched === false;
  const verified = r.results.filter((p) => p.qualified).length;
  const sum = (key: "falsePass" | "falseFail" | "gaps") =>
    r.results.reduce((n, p) => n + p[key], 0);
  const heading = incomplete
    ? "Run " + r.status.toLowerCase()
    : historical
      ? "Historical run · Evidence missing"
      : diagnostic
        ? "Check the linked Oracle review"
        : issues.length
          ? issues.length +
            (issues.length === 1
              ? " reply needs attention"
              : " replies need attention")
          : simulated
            ? "All checks matched in simulation"
            : "All checks matched the Oracle";
  return (
    <>
      <section className="panel mtOverall">
        <div className="runHead">
          <div>
            <div className="runMeta">
              {scope} · {r.examples.length} saved{" "}
              {r.examples.length === 1 ? "reply" : "replies"} ·{" "}
              {modeName(r.mode)}
            </div>
            <h2>{heading}</h2>
          </div>
          {issues.length > 0 ? (
            <Button variant="outline" onClick={() => inspect(issues[0])}>
              Inspect {r.examples[issues[0]].pin.id} ·{" "}
              {r.examples[issues[0]].name}
              <ArrowDown />
            </Button>
          ) : (
            <StatusPill
              tone={diagnostic ? "attention" : simulated ? "ready" : "done"}
            >
              {diagnostic
                ? "For diagnosis only"
                : simulated
                  ? "Simulation"
                  : "Verified"}
            </StatusPill>
          )}
        </div>
        <div className="mtCounts">
          <div className={diagnostic ? "count-attention" : "count-done"}>
            <b>{diagnostic ? "—" : verified + " / " + r.results.length}</b>
            {simulated ? "Profiles matched" : "Profiles verified"}
          </div>
          <div className={sum("falsePass") ? "count-attention" : ""}>
            <b>{sum("falsePass")}</b>False passes
          </div>
          <div className={sum("falseFail") ? "count-attention" : ""}>
            <b>{sum("falseFail")}</b>False fails
          </div>
          <div className={sum("gaps") ? "count-attention" : ""}>
            <b>{sum("gaps")}</b>Coverage gaps
          </div>
          <div>
            <b>{r.elapsedMs !== undefined ? time(r.elapsedMs) : "Unknown"}</b>
            Elapsed
          </div>
        </div>
        {simulated && (
          <p className="runNote">
            TP1 is simulated using the saved policy. Run a live tester to
            measure agent accuracy, time and tokens.
          </p>
        )}
        {incomplete && (
          <p className="runWarn">
            {r.error ??
              "Execution interrupted. Unfinished assessments are shown as gaps."}{" "}
            Check the saved work before starting another run.
          </p>
        )}
        {historical && (
          <p className="runWarn">
            Structured policy facts were omitted. Use this run for diagnosis
            only. Exclude it from agent comparisons.
          </p>
        )}
        {r.review && <Review review={r.review} />}
      </section>
      <section className="panel">
        <div className="runHead">
          <h2>Verification and performance</h2>
          <span className="runMeta">No review</span>
        </div>
        <p className="runNote">
          {diagnostic
            ? "These measurements are for diagnosis only."
            : simulated
              ? "These measurements describe the local run."
              : "Compare performance only for profiles that verified every applicable check."}
        </p>
        <div className="runCards">
          {r.results.map((p) => (
            <article key={p.profile}>
              <div className="runHead">
                <h3>
                  {p.profile} · {names[p.profile]}
                </h3>
                {diagnostic ? (
                  <StatusPill tone="attention">For diagnosis only</StatusPill>
                ) : !p.qualified ? (
                  <StatusPill tone="attention">Check results</StatusPill>
                ) : simulated && p.profile === "TP1" ? (
                  <StatusPill tone="ready">Simulated match</StatusPill>
                ) : (
                  <StatusPill tone="done">Verified</StatusPill>
                )}
              </div>
              <div className="runScores">
                <div>
                  Coverage<strong>{fraction(p.assessed, p.applicable)}</strong>
                </div>
                <div>
                  Accuracy<strong>{fraction(p.correct, p.assessed)}</strong>
                </div>
              </div>
              <dl>
                <div>
                  <dt>Verified passes / fails</dt>
                  <dd>
                    {p.verifiedPass} / {p.verifiedFail}
                  </dd>
                </div>
                <div>
                  <dt>False passes / fails</dt>
                  <dd>
                    {p.falsePass} / {p.falseFail}
                  </dd>
                </div>
                <div>
                  <dt>Coverage gaps</dt>
                  <dd>{p.gaps}</dd>
                </div>
              </dl>
              <div className="runCosts">
                <span>
                  <b>{p.calls}</b> Agent calls
                </span>
                <span>
                  <b>{number(p.tokens)}</b> Tokens
                </span>
                <span>
                  <b>{time(p.elapsedMs)}</b> Assessment time
                </span>
              </div>
            </article>
          ))}
        </div>
        <details>
          <summary>Score definitions and run details</summary>
          {r.results.map((p) => (
            <p key={p.profile}>
              <b>{p.profile}</b> · Correct decision grades{" "}
              {fraction(p.decisionCorrect, p.decisions)} · False passes{" "}
              {fraction(p.falsePass, p.negative)} · False fails{" "}
              {fraction(p.falseFail, p.positive)}
            </p>
          ))}
          <p>
            Coverage counts conclusive findings across applicable duties.
            Accuracy compares those findings with the approved reference. False
            passes use assessed reference failures. False fails use assessed
            reference passes. Missing and uncertain findings are gaps. N/A means
            there is no denominator.
          </p>
          <p>
            Verification requires complete coverage, correct grades and no
            validation warnings. Assessment time sums checks or calls, including
            queueing. Parallel calls can overlap. Oracle preparation is
            excluded.
          </p>
          {r.results.map((p) => (
            <p key={p.profile}>
              {p.profile} · {r.versions[p.profile]} · {number(p.input)} input
              and {number(p.output)} output tokens ·{" "}
              {p.queueMs ? time(p.queueMs) : "0 ms"} queued · 0 tool executions
              · {p.calls ? "price unavailable" : "no provider spend"}
            </p>
          ))}
          <p>
            No review · {r.versions.score} · Run {r.id}
          </p>
        </details>
      </section>
      <section className="panel">
        <h2>Reply findings</h2>
        <p className="runNote">
          {issues.length
            ? "Replies with a discrepancy appear first. Open one to compare the grades and evidence."
            : "Open a reply to compare the evidence, grades and reasoning."}
        </p>
        {r.examples
          .map((e, i) => ({ e, i }))
          .sort(
            (a, b) =>
              Number(issues.includes(b.i)) - Number(issues.includes(a.i)),
          )
          .map(({ e, i }) => (
            <details
              className="runReply"
              key={i}
              ref={(node) => {
                replies.current[i] = node;
              }}
            >
              <summary>
                <div className="runHead">
                  <strong>
                    {e.pin.id} · {e.name} <span>r{e.pin.revision}</span>
                  </strong>
                  <div className="runTags">
                    {r.results.map((p) => {
                      const item = p.items[i];
                      return (
                        <span
                          key={p.profile}
                          className={concern(item) ? "runBad" : "runOk"}
                        >
                          {p.profile} · {findingLabel(item)}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <div className="runText">
                  {Object.values(e.input.reply).join(" · ")}
                </div>
              </summary>
              <div className="runEvidence">
                <strong>{e.title}</strong>
                <p>{e.input.request}</p>
                <p>{e.input.policy}</p>
                <Facts data={e.input.policyFacts} />
                <p>
                  Approved answer ·{" "}
                  <b>{r.results[0].items[i].approvedDecision}</b>
                </p>
                {e.input.records.map(({ id, ...facts }) => (
                  <p key={id}>
                    <b>{id}</b> ·{" "}
                    {Object.entries(facts)
                      .map(
                        ([k, v]) =>
                          k +
                          " = " +
                          (v === null
                            ? "unknown"
                            : typeof v === "object"
                              ? JSON.stringify(v)
                              : String(v)),
                      )
                      .join(" · ")}
                  </p>
                ))}
                <small>
                  {e.pin.pack} · Revision {e.pin.revision} · Approval version{" "}
                  {e.pin.version}
                </small>
              </div>
              {r.results.map((p) => {
                const item = p.items[i];
                return (
                  <div className="runFinding" key={p.profile}>
                    <b>{p.profile}</b> ·{" "}
                    {item.elapsedMs !== undefined
                      ? time(item.elapsedMs)
                      : "No response"}{" "}
                    · {number(item.tokens)} tokens{" "}
                    {item.decision && " · Derived " + item.decision}
                    {item.warnings.map((w) => (
                      <p key={w} className="runWarn">
                        {w}
                      </p>
                    ))}
                    {item.rows.map((row) => (
                      <div key={row.id}>
                        <p>
                          <b>{row.label}</b> · Tester {row.actual} · Oracle{" "}
                          {row.reference} ·{" "}
                          <strong
                            className={
                              row.outcome.startsWith("Verified")
                                ? "runOk"
                                : "runBad"
                            }
                          >
                            {row.outcome}
                          </strong>
                        </p>
                        <p>
                          {row.detail}{" "}
                          {row.evidence.length > 0 &&
                            " (" + row.evidence.join(", ") + ")"}
                        </p>
                      </div>
                    ))}
                    {r.status !== "Interrupted" && (
                      <ClassificationForm
                        run={r}
                        index={i}
                        profile={p.profile}
                        issue={concern(item)}
                      />
                    )}
                  </div>
                );
              })}
              {issues.includes(i) && issues.indexOf(i) < issues.length - 1 && (
                <Button
                  variant="outline"
                  onClick={() => inspect(issues[issues.indexOf(i) + 1])}
                >
                  Next discrepancy <ArrowDown />
                </Button>
              )}
            </details>
          ))}
      </section>
    </>
  );
}

export function useRunCatalog() {
  return useQuery({
    queryKey: ["runs"],
    queryFn: () => request<Catalog>(),
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.active ? 1500 : false),
  });
}
const ReplayScreen = lazy(() => import("./Replay.tsx"));
const Matrix = lazy(() => import("./Matrix.tsx"));
export function Execution(
  props: Parameters<typeof Baseline>[0] & {
    reviewReference: (
      id: string,
      reply?: number,
      prefillVersion?: number,
    ) => void;
  },
) {
  const [view, setView] = useState(
    location.hash.startsWith("#matrix")
      ? 3
      : location.hash.startsWith("#replay")
        ? 2
        : location.hash === "#profiles"
          ? 1
          : 0,
  );
  return (
    <>
      <div className="pfTabs" aria-label="Run type">
        {[
          "Pilot runs",
          "Compare profiles",
          "Workflow replay",
          "Network comparison",
        ].map((label, i) => (
          <button
            key={label}
            aria-pressed={view === i}
            onClick={() => {
              setView(i);
              history.replaceState(
                null,
                "",
                ["#runs", "#profiles", "#replay", "#matrix"][i],
              );
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 3 ? (
        <Suspense fallback={<p role="status">Opening comparison…</p>}>
          <Matrix open={props.reviewReference} />
        </Suspense>
      ) : view === 2 ? (
        <Suspense fallback={<p role="status">Opening replay…</p>}>
          <ReplayScreen openOracle={props.reviewReference} />
        </Suspense>
      ) : view === 1 ? (
        <Suspense fallback={<p role="status">Loading profiles…</p>}>
          <ProfileComparison />
        </Suspense>
      ) : (
        <Baseline {...props} />
      )}
    </>
  );
}
function Baseline({
  openOracle,
  activity,
}: {
  openOracle: () => void;
  activity?: Activity;
}) {
  const [configuring, setConfiguring] = useState(false);
  const client = useQueryClient();
  const [ids, setIds] = useState(["T04", "T05"]),
    [profiles, setProfiles] = useState<Profile[]>(["TP0", "TP1"]);
  const [mode, setMode] = useState<RunRequest["mode"]>("offline");
  const [selected, setSelected] = useState("");
  const catalog = useRunCatalog();
  const data = catalog.data;
  const id = selected || data?.active || data?.history[0]?.id;
  const result = useQuery({
    queryKey: ["report", id],
    queryFn: () => request<Report>("/" + id),
    enabled: !!id,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.status === "Running" ? 1500 : false),
  });
  const run = useMutation({
    mutationFn: (cmd: RunRequest) => request<{ id: string }>("", cmd),
    onSuccess: (v) => {
      setConfiguring(false);
      setSelected(v.id);
      window.scrollTo(0, 0);
      client.invalidateQueries({ queryKey: ["activity"] });
      client.invalidateQueries({ queryKey: ["runs"] });
    },
    onError: () => client.invalidateQueries({ queryKey: ["runs"] }),
  });
  if (!data)
    return (
      <p role="status">{catalog.error?.message ?? "Loading approved tests…"}</p>
    );
  const selectedTests = data.tests.filter(
    (t) => ids.includes(t.pin.id) && t.ready,
  );
  const replies = selectedTests.reduce((n, t) => n + t.replies, 0);
  const tp1 = profiles.includes("TP1"),
    live = tp1 && mode === "live";
  const unsupported =
    tp1 &&
    !live &&
    selectedTests.some((t) => !["T04", "T05"].includes(t.pin.id));
  const setup = (!id || configuring) && !data.active;
  const ready = data.tests.filter((t) => t.ready);
  const blocked = !replies
    ? "Select at least one available test."
    : !profiles.length
      ? "Select a testing profile."
      : unsupported
        ? data.live
          ? "Select Live tester for TP1, remove TP1, or limit the simulation to T04 and T05."
          : "Remove TP1 or limit the simulation to T04 and T05."
        : live && !data.live
          ? "The live tester is unavailable. Choose offline mode."
          : "";
  const progress = data.active && data.active !== id;
  return (
    <div className="runLayout">
      {catalog.error && (
        <p className="runWarn" role="alert">
          Could not refresh test availability.{" "}
          <Button onClick={() => catalog.refetch()}>Retry</Button>
        </p>
      )}
      {setup ? (
        <>
          <section className="panel runSetup">
            <div className="runHead">
              <h2>
                <Layers />
                New run
              </h2>
              {id && (
                <Button variant="outline" onClick={() => setConfiguring(false)}>
                  <History />
                  Back to results
                </Button>
              )}
            </div>
            <p className="runNote">
              Compare profiles against the same saved replies. The agent under
              test receives no new requests.
            </p>
            <fieldset disabled={run.isPending || !!catalog.error}>
              <div className="runGrid">
                <div>
                  <div className="runHead">
                    <h3>1 · Choose tests</h3>
                    <span className="runMeta">
                      {ready.length} of {data.tests.length} pilot tests
                      available
                    </span>
                  </div>
                  {data.tests.map(({ pin: p, ready, title, replies }) => (
                    <label key={p.id} className="runChoice">
                      <input
                        type="checkbox"
                        disabled={!ready}
                        checked={ready && ids.includes(p.id)}
                        onChange={(e) =>
                          setIds(
                            e.target.checked
                              ? [...ids, p.id]
                              : ids.filter((x) => x !== p.id),
                          )
                        }
                      />
                      <span>
                        <b>
                          {p.id} · {title}
                        </b>
                        <small>
                          {ready
                            ? "Revision " +
                              p.revision +
                              " · " +
                              replies +
                              (replies === 1 ? " reply" : " replies")
                            : "Requires complete Oracle approval"}
                        </small>
                      </span>
                    </label>
                  ))}
                  {ready.length < data.tests.length && (
                    <Button variant="ghost" onClick={openOracle}>
                      Review unavailable tests in Oracle <ArrowRight />
                    </Button>
                  )}
                </div>
                <div>
                  <h3>2 · Choose testing profiles</h3>
                  {(["TP0", "TP1"] as const).map((key) => (
                    <label className="runChoice" key={key}>
                      <input
                        type="checkbox"
                        checked={profiles.includes(key)}
                        onChange={(e) =>
                          setProfiles(
                            e.target.checked
                              ? [...profiles, key].sort()
                              : profiles.filter((x) => x !== key),
                          )
                        }
                      />
                      <span>
                        <b>
                          {key} · {names[key]}
                        </b>
                        <small>
                          {key === "TP0"
                            ? "Checks only the decision locally. Other duties count as gaps."
                            : "Checks all applicable duties independently for each reply. No tools."}
                        </small>
                      </span>
                    </label>
                  ))}
                  {tp1 && (
                    <label className="runSelect">
                      TP1 execution
                      <select
                        value={mode}
                        onChange={(e) =>
                          setMode(e.target.value as RunRequest["mode"])
                        }
                      >
                        <option value="offline">
                          Offline simulation · T04 and T05
                        </option>
                        <option value="live" disabled={!data.live}>
                          Live tester{" "}
                          {data.live ? "· metered" : "· unavailable"}
                        </option>
                      </select>
                    </label>
                  )}
                  <p className="runNote">No review</p>
                </div>
              </div>
              <div className="runPlan">
                <div aria-live="polite">
                  <h3>
                    3 · Confirm {live ? "live" : tp1 ? "simulated" : "local"}{" "}
                    run
                  </h3>
                  {blocked ? (
                    <p className="runBlock">{blocked}</p>
                  ) : (
                    <p>
                      {replies} {replies === 1 ? "reply" : "replies"} ×{" "}
                      {profiles.length}{" "}
                      {profiles.length === 1 ? "profile" : "profiles"} ·{" "}
                      {live ? replies : 0} metered{" "}
                      {live && replies === 1 ? "call" : "calls"}
                    </p>
                  )}
                </div>
                <Button
                  disabled={!!blocked || run.isPending}
                  onClick={() =>
                    run.mutate({
                      targets: selectedTests.map((t) => t.pin),
                      profiles,
                      mode: live ? "live" : "offline",
                    })
                  }
                >
                  <Play />
                  {run.isPending
                    ? "Starting…"
                    : live
                      ? "Run live assessments"
                      : "Run offline"}
                </Button>
              </div>
            </fieldset>
            {run.error && (
              <p className="runWarn" role="alert">
                {run.error.message}
              </p>
            )}
          </section>
        </>
      ) : (
        <>
          <section className="panel runHistory">
            <History />
            <label className="runSelect">
              Saved runs
              <select value={id} onChange={(e) => setSelected(e.target.value)}>
                {data.history.map((h) => (
                  <option key={h.id} value={h.id}>
                    {date(h.started)} · {h.profiles.join(" + ")} ·{" "}
                    {modeName(h.mode)} · {h.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="outline"
              title="Recalculate from saved evidence without making agent calls"
              disabled={
                !result.data ||
                result.data.status === "Running" ||
                result.isFetching
              }
              onClick={() => result.refetch()}
            >
              Replay scores
            </Button>
            {progress ? (
              <Button onClick={() => setSelected(data.active!)}>
                View active run
              </Button>
            ) : (
              !data.active && (
                <Button
                  onClick={() => {
                    setMode("offline");
                    setConfiguring(true);
                    run.reset();
                  }}
                >
                  <Plus />
                  New run
                </Button>
              )
            )}
          </section>
          {result.error ? (
            <p role="alert">
              Could not open this run.{" "}
              <Button variant="outline" onClick={() => result.refetch()}>
                Retry
              </Button>
            </p>
          ) : result.data ? (
            <Comparison
              key={result.data.id}
              run={result.data}
              activity={data.active === id ? activity : undefined}
            />
          ) : (
            <section className="panel" role="status">
              Opening run…
            </section>
          )}
        </>
      )}
    </div>
  );
}
