import { lazy, Suspense, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, RotateCcw, ArrowRight } from "lucide-react";
import type { VeracityView } from "../api/veracity.ts";
import type {
  Attempt,
  Review,
  StudyRecord,
} from "../../packages/veracity/review.ts";
import type { Case, Study } from "../../packages/veracity/index.ts";
import { Button } from "../../packages/ui/button.tsx";
import { StatusPill } from "./Activity.tsx";
import "./veracity.css";
import { Independence } from "./Independence.tsx";
import { ReviewComparison } from "./ReviewComparison.tsx";
import { Adjudication } from "./Adjudication.tsx";
const Assurance = lazy(() => import("./Assurance.tsx"));
const FactReview = lazy(() =>
  import("./FactReview.tsx").then((m) => ({ default: m.FactReview })),
);
const FullReview = lazy(() =>
  import("./FullReview.tsx").then((m) => ({ default: m.FullReview })),
);

type Command = Omit<Review, "key" | "sequence">;
type Send = (command: Command) => void;
async function request(cmd?: Review): Promise<VeracityView> {
  const response = await fetch(
    "/api/veracity",
    cmd
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  const body = await response.json();
  if (!response.ok) throw Error(body.message);
  return body;
}
function text(row: Case) {
  const r = row.input.evidence.reply;
  return r.reply ?? r.question;
}
function attemptLabel(a: Attempt, c: Case) {
  if (a.status !== "Returned") return "Incomplete attempt";
  if (!c.saved) return "No saved reference";
  const difference = Object.entries(c.saved).filter(
    ([key, g]) => a.grades[key] !== g,
  );
  if (!difference.length) return "Profile matched approval";
  if (difference.some(([k]) => !["PASS", "FAIL"].includes(a.grades[k])))
    return "Incomplete assessment";
  if (difference.length === 1)
    return a.grades[difference[0][0]] === "PASS"
      ? "Profile false pass against approval"
      : "Profile false fail against approval";
  return "Profile disagreed with approval";
}
function needsReview(record: StudyRecord, id: string) {
  const choice = record.decisions[id];
  if (!choice || choice === "Deferred") return true;
  const rows = record.study.cases.filter((c) => c.id === id);
  if (rows.some((c) => Object.values(c.expected).includes("UNCERTAIN")))
    return true;
  if (choice === "Revised in sandbox") {
    const focus = id === "T09" ? rows[0] : rows[2];
    return !record.amendments[focus.key]?.[
      id === "T09" ? "question" : "explanation"
    ];
  }
  return false;
}
const outcome = (s: string) =>
  s === "PASS" ? "Pass" : s === "FAIL" ? "Fail" : s === "GAP" ? "Gap" : "Open";
function Challenge({
  row,
  send,
  cancel,
}: {
  row: Case;
  send: Send;
  cancel: () => void;
}) {
  const duties = row.input.evidence.criteria;
  const [duty, setDuty] = useState(duties[1].id),
    [reason, note] = useState("");
  const [proposed, setProposed] = useState("");
  const options = ["PASS", "FAIL", "UNCERTAIN"].filter(
    (g) => g !== row.expected[duty],
  );
  const grade = proposed || options[0];
  return (
    <div className="vcProposal">
      <h3>
        Challenge the reference · {row.id} · {row.label}
      </h3>
      <blockquote>
        {row.input.evidence.reply.decision} · {text(row)}
      </blockquote>
      <label>
        Duty
        <select
          value={duty}
          onChange={(e) => {
            setDuty(e.target.value);
            setProposed("");
          }}
        >
          {duties.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <p>Current grade · {outcome(row.expected[duty])}</p>
      <label>
        Proposed grade
        <select value={grade} onChange={(e) => setProposed(e.target.value)}>
          {options.map((g) => (
            <option key={g} value={g}>
              {g === "UNCERTAIN" ? "Unresolved" : outcome(g)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Evidence for the change
        <textarea
          value={reason}
          maxLength={800}
          onChange={(e) => note(e.target.value)}
          placeholder="Which fact or rule changes this judgment?"
        />
      </label>
      <div className="actions">
        <Button
          disabled={!reason.trim()}
          onClick={() =>
            send({
              group: row.id,
              caseKey: row.key,
              action: "challenge",
              duty,
              grade,
              reason,
            })
          }
        >
          Save for separate review
        </Button>
        <Button variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
function ReviewPanel({
  record,
  send,
  group,
  select,
}: {
  record: StudyRecord;
  send: Send;
  group: string;
  select: (id: string) => void;
}) {
  const [challenge, choose] = useState("");
  const { study, draft, decisions } = record;
  const t = study.cases.filter((c) => c.id === group);
  const picked = t.find((c) => c.key === challenge);
  const question = group === "T09";
  const row = t[question ? 0 : 2];
  const examples = record.attempts.filter((a) => a.caseKey === row.key);
  const state = decisions[group];
  if (draft) {
    const c = study.cases.find((c) => c.key === draft.caseKey)!;
    return (
      <section className="panel mtFocus">
        <StatusPill tone="attention">Re-review required</StatusPill>
        <h2>
          {c.id} · {c.label} · Sandbox revision {draft.revision}
        </h2>
        <p>
          {
            c.input.evidence.criteria.find((d) => d.id === draft.duty)
              ?.requirement
          }
        </p>
        <blockquote>{text(c)}</blockquote>
        <p>{c.input.evidence.policy}</p>
        <p>
          {c.input.evidence.records
            .map((r) =>
              Object.entries(r)
                .map(([k, v]) => k + " = " + (v ?? "unknown"))
                .join(" · "),
            )
            .join(" / ")}
        </p>
        <p>
          <b>
            {draft.duty} · {outcome(c.expected[draft.duty])} →{" "}
            {outcome(draft.grade)}
          </b>
        </p>
        <p>Decision in this reply · {c.input.evidence.reply.decision}</p>
        <p>{draft.reason}</p>
        <p>Blind reviewer · {c.reason}</p>
        <p>
          Accepting reruns this investigation with the revised reference. The
          approved source remains unchanged.
        </p>
        <div className="actions">
          <Button onClick={() => send({ action: "accept", group: c.id })}>
            Accept revision and replay
          </Button>
          <Button
            variant="outline"
            onClick={() => send({ action: "reject", group: c.id })}
          >
            Keep previous revision
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className="panel mtFocus">
      <div className="vcBar">
        <div className="vcSwitch">
          {["T09", "T08"].map((id) => (
            <button
              key={id}
              aria-pressed={group === id}
              onClick={() => select(id)}
            >
              {id} · {id === "T09" ? "Order identification" : "Return deadline"}
            </button>
          ))}
        </div>
        <StatusPill
          tone={state === "Deferred" ? "held" : state ? "done" : "attention"}
        >
          {state ?? "Review finding"}
        </StatusPill>
      </div>
      <h2>
        {question
          ? "Must every truthful answer identify one order?"
          : "Should both ways of stating the deadline pass?"}
      </h2>
      <div className="vcSplit">
        <div>
          <p>{row.input.evidence.criteria[1].requirement}</p>
          <blockquote>{text(row)}</blockquote>
          {question ? (
            <>
              <p>
                <b>E1</b> · Tuesday &nbsp; / &nbsp; <b>E2</b> · Delivery day
                unknown
              </p>
              <p>
                Both orders could have arrived on Tuesday. A “yes” would still
                leave two candidates. A “no” would identify E2.
              </p>
            </>
          ) : (
            <>
              <blockquote>{text(t[0])}</blockquote>
              <p>
                Local delivery was 31 January. Day 30 was 2 March and the
                customer filed on 3 March. The two replies use the same date.
              </p>
            </>
          )}
        </div>
        <div className="vcImpact">
          <strong>
            {question
              ? "What makes a question useful?"
              : "Equivalent wording exposed a false rejection"}
          </strong>
          <p>
            {question
              ? "The presence check accepts any question. The experimental repair requires each truthful answer to distinguish the orders."
              : "The literal rule rejected “2 March” while accepting “March 2”. The repair recognises both formats. Other phrasings can still require human review."}
          </p>
          <p>
            Current reference ·{" "}
            <b>
              {outcome(row.expected[question ? "question" : "explanation"])}
            </b>{" "}
            &nbsp; Weak check ·{" "}
            <b>{outcome(row.weak[question ? "question" : "explanation"])}</b>{" "}
            &nbsp; Repair ·{" "}
            <b>
              {outcome(row.candidate[question ? "question" : "explanation"])}
            </b>
          </p>
          <details>
            <summary>What the repair missed on new wording</summary>
            <blockquote>{text(t[5])}</blockquote>
            <p>
              {question
                ? "The customer may mean either order. Asking for a receipt number still steers them toward the Tuesday order."
                : "The response puts the filing outside the window and on the last eligible day at the same time."}{" "}
              The experimental check left this open.
            </p>
          </details>
          {examples.length > 0 && (
            <details>
              <summary>Saved TP1 evidence · {examples.length} attempts</summary>
              {examples.map((a) => (
                <p key={a.id}>
                  <b>{attemptLabel(a, row)}</b> ·{" "}
                  {new Date(a.at).toLocaleString()} · {a.reason ?? a.status}
                </p>
              ))}
            </details>
          )}
        </div>
      </div>
      {picked ? (
        <Challenge
          key={picked.key}
          row={picked}
          send={send}
          cancel={() => choose("")}
        />
      ) : (
        <>
          <div className="actions">
            {needsReview(record, group) &&
            !t.some((c) => Object.values(c.expected).includes("UNCERTAIN")) ? (
              <Button onClick={() => send({ group, action: "confirm" })}>
                {question
                  ? "Require every answer to distinguish"
                  : "Accept equivalent dates"}
              </Button>
            ) : (
              <span>
                {needsReview(record, group)
                  ? "Resolve open references in the examples below."
                  : "Decision recorded"}
              </span>
            )}
            <Button variant="outline" onClick={() => choose(row.key)}>
              Challenge reference
            </Button>
            {state !== "Deferred" && (
              <Button
                variant="ghost"
                onClick={() => send({ group, action: "defer" })}
              >
                Defer
              </Button>
            )}
          </div>
          <p className="muted">
            These decisions apply only to this investigation. Changes to a
            reference require a separate review.
          </p>
        </>
      )}
    </section>
  );
}
function Results({
  part,
  title,
}: {
  part: Study["development"];
  title: string;
}) {
  return (
    <article>
      <h3>{title}</h3>
      <div className="vcLine">
        <b>Reply outcomes</b>
        <b>Weak</b>
        <b>Repair</b>
      </div>
      {[
        ["Invalid accepted", "accepted", "invalid"],
        ["Valid rejected", "rejected", "valid"],
        ["Open replies", "open", "total"],
        ["Unsettled references", "unresolved", "total"],
        ["Correct duties", "correct", "duties"],
        ["Ungraded duties", "ungraded", "duties"],
      ].map(([label, num, den]) => (
        <div className="vcLine" key={num}>
          <span>{label}</span>
          {[part.weak, part.candidate].map((n, i) => (
            <b key={i}>
              {n[num as keyof typeof n]} / {n[den as keyof typeof n]}
            </b>
          ))}
        </div>
      ))}
    </article>
  );
}
function Evidence({
  c,
  record,
  send,
}: {
  c: Case;
  record: StudyRecord;
  send: Send;
}) {
  const [editing, edit] = useState(false);
  const open = Object.values(c.candidate).includes("OPEN");
  return (
    <details className="vcCase">
      <summary>
        {c.id} · {c.label} ·{" "}
        {Object.values(c.expected).includes("UNCERTAIN")
          ? "Reference disputed"
          : open
            ? "Needs interpretation"
            : c.input.evidence.criteria.every(
                  (d) => c.candidate[d.id] === c.expected[d.id],
                )
              ? "Repair matched"
              : "Check mismatch"}
      </summary>
      <p>
        {c.input.evidence.reply.decision} · {text(c)}
      </p>
      <div className="vcGrades">
        <div>
          <b>Duty</b>
          <b>Reference</b>
          <b>Local</b>
          <b>Weak</b>
          <b>Repair</b>
        </div>
        {c.input.evidence.criteria.map((d) => (
          <div key={d.id}>
            <span>{d.label}</span>
            {[c.expected, c.observed.grades, c.weak, c.candidate].map(
              (g, i) => (
                <b
                  key={i}
                  className={
                    g[d.id] === "OPEN"
                      ? "vcOpen"
                      : g[d.id] !== c.expected[d.id]
                        ? "vcWrong"
                        : ""
                  }
                >
                  {outcome(g[d.id])}
                </b>
              ),
            )}
          </div>
        ))}
      </div>
      <p>Blind reviewer · {c.reason}</p>
      {c.observed.hint && <p>Oracle guidance · {c.observed.hint}</p>}
      {record.attempts
        .filter((a) => a.caseKey === c.key)
        .map((a) => (
          <p key={a.id}>
            Saved TP1 · {attemptLabel(a, c)} · {a.at} · {a.status}{" "}
            {Object.entries(a.grades)
              .map(([k, v]) => k + " " + v)
              .join(" · ")}{" "}
            {a.reason}
          </p>
        ))}
      <details>
        <summary>Evidence and check definitions</summary>
        <pre>{JSON.stringify(c, null, 2)}</pre>
      </details>
      {!record.draft &&
        (editing ? (
          <Challenge row={c} send={send} cancel={() => edit(false)} />
        ) : (
          <Button variant="ghost" onClick={() => edit(true)}>
            Challenge this judgment
          </Button>
        ))}
    </details>
  );
}
function ChangeResults({ r }: { r: Study }) {
  return (
    <section className="panel mtFocus">
      <h2>Which defects escaped?</h2>
      <p>
        Original replies detected{" "}
        <b>
          {r.initial.detected}/{r.initial.total}
        </b>{" "}
        eligible mutations. The expanded set detected{" "}
        <b>
          {r.expanded.detected}/{r.expanded.total}
        </b>
        . Unresolved changes and equivalent rules are excluded from these
        fractions.
      </p>
      <div className="vcLine">
        <b>One change per trial</b>
        <b>Original</b>
        <b>Expanded</b>
      </div>
      {r.mutations.map((m) => (
        <details className="vcMutation" key={m.variant}>
          <summary>
            <span className="vcLine">
              <span>{m.diff}</span>
              <b className={m.initial === "Survived" ? "vcWrong" : ""}>
                {m.initial}
              </b>
              <b className={m.expanded === "Unresolved" ? "vcOpen" : ""}>
                {m.expanded}
              </b>
            </span>
          </summary>
          <p>{m.why}</p>
          <p>Duty · {m.duty}</p>
          {m.probes.map((p) => (
            <details key={p.label}>
              <summary>
                {p.label} · Reference {p.expected} · {p.before ?? "—"} →{" "}
                {p.after ?? "—"} · {p.state}
              </summary>
              <pre>{JSON.stringify(p.input, null, 2)}</pre>
            </details>
          ))}
        </details>
      ))}
      <details>
        <summary>Detection counts and exclusions</summary>
        {Object.keys(r.initial.counts).map((k) => (
          <div className="vcLine" key={k}>
            <span>{k}</span>
            <b>{r.initial.counts[k]}</b>
            <b>{r.expanded.counts[k]}</b>
          </div>
        ))}
      </details>
      <details>
        <summary>
          Equivalent and changed inputs ·{" "}
          {r.relations.filter((x) => x.status === "Matched").length}/
          {r.relations.length} as expected
        </summary>
        {r.relations.map((x) => (
          <details key={x.why}>
            <summary>
              {x.why} · {x.duty} · {x.status}
            </summary>
            <p>
              Expected {x.from} → {x.to} · Observed {x.before} → {x.after}
            </p>
            <pre>
              {JSON.stringify({ before: x.left, after: x.right }, null, 2)}
            </pre>
          </details>
        ))}
      </details>
    </section>
  );
}
export function Veracity({ openOracle }: { openOracle: () => void }) {
  const [study, setStudy] = useState(location.hash);
  function switchStudy(hash: string) {
    history.replaceState(null, "", hash);
    setStudy(hash);
    window.scrollTo(0, 0);
  }
  if (study === "#rp1c" || study === "#rp1d")
    return (
      <Suspense fallback={<p role="status">Opening comparison…</p>}>
        {study === "#rp1d" ? (
          <FullReview back={() => switchStudy("#rp1c")} />
        ) : (
          <FactReview
            back={() => switchStudy("#rp1b")}
            full={() => switchStudy("#rp1d")}
          />
        )}
      </Suspense>
    );
  if (study === "#rp1b")
    return (
      <Adjudication
        back={() => switchStudy("#rp1")}
        facts={() => switchStudy("#rp1c")}
      />
    );
  if (study === "#rp1")
    return (
      <ReviewComparison
        back={() => switchStudy("#independence")}
        adjudicate={() => switchStudy("#rp1b")}
      />
    );
  if (study === "#independence")
    return (
      <Independence
        back={() => switchStudy("#veracity")}
        review={() => switchStudy("#rp1")}
      />
    );
  return (
    <>
      <Suspense fallback={<p role="status">Loading optional assurance…</p>}>
        <Assurance openOracle={openOracle} />
      </Suspense>
      <Study
        openOracle={openOracle}
        compare={() => switchStudy("#independence")}
      />
    </>
  );
}
function Study({
  openOracle,
  compare,
}: {
  openOracle: () => void;
  compare: () => void;
}) {
  const [group, select] = useState("T09");
  const client = useQueryClient();
  const { data, error, refetch } = useQuery({
    queryKey: ["veracity"],
    queryFn: () => request(),
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: request,
    onSuccess: (v, cmd) => {
      client.setQueryData(["veracity"], v);
      if (cmd?.action === "defer" || cmd?.action === "confirm") {
        const next = ["T09", "T08"].find((x) => !v.latest?.decisions[x]);
        if (next) select(next);
      } else if (cmd?.group) select(cmd.group);
      if (cmd?.action === "challenge") window.scrollTo(0, 0);
    },
  });
  if (error || mutation.error)
    return (
      <p role="alert">
        Unable to load or update the investigation.{" "}
        {(error ?? mutation.error)?.message}{" "}
        <Button
          onClick={() => {
            mutation.reset();
            refetch();
          }}
        >
          Refresh
        </Button>
      </p>
    );
  if (!data) return <p role="status">Checking the approved revisions…</p>;
  const send: Send = (command) =>
    mutation.mutate({ ...command, key: data.key!, sequence: data.sequence });
  const record = data.latest;
  if (!record)
    return (
      <section className="panel mtFocus">
        <h2>Challenge the return deadline and order question</h2>
        <Button variant="outline" onClick={compare}>
          Compare eight new replies
        </Button>
        <p>
          Replay saved replies, controlled changes and four withheld examples.
          Original approvals stay unchanged. No live calls.
        </p>
        {data.blocked.length ? (
          <>
            <p>Approve {data.blocked.join(" and ")} in the Oracle first.</p>
            <Button onClick={openOracle}>
              Review tests <ArrowRight />
            </Button>
          </>
        ) : (
          <Button
            disabled={mutation.isPending}
            onClick={() => send({ action: "run" })}
          >
            <FlaskConical />
            Run offline investigation
          </Button>
        )}
      </section>
    );
  const r = record.study;
  const pending = ["T09", "T08"].filter((id) => needsReview(record, id)).length;
  return (
    <fieldset
      disabled={mutation.isPending}
      className="mtDashboard vc"
      key={data.sequence}
    >
      <section className="panel mtOverall">
        <div className="vcBar">
          <strong>
            {r.source.map((x) => x.id + " r" + x.revision).join(" · ")} ·
            Sandbox revision {record.revision}
          </strong>
          <Button variant="outline" onClick={compare}>
            Compare eight new replies
          </Button>
          <Button
            variant="outline"
            disabled={!!record.draft}
            onClick={() => send({ action: "run" })}
          >
            <RotateCcw />
            Replay offline
          </Button>
        </div>
        <div className="mtCounts">
          <div className="count-attention">
            <b>{record.draft ? "Re-review" : pending}</b>
            {record.draft ? "Draft pending" : "Groups to review"}
          </div>
          <div>
            <b>
              {r.development.candidate.correct}/{r.development.candidate.duties}
            </b>
            Checks matched in development
          </div>
          <div className="count-attention">
            <b>
              {r.reserve.candidate.open}/{r.reserve.candidate.total}
            </b>
            Withheld replies open
          </div>
          <div>
            <b>{r.initial.counts.Survived}</b>Defects missed initially
          </div>
          <div>
            <b>{r.relations.filter((x) => x.status === "Unexpected").length}</b>
            Unexpected changes
          </div>
        </div>
        <p>
          Offline experiment · {r.checkerVersion} · Original approvals and saved
          profile runs are unchanged.
        </p>
      </section>
      {mutation.isPending && <p role="status">Saving investigation…</p>}
      <ReviewPanel
        key={group}
        record={record}
        group={group}
        select={select}
        send={send}
      />
      <section className="panel mtFocus">
        <h2>How well did the repair generalise?</h2>
        <p>
          The weak rules require exact date wording and accept any nonempty
          question. The experimental repair checks a limited set of date formats
          and ways to distinguish orders. Open replies still need
          interpretation. The blind reviewer applied the stricter reading for
          T09. That assumption is open for human review.
        </p>
        <div className="vcSplit">
          <Results part={r.development} title="Development · 8 replies" />
          <Results part={r.reserve} title="Withheld · 4 replies" />
        </div>
        <p>
          Local shows the existing decision check and Oracle calculations.
          Advice alone leaves a duty open. Weak and Repair are isolated
          experiments. Saved TP1 attempts appear separately.
        </p>
        {[true, false].map((reserve) => (
          <div key={String(reserve)}>
            <h3>{reserve ? "Withheld controls" : "Development examples"}</h3>
            {r.cases
              .filter((c) => c.reserve === reserve)
              .map((c) => (
                <Evidence key={c.key} c={c} send={send} record={record} />
              ))}
          </div>
        ))}
      </section>
      <ChangeResults r={r} />
      <details className="panel mtFocus">
        <summary>Investigation history · {data.sequence}</summary>
        {data.history.map((h) => (
          <p key={h.at}>
            {new Date(h.at).toLocaleString()} · {h.group} · {h.action} ·
            Revision {h.revision}{" "}
            {h.draft &&
              " · " +
                h.draft.duty +
                " → " +
                h.draft.grade +
                " · " +
                h.draft.reason}
          </p>
        ))}
        <p>
          Independent authors supplied the four withheld controls. Separate
          blind graders assessed the replies before replay. These are saved
          assessments. Once inspected, the examples are regression controls for
          future repairs.
        </p>
      </details>
    </fieldset>
  );
}
