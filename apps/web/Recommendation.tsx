import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type {
  Objective,
  DecisionInput,
  Advice,
  SavedDecision,
} from "../../packages/reporting/recommendations.ts";
import type { MatrixReport } from "../../packages/reporting/matrix.ts";

type Choices = {
  advice: Record<Objective, Advice>;
  version: number;
  history: SavedDecision[];
  current?: SavedDecision & { stale?: string };
  stale?: string;
};
type Usage = MatrixReport["usage"];

function tradeoff(a: Usage, b: Usage) {
  const changes: string[] = [];
  function relative(
    value: number | null,
    base: number | null,
    lower: string,
    higher: string,
    same: string,
  ) {
    if (value === null || base === null) return;
    if (value === base) {
      changes.push(same);
      return;
    }
    const change =
      base > 0 ? Math.abs(((value - base) * 100) / base) : undefined;
    const percent =
      change === undefined
        ? ""
        : change < 0.5
          ? "<1% "
          : Math.round(change) + "% ";
    changes.push(percent + (value < base ? lower : higher));
  }
  relative(a.cost, b.cost, "lower cost", "higher cost", "same cost");
  relative(
    a.tokens,
    b.tokens,
    "fewer tokens",
    "more tokens",
    "same token count",
  );
  if (a.elapsedMs !== null && b.elapsedMs !== null) {
    const s = (a.elapsedMs - b.elapsedMs) / 1000;
    changes.push(
      s === 0
        ? "same elapsed time"
        : Math.abs(s) +
            " second" +
            (Math.abs(s) === 1 ? "" : "s") +
            (s < 0 ? " faster" : " longer"),
    );
  }
  return changes.join(" · ");
}

import { formatMetric } from "./comparison.ts";
export function useChoices(
  report: MatrixReport,
  api: <T>(path: string, body?: unknown) => Promise<T>,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["choices", report.id, report.seal],
    queryFn: () => api<Choices>("/" + report.id + "/choices"),
    enabled,
  });
}

export function Recommendation({
  choices,
  compare,
  report,
  objective,
  inspect,
  api,
}: {
  choices: ReturnType<typeof useChoices>;
  compare: () => void;
  report: MatrixReport;
  objective: Objective;
  inspect: (pair: string) => void;
  api: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const client = useQueryClient();
  const path = "/" + report.id + "/choices";
  const save = useMutation({
    mutationFn: (body: DecisionInput) => api<SavedDecision>(path, body),
    onSettled: async () => {
      await Promise.all(
        ["matrix", "choices"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  const data = choices.data;
  if (!data)
    return (
      <p role="status">{choices.error?.message ?? "Checking eligibility…"}</p>
    );
  const { reason, winner, alternative, excluded } = data.advice[objective];
  const { current, stale, history } = data;
  const demo = report.cmd.mode === "simulation";
  const here =
    current?.run === report.id &&
    current.objective === objective &&
    current.report === report.seal;
  const declined =
    history[0]?.action === "decline" &&
    history[0].report === report.seal &&
    history[0].objective === objective;
  function record(action: DecisionInput["action"]) {
    if (winner && data)
      save.mutate({
        action,
        objective,
        version: data.version,
        report: report.seal,
        pair: winner.graph.id,
      });
  }
  return (
    <div className="netDefault">
      <div aria-live="polite">
        {winner ? (
          <>
            <div className="netLine">
              <h3>
                {stale ? "Previous result" : "Recommendation"} ·{" "}
                {winner.graph.id}
              </h3>
            </div>
            <div className="crValue">
              {formatMetric("Cost", winner.usage.cost)} ·{" "}
              {formatMetric("Time", winner.usage.elapsedMs)} ·{" "}
              {formatMetric("Tokens", winner.usage.tokens)} tokens
            </div>
            <p>
              {reason} · All {winner.duties} judgments match across{" "}
              {winner.matched} scored replies.
            </p>
            {alternative && (
              <p>
                Compared with {alternative.graph.id} ·{" "}
                <b>{tradeoff(winner.usage, alternative.usage)}</b>
              </p>
            )}
          </>
        ) : (
          <strong>{reason}</strong>
        )}
        {stale && (
          <p className="netWarn">
            Reassessment required. {stale} Run a new comparison.
          </p>
        )}
        {declined && <p>Recommendation declined. The default is unchanged.</p>}
        {current ? (
          <p>
            <b>
              {current.stale
                ? "Previous default"
                : demo
                  ? "Approved demo default"
                  : "Approved live default"}{" "}
              · {current.baseline.graph.id}
            </b>{" "}
            · {current.objective === "cost" ? "Lowest cost" : "Fastest"} ·{" "}
            {new Date(current.time).toLocaleString("en-GB")}
            {current.stale && " · Reassessment required. " + current.stale}
          </p>
        ) : null}
      </div>
      {winner && (
        <>
          <div className="netLine netActions">
            {!stale && !here && (
              <>
                <Button
                  disabled={save.isPending}
                  onClick={() => record("approve")}
                >
                  {save.isPending ? "Saving…" : "Approve default"}
                </Button>
                {!declined && (
                  <Button
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => record("decline")}
                  >
                    Decline
                  </Button>
                )}
              </>
            )}
            <Button variant="outline" onClick={() => inspect(winner.graph.id)}>
              Inspect recommendation
            </Button>
            <button className="crLink" onClick={compare}>
              Compare alternatives
            </button>
          </div>
          {!stale && !here && (
            <p>
              Approval saves a baseline for this test in{" "}
              {demo
                ? "simulation only. Live settings stay unchanged."
                : "live mode."}
            </p>
          )}
        </>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {excluded.length > 0 && (
        <details>
          <summary>
            Why {excluded.length}{" "}
            {excluded.length === 1 ? "pair was" : "pairs were"} excluded
          </summary>
          {excluded.map((e) => (
            <p key={e.pair}>
              {e.pair} · {e.reason}
            </p>
          ))}
        </details>
      )}
      {history.length > 0 && (
        <details>
          <summary>Decision history and baselines · {history.length}</summary>
          {history.map((d) => (
            <p key={d.version}>
              <b>
                {d.action === "approve" ? "Approved" : "Declined"} ·{" "}
                {d.baseline.graph.id}
              </b>{" "}
              · {d.objective} · {new Date(d.time).toLocaleString("en-GB")}
              <br />
              Test r{d.meta.pin.revision} · Reference v{d.meta.pin.version} ·
              Evidence {d.meta.evidence.slice(0, 10)} · Network{" "}
              {d.baseline.graph.version.slice(0, 10)} ·{" "}
              {d.baseline.usage.tokens?.toLocaleString() ?? "Unknown"} tokens ·{" "}
              {d.baseline.usage.cost === null
                ? "Unknown cost"
                : "$" + d.baseline.usage.cost}{" "}
              ·{" "}
              {d.baseline.usage.elapsedMs === null
                ? "Unknown time"
                : d.baseline.usage.elapsedMs / 1000 + " s"}{" "}
              ·{" "}
              <a href={"#matrix/run/" + d.run} target="_blank" rel="noreferrer">
                Open original comparison
              </a>
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
