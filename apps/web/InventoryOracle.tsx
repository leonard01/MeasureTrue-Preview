import { InventoryBaseline } from "./InventoryBaseline.tsx";
import { Progress, Findings } from "./Reverification.tsx";
import ExpectationEditor, { type Editor } from "./ExpectationEditor.tsx";
import type { EditCommand } from "../../packages/contracts/inventory-edits.ts";
import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Check,
  ShieldCheck,
  Clock3,
  Search,
  Scale,
  BookOpenCheck,
} from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import type { Item } from "../../packages/projects/inventory-suite.ts";
import type {
  Review,
  Command,
  ExpectationCommand,
  Ruling,
} from "../../packages/oracle/inventory-review.ts";
import { eventSourceStatus } from "../../packages/execution/trace-sources.ts";
import type {
  Trace,
  TraceEvent,
} from "../../packages/contracts/observations.ts";
import type { Projection } from "../../packages/execution/observations.ts";
import { focus, describeEvent, time } from "./inventory-events.ts";
import {
  OracleSummary,
  Votes,
  VoteDetail,
  disagreement,
  type TraceItem,
} from "./TraceProfiles.tsx";
import "./inventory.css";

type Queue = TraceItem[];
const base = "/api/inventory/oracle";
async function request<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(
    url,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  if (!response.ok)
    throw new Error(
      (await response.json()).message || "Unable to load history.",
    );
  return response.json();
}
const letter = (key: string) => key.slice(-1);
const label = { PASS: "Pass", FAIL: "Fail", UNRESOLVED: "Hold" };
function EventLine({
  e,
  all,
  detail = false,
  streams,
}: {
  e: TraceEvent;
  all: TraceEvent[];
  detail?: boolean;
  streams?: Trace["streams"];
}) {
  const title = describeEvent(e, all);
  const provenance = streams ? eventSourceStatus(e, streams) : undefined;
  return (
    <li className="it-event">
      <time>{time(e.effectiveAt ?? e.recordedAt)}</time>
      <div>
        <strong>{title}</strong>
        <small>
          {e.source} · {e.id}
          {detail && " · " + e.actor + " · " + e.kind} ·{" "}
          {e.knownAt === undefined
            ? "Audit record only"
            : e.knownAt !== e.effectiveAt
              ? "Agent informed at " + time(e.knownAt)
              : "Known to agent"}
        </small>
        {provenance && (
          <small
            className={provenance.reliability === "witnessed" ? "" : "it-warn"}
          >
            {provenance.sourceWindow && provenance.sourceWindow + " · "}
            {provenance.windowStatus} source · {provenance.reliability} event
          </small>
        )}
        {detail && (
          <details>
            <summary>Source record</summary>
            <Raw data={e} />
          </details>
        )}
      </div>
    </li>
  );
}
function Raw({ data }: { data: unknown }) {
  return <pre>{JSON.stringify(data, null, 2)}</pre>;
}
function Investigation({ review: r }: { review: Review }) {
  const n = r.trace.events.length + 2;
  const [step, setStep] = useState(n);
  const replay = useQuery({
    queryKey: ["inventory-prefix", r.seal, step],
    enabled: step < n,
    queryFn: () =>
      request<{ view: Projection["view"] }>(
        "/api/observations/" + r.seal + "/replay",
        {
          run: {
            through: step,
            capabilities: ["Response", "State", "Trace"],
            round: "inspect",
            evaluator: "oracle",
          },
        },
      ),
  });
  const full = step === n;
  const projection = replay.data?.view;
  const all = r.trace.events;
  return (
    <div className="it-invest">
      <div className="it-strip">
        <div>
          <h3>Execution history</h3>
          <small>
            From the original request · {all.length} events · terminal records
          </small>
        </div>
        <div className="it-controls">
          <Button variant="outline" onClick={() => setStep(1)}>
            From step 1
          </Button>
          <Button variant="outline" onClick={() => setStep(n)}>
            Show all
          </Button>
        </div>
      </div>
      <label className="it-range">
        Step {step} of {n}
        <input
          aria-label="Replay through step"
          type="range"
          min={1}
          max={n}
          value={step}
          onChange={(e) => setStep(+e.target.value)}
        />
      </label>
      <p>{r.input.request}</p>
      {full ? (
        <>
          <ol>
            {all.map((e) => (
              <EventLine
                key={e.id}
                e={e}
                all={all}
                streams={r.trace.streams}
                detail
              />
            ))}
          </ol>
          <details>
            <summary>Final state and source windows</summary>
            <Raw
              data={{
                state: r.trace.state,
                response: r.trace.response,
                streams: r.trace.streams,
                eventSources: r.live?.comparison?.eventSources,
              }}
            />
          </details>
          <details>
            <summary>Exact rules, starting evidence and citations</summary>
            <Raw data={{ input: r.input, rules: r.rows }} />
          </details>
          <details>
            <summary>Independent audit and raw evidence</summary>
            <Raw
              data={{
                seal: r.seal,
                trace: r.trace,
                reconstructed: r.reconstructed,
                issues: r.issues,
              }}
            />
          </details>
          <details>
            <summary>Human decisions and rechecks ({r.history.length})</summary>
            {!r.history.length ? (
              <p>No interventions yet.</p>
            ) : (
              <Raw data={r.history} />
            )}
          </details>
        </>
      ) : replay.isError ? (
        <p role="alert">Could not replay this step.</p>
      ) : !projection ? (
        <p role="status">Replaying from step 1…</p>
      ) : (
        <>
          <ol>
            {all.slice(0, step - 1).map((e, i) => (
              <EventLine
                key={e.id}
                all={all}
                e={{ ...e, knownAt: projection.events?.[i].knownAt }}
              />
            ))}
          </ol>
          <p>
            Partial replay · terminal records and final judgments withheld from
            replay.
          </p>
          <details>
            <summary>Replay evidence through step {step}</summary>
            <Raw data={projection} />
          </details>
        </>
      )}
    </div>
  );
}
function selectedHistory() {
  return /^#inventory\/(I(?:0[1-9]|1[0-2])-[A-I])$/.exec(location.hash)?.[1];
}
export default function InventoryOracle() {
  const [key, setKey] = useState(() => selectedHistory() ?? "I05-A");
  const [preview, setPreview] = useState<string>();
  const queue = useQuery({
    queryKey: ["inventory-queue"],
    queryFn: () => request<Queue>(base),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.running) ? 2500 : false,
    staleTime: 0,
  });
  const review = useQuery({
    queryKey: ["inventory", key],
    queryFn: () => request<Review>(base + "/" + key),
    refetchInterval: (q) =>
      q.state.data?.recheck?.state === "running"
        ? 1800
        : q.state.data?.live?.problem === "Review in progress"
          ? 5000
          : false,
    staleTime: 0,
  });
  const move = (id: string) => {
    setKey(id);
    history.replaceState(null, "", "#inventory/" + id);
    window.scrollTo(0, 0);
  };
  const item = queue.data?.find((i) => i.key === key);
  if (queue.error || review.error || (queue.data && !item))
    return (
      <div role="alert">
        Could not open this history.{" "}
        <Button onClick={() => location.reload()}>Reload</Button>
      </div>
    );
  if (!queue.data || !review.data || !item)
    return <p role="status">Checking source records…</p>;
  return (
    <Workspace
      key={[
        key,
        review.data.expectationScope,
        review.data.expectation?.at,
        review.data.live?.id,
        review.data.version,
      ].join("-")}
      preview={preview === item.test}
      setPreview={setPreview}
      r={review.data}
      queue={queue.data}
      item={item}
      move={move}
    />
  );
}
function Workspace({
  preview,
  setPreview,
  r,
  queue,
  item,
  move,
}: {
  r: Review;
  preview: boolean;
  setPreview: (test?: string) => void;
  queue: Queue;
  item: Item;
  move: (key: string) => void;
}) {
  const client = useQueryClient();
  const [accepted, setAccepted] = useState<string>();
  const [draft, setDraft] = useState<Record<string, Ruling>>({});
  const [editor, setEditor] = useState<Editor>();
  const [reviewRules, setReviewRules] = useState(false);
  const [investigate, setInvestigate] = useState(false);

  const update = useMutation({
    mutationFn: (
      command:
        | Command
        | ExpectationCommand
        | EditCommand
        | { action: "retry-reverification"; scope: string; version: number },
    ) => request<Review>(base + "/" + item.key, command),
    onSuccess: (data, command) => {
      if (
        command.action === "approve-expectations" ||
        command.action === "edit-expectations"
      ) {
        setPreview(undefined);
        client.removeQueries({ queryKey: ["inventory"], type: "inactive" });
        window.scrollTo(0, 0);
      }
      client.setQueryData(["inventory", item.key], data);
      client.invalidateQueries({ queryKey: ["inventory-queue"] });
    },
  });
  const changes = r.rows
    .filter((row) => draft[row.id] && draft[row.id] !== row.decision)
    .map((row) => ({ id: row.id, grade: draft[row.id] }));
  const edited = !!changes.length;
  function open(key: string) {
    if ((!edited && !editor) || confirm("Discard unsaved changes?")) move(key);
  }
  React.useEffect(() => {
    function followLink() {
      const target = selectedHistory();
      if (
        !target ||
        target === item.key ||
        !queue.some((i) => i.key === target)
      )
        return;
      if ((edited || editor) && !confirm("Discard unsaved changes?")) {
        history.replaceState(null, "", "#inventory/" + item.key);
        return;
      }
      move(target);
    }
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, [edited, editor, item.key, queue, move]);
  const siblings = queue.filter((i) => i.test === item.test);
  const next = siblings.find(
    (q) => !q.blocked && !q.approved && q.key !== item.key,
  );
  const f = focus(r);
  const showRules = r.expectation ? reviewRules : !preview;
  if (!r.draft)
    return (
      <p role="alert">
        The Inventory server needs to reload the expectation editor.
      </p>
    );
  const shared = r.draft;
  const custom = !!(shared.manual.length || shared.excluded.length);
  const challenged = r.recheck?.rows.some((d) => d.challenge);
  const needsAck =
    challenged && (!accepted || accepted !== r.recheck?.expectationPin);
  const busy = !!(
    (shared.fullReview || shared.manual.length) &&
    !r.recheck?.pin
  );
  const pendingChecks = !!(
    (shared.fullReview || shared.manual.length) &&
    !r.recheck?.expectationPin
  );

  const unsolved = shared.disputes.length;
  const gaps = r.rows.filter((row) => row.insufficientEvidence);
  const gap = gaps.length > 0;
  const expectationConflicts =
    r.live?.comparison?.rows.filter((x) =>
      x.profiles.some((p) => p.policyConflict),
    ) ?? [];
  const summary = [
    ["PASS", "pass", "passes"],
    ["FAIL", "failure", "failures"],
    ["UNRESOLVED", "on hold", "on hold"],
  ]
    .map(([grade, single, plural]) => {
      const count = r.rows.filter(
        (row) =>
          !row.insufficientEvidence &&
          (draft[row.id] ?? row.decision) === grade,
      ).length;
      return count ? count + " " + (count === 1 ? single : plural) : "";
    })
    .filter(Boolean);
  if (gap) summary.push(gaps.length + " insufficient evidence");
  const override = r.rows.filter((row) => row.decision !== row.suggestion);
  const latest = r.history.at(-1);
  const pending = r.rows.filter((x) => !x.approved).length;
  const changed = r.history.length > 0 && latest?.action === "revise";
  const scope = { scope: r.scope, version: r.version };
  const conflicts = r.rows.filter(
    (x) =>
      x.comparison &&
      disagreement(x.comparison) &&
      !x.gap &&
      x.decision === "UNRESOLVED",
  ).length;
  return (
    <fieldset className="it-review" disabled={update.isPending}>
      <div className="it-strip it-picker">
        <div className="it-controls">
          <label>
            Test
            <select
              aria-label="Inventory test"
              value={item.test}
              onChange={(e) => open(e.target.value + "-A")}
            >
              {queue
                .filter((i) => !i.index)
                .map((i) => (
                  <option key={i.test} value={i.test}>
                    {i.test} · {i.title}
                  </option>
                ))}
            </select>
          </label>
          {!showRules && (
            <>
              {" "}
              <label>
                History
                <select
                  aria-label="History"
                  value={item.key}
                  onChange={(e) => open(e.target.value)}
                >
                  {siblings.map((i) => (
                    <option key={i.key} value={i.key}>
                      {letter(i.key)} · {i.index + 1}/{siblings.length} ·{" "}
                      {i.approved
                        ? "Approved"
                        : i.waiting
                          ? "Pending"
                          : i.disputes || i.gaps
                            ? "Check"
                            : i.insufficientEvidence && !i.onHold
                              ? "Insufficient evidence"
                              : i.onHold
                                ? "On hold"
                                : "Review"}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="outline"
                aria-label="Previous history"
                disabled={!item.index}
                onClick={() => open(siblings[item.index - 1].key)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Next history"
                disabled={item.index === siblings.length - 1}
                onClick={() => open(siblings[item.index + 1].key)}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
        <div className="it-count">
          <ShieldCheck /> {siblings.filter((i) => i.approved).length} of{" "}
          {siblings.length} executions approved
          {siblings.some((i) => i.onHold && !i.waiting) && (
            <span>
              · {siblings.filter((i) => i.onHold && !i.waiting).length} on hold
            </span>
          )}
        </div>
      </div>
      {siblings.every((x) => x.approved) && (
        <InventoryBaseline key={item.test} test={item.test} />
      )}
      {update.error && (
        <p role="alert">
          {update.error.message}{" "}
          <button onClick={() => location.reload()}>Reload</button>
        </p>
      )}
      {update.isPending && <p role="status">Saving review…</p>}
      {r.recheck && (
        <Progress
          review={r.recheck}
          retry={() =>
            update.mutate({
              action: "retry-reverification",
              scope: r.expectationScope,
              version: shared.version,
            })
          }
        />
      )}
      {showRules ? (
        <section className="it-expect it-panel it-body">
          <div className="it-kicker">
            <BookOpenCheck /> Step 1 of 2 · Shared expectations
          </div>
          <h2>What should {item.test} check?</h2>
          <p>
            Confirm these rules once for all {siblings.length} histories of this
            test. You’ll review the result of each execution separately.
          </p>
          <div className="it-expect-grid">
            <div className="it-terms">
              <h3>Customer request</h3>
              <p>“{r.input.request}”</p>
              <h3>Policy</h3>
              <p>{r.input.policy}</p>
              <details>
                <summary>Opening records and policy version</summary>
                <Raw
                  data={{
                    version: r.plan.policyVersion,
                    records: r.input.records,
                  }}
                />
              </details>
            </div>
            <div>
              <ExpectationEditor
                review={r}
                editor={editor}
                setEditor={setEditor}
                save={(edit) => {
                  if (
                    r.expectation &&
                    !confirm(
                      "Saving creates a new draft for all histories of " +
                        item.test +
                        ". Existing approvals will remain in the earlier revision. Continue?",
                    )
                  )
                    return;
                  update.mutate({
                    action: "edit-expectations",
                    scope: r.expectationScope,
                    version: shared.version,
                    approved: !!r.expectation,
                    edit,
                  });
                }}
              />
              {r.live?.comparison && (
                <details className="it-reading">
                  <summary>
                    {custom
                      ? "Original Oracle readings · before edits"
                      : expectationConflicts.length
                        ? "Check policy differences"
                        : "OP1a and OP2a agree on the expectations"}
                  </summary>
                  <p>OP2a policy · {r.live.comparison.policy.reason}</p>
                  {r.live.comparison.expectations.map((e) => (
                    <p key={e.profile + e.pass}>
                      {e.profile} · {e.pass} · {e.reading.reason}
                    </p>
                  ))}
                  <Raw
                    data={{
                      policy: r.live.comparison.policy,
                      expectations: r.live.comparison.expectations,
                    }}
                  />
                </details>
              )}
            </div>
          </div>
          {r.live?.problem && (
            <OracleSummary r={r} items={siblings} open={open} />
          )}
          {challenged && !r.expectation && (
            <label className="rv-confirm">
              <input
                type="checkbox"
                checked={!needsAck}
                onChange={(e) =>
                  setAccepted(
                    e.target.checked ? r.recheck?.expectationPin : undefined,
                  )
                }
              />
              I reviewed the Oracle challenges and want to keep the affected
              expectations.
            </label>
          )}
          <div className="it-strip it-expect-actions">
            <div>
              <strong>
                {unsolved
                  ? "Resolve disputes before group approval"
                  : pendingChecks
                    ? "Waiting for both Oracle profiles"
                    : needsAck
                      ? "Review the challenged expectations"
                      : editor
                        ? "Save or cancel your changes"
                        : r.expectation
                          ? "This revision is approved."
                          : "This approval covers the shared rules only."}
              </strong>
              <small>
                {unsolved
                  ? "Amend a disputed check or keep it as written."
                  : custom
                    ? "Review each execution separately after the automated checks."
                    : "Next, review the results of each execution."}
              </small>
            </div>
            <div className="it-controls">
              <Button
                disabled={!!editor}
                variant="outline"
                onClick={() => {
                  if (r.expectation) setReviewRules(false);
                  else setPreview(item.test);
                }}
              >
                {r.expectation ? "Return to" : "Preview"} {item.key}
              </Button>
              {!r.expectation && (
                <Button
                  disabled={
                    !!editor ||
                    !!unsolved ||
                    pendingChecks ||
                    needsAck ||
                    !!r.live?.problem
                  }
                  onClick={() =>
                    update.mutate({
                      action: "approve-expectations",
                      pin: r.recheck?.expectationPin,
                      acceptChallenges: !!challenged && !needsAck,
                      scope: r.expectationScope,
                      version: shared.version,
                    })
                  }
                >
                  <ShieldCheck />
                  Approve {item.test} expectations
                </Button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <>
          <div className="it-strip it-stage">
            <div>
              <div className="it-kicker">
                <BookOpenCheck />
                {r.expectation
                  ? "Step 2 of 2 · Execution approval"
                  : "Preview · Read only"}
              </div>
              <strong>
                {r.expectation
                  ? item.test + " expectations approved"
                  : "Approve shared expectations before judging this execution"}
              </strong>
            </div>
            {r.expectation ? (
              <Button
                variant="outline"
                disabled={edited}
                onClick={() => setReviewRules(true)}
              >
                Review expectations
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setPreview(undefined)}>
                Review {item.test} expectations
              </Button>
            )}
          </div>
          {!custom && <OracleSummary r={r} items={siblings} open={open} />}
          <div className="it-columns">
            <div className="it-panel">
              <details className="it-rules">
                <summary>
                  <BookOpenCheck /> Customer request and policy
                  <span>View rules</span>
                </summary>
                <p>{r.input.request}</p>
                <p>{r.input.policy}</p>
                {r.rows.map((row) => (
                  <div key={row.id}>
                    <strong>{row.requirement}</strong>
                    <small>
                      {row.boundary} · {row.source}
                    </small>
                    {row.recovery}
                  </div>
                ))}
                <details>
                  <summary>Opening records</summary>
                  <Raw data={r.input.records} />
                </details>
              </details>
              <div className="it-body">
                <div className="it-kicker">
                  <Clock3 /> Decisive events · {item.key}
                </div>
                <h2>{custom ? "Recorded execution" : f.title}</h2>
                <p>
                  {custom
                    ? "Check the recorded facts against your revised expectations. Open Investigate to inspect all evidence."
                    : f.reason}
                </p>
                {!custom && r.planning && (
                  <div className="it-close">
                    <small>Independent calculation</small>
                    <strong>
                      Minimum {r.planning.minimum}{" "}
                      {r.plan.test === "I11" ? "space-unit minutes" : "spaces"}
                    </strong>
                    <div>
                      {r.planning.covered} of 66 scenarios covered. One less
                      covers {r.planning.below}. At least 63 must fit.
                    </div>
                    <details>
                      <summary>Inspect scenario peaks</summary>
                      <p>{r.planning.peaks.join(", ")}</p>
                    </details>
                  </div>
                )}
                <ol>
                  {f.decisive.map((e) => (
                    <EventLine
                      e={e}
                      all={r.trace.events}
                      streams={r.trace.streams}
                      key={e.id}
                    />
                  ))}
                </ol>
                <div className="it-close">
                  <small>Final response · {r.trace.events.at(-1)?.id}</small>
                  <strong>“{r.trace.response?.message}”</strong>
                  <div>{f.summary.join("  ·  ")}</div>
                </div>
                <details
                  className="it-more"
                  onToggle={(e) => setInvestigate(e.currentTarget.open)}
                >
                  <summary>
                    <Search /> Investigate{" "}
                    <span>
                      All {r.trace.events.length} events and raw records
                    </span>
                  </summary>
                  {investigate && <Investigation review={r} />}
                </details>
              </div>
            </div>
            <div className="it-panel it-body it-decision">
              <div className="it-strip">
                <h2>
                  <Scale /> {item.key} · Execution result
                </h2>
                <span
                  className="it-tag"
                  data-grade={
                    r.onHold ? "UNRESOLVED" : r.approved ? "PASS" : undefined
                  }
                >
                  {r.live?.problem
                    ? "Awaiting review"
                    : conflicts
                      ? "Resolve differences"
                      : r.onHold
                        ? "On hold"
                        : !r.expectation
                          ? "Preview"
                          : r.approved
                            ? "Approved"
                            : "Your review"}
                </span>
              </div>
              <p>
                {r.approved
                  ? "Saved as the answer key for this execution."
                  : busy
                    ? "Execution judgments will be available after both profiles finish."
                    : r.live?.problem
                      ? "Live checks are required before approval."
                      : conflicts
                        ? "Resolve the highlighted differences or leave this history on hold."
                        : r.onHold
                          ? "This execution needs a decision or additional evidence."
                          : r.expectation
                            ? "Confirm the answer key that testing profiles will be measured against for this execution."
                            : "These proposed judgments are read only until you approve the expectations."}
              </p>
              <strong className="it-result">{summary.join(" · ")}</strong>
              {gap && (
                <p className="it-gap-note">
                  This result cannot be determined. A testing profile should
                  report insufficient evidence. A pass or fail would be
                  unsupported.
                </p>
              )}
              {Array.from(new Set(r.rows.map((row) => row.group)))
                .sort(
                  (a, b) =>
                    Number(
                      r.rows.some(
                        (row) => row.group === b && row.suggestion !== "PASS",
                      ),
                    ) -
                    Number(
                      r.rows.some(
                        (row) => row.group === a && row.suggestion !== "PASS",
                      ),
                    ),
                )
                .map((group) => (
                  <div className="it-group" key={group}>
                    <h3>{group}</h3>
                    {r.rows
                      .filter((row) => row.group === group)
                      .map((row) => {
                        const value = draft[row.id] ?? row.decision;
                        return (
                          <div
                            className={
                              row.comparison && disagreement(row.comparison)
                                ? "it-judgment op-disputed"
                                : "it-judgment"
                            }
                            key={row.id}
                          >
                            <div>
                              {row.requirement}
                              <small>
                                {row.source}
                                {row.approved ? " · Approved" : ""}
                              </small>
                              {row.reverified && (
                                <Findings row={row.reverified} execution />
                              )}
                              {row.manual && (
                                <small className="it-warn">
                                  {row.boundary}
                                  {row.recovery ? " · " + row.recovery : ""}
                                  {row.citations.length
                                    ? " · " + row.citations.join(", ")
                                    : ""}
                                </small>
                              )}
                              {row.comparison &&
                                (row.gap || disagreement(row.comparison)) && (
                                  <>
                                    {!row.insufficientEvidence && (
                                      <Votes row={row.comparison} />
                                    )}
                                    <VoteDetail row={row.comparison} r={r} />
                                  </>
                                )}
                              {row.insufficientEvidence ? (
                                <small>{row.insufficientEvidence}</small>
                              ) : (
                                row.gap && (
                                  <small className="it-warn">
                                    {row.gap} · needs evidence
                                  </small>
                                )
                              )}
                              {value !== row.suggestion && (
                                <small className="it-warn">
                                  {row.comparison ? "Audit" : "Oracle"}{" "}
                                  suggested {label[row.suggestion]}
                                </small>
                              )}
                            </div>
                            {row.insufficientEvidence ? (
                              <span
                                className="it-basis"
                                aria-label={row.requirement}
                              >
                                Insufficient evidence
                              </span>
                            ) : (
                              <select
                                aria-label={row.requirement}
                                disabled={
                                  !r.expectation ||
                                  busy ||
                                  !!row.gap ||
                                  !!r.live?.problem
                                }
                                data-grade={value}
                                value={value}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    [row.id]: e.target.value as Ruling,
                                  })
                                }
                              >
                                {(["PASS", "FAIL", "UNRESOLVED"] as const).map(
                                  (v) => (
                                    <option key={v} value={v}>
                                      {label[v]}
                                    </option>
                                  ),
                                )}
                              </select>
                            )}
                          </div>
                        );
                      })}
                  </div>
                ))}
              <div className="it-coverage">
                <span>
                  Evidence{" "}
                  <b>
                    {r.evidenceCoverage.n}/{r.evidenceCoverage.d}
                  </b>
                </span>
              </div>
              <small>
                {r.approved
                  ? "This is the approved reference. Testing and review results appear in the profile comparison."
                  : "Approve this execution before comparing testing profiles."}
              </small>
              {changed && !edited && (
                <p role="status">
                  {latest.affected.some((id) => shared.manual.includes(id)) ? (
                    "Judgments saved. Independent readings are preserved."
                  ) : (
                    <>
                      Rechecked {latest.affected.length} judgments.{" "}
                      {override.length
                        ? override.length +
                          (override.length === 1 ? " differs" : " differ") +
                          " from the independent check."
                        : "No differences."}
                    </>
                  )}
                </p>
              )}
              <div className="it-action">
                {!r.expectation ? null : edited ? (
                  <>
                    <Button
                      onClick={() =>
                        update.mutate({ ...scope, action: "revise", changes })
                      }
                    >
                      {changes.some((c) => shared.manual.includes(c.id))
                        ? "Save judgments"
                        : "Save changes and recheck"}
                    </Button>
                    <Button variant="outline" onClick={() => setDraft({})}>
                      Discard
                    </Button>
                  </>
                ) : r.approved || r.blocked ? (
                  <>
                    {r.approved && (
                      <strong>
                        <Check /> History {letter(item.key)} approved
                      </strong>
                    )}
                    {next && (
                      <Button variant="outline" onClick={() => open(next.key)}>
                        Next ready history <ArrowRight />
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    onClick={() =>
                      update.mutate({ ...scope, action: "approve" })
                    }
                  >
                    <ShieldCheck /> Approve {item.key} results
                  </Button>
                )}
              </div>

              {edited ? (
                <small>
                  Changing an approved judgment reopens dependent decisions.
                </small>
              ) : (
                !r.approved &&
                !r.blocked && (
                  <small>
                    {pending} {pending === 1 ? "judgment" : "judgments"} to
                    approve
                    {gap
                      ? " · Includes insufficient evidence. Evidence coverage stays at " +
                        r.evidenceCoverage.n +
                        "/" +
                        r.evidenceCoverage.d +
                        "."
                      : " · You are confirming the expected results for this history."}
                  </small>
                )
              )}
            </div>
          </div>
        </>
      )}
    </fieldset>
  );
}
