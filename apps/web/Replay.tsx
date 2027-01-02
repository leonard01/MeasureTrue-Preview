import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Play,
  History,
  ChevronRight,
  CircleCheck,
  CircleAlert,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import type { Replay, Workspace } from "../../packages/execution/replay.ts";
import type { ReplayCommand } from "../../packages/contracts/replay.ts";
import "./replay.css";
import { Assertions, MappingReview } from "./Assertions.tsx";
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
type OpenOracle = (reply?: number, prefillVersion?: number) => void;
function Report({
  run,
  data,
  oracle,
  approvals,
  done,
}: {
  run: Replay;
  data: Workspace;
  oracle: OpenOracle;
  approvals?: Workspace["approvals"][string];
  done: (id: string) => void;
}) {
  const [compare, set] = useState("");
  const other = useSaved(compare);
  const { history } = data;
  const outcome = history.find((h) => h.id === run.id)?.outcome;
  if (!outcome) return <p role="status">Loading saved execution…</p>;
  const { status, archived, answers, meaning, partial, pending } = outcome;
  const failed = status === "Execution failed";
  const canSuggest = data.suggestible[run.reply - 1];
  const gap = run.obligations.some(
    (o) => !o.grade && o.status !== "Outside range" && !meaning.includes(o.id),
  );
  const result = run.obligations.some((o) => o.grade === "FAIL")
    ? "Fail"
    : run.assessed === run.applicable
      ? "Pass"
      : "No independent verdict";
  const Icon = failed
    ? CircleAlert
    : pending.length
      ? ClipboardCheck
      : CircleCheck;
  return (
    <section className="panel">
      <div className="runHead">
        <h2>Saved execution</h2>
        <b>
          {run.name} · {run.plan.label}
        </b>
      </div>
      <p className="runNote">
        {when(run.created)} · Steps 1–{run.end} of {run.trace.length} ·{" "}
        {run.elapsedMs.toFixed(2)} ms · 0 provider calls
      </p>
      <div
        className={
          "wfOutcome " +
          (failed ? "failed" : pending.length ? "pending" : "complete")
        }
        role={failed ? "alert" : "status"}
      >
        <h2>
          <Icon size={20} />
          {status}
        </h2>
        {failed ? (
          <p>{outcome.failure || "Unable to execute the requested steps."}</p>
        ) : (
          <>
            <p>
              {partial
                ? "Stopped at step " + run.end + " as requested."
                : "All " + run.end + " steps ran for " + run.name + "."}
            </p>
            {archived ? (
              <p>
                Historical revision or evidence. Only the original references
                are shown.
              </p>
            ) : pending.length ? (
              <>
                <p>
                  The Oracle needs your judgment on {pending.join(", ")}. You
                  can continue without rerunning.
                </p>
                <div className="wfButtons">
                  <Button
                    onClick={() =>
                      oracle(
                        run.reply,
                        canSuggest ? data.plans[0].pin.version : undefined,
                      )
                    }
                  >
                    Assess {run.name} in Oracle
                  </Button>
                  {canSuggest && (
                    <Button variant="outline" onClick={() => oracle(run.reply)}>
                      {data.assisted
                        ? "Enter manually"
                        : "Review independently"}
                    </Button>
                  )}
                </div>
                {canSuggest && (
                  <small>
                    The first option opens the remaining suggestions together.
                    You can confirm any selection or edit individual replies.
                  </small>
                )}
              </>
            ) : (
              meaning.length > 0 && (
                <p>
                  Oracle assessment recorded.{" "}
                  {Object.values(answers).includes("UNCERTAIN")
                    ? "Uncertain results stay excluded."
                    : "No further assessment needed for this reply."}
                </p>
              )
            )}
            {gap && !partial && (
              <p>Coverage gap. Inspect unmapped or inconclusive checks.</p>
            )}
            {!partial && !pending.length && <p>Checker result · {result}</p>}
          </>
        )}
      </div>
      <div className="wfMetrics">
        <b>
          {run.assessed}/{run.applicable}{" "}
          {run.assessments.length
            ? "grades including legacy assessments"
            : "independent grades"}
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
            {meaning.includes(o.id) ? "Meaning check" : (o.grade ?? o.status)}
            {o.signal && " · Text signal " + o.signal}
          </span>
          <span>
            Oracle ·{" "}
            {meaning.includes(o.id)
              ? (answers[o.id] ?? (archived ? "—" : "Pending"))
              : (o.reference ?? "—")}
          </span>
        </div>
      ))}
      <p className="runNote">
        Meaning checks use the Oracle assessment once. Only independent grades
        count toward verification. Scores use the references saved at execution.
      </p>
      <MappingReview run={run} approvals={approvals} done={done} />
      {run.trace.map((r) => (
        <details key={r.index} className="wfTrace" open={r.index === run.end}>
          <summary>
            {r.index}. {r.label} ·{" "}
            {r.duty && meaning.includes(r.duty)
              ? "Oracle"
              : (r.grade ?? r.status)}
          </summary>
          <p>
            {r.duty && meaning.includes(r.duty)
              ? "See the Oracle judgment above. No independent grade."
              : r.actor + " · " + (r.reason || "Complete")}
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
        {run.obligations.map((o) => (
          <p key={o.id}>
            {o.label} · Oracle at execution · {o.reference ?? "—"}
          </p>
        ))}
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
function BatchReport({
  rows,
  data,
  inspect,
  oracle,
}: {
  rows: Workspace["history"];
  data: Workspace;
  inspect: (id: string) => void;
  oracle: OpenOracle;
}) {
  const failed = rows.filter((r) => r.outcome.status === "Execution failed");
  const pending = rows.filter((r) => r.outcome.pending.length);
  const first = rows[0];
  const canSuggest = pending.some((r) => data.suggestible[r.reply - 1]);
  const Icon = failed.length
    ? CircleAlert
    : pending.length
      ? ClipboardCheck
      : CircleCheck;
  return (
    <section className="panel">
      <div className="runHead">
        <h2>All saved replies · {rows.length}</h2>
        <b>{first.label}</b>
      </div>
      <p className="runNote">
        {when(first.created)} · Steps 1–{first.end} · 0 provider calls
      </p>
      <div
        role={failed.length ? "alert" : "status"}
        className={
          "wfOutcome " +
          (failed.length ? "failed" : pending.length ? "pending" : "complete")
        }
      >
        <h2>
          <Icon size={20} />
          {failed.length
            ? "Execution failed"
            : pending.length
              ? "Awaiting human assessment"
              : "Execution complete"}
        </h2>
        <p>
          {rows.length - failed.length} of {rows.length} replies completed the
          requested steps.
          {first.outcome.partial && " Stopped early as requested."}
        </p>
        {failed.length > 0 && (
          <p>
            Inspect failed steps for {failed.map((r) => r.name).join(", ")}.
          </p>
        )}
        {first.outcome.archived ? (
          <p>
            Historical evidence or revision. Only the original references are
            shown.
          </p>
        ) : pending.length > 0 ? (
          <>
            <p>
              {pending.length}{" "}
              {pending.length === 1 ? "reply needs" : "replies need"} an Oracle
              judgment. No rerun required.
            </p>
            <div className="wfButtons">
              <Button
                onClick={() =>
                  oracle(
                    undefined,
                    canSuggest ? data.plans[0].pin.version : undefined,
                  )
                }
              >
                Review replies in Oracle
              </Button>
              {canSuggest && (
                <Button
                  variant="outline"
                  onClick={() => oracle(pending[0].reply)}
                >
                  {data.assisted ? "Enter manually" : "Review independently"}
                </Button>
              )}
            </div>
            {canSuggest && (
              <small>
                Review replies together with editable suggestions from the test
                creator.
              </small>
            )}
          </>
        ) : (
          !failed.length && (
            <p>No outstanding human assessments for these steps.</p>
          )
        )}
      </div>
      <p className="runNote">
        Open a reply to inspect its evidence. Oracle judgments are separate from
        independent checker grades.
      </p>
      {rows.map((r) => (
        <div className="wfGrade" key={r.id}>
          <button className="wfLink" onClick={() => inspect(r.id)}>
            {r.name} ›
          </button>
          <span>{r.outcome.status}</span>
          <span>
            {r.assessed}/{r.applicable} graded ·{" "}
            {r.status === "Pass" || r.status === "Fail"
              ? r.status
              : r.outcome.failure ||
                (r.outcome.pending.length
                  ? "Pending"
                  : Object.values(r.outcome.answers).includes("UNCERTAIN")
                    ? "Uncertain"
                    : r.outcome.partial
                      ? "Partial"
                      : "No full verdict")}
          </span>
        </div>
      ))}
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
  oracle: OpenOracle;
}) {
  const [editing, edit] = useState(false);
  const [revision, choose] = useState(""),
    [reply, select] = useState(0),
    [stop, to] = useState(data.history[0]?.end ?? 2),
    [id, inspect] = useState<string>(
      data.history[0]?.batch ?? data.history[0]?.id ?? "",
    );
  const plan = data.plans.find((p) => p.id === revision) ?? data.plans[0];
  const end = Math.min(stop, plan.steps.length);
  const scope = reply
    ? data.replies[reply - 1]
    : "all " + data.replies.length + " saved replies";
  const batch = data.history
    .filter((h) => h.batch === id)
    .sort((a, b) => a.reply - b.reply);
  const saved = useSaved(batch.length ? "" : id);
  const parent = data.history.find((r) => r.id === id)?.batch;
  const historyOptions = data.history.filter(
    (h) => !h.batch || h.reply === 1 || h.id === id,
  );
  const start = useMutation({
    mutationFn: async ({ reply, ...cmd }: ReplayCommand) => {
      if (reply) return api<Replay>("", { ...cmd, reply });
      const result = await api<{ batch: string; end: number }>("/batch", cmd);
      return { id: result.batch, end: result.end };
    },
    onSuccess: async (r) => {
      to(r.end);
      await refresh();
      inspect(r.id);
    },
  });
  function run(through: ReplayCommand["through"]) {
    inspect("");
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
                start.reset();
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
                start.reset();
                select(Number(e.target.value));
                inspect("");
              }}
            >
              <option value={0}>
                All saved replies ({data.replies.length})
              </option>
              {data.replies.map((r, i) => (
                <option key={i} value={i + 1}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <p className="runNote">Select the last step for a partial run.</p>
          <div className="wfSteps">
            {plan.steps.map((step, i) => (
              <button
                key={i}
                aria-pressed={i + 1 === end}
                onClick={() => to(i + 1)}
              >
                <span>{i + 1}</span>
                <div>
                  <b>{i === 0 ? "Load saved records" : step.label}</b>
                  <small>
                    {step.actor === "Human reviewer" ? "Oracle" : step.actor}
                  </small>
                </div>
                {i + 1 === end && <ChevronRight />}
              </button>
            ))}
          </div>
          <p className="runNote">
            {end < plan.steps.length &&
              "Run to here stops at step " + end + ". "}
            Run full test executes all {plan.steps.length} steps for {scope}.
          </p>
          <div className="wfButtons">
            <Button
              disabled={start.isPending || end === plan.steps.length}
              variant="outline"
              onClick={() => run(end)}
            >
              Run to here
            </Button>
            <Button disabled={start.isPending} onClick={() => run("full")}>
              <Play />{" "}
              {reply
                ? "Run full test"
                : "Run all " + data.replies.length + " replies"}
            </Button>
          </div>
        </fieldset>
        <div className="wfResults">
          <section className="panel">
            <h2>
              <History size={18} /> Saved executions
            </h2>
            <select
              disabled={editing || start.isPending}
              aria-label="Inspect saved execution"
              value={id}
              onChange={(e) => {
                start.reset();
                inspect(e.target.value);
              }}
            >
              <option value="">Inspect saved execution</option>
              {historyOptions.map((h) =>
                h.batch && h.id !== id ? (
                  <option key={h.batch} value={h.batch}>
                    All saved replies · {h.label} · step {h.end} ·{" "}
                    {when(h.created)}
                  </option>
                ) : (
                  <option key={h.id} value={h.id}>
                    {h.name} · {h.label} · step {h.end} · {h.outcome.status} ·{" "}
                    {when(h.created)}
                  </option>
                ),
              )}
              {parent && data.history.find((r) => r.id === id)?.reply === 1 && (
                <option value={parent}>
                  All saved replies · Current group
                </option>
              )}
            </select>
            {parent && (
              <button className="wfLink mr-4" onClick={() => inspect(parent)}>
                Back to all replies
              </button>
            )}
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
          {start.isPending ? (
            <p role="status">Executing {scope}…</p>
          ) : start.error ? (
            <div role="alert" className="wfOutcome failed">
              <h2>
                <CircleAlert size={20} />
                Execution failed
              </h2>
              <p>{start.error.message}</p>
              <Button
                variant="outline"
                onClick={() => {
                  start.reset();
                  void refresh();
                }}
              >
                Refresh checks
              </Button>
            </div>
          ) : batch.length ? (
            <BatchReport
              rows={batch}
              data={data}
              inspect={inspect}
              oracle={oracle}
            />
          ) : saved.data ? (
            <Report
              key={saved.data.id}
              run={saved.data}
              data={data}
              oracle={oracle}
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
  openOracle: (test: string, reply?: number, prefillVersion?: number) => void;
}) {
  const [selected, set] = useState(location.hash.split("/")[1]);
  const catalog = useQuery({
    queryKey: ["replays"],
    staleTime: 0,
    queryFn: () => api<{ id: string; title: string; ready: boolean }[]>(""),
  });
  const test =
    catalog.data?.find((t) => t.id === selected) ??
    catalog.data?.find((t) => t.ready) ??
    catalog.data?.[0];
  const view = useQuery({
    queryKey: ["replay-tests", test?.id],
    staleTime: 0,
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
        {test.ready && test.id.startsWith("G") && (
          <Button variant="outline" onClick={() => openOracle(test.id)}>
            Return to Oracle
          </Button>
        )}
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
            oracle={(reply, version) => openOracle(test.id, reply, version)}
          />
        </>
      ) : (
        <p role="status">{view.error?.message ?? "Loading pinned evidence…"}</p>
      )}
    </div>
  );
}
