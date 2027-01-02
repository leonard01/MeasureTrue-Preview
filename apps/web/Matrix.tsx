import { Consistency } from "./Consistency.tsx";
import { useEffect, useState } from "react";
import { Dashboard, Drawer } from "./ComparisonResults.tsx";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Network as Branches,
  CheckCircle2,
  Timer,
  Play,
} from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import {
  tpIds,
  availableTPs,
  rpIds,
  availableRPs,
  tpLabels,
  rpLabels,
  limits,
  type MatrixRequest,
  type Network,
} from "../../packages/contracts/matrix.ts";
import type { MatrixCatalog } from "../api/matrix.ts";
import type { MatrixReport } from "../../packages/reporting/matrix.ts";
import { NetworkView } from "./Network.tsx";
import { BatchSelection, BatchResults } from "./Series.tsx";
import {
  forecast,
  maxRounds,
  type SeriesRequest,
} from "../../packages/contracts/series.ts";
import type { SeriesReport } from "../../packages/execution/series.ts";
import "./matrix.css";
import "./comparison.css";

const path = "/api/matrix";
async function api<T>(suffix = "", body?: unknown): Promise<T> {
  const res = await fetch(
    path + suffix,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.message || "Comparison unavailable.");
  return result;
}
const date = (s: string) => new Date(s).toLocaleString("en-GB");
const time = (ms: number) => (ms / 1000).toFixed(2) + " s";
const money = (cost: number | null) =>
  cost === null ? "Unknown" : "$" + cost.toFixed(3);
function choose<T>(ids: T[], k: T) {
  return ids.includes(k) ? ids.filter((v) => v !== k) : [...ids, k];
}
function Focus({
  graphs,
  focus,
  set,
}: {
  graphs: Network[];
  focus: string;
  set: (id: string) => void;
}) {
  return (
    <div className="netLine netPairs">
      {graphs.map((g) => (
        <button
          type="button"
          key={g.id}
          aria-pressed={focus === g.id}
          onClick={() => set(g.id)}
        >
          {g.id}
        </button>
      ))}
    </div>
  );
}
function Setup({
  data,
  view,
  run,
  busy,
  open,
}: {
  data: MatrixCatalog;
  view: (id: string) => void;
  run: (cmd: MatrixRequest | SeriesRequest) => void;
  busy: boolean;
  open: (id: string) => void;
}) {
  const requested = location.hash.split("/")[1];
  const [id, pick] = useState(
    requested ?? data.tests.find((t) => t.test.startsWith("G"))?.test ?? "T06",
  );
  const [testers, setT] = useState(tpIds),
    [reviewers, setR] = useState(rpIds);
  const [selected, setSelected] = useState("TP2 + RP2"),
    [live, setLive] = useState(location.hash.split("/")[2] === "live"),
    [confirmed, confirm] = useState(false);
  const [seconds, setSeconds] = useState(1800);
  const [batch, setBatch] = useState(false),
    [ids, setIds] = useState<string[]>([]),
    [rounds, setRounds] = useState(5);
  const t =
    data.tests.find((t) => t.test === id) ??
    (!requested
      ? (data.tests.find((t) => t.sample) ?? data.tests[0])
      : undefined);
  const picked = data.tests.filter((row) => ids.includes(row.test));
  const mode = live || (!batch && t && !t.sample) ? "live" : "simulation";
  const profiles = (batch ? picked[0] : t)?.workshop ? data.workshop : data;
  const config = mode === "live" ? profiles.live : profiles.simulation;
  const previous = data.defaults.find(
    (d) => d.test === t?.test && d.mode === mode,
  );
  const preset =
    !batch && previous && !previous.stale ? previous.baseline.graph : undefined;
  useEffect(() => {
    if (batch) return;
    setT(preset ? [preset.tp] : tpIds);
    setR(preset ? [preset.rp === "RP3" ? "RP3a" : preset.rp] : rpIds);
    setSelected(preset?.id ?? "TP2 + RP2");
    confirm(false);
  }, [mode, t?.test, preset?.version, previous?.version, batch]);
  const selectionKey = JSON.stringify([
    picked.map((row) => row.scope),
    rounds,
    testers,
    reviewers,
    seconds,
    config?.version,
  ]);
  useEffect(() => confirm(false), [selectionKey]);
  const graphs = (config ?? profiles.simulation).graphs.filter(
    (g) => testers.includes(g.tp) && reviewers.some((r) => r === g.rp),
  );
  const graph = graphs.find((g) => g.id === selected) ?? graphs[0];
  if (!t)
    return (
      <section className="panel pad">
        <h2>Approval required</h2>
        <p>
          Approve the test and reply judgments in the Oracle before comparing
          networks.
        </p>
        {requested && (
          <Button onClick={() => open(requested)}>Open Oracle</Button>
        )}
      </section>
    );
  const validRounds =
    Number.isInteger(rounds) && rounds >= 1 && rounds <= maxRounds;
  const totals = forecast(
    picked,
    picked.map((row) => {
      const catalogue = row.workshop ? data.workshop : data;
      return (catalogue[mode] ?? catalogue.simulation).graphs.filter((g) =>
        graphs.some((selected) => selected.id === g.id),
      );
    }),
    validRounds ? rounds : 0,
  );
  const l = batch ? totals : limits(graphs, t.replies);
  const calls = mode === "live" ? l.max : 0;
  const recent = data.recentUsage;
  const estimate = recent ? Math.ceil((recent.ms * calls) / 60000) : null;
  const factsMode = testers.some((t) => t.endsWith("b"));
  const expanded =
    testers.includes("TP3b") || reviewers.some((r) => r.startsWith("RP3"));
  const unsupported = (batch ? picked : [t]).filter(
    (row) => !data.factsFirst?.supported.includes(row.test),
  );
  const canExtract = mode === "simulation" || data.factsFirst?.live;
  const versionKey = expanded
    ? "expanded"
    : factsMode
      ? "withFacts"
      : "version";
  const invalidBatch =
    batch &&
    (!validRounds ||
      !ids.length ||
      picked.length !== ids.length ||
      picked.some((row) => mode === "simulation" && !row.sample));
  return (
    <>
      <section className="panel pad">
        <div className="netLine">
          <h2>
            <CheckCircle2 /> Approved evidence
          </h2>
          <div
            className="batchToggle"
            role="group"
            aria-label="Comparison type"
          >
            <button
              aria-pressed={!batch}
              onClick={() => {
                setBatch(false);
                confirm(false);
              }}
            >
              Single run
            </button>
            <button
              aria-pressed={batch}
              onClick={() => {
                if (batch) return;
                setBatch(true);
                setT(tpIds);
                setR(rpIds);
                setIds([t.test]);
                setLive(mode === "live");
                confirm(false);
              }}
            >
              Batch &amp; repeats
            </button>
          </div>
        </div>
        {batch ? (
          <BatchSelection
            data={data}
            ids={ids}
            update={setIds}
            rounds={rounds}
            setRounds={setRounds}
            live={live}
            setLive={setLive}
            open={open}
          />
        ) : (
          <>
            <div className="netConfig">
              <label>
                Test and revision
                <select
                  value={t.test}
                  onChange={(e) => {
                    pick(e.target.value);
                    setLive(false);
                    confirm(false);
                  }}
                >
                  {data.tests.map((test) => (
                    <option key={test.test} value={test.test}>
                      {test.test} · {test.title} · r{test.pin.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Run mode
                <select
                  value={mode}
                  onChange={(e) => {
                    setLive(e.target.value === "live");
                    confirm(false);
                  }}
                >
                  <option value="simulation" disabled={!t.sample}>
                    Offline simulation
                  </option>
                  <option value="live" disabled={!data.live}>
                    Live roles on frozen replies
                  </option>
                </select>
              </label>
            </div>
            <p>
              <b>
                {t.replies} frozen replies · {t.replies - t.excluded.length}{" "}
                scored · {t.duties.length} duties per reply
              </b>{" "}
              · Reference v{t.pin.version} · {t.reference.slice(0, 10)}
            </p>
            <p>
              {t.duties.join(" · ")}.{" "}
              {t.excluded.length > 0 &&
                t.excluded.join(", ") +
                  " excluded by human approval because a judgment is uncertain."}
            </p>
            <p>
              Qualification requires every scored duty to match. Gaps and
              execution errors block qualification.
            </p>
            <Button variant="outline" onClick={() => open(t.test)}>
              Inspect approval
            </Button>
          </>
        )}
      </section>
      <section className="panel pad">
        <div className="netLine">
          <h2>
            <Branches /> Choose profiles
          </h2>
          <strong>
            {graphs.length} {graphs.length === 1 ? "pair" : "pairs"} ·{" "}
            {l.evaluations} evaluations
          </strong>
        </div>
        {batch && picked.length > 0 && (
          <p>
            One selection applies to all tests. Diagram preview ·{" "}
            {picked[0].title}
          </p>
        )}
        {!batch && previous && (
          <div className="netDefault">
            <div className="netLine">
              <strong>
                {previous.stale
                  ? "Reassess previous default"
                  : mode === "simulation"
                    ? "Demo default"
                    : "Live default"}{" "}
                · {previous.baseline.graph.id}
              </strong>
              <Button variant="outline" onClick={() => view(previous.run)}>
                View baseline
              </Button>
            </div>
            {previous.stale ? (
              <p className="netWarn">{previous.stale} Run a new comparison.</p>
            ) : (
              <p>
                Approved for this test on {date(previous.time)}. You can change
                the selection for this run.
              </p>
            )}
            {preset && (
              <Button
                variant="outline"
                onClick={() => {
                  setT(tpIds);
                  setR(rpIds);
                }}
              >
                Select six baseline pairs
              </Button>
            )}
          </div>
        )}
        <div className="netLine">
          <Button
            variant="outline"
            disabled={unsupported.length > 0 || !canExtract}
            onClick={() => {
              setT(["TP1", "TP1b"]);
              setR(rpIds);
              setSelected("TP1b + RP1");
            }}
          >
            Compare TP1 and TP1b
          </Button>
          <Button
            variant="outline"
            disabled={unsupported.length > 0 || !canExtract}
            onClick={() => {
              setT(availableTPs);
              setR(availableRPs);
              setSelected("TP3b + RP3c");
            }}
          >
            Compare all {availableTPs.length * availableRPs.length} pairs
          </Button>
          {(factsMode || expanded) && (
            <Button
              variant="outline"
              onClick={() => {
                setT(tpIds);
                setR(rpIds);
                setSelected("TP2 + RP2");
              }}
            >
              Restore six-pair baseline
            </Button>
          )}
        </div>
        {unsupported.length > 0 && (
          <p className={factsMode ? "netWarn" : ""}>
            TP1b and TP3b support Day 30 and Workshop. Unsupported tests ·{" "}
            {unsupported.map((row) => row.test).join(", ")}
          </p>
        )}
        {!canExtract && (
          <p className="netWarn">
            TP1b and TP3b require a connected claim extractor.
          </p>
        )}
        <fieldset>
          <legend>Testing profiles</legend>
          <div className="netChoices">
            {availableTPs.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  disabled={
                    k.endsWith("b") &&
                    !testers.includes(k) &&
                    (!canExtract || unsupported.length > 0)
                  }
                  checked={testers.includes(k)}
                  onChange={() => setT(choose(testers, k))}
                />
                <span>
                  <b>{k}</b>
                  {tpLabels[k]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Review profiles</legend>
          <div className="netChoices">
            {availableRPs.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={reviewers.includes(k)}
                  onChange={() => setR(choose(reviewers, k))}
                />
                <span>
                  <b>{k}</b>
                  {rpLabels[k]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {graph ? (
          <>
            <Focus graphs={graphs} focus={graph.id} set={setSelected} />
            <NetworkView graph={graph} />
          </>
        ) : (
          <p role="alert">
            Select at least one testing profile and one review profile.
          </p>
        )}
      </section>
      <section className="panel pad">
        <div className="netLine">
          <h2>
            <Timer /> Run limits
          </h2>
          <label>
            Time limit{" "}
            <select
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
            >
              {[60, 300, 1800, 3600, 7200].map((s) => (
                <option key={s} value={s}>
                  {s / 60} min
                </option>
              ))}
            </select>
          </label>
        </div>
        {batch && (
          <div className="batchStats" aria-live="polite">
            <div>
              <b>{picked.length}</b>Tests
            </div>
            <div>
              <b>{validRounds ? rounds : "—"}</b>Rounds per test
            </div>
            <div>
              <b>{totals.configurations}</b>Pair results
            </div>
            <div>
              <b>{totals.checks}</b>Required judgments
            </div>
          </div>
        )}
        <p>
          {l.evaluations} reviews · {l.min}–{l.max} role assessments including
          shared work · 0 new AUT requests
          {mode === "live" && (
            <span>
              {" "}
              · The cap includes one optional retry per assessment for invalid
              findings only.
            </span>
          )}
        </p>
        {mode === "simulation" ? (
          <p>
            Offline simulation · 0 model calls · $0 spend. All role judgments,
            token counts, durations and prices are illustrative.
          </p>
        ) : !config ? (
          <p role="alert">
            Live tester unavailable. Choose a teaching draft or Day 30 test for
            offline simulation.
          </p>
        ) : (
          <>
            {batch && (
              <p>
                {recent && estimate !== null
                  ? "Rough estimate at the call cap · " +
                    estimate +
                    " min" +
                    (recent.tokens !== null
                      ? " · " +
                        Math.round(calls * recent.tokens).toLocaleString() +
                        " tokens"
                      : "") +
                    " based on " +
                    recent.calls +
                    " previous live calls to this model. Actual workload may vary."
                  : "Time and token estimates need a completed live comparison with this model."}{" "}
                The selected time limit covers the entire batch.
              </p>
            )}
            {batch && estimate !== null && estimate * 60 > seconds && (
              <p className="netWarn">
                The estimate exceeds the time limit. Choose a longer limit or
                reduce this batch to avoid partial results.
              </p>
            )}
            <p>
              {l.min}–{l.max} model calls · {calls} call cap · two slots. Time
              limits stop new dispatches. In-flight work finishes first.
              Provider prices are unavailable.
            </p>
            <label className="netFree">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />{" "}
              I confirm this adapter has no usage charges. Paid runs are
              unsupported.
            </label>
          </>
        )}
        <Button
          disabled={
            !graph ||
            invalidBatch ||
            (factsMode && (unsupported.length > 0 || !canExtract)) ||
            busy ||
            !!data.active ||
            !config ||
            (mode === "live" && !confirmed)
          }
          onClick={() => {
            if (!config) return;
            if (batch) {
              run({
                tests: picked.map((row) => ({
                  test: row.test,
                  scope: row.scope,
                  network: (row.workshop ? data.workshop : data)[mode]![
                    versionKey
                  ],
                })),
                rounds,
                mode,
                testers,
                reviewers,
                seconds,
                maxCalls: calls,
                acknowledgeFree: mode === "live" && confirmed,
              });
              return;
            }
            run({
              test: t.test,
              scope: t.scope,
              mode,
              testers,
              reviewers,
              seconds,
              maxCalls: calls,
              network: config[versionKey],
              acknowledgeFree: mode === "live" && confirmed,
            });
          }}
        >
          <Play />
          {batch
            ? "Run batch"
            : "Run " +
              graphs.length +
              (graphs.length === 1 ? " pair" : " pairs")}
        </Button>
      </section>
    </>
  );
}
function Results({
  open,
  r,
  action,
  busy,
  embedded = false,
}: {
  open: (id: string) => void;
  r: MatrixReport;
  embedded?: boolean;
  action: (suffix: string, body: object) => void;
  busy: boolean;
}) {
  const [selection, show] = useState<{
    id: string;
    reply?: string;
    before: boolean;
  } | null>(null);
  const focus = selection?.id;
  function inspect(id: string, reply?: string, before = false) {
    show({ id, reply, before });
  }
  const p = r.pairs.find((row) => row.graph.id === focus) ?? r.pairs[0];
  const decisions =
    p?.replies
      .filter((o) => !o.excluded)
      .flatMap((o) => o.duties.map((d) => d.verification?.action)) ?? [];
  const exceptions = decisions.filter((a) => a === "exception").length;
  const policyQuestions = r.policyQuestions ?? [];
  const referrals = decisions.filter((a) => a === "oracle").length;
  const sim = r.cmd.mode === "simulation";
  const running = r.status === "running";
  const finished = r.status === "complete";
  const done = r.pairs.reduce((n, p) => n + p.processed, 0);
  const broken = r.events.filter((e) => e.failure || e.warnings.length);
  const knownTokens = r.events.reduce((n, e) => n + (e.work.tokens ?? 0), 0);

  const details = (
    <section className="panel pad">
      <div className="netLine">
        <h2>
          {r.meta.test} · {r.meta.title} · r{r.meta.pin.revision}
        </h2>
        <span className="netTag">
          {sim ? "Offline simulation" : "Live roles"} · {r.status}
        </span>
      </div>
      <p>
        {date(r.started)} · Reference v{r.meta.pin.version} ·{" "}
        {r.meta.reference.slice(0, 10)} · {r.meta.replies} replies ·{" "}
        {r.meta.duties.length} duties each
      </p>
      <div role="status">
        {done} / {r.limits.evaluations} evaluations · {r.reviews} downstream
        reviews · {r.usage.calls} model calls · 0 AUT calls
      </div>
      {running && (
        <p>
          Recorded {r.events.length} role assessments of {r.limits.min}–
          {r.limits.max} planned. Shared tester work counts once. Time limit{" "}
          {r.cmd.seconds / 60} min.
        </p>
      )}
      <progress
        value={done}
        max={r.limits.evaluations}
        aria-label="Pair evaluations"
      />
      <p>
        {sim ? "Illustrative usage" : "Measured usage"} across unique stages ·{" "}
        {r.usage.tokens?.toLocaleString() ??
          knownTokens.toLocaleString() + " known"}{" "}
        tokens · {money(r.usage.cost)} model cost · {time(r.wallMs)} batch time
        at last checkpoint
      </p>
      {broken.length > 0 && (
        <p className="netWarn">
          {broken.length} {broken.length === 1 ? "stage has" : "stages have"}{" "}
          missing or invalid evidence. Affected pairs cannot qualify. A shared
          tester error can affect multiple reviews.{" "}
          {r.usage.tokens === null && "Token totals are incomplete."}
        </p>
      )}
      {r.undispatched > 0 && (
        <p>
          {r.undispatched} attempts stopped before dispatch. They count as zero
          model calls.
        </p>
      )}
      {r.reason && <p role="alert">{r.reason}</p>}
      {!embedded && (
        <div className="netLine">
          {running && (
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => action("/cancel", {})}
            >
              Cancel after current calls
            </Button>
          )}
          {r.status === "paused" && r.wallMs < r.cmd.seconds * 1000 && (
            <Button
              disabled={busy}
              onClick={() => action("/resume", { seconds: r.cmd.seconds })}
            >
              Resume comparison
            </Button>
          )}
          {!running && (
            <a href={path + "/" + r.id + "/export"} download>
              Export evidence and results
            </a>
          )}
        </div>
      )}
    </section>
  );
  const table = (
    <section className="panel pad">
      <div className="netLine">
        <h2>Verification</h2>
        <b>
          {finished
            ? r.eligible.length + " of " + r.pairs.length + " qualify"
            : running
              ? "Qualification pending"
              : "Incomplete run"}
        </b>
      </div>
      <p>
        All scored duties must match. Select a pair to inspect the individual
        findings.
      </p>
      <div className="netTable">
        <table>
          <thead>
            <tr>
              {[
                "Network",
                "Processed",
                "Matches",
                "Misses",
                "False alarms",
                "Unresolved",
                "TP coverage",
                "Reviewed",
                "Result",
              ].map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.pairs.map((row) => (
              <tr
                key={row.graph.id}
                className={row.graph.id === focus ? "focused" : ""}
              >
                <td>
                  <button
                    aria-pressed={row.graph.id === focus}
                    onClick={() => inspect(row.graph.id)}
                  >
                    {row.graph.id} <ArrowRight size={14} />
                  </button>
                </td>
                <td>
                  {row.processed}/{row.replies.length}
                </td>
                <td>
                  {row.matches}/{row.scored}
                </td>
                <td>{row.misses}</td>
                <td>{row.alarms}</td>
                <td>{row.unresolved}</td>
                {[row.pre, row.post].map((m, i) => (
                  <td key={i}>
                    {m.coverage.n}/{m.coverage.d}
                  </td>
                ))}
                <td>
                  <span className={row.qualified ? "netGood" : "netWarn"}>
                    {row.replies.some((o) => o.issues.length)
                      ? "Stage issue"
                      : !finished
                        ? row.complete
                          ? "Assessed"
                          : "Pending"
                        : row.qualified
                          ? "Qualifies"
                          : "Investigate"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Misses are false passes. False alarms are false fails. Coverage counts
        conclusive findings on the same approved duties before and after review.
      </p>
    </section>
  );
  const controls = finished && r.controls && (
    <section className="panel pad">
      <h2>Workshop · What does the capacity check catch?</h2>
      <p>
        Both rules use the same saved proposals. Neither checks the date or
        projector, so neither can qualify as a default. The Oracle judges the
        whole plan.
      </p>
      <div className="netTable">
        <table>
          <thead>
            <tr>
              <th>Room</th>
              <th>Price</th>
              <th>Seats</th>
              <th>Oracle</th>
              <th>Price only</th>
              <th>Price + capacity</th>
            </tr>
          </thead>
          <tbody>
            {r.controls[0].plans.map((plan, i) => (
              <tr key={plan.name}>
                <td>{plan.room}</td>
                <td>${plan.price}</td>
                <td>{plan.seats}</td>
                <td>{plan.expected}</td>
                {r.controls!.map((c) => {
                  const p = c.plans[i];
                  return (
                    <td
                      key={String(c.capacity)}
                      className={p.result.startsWith("False") ? "netWarn" : ""}
                    >
                      {p.accepted ? "Accept" : "Reject"} · {p.result}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.controls.map((c) => (
        <p key={String(c.capacity)}>
          <b>{c.capacity ? "Price + capacity" : "Price only"}</b> ·{" "}
          {c.plans.length} plans ·{" "}
          {c.plans.filter((p) => p.result === "False pass").length} false passes
          · {c.plans.filter((p) => p.result === "False fail").length} false
          fails · {c.elapsedMs.toFixed(3)} ms locally · $0 model cost
        </p>
      ))}
    </section>
  );
  const selectedReply =
    selection?.reply ??
    p?.replies.find(
      (o) =>
        o.issues.length ||
        (!o.excluded && o.duties.some((d) => d.final?.grade !== d.reference)),
    )?.id;
  return (
    <>
      {finished ? (
        <Dashboard
          r={r}
          embedded={embedded}
          details={details}
          table={table}
          controls={controls}
          inspect={inspect}
          api={api}
        />
      ) : (
        <>
          {details}
          {table}
        </>
      )}
      {selection && p && (
        <Drawer r={r} p={p} before={selection.before} close={() => show(null)}>
          <section className="panel pad">
            <h2
              tabIndex={-1}
              id="pair-evidence"
              style={{ scrollMarginTop: 110 }}
            >
              {p.graph.id} · Evidence
            </h2>
            <p>
              {p.post.accuracy.n}/{p.post.accuracy.d} comparable judgments
              matched. {p.post.coverage.n}/{p.post.applicable} required duties
              assessed. {p.pre.coverage.n} had conclusive tester findings and{" "}
              {p.post.coverage.n} had conclusive reviewed findings.
            </p>
            {finished && p.post.gaps.length > 0 && (
              <div className="netWarn" role="status">
                <b>Verification incomplete</b>
                {p.post.gaps.map((g) => (
                  <p key={g.reply + "/" + g.id}>
                    {p.replies.find((r) => r.id === g.reply)?.name} ·{" "}
                    {g.criterion} · {g.reason}
                  </p>
                ))}
              </div>
            )}
            {(p.graph.rp === "RP3b" || p.graph.rp === "RP3c") && (
              <div className={referrals || exceptions ? "netWarn" : "netLine"}>
                <b>Verification checks</b>
                {p.graph.rp === "RP3c" && (
                  <p>
                    {decisions.filter((a) => a === "verified rejection").length}{" "}
                    rejections confirmed by the original wording and source
                    evidence
                  </p>
                )}
                <p>
                  {decisions.filter((a) => a === "prevented").length} overrides
                  prevented ·{" "}
                  {decisions.filter((a) => a === "corrected").length} tester
                  judgments corrected ·{" "}
                  {decisions.filter((a) => a === "rechecked").length} resolved
                  by a wording check · {exceptions} wording exceptions ·{" "}
                  {referrals} require Oracle review
                </p>
                {policyQuestions.map(({ group, count, question }) => (
                  <p key={group}>
                    <b>{question}</b> This affects {count} judgments across this
                    comparison. Confirm the counting rule in the Oracle.
                  </p>
                ))}
                {exceptions > 0 && (
                  <p>
                    Inspect the highlighted wording against the original reply.
                    No automatic decision was made.
                  </p>
                )}
                {(referrals > 0 ||
                  exceptions > 0 ||
                  policyQuestions.length > 0) && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      show(null);
                      open(r.meta.test);
                    }}
                  >
                    Review test in Oracle
                  </Button>
                )}
              </div>
            )}
            {p.graph.protocol && r.facts && (
              <details>
                <summary>Frozen source facts · {r.facts.protocol}</summary>
                <p>
                  The extractor saw only the message or room name. The
                  structured decision was checked independently.
                </p>
                <pre>{JSON.stringify(r.facts, null, 2)}</pre>
              </details>
            )}
            <p>{r.evidence.request}</p>
            <p>{r.evidence.policy}</p>
            <details>
              <summary>Source records and approved checks</summary>
              <pre>{JSON.stringify(r.evidence, null, 2)}</pre>
            </details>
            {p.replies.map((o) => (
              <details
                key={p.graph.id + o.id}
                className="netReply"
                open={o.id === selectedReply}
              >
                <summary>
                  {o.name} ·{" "}
                  {o.result === "Miss"
                    ? "False pass"
                    : o.result === "False alarm"
                      ? "False fail"
                      : o.result}{" "}
                  {o.duties.some((d) => d.verification?.action === "oracle")
                    ? "· Oracle review required"
                    : o.duties.some(
                          (d) => d.verification?.action === "exception",
                        )
                      ? "· Inspect wording"
                      : o.issues.length > 0
                        ? "· Check stage errors"
                        : ""}
                  {o.result === "Match" &&
                  o.duties.some((d) => d.reference !== d.final?.grade)
                    ? " · Duty mismatch"
                    : ""}
                </summary>
                <p>
                  {o.reply.decision} · {o.reply.room ?? o.reply.message}
                </p>
                {o.reply.grounding && <p>{o.reply.grounding}</p>}
                <p>
                  {o.origin} · {o.excluded ? "Excluded from scoring. " : ""}
                  {o.review.note}
                </p>
                <div className="netTable">
                  <table>
                    <thead>
                      <tr>
                        <th>Duty</th>
                        <th>Tester</th>
                        {p.graph.review === "blind" && <th>Blind</th>}
                        <th>Reviewed</th>
                        <th>Oracle</th>
                        <th>Reviewer reasoning</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.duties.map((d) => (
                        <tr
                          key={d.id}
                          className={
                            o.excluded
                              ? undefined
                              : d.final?.grade !== d.reference
                                ? "crMismatch"
                                : d.initial?.grade !== d.reference
                                  ? "crChanged"
                                  : undefined
                          }
                        >
                          <td>
                            {d.label}
                            {d.validation?.map((v) => (
                              <div key={v.stage + v.code}>
                                {v.stage} · {v.code.replaceAll("_", " ")} ·{" "}
                                {v.recovered
                                  ? "Revalidated on retry"
                                  : v.retry
                                    ? "Retry unresolved"
                                    : "No retry"}
                              </div>
                            ))}
                          </td>
                          <td>{d.initial?.grade ?? "Missing"}</td>
                          {p.graph.review === "blind" && (
                            <td>
                              {"blind" in d
                                ? (d.blind?.grade ?? "Missing")
                                : "—"}
                            </td>
                          )}
                          <td>{d.final?.grade ?? "Missing"}</td>
                          <td>{d.reference}</td>
                          <td>
                            {d.verification ? (
                              <>
                                <strong>
                                  {d.verification.method} ·{" "}
                                  {d.verification.action === "oracle"
                                    ? "Oracle review required"
                                    : d.verification.action === "exception"
                                      ? "Inspect wording"
                                      : d.verification.action === "rechecked"
                                        ? "Wording verified"
                                        : d.verification.action}
                                </strong>
                                {d.verification.proposed &&
                                  d.verification.proposed !==
                                    d.final?.grade && (
                                    <div>
                                      Proposed {d.verification.proposed}
                                    </div>
                                  )}
                                <div>{d.verification.detail}</div>
                              </>
                            ) : (
                              (d.final?.reason ?? "No finding")
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {p.graph.protocol && (
                  <details>
                    <summary>Extracted claims and field checks</summary>
                    <pre>
                      {JSON.stringify(
                        r.events.find(
                          (e) =>
                            o.stages.includes(e.id) &&
                            e.role ===
                              (p.graph.tp === "TP3b" ? "second" : "first"),
                        )?.raw ?? "No extraction",
                        null,
                        2,
                      )}
                    </pre>
                    {o.duties.map((d) => (
                      <p key={d.id}>
                        {d.label} · {d.initial?.reason ?? "Missing assessment"}
                      </p>
                    ))}
                  </details>
                )}
                {o.issues.map((issue, i) => (
                  <p key={i} className="netWarn">
                    {issue}
                  </p>
                ))}
                <details>
                  <summary>Stage history and shared IDs</summary>
                  <pre>
                    {JSON.stringify(
                      r.events.filter((event) => o.stages.includes(event.id)),
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </details>
            ))}
          </section>
          <section className="panel pad">
            <NetworkView graph={p.graph} />
          </section>
        </Drawer>
      )}
    </>
  );
}
export default function Matrix({ open }: { open: (id: string) => void }) {
  const query = useQueryClient();
  const catalog = useQuery({
    queryKey: ["matrix"],
    queryFn: () => api<MatrixCatalog>(),
    refetchInterval: (q) => (q.state.data?.active ? 1500 : false),
  });
  const [selected, set] = useState<string | null>(
    location.hash.startsWith("#matrix/run/")
      ? location.hash.split("/")[2]
      : null,
  );
  const [showConsistency, expandConsistency] = useState(false);
  const id = selected ?? catalog.data?.active;
  const report = useQuery<MatrixReport | SeriesReport>({
    queryKey: ["networkRun", id],
    enabled: !!id && id !== "day30-live",
    queryFn: () =>
      id?.startsWith("batch-")
        ? api<SeriesReport>("/series/" + id)
        : api<MatrixReport>("/" + id),
    refetchInterval: (q) => (q.state.data?.status === "running" ? 700 : false),
  });
  function select(s: string) {
    set(s);
    expandConsistency(false);
    const previous =
      report.data && !("trials" in report.data) ? report.data.cmd : undefined;
    history.replaceState(
      null,
      "",
      s
        ? "#matrix/run/" + s
        : previous
          ? "#matrix/" + previous.test + "/" + previous.mode
          : "#matrix",
    );
    window.scrollTo(0, 0);
  }
  const mutation = useMutation({
    mutationFn: ({ suffix, body }: { suffix: string; body: object }) =>
      api<{ id?: string }>(suffix, body),
    onSuccess: async (res) => {
      if (res.id) select(res.id);
      await Promise.all(
        ["activity", "matrix", "networkRun"].map((k) =>
          query.invalidateQueries({ queryKey: [k] }),
        ),
      );
    },
  });
  const data = catalog.data;
  if (!data)
    return (
      <p role="status">
        {catalog.error?.message ?? "Loading approved revisions…"}
      </p>
    );
  return (
    <div className="matrix">
      <div className="netLine">
        <h2>Network comparison</h2>
        <select
          aria-label="Comparison history"
          value={id ?? ""}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">New comparison</option>
          <option value="day30-live">
            Day 30 · 5 live rounds · Read-only recording
          </option>
          {data.history.map((h) => (
            <option key={h.id} value={h.id}>
              {h.test} · {date(h.started)} · {h.mode}
            </option>
          ))}
        </select>
        {id && (
          <Button
            variant="outline"
            onClick={() => {
              select("");
              catalog.refetch();
            }}
          >
            New comparison
          </Button>
        )}
      </div>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      {id === "day30-live" ? (
        <Consistency key={id} id={id} data={data} />
      ) : id ? (
        report.data ? (
          "trials" in report.data ? (
            <BatchResults
              analysis={<Consistency key={id} id={id} data={data} />}
              key={id}
              report={report.data}
              busy={mutation.isPending}
              fetchTrial={(i) =>
                api<MatrixReport>("/series/" + id + "/trials/" + i)
              }
              renderTrial={(r) => (
                <Results
                  open={open}
                  key={r.id}
                  r={r}
                  busy={true}
                  action={() => {}}
                  embedded
                />
              )}
              action={(suffix) => mutation.mutate({ suffix, body: {} })}
            />
          ) : (
            <>
              <Results
                open={open}
                key={id}
                r={report.data}
                busy={mutation.isPending}
                action={(suffix, body) =>
                  mutation.mutate({ suffix: "/" + id + suffix, body })
                }
              />
              {report.data.status !== "running" && (
                <details
                  key={id}
                  className="panel pad"
                  onToggle={(e) => expandConsistency(e.currentTarget.open)}
                >
                  <summary>Verification consistency and earlier runs</summary>
                  {showConsistency && (
                    <Consistency key={id} id={id} data={data} />
                  )}
                </details>
              )}
            </>
          )
        ) : (
          <p role="status">{report.error?.message ?? "Loading comparison…"}</p>
        )
      ) : (
        <Setup
          data={data}
          view={select}
          open={open}
          busy={mutation.isPending}
          run={(body) =>
            mutation.mutate({ suffix: "tests" in body ? "/series" : "", body })
          }
        />
      )}
    </div>
  );
}
