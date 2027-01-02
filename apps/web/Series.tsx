import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ListChecks, Layers3 } from "lucide-react";
import type { MatrixCatalog } from "../api/matrix.ts";
import type { SeriesReport } from "../../packages/execution/series.ts";
import type { MatrixReport } from "../../packages/reporting/matrix.ts";
import { maxRounds, maxTests } from "../../packages/contracts/series.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./series.css";

type Meta = MatrixCatalog["tests"][number];
export function BatchSelection({
  data,
  ids,
  update,
  rounds,
  setRounds,
  live,
  setLive,
  open,
}: {
  data: MatrixCatalog;
  ids: string[];
  update: (ids: string[]) => void;
  rounds: number;
  setRounds: (n: number) => void;
  live: boolean;
  setLive: (v: boolean) => void;
  open: (id: string) => void;
}) {
  const available = data.tests.filter((t) => live || t.sample);
  const selected = data.tests.filter((t) => ids.includes(t.test));
  const unavailable = data.tests.filter((t) => !live && !t.sample);
  const describe = (t: Meta) => (
    <>
      <strong>
        {t.test} · {t.title}
      </strong>
      <small>
        Revision {t.pin.revision} · {t.replies - t.excluded.length} of{" "}
        {t.replies} replies scored · {t.duties.length} duties
        {t.excluded.length > 0 ? " · Excluded " + t.excluded.join(", ") : ""}
      </small>
    </>
  );
  return (
    <>
      <div className="batchOptions">
        <label>
          Run mode
          <select
            value={live ? "live" : "simulation"}
            onChange={(e) => setLive(e.target.value === "live")}
          >
            <option value="simulation">Offline simulation</option>
            <option value="live" disabled={!data.live}>
              Live roles on frozen replies
            </option>
          </select>
        </label>
        <div>
          <span>Rounds per test</span>
          <div className="batchToggle">
            <button
              type="button"
              aria-pressed={rounds === 1}
              onClick={() => setRounds(1)}
            >
              Screen · 1
            </button>
            <button
              type="button"
              aria-pressed={rounds === 5}
              onClick={() => setRounds(5)}
            >
              Evaluate · 5
            </button>
            <input
              aria-label="Rounds per test"
              type="number"
              min={1}
              max={maxRounds}
              value={rounds || ""}
              onChange={(e) => setRounds(Number(e.target.value))}
            />
          </div>
        </div>
      </div>
      {(!Number.isInteger(rounds) || rounds < 1 || rounds > maxRounds) && (
        <p role="alert">Choose 1–{maxRounds} whole rounds.</p>
      )}
      <div className="netLine batchHeading">
        <strong>
          {selected.length} selected · {available.length} available · Up to{" "}
          {maxTests} tests and {maxRounds} rounds
        </strong>
        <div className="netLine">
          <Button
            variant="outline"
            disabled={!available.length || available.length > maxTests}
            onClick={() => update(available.map((t) => t.test))}
          >
            Select all available
          </Button>
          <Button
            variant="outline"
            disabled={!ids.length}
            onClick={() => update([])}
          >
            Clear
          </Button>
        </div>
      </div>
      <div className="batchList" role="group" aria-label="Approved tests">
        {data.tests
          .filter((t) => live || t.sample || ids.includes(t.test))
          .map((t) => {
            const checked = ids.includes(t.test);
            return (
              <div className="batchItem" key={t.test}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && ids.length >= maxTests}
                    onChange={() =>
                      update(
                        checked
                          ? ids.filter((id) => id !== t.test)
                          : [...ids, t.test],
                      )
                    }
                  />
                  <span>
                    {describe(t)}
                    {!live && !t.sample && (
                      <small className="netWarn">
                        Live only. Deselect this test or change mode.
                      </small>
                    )}
                  </span>
                </label>
                <button
                  onClick={() => open(t.test)}
                  aria-label={"Inspect approval for " + t.test}
                >
                  Inspect
                </button>
              </div>
            );
          })}
      </div>
      {!ids.length && <p role="alert">Select at least one approved test.</p>}
      {ids.length !== selected.length && (
        <p role="alert">
          A selected approval is no longer available. Clear the selection and
          choose again.
        </p>
      )}
      {(unavailable.length > 0 || data.unavailable.length > 0) && (
        <details>
          <summary>
            Unavailable tests ({unavailable.length + data.unavailable.length})
          </summary>
          {unavailable.map((t) => (
            <p key={t.test}>
              {t.test} · {t.title} — Live mode required
              {!data.live ? ". No live adapter connected." : ""}
            </p>
          ))}
          {data.unavailable.map((t) => (
            <p key={t.test}>
              {t.test} · {t.title} — {t.reason}
            </p>
          ))}
        </details>
      )}
      <p>
        Each round starts fresh on the same approved replies. Only fully
        verified pairs across all tests and rounds qualify.
      </p>
    </>
  );
}

export function BatchResults({
  analysis,
  report: r,
  fetchTrial,
  renderTrial,
  action,
  busy,
}: {
  analysis: ReactNode;
  report: SeriesReport;
  fetchTrial: (i: number) => Promise<MatrixReport>;
  renderTrial: (t: MatrixReport) => ReactNode;
  action: (suffix: string) => void;
  busy: boolean;
}) {
  const [inspect, pick] = useState<number>();
  const [filter, setFilter] = useState("all");
  const trial = useQuery({
    queryKey: [
      "networkRun",
      r.id,
      inspect,
      inspect === undefined ? undefined : r.trials[inspect]?.status,
    ],
    enabled: inspect !== undefined,
    queryFn: () => fetchTrial(inspect!),
    refetchInterval: (q) =>
      r.status === "running" && q.state.data?.status === "running"
        ? 1200
        : false,
  });
  const running = r.status === "running",
    sim = r.cmd.mode === "simulation";
  const clean = r.pairs.filter((p) => p.qualified);
  const issues = r.trials.reduce(
    (n, t) => n + t.pairs.reduce((a, p) => a + p.failed, 0),
    0,
  );
  const label = (i: number) =>
    "Round " +
    (1 + Math.floor(i / r.tests.length)) +
    " · " +
    r.tests[i % r.tests.length].test;
  return (
    <>
      <section className="panel pad">
        <div className="netLine">
          <h2>
            <Layers3 />
            Batch results
          </h2>
          <span className="netTag">
            {sim ? "Offline simulation" : "Live roles"} · {r.status}
          </span>
        </div>
        <div className="batchStats" role="status">
          <div>
            <b>
              {r.complete} / {r.totals.trials}
            </b>
            Test rounds
          </div>
          <div>
            <b>
              {r.reviews} / {r.totals.evaluations}
            </b>
            Reviews completed
          </div>
          <div>
            <b>{r.calls.toLocaleString()}</b>Model calls
          </div>
          <div>
            <b>{Math.round(r.wallMs / 1000)} s</b>Active batch time
          </div>
        </div>
        <progress
          value={r.complete}
          max={r.totals.trials}
          aria-label="Completed test rounds"
        />
        <p>
          {r.tests.length} {r.tests.length === 1 ? "test" : "tests"} ×{" "}
          {r.pairs.length} pairs × {r.cmd.rounds}{" "}
          {r.cmd.rounds === 1 ? "round" : "rounds"} · {r.totals.checks} required
          judgments · 0 new AUT requests
        </p>
        {sim && (
          <p>
            Simulated findings are illustrative. Repetition here does not
            measure live consistency.
          </p>
        )}
        {!!issues && (
          <p className="netWarn">
            {issues} failed pair evaluations. Inspect the affected rounds.
          </p>
        )}
        {r.reason && <p role="alert">{r.reason}</p>}
        <div className="netLine">
          {running && (
            <Button
              disabled={busy}
              onClick={() => action("/" + r.id + "/cancel")}
            >
              Cancel after current calls
            </Button>
          )}
          {r.status === "paused" && r.wallMs < r.cmd.seconds * 1000 && (
            <Button
              disabled={busy}
              onClick={() => action("/series/" + r.id + "/resume")}
            >
              Resume batch
            </Button>
          )}
          {!running && (
            <a href={"/api/matrix/series/" + r.id + "/export"} download>
              Export batch evidence and results
            </a>
          )}
        </div>
      </section>
      {running ? (
        <section className="panel pad">
          <div className="netLine">
            <h2>
              <ListChecks />
              Batch verification
            </h2>
            <strong>
              {r.status === "complete"
                ? clean.length + " of " + r.pairs.length + " qualify"
                : running
                  ? "Qualification pending"
                  : "Incomplete batch"}
            </strong>
          </div>
          <p>
            One incorrect or missing required judgment blocks the pair for this
            batch. A correctly rejected reply counts as a match.
          </p>
          <div className="netTable">
            <table>
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Clean test rounds</th>
                  <th>Correct checks</th>
                  <th>Unassessed</th>
                  <th>False passes</th>
                  <th>False fails</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {r.pairs.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <b>{p.id}</b>
                    </td>
                    <td>
                      {p.clean} / {r.totals.trials}
                    </td>
                    <td>
                      {p.correct} / {r.totals.scored}
                    </td>
                    <td>{r.totals.scored - p.assessed}</td>
                    <td>{p.falsePass}</td>
                    <td>{p.falseFail}</td>
                    <td>
                      <span className={p.qualified ? "batchGood" : ""}>
                        {p.qualified
                          ? "Qualified"
                          : r.status === "complete"
                            ? "Excluded"
                            : "Pending"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        analysis
      )}
      <section className="panel pad">
        <div className="netLine">
          <h2>Round history</h2>
          <select
            aria-label="Filter batch by test"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              pick(undefined);
            }}
          >
            <option value="all">All tests</option>
            {r.tests.map((t) => (
              <option key={t.test} value={t.test}>
                {t.test} · {t.title}
              </option>
            ))}
          </select>
        </div>
        {r.policyQuestions?.map((q) => (
          <div key={q.group} className="netWarn">
            <b>{q.question}</b>
            <p>{q.count} judgments depend on this rule across the batch.</p>
            <button onClick={() => pick(q.index)}>Inspect affected test</button>
          </div>
        ))}
        <div className="batchList">
          {Array.from({ length: r.totals.trials }, (_, i) => {
            const t = r.tests[i % r.tests.length],
              entry = r.trials[i];
            if (filter !== "all" && filter !== t.test) return null;
            return (
              <div key={i} className="batchItem">
                <span>
                  <strong>
                    {label(i)} · {t.title}
                  </strong>
                  <small>
                    Revision {t.pin.revision} ·{" "}
                    {entry
                      ? (entry.status === "running" && !running
                          ? r.status
                          : entry.status) +
                        " · " +
                        entry.pairs.filter((p) => p.qualified).length +
                        "/" +
                        r.pairs.length +
                        " pairs clean · " +
                        entry.calls +
                        " calls"
                      : "Not started"}
                  </small>
                </span>
                <button
                  disabled={!entry}
                  aria-pressed={inspect === i}
                  onClick={() => pick(inspect === i ? undefined : i)}
                  aria-label={"Inspect " + label(i)}
                >
                  {inspect === i ? "Close" : "Inspect"}
                </button>
              </div>
            );
          })}
        </div>
      </section>
      {inspect !== undefined && (
        <>
          <div className="netLine">
            <h2>{label(inspect)}</h2>
            <strong>
              Individual result · Batch qualification is shown above
            </strong>
          </div>
          {trial.data ? (
            renderTrial(trial.data)
          ) : (
            <p role="status">{trial.error?.message ?? "Loading round…"}</p>
          )}
        </>
      )}
    </>
  );
}
