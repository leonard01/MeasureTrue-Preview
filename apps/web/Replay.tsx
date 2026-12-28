import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Play, History, ChevronRight } from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import type { Replay, Workspace } from "../../packages/execution/replay.ts";
import type { ReplayCommand } from "../../packages/contracts/replay.ts";
import "./replay.css";
import { Assertions, HumanReview } from "./Assertions.tsx";
import { CheckerStudy } from "./CheckerStudy.tsx";

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const result = await fetch(
    "/api/replays" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await result.json();
  if (!result.ok) throw Error(data.message);
  return data;
}
const when = (s: string) => new Date(s).toLocaleString("en-GB");
function useSaved(id: string) {
  return useQuery({
    queryKey: ["replay", id],
    queryFn: () => api<Replay>("/" + id),
    enabled: !!id,
    staleTime: Infinity,
  });
}
function Comparison({ run, other }: { run: Replay; other: Replay }) {
  if (
    run.plan.evidenceHash !== other.plan.evidenceHash ||
    run.reply !== other.reply
  )
    return (
      <p className="runWarn">
        Select the same saved reply and evidence for a comparison.
      </p>
    );
  return (
    <div className="wfDiff">
      <p>
        <b>
          {other.plan.label} · step {other.end}
        </b>{" "}
        →{" "}
        <b>
          {run.plan.label} · step {run.end}
        </b>
      </p>
      {other.plan.referenceHash !== run.plan.referenceHash && (
        <p className="runWarn">
          Reference versions differ. Inspect each separately.
        </p>
      )}
      <p>
        Coverage {other.assessed}/{other.applicable} → {run.assessed}/
        {run.applicable}
      </p>
      {run.obligations.map((o) => {
        const before = other.obligations.find((x) => x.id === o.id);
        return (
          <div key={o.id}>
            {o.label} · {before?.grade ?? before?.status ?? "Absent"} →{" "}
            {o.grade ?? o.status}
          </div>
        );
      })}
    </div>
  );
}
function Report({
  run,
  history,
  approvals,
  done,
}: {
  run: Replay;
  history: Workspace["history"];
  approvals?: Workspace["approvals"][string];
  done: (id: string) => void;
}) {
  const [compare, set] = useState("");
  const other = useSaved(compare);
  return (
    <section className="panel">
      <div className="runHead">
        <h2>Saved execution · {run.status}</h2>
        <b>
          {run.name} · {run.plan.label}
        </b>
      </div>
      <p className="runNote">
        {when(run.created)} · Steps 1–{run.end} of {run.trace.length} ·{" "}
        {run.elapsedMs.toFixed(2)} ms · 0 provider calls
      </p>
      <div className="wfMetrics">
        <b>
          {run.assessed}/{run.applicable} obligations assessed
        </b>
        <span>
          {run.scored
            ? run.correct + " / " + run.scored + " match the reference"
            : "No comparable grades"}
        </span>
      </div>
      {run.obligations.map((o) => (
        <div className="wfGrade" key={o.id}>
          <b>{o.label}</b>
          <span>
            {o.grade ?? o.status}
            {o.signal && " · Text signal " + o.signal}
          </span>
          <span>Oracle · {o.reference ?? "—"}</span>
        </div>
      ))}
      <p className="runNote">
        Verified Oracle judgments are shown for comparison only. A missing or
        inconclusive check leaves a gap.
      </p>
      <HumanReview run={run} approvals={approvals} done={done} />
      {run.trace.map((r) => (
        <details key={r.index} className="wfTrace" open={r.index === run.end}>
          <summary>
            {r.index}. {r.label} · {r.grade ?? r.status}
          </summary>
          <p>
            {r.actor} · {r.reason || "Complete"}
          </p>
          {r.inputs !== undefined && (
            <>
              <b>Inputs</b>
              <pre>{JSON.stringify(r.inputs, null, 2)}</pre>
              <b>Outputs</b>
              <pre>{JSON.stringify(r.outputs, null, 2)}</pre>
              <p>Evidence · {r.evidence.join(", ")}</p>
            </>
          )}
        </details>
      ))}
      <details>
        <summary>Execution record</summary>
        <p>
          {run.id} · {run.plan.operations} · {run.plan.pin.pack} · r
          {run.plan.pin.revision} · v{run.plan.pin.version}
        </p>
        <p>Evidence · {run.plan.evidenceHash}</p>
        <p>Reference · {run.plan.referenceHash}</p>
        <p>Result · {run.seal}</p>
      </details>
      <label>
        Compare with an earlier execution
        <select value={compare} onChange={(e) => set(e.target.value)}>
          <option value="">Choose a saved run</option>
          {history
            .filter((h) => h.id !== run.id)
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} · {h.label} · through {h.end} · {when(h.created)}
              </option>
            ))}
        </select>
      </label>
      {other.data && <Comparison run={run} other={other.data} />}
      {other.error && <p role="alert">{other.error.message}</p>}
    </section>
  );
}
function Workflow({
  test,
  data,
  refresh,
  oracle,
}: {
  test: string;
  data: Workspace;
  refresh: () => Promise<unknown>;
  oracle: () => void;
}) {
  const [editing, edit] = useState(false);
  const [revision, choose] = useState(""),
    [reply, select] = useState(1),
    [stop, to] = useState(2),
    [id, inspect] = useState("");
  const plan = data.plans.find((p) => p.id === revision) ?? data.plans[0];
  const end = Math.min(stop, plan.steps.length);
  const saved = useSaved(id);
  const start = useMutation({
    mutationFn: (cmd: ReplayCommand) => api<Replay>("", cmd),
    onSuccess: (r) => {
      inspect(r.id);
      refresh();
    },
  });
  function run(through: ReplayCommand["through"]) {
    start.mutate({ test, definition: plan.id, reply, through });
  }
  return (
    <>
      <div className="wfGrid">
        <fieldset disabled={editing || start.isPending} className="panel">
          <div className="runHead">
            <h2>Start at step 1</h2>
            <b>Offline</b>
          </div>
          <label>
            Test definition
            <select
              value={plan.id}
              onChange={(e) => {
                choose(e.target.value);
                inspect("");
              }}
            >
              {data.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Saved reply
            <select
              value={reply}
              onChange={(e) => {
                select(Number(e.target.value));
                inspect("");
              }}
            >
              {data.replies.map((r, i) => (
                <option key={i} value={i + 1}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <div className="wfSteps">
            {plan.steps.map((step, i) => (
              <button
                key={i}
                aria-pressed={i + 1 === end}
                onClick={() => to(i + 1)}
              >
                <span>{i + 1}</span>
                <div>
                  <b>{step.label}</b>
                  <small>{step.actor}</small>
                </div>
                {i + 1 === end && <ChevronRight />}
              </button>
            ))}
          </div>
          <p className="runNote">
            Run through step {end} of {plan.steps.length}. Later steps stay
            outside the requested range.
          </p>
          <div className="wfButtons">
            <Button
              disabled={start.isPending}
              variant="outline"
              onClick={() => run(end)}
            >
              Run to here
            </Button>
            <Button disabled={start.isPending} onClick={() => run("full")}>
              <Play /> Run full test
            </Button>
          </div>
          {start.error && (
            <p role="alert" className="runWarn">
              {start.error.message}
            </p>
          )}
        </fieldset>
        <div className="wfResults">
          <section className="panel">
            <h2>
              <History size={18} /> Saved executions
            </h2>
            <select
              disabled={editing}
              aria-label="Inspect saved execution"
              value={id}
              onChange={(e) => inspect(e.target.value)}
            >
              <option value="">Inspect saved execution</option>
              {data.history.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} · {h.label} · step {h.end} · {h.status} ·{" "}
                  {when(h.created)}
                </option>
              ))}
            </select>
            {id && (
              <button className="wfLink" onClick={() => inspect("")}>
                Return to checks
              </button>
            )}
            {!id && (
              <p className="runNote">
                Each replay uses the pinned evidence from step 1. Inspecting
                history creates no new run.
              </p>
            )}
          </section>
          {saved.data ? (
            <Report
              key={saved.data.id}
              run={saved.data}
              history={data.history}
              approvals={data.approvals[saved.data.plan.id]}
              done={(key) => {
                inspect(key);
                void refresh();
              }}
            />
          ) : saved.error ? (
            <p role="alert">{saved.error.message}</p>
          ) : id ? (
            <p role="status">Opening execution…</p>
          ) : (
            <Assertions
              key={plan.id}
              editing={edit}
              plan={plan}
              approvals={data.approvals[plan.id]}
              oracle={oracle}
              saved={async (p) => {
                await refresh();
                choose(p.id);
                inspect("");
                to(p.steps.length);
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
export default function ReplayScreen({
  openOracle,
}: {
  openOracle: (test: string) => void;
}) {
  const [selected, set] = useState(location.hash.split("/")[1]);
  const catalog = useQuery({
    queryKey: ["replays"],
    queryFn: () => api<{ id: string; title: string; ready: boolean }[]>(""),
  });
  const test =
    catalog.data?.find((t) => t.id === selected) ??
    catalog.data?.find((t) => t.ready) ??
    catalog.data?.[0];
  const view = useQuery({
    queryKey: ["replay-tests", test?.id],
    queryFn: () => api<Workspace>("/tests/" + test!.id),
    enabled: !!test?.ready,
  });
  if (!test)
    return (
      <p role="status">{catalog.error?.message ?? "Loading workflows…"}</p>
    );
  return (
    <div className="runLayout wfPage">
      <section className="panel runHead">
        <h2>Workflow replay</h2>
        <select
          aria-label="Replay test"
          value={test.id}
          onChange={(e) => {
            set(e.target.value);
            history.replaceState(null, "", "#replay/" + e.target.value);
          }}
        >
          {catalog.data?.map((t) => (
            <option value={t.id} key={t.id}>
              {t.id} · {t.title}
              {t.ready ? "" : " · Verify first"}
            </option>
          ))}
        </select>
      </section>
      {!test.ready ? (
        <section className="panel">
          Verify expectations in the Oracle before using saved replies.{" "}
          <Button onClick={() => openOracle(test.id)}>Open Oracle</Button>
        </section>
      ) : view.data ? (
        <>
          {test.id === "T06" && view.data.plans[0].approved && (
            <CheckerStudy
              key={view.data.plans[0].id}
              parent={view.data.plans[0].id}
            />
          )}
          <Workflow
            key={test.id}
            test={test.id}
            data={view.data}
            refresh={() => view.refetch()}
            oracle={() => openOracle(test.id)}
          />
        </>
      ) : (
        <p role="status">{view.error?.message ?? "Loading pinned evidence…"}</p>
      )}
    </div>
  );
}
