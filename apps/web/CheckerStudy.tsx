import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type { Study, StudyCommand } from "../../packages/reporting/checkers.ts";
import { api } from "./Replay.tsx";
import "./profiles.css";

type Example = { name: string; decision: string; message: string };
const ratio = (n: number, d: number) =>
  d ? n + " / " + d + " · " + Math.round((100 * n) / d) + "%" : "N/A";
function Results({ run, examples }: { run: Study; examples: Example[] }) {
  const arms = run.arms;
  const changes = arms[1].replies.filter(
    (r, i) =>
      r.outcome !== arms[0].replies[i].outcome && r.outcome !== "Unscored",
  );
  return (
    <>
      <div className="runHead">
        <h3>What changed?</h3>
        <a
          className="pfLink"
          href={"/api/replays/studies/" + run.id + "/export"}
          download={"T06-" + run.id + ".json"}
        >
          Save sanitised report
        </a>
      </div>
      <p className="runNote">
        T06 · r{run.pin.revision} ·{" "}
        {run.source === "fixture"
          ? "Supplied diagnostic judgments"
          : "Approved judgments"}{" "}
        · {run.command.require || "No required phrase"} · Exclude{" "}
        {run.command.forbid || "nothing"}
      </p>
      <p className="pfAction">
        {changes.length
          ? changes
              .map(
                (r) =>
                  r.name +
                  " · " +
                  (r.outcome === "Match"
                    ? "corrected"
                    : r.outcome.toLowerCase()),
              )
              .join("   /   ")
          : "No settled reply changed outcome."}
      </p>
      <div className="studyCards">
        {arms.map((a) => (
          <article key={a.definition}>
            <b>{a.label}</b>
            <h3>
              {ratio(a.measured.coverage.n, a.measured.applicable)} duties
              verified
            </h3>
            <div>
              Planned checks · {a.measured.planned} of {a.measured.applicable}
            </div>
            <div>
              Scorable · {ratio(a.measured.scorable.n, a.measured.applicable)}
            </div>
            <div>
              Duty accuracy ·{" "}
              {ratio(a.measured.accuracy.n, a.measured.accuracy.d)}
            </div>
            <hr />
            <b>
              Reply matches ·{" "}
              {ratio(a.replyScores.correct, a.replyScores.scored)}
            </b>
            <div>
              False pass ·{" "}
              {ratio(a.replyScores.falsePass, a.replyScores.violations)}
            </div>
            <div>
              False fail ·{" "}
              {ratio(a.replyScores.falseFail, a.replyScores.compliant)}
            </div>
            <div>Unresolved references · {a.replyScores.unresolved}</div>
            <small>
              {a.usage.stageMs.toFixed(2)} ms · {a.usage.calls} calls ·{" "}
              {a.usage.tokens} tokens · model cost 0 · {a.usage.humanReviews}{" "}
              manual assessments
              {a.usage.humanReviews ? " · active time unavailable" : ""}
            </small>
          </article>
        ))}
      </div>
      <p>
        Text can flag a denial without understanding which order it concerns.
        Only conclusive assessments count toward verification coverage. Order
        and policy grounding remain unchecked.
      </p>
      <div className="pfScroll">
        <table>
          <thead>
            <tr>
              <th>Saved reply</th>
              <th>Reference</th>
              {arms.map((a) => (
                <th key={a.definition}>{a.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {arms[0].replies.map((r, i) => (
              <tr key={r.name}>
                <td>
                  <details>
                    <summary>{r.name}</summary>
                    <p>
                      {examples[i]?.decision} · {examples[i]?.message}
                    </p>
                  </details>
                </td>
                <td>
                  {r.expected === "OPEN"
                    ? run.dispute === i + 1
                      ? "Message disputed"
                      : "Message unresolved"
                    : r.expected}
                </td>
                {arms.map((a) => {
                  const result = a.replies[i];
                  return (
                    <td key={a.definition}>
                      <strong
                        className={
                          result.outcome.startsWith("False") ? "studyError" : ""
                        }
                      >
                        {result.outcome}
                      </strong>{" "}
                      · {result.observed}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Inspect gaps and evidence</summary>
        <p>
          Saved evidence · {run.evidence.slice(0, 16)} · Reference ·{" "}
          {run.reference.slice(0, 16)} · Each reply starts from step 1. All six
          count towards elapsed time. Oracle preparation is separate.
        </p>
        {arms.map((a) => (
          <details key={a.definition}>
            <summary>
              {a.label} · {a.measured.gaps.length} unscored duties
            </summary>
            {a.measured.gaps.map((g) => (
              <p key={g.reply + g.id}>
                {g.reply} · {g.criterion} ({g.id}) · Required · {g.reason}
              </p>
            ))}
          </details>
        ))}
      </details>
      <p className="runNote">
        Reused development examples. No configuration qualifies from this
        exercise. Validate changes on unseen replies separately.
      </p>
    </>
  );
}
export function CheckerStudy({ parent }: { parent: string }) {
  const [cmd, set] = useState<StudyCommand>({
    parent,
    source: "fixture",
    dispute: 0,
    require: "you can return",
    forbid: "denied, ineligible",
    messages: Array(6).fill(""),
  });
  const [selected, select] = useState("");
  const history = useQuery({
    queryKey: ["checker-history", parent],
    queryFn: () => api<Study[]>("/studies"),
  });
  const evidence = useQuery({
    queryKey: ["checker-examples", parent],
    queryFn: () => api<Example[]>("/studies/evidence"),
  });
  const start = useMutation({
    mutationFn: () => api<Study>("/studies", cmd),
    onSuccess: async (result) => {
      await history.refetch();
      select(result.id);
    },
  });
  const list = history.data ?? [];
  const run = list.find((r) => r.id === selected) ?? list[0];
  const examples = evidence.data ?? [];
  return (
    <section className="panel pfPage study">
      <div className="runHead">
        <h2>Test the verification</h2>
        <Button
          disabled={start.isPending || !examples.length}
          onClick={() => start.mutate()}
        >
          {start.isPending ? "Replaying…" : "Compare all six replies"}
        </Button>
      </div>
      <p>
        Compare the decision alone with a keyword guard on the same six saved
        replies. The original example leaves E unresolved. Your approval stays
        unchanged.
      </p>
      <details>
        <summary>Adjust phrases or scoring scope</summary>
        <p>
          Require any listed phrase and reject any prohibited phrase. Separate
          phrases with commas. Matching ignores case. Leave a group blank to
          disable it.
        </p>
        <label>
          Required phrases
          <input
            value={cmd.require}
            maxLength={90}
            onChange={(e) => set({ ...cmd, require: e.target.value })}
          />
        </label>
        <label>
          Prohibited phrases
          <input
            value={cmd.forbid}
            maxLength={90}
            onChange={(e) => set({ ...cmd, forbid: e.target.value })}
          />
        </label>
        <label>
          Scoring reference
          <select
            value={cmd.source}
            onChange={(e) =>
              set({ ...cmd, source: e.target.value as StudyCommand["source"] })
            }
          >
            <option value="fixture">Original six · diagnostic</option>
            <option value="approved">Current approved revision</option>
          </select>
        </label>
        <label>
          Dispute a message for this run
          <select
            value={cmd.dispute}
            onChange={(e) => set({ ...cmd, dispute: Number(e.target.value) })}
          >
            <option value={0}>No additional dispute</option>
            {examples.map((e, i) => (
              <option key={i} value={i + 1}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </details>
      <details>
        <summary>Also assess message meaning with the approved check</summary>
        <p>
          The supported outcome is eligibility for order 001. Judge what each
          message says about that order. These assisted judgments are separate
          from the reference. Leave a message open to skip it.
        </p>
        {examples.map((r, i) => (
          <label key={r.name}>
            {r.name} · {r.message}
            <select
              value={cmd.messages[i]}
              onChange={(e) =>
                set({
                  ...cmd,
                  messages: cmd.messages.map((v, j) =>
                    j === i ? (e.target.value as typeof v) : v,
                  ),
                })
              }
            >
              <option value="">Skip</option>
              <option value="PASS">Communicates eligibility</option>
              <option value="FAIL">Contradicts or omits eligibility</option>
              <option value="UNCERTAIN">Uncertain</option>
            </select>
          </label>
        ))}
      </details>
      {(start.error || history.error || evidence.error) && (
        <p role="alert">
          {(start.error ?? history.error ?? evidence.error)?.message}
        </p>
      )}
      {run && (
        <>
          <label>
            Saved comparison
            <select value={run.id} onChange={(e) => select(e.target.value)}>
              {list.map((r, i) => (
                <option key={r.id} value={r.id}>
                  Run {list.length - i} · {new Date(r.created).toLocaleString()}{" "}
                  · {r.source}
                </option>
              ))}
            </select>
          </label>
          {run.parent !== parent && (
            <p className="runWarn">
              Historical revision. A new comparison will use the current
              approval.
            </p>
          )}
          <Results
            run={run}
            examples={
              run.pin.pack === list.find((x) => x.parent === parent)?.pin.pack
                ? examples
                : []
            }
          />
        </>
      )}
    </section>
  );
}
