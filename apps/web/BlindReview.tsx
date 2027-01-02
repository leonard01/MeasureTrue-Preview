import { Facts, Assumptions } from "./Evidence.tsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, ScanEye, AlertCircle } from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import { options, type TestView } from "../../packages/contracts/index.ts";
import {
  needsReview,
  type Comparison,
  type AuditReport,
  type FindingCommand,
} from "../../packages/contracts/blind.ts";
import "./blind.css";
import { PairedReview } from "./PairedReview.tsx";
import { Meter, StatusPill } from "./Activity.tsx";
import type { PairedReport } from "../api/paired.ts";

async function request<T>(route: string, body?: object): Promise<T> {
  const r = await fetch(
    "/api/" + route,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok)
    throw Error(
      "Could not access the review. Refresh to check its current state.",
    );
  return r.json();
}
const seconds = (n: number) => (n / 1000).toFixed(1) + " s";
const locationLabel = (x: Comparison) =>
  x.item ? "Reply " + String.fromCharCode(64 + x.item) : "Expectation";
function Evidence({ row }: { row: Comparison }) {
  const { data: t, error } = useQuery({
    queryKey: [row.test],
    queryFn: () => request<TestView>("tests/" + row.test),
    staleTime: 0,
  });
  if (!t?.approved)
    return <p>{error ? "Could not load evidence." : "Opening evidence…"}</p>;
  const d = t.duties.find((d) => d.id === row.duty)!;
  const response = t.replies[row.item - 1]?.answer;
  return (
    <div className="blindEvidence">
      <p>
        <strong>{d.label}</strong> · {d.detail}
      </p>
      {response && (
        <blockquote>
          {Object.entries(response).map(([k, v]) => (
            <div key={k}>
              <b>{k}</b> · {v}
            </div>
          ))}
        </blockquote>
      )}
      <div className="verdictPair">
        <div>
          <small>Approved judgment</small>
          <strong>{options[row.approved]}</strong>
          <p>
            {t.reviews[row.item].changes?.[row.duty] ??
              (t.reviews[row.item].messageResolution && row.duty !== "message"
                ? t.comparisons[row.item].reason
                : t.reviews[row.item].note)}
          </p>
        </div>
        <div>
          <small>Independent reviewer</small>
          <strong>{options[row.independent]}</strong>
          <p>{row.reason}</p>
          <Assumptions items={row.assumptions} />
        </div>
      </div>
      {!!row.conflicts?.length && (
        <div className="blindConflict">
          <strong>Independent assessments disagree</strong>
          <p>
            The reviewer’s expected outcome conflicts with the decision grades
            for {row.conflicts.length}{" "}
            {row.conflicts.length === 1 ? "reply" : "replies"}. The reviewer
            assessed the replies in a separate context.
          </p>
          <p>{t.policy}</p>
          <Facts data={t.policyFacts} />
          <p>
            {row.conflicts[0].reply} · {row.conflicts[0].reason}
          </p>
          <details>
            <summary>Inspect conflicting grades</summary>
            {row.conflicts.map((c) => (
              <p key={c.reply}>
                <b>
                  {c.reply} · {options[c.decision]} · {options[c.grade]}
                </b>{" "}
                — {c.reason}
              </p>
            ))}
          </details>
        </div>
      )}
      {row.checkConflict && (
        <p className="warnText">
          The saved check conflicts with the independent expectation.
        </p>
      )}
      <details>
        <summary>Request, policy and evidence</summary>
        <p>{t.request}</p>
        <p>{t.policy}</p>
        <Facts data={t.policyFacts} />
        <pre>{JSON.stringify(t.records, null, 2)}</pre>
        <p>Approved check</p>
        <pre>{JSON.stringify(t.checks?.[row.duty], null, 2)}</pre>
      </details>
    </div>
  );
}
export function BlindReview({
  paired,
  failed,
}: {
  paired?: PairedReport;
  failed: boolean;
}) {
  const [extended, select] = useState(location.hash === "#investigate");
  function setExtended(value: boolean) {
    select(value);
    history.replaceState(null, "", value ? "#investigate" : "#blind");
  }
  return (
    <>
      <div
        className="actions mb-4"
        role="group"
        aria-label="Blind review batch"
      >
        <Button
          aria-pressed={!extended}
          variant={extended ? "outline" : "default"}
          onClick={() => setExtended(false)}
        >
          T01–T06 · Starter
        </Button>
        <Button
          aria-pressed={extended}
          variant={extended ? "default" : "outline"}
          onClick={() => setExtended(true)}
        >
          T07–T12 · Extended
        </Button>
      </div>
      {extended && !paired ? (
        <p>
          {failed
            ? "Could not load the review. Refresh to retry."
            : "Loading reviews…"}
        </p>
      ) : extended && paired?.active ? (
        <>
          <p className="muted">
            {paired.profile?.id ?? "Legacy review"} · Two independent passes per test
          </p>
          <PairedReview data={paired} />
        </>
      ) : (
        <BatchReview key={String(extended)} extended={extended} />
      )}
    </>
  );
}
function BatchReview({ extended }: { extended: boolean }) {
  const suffix = extended ? "?batch=extended" : "";
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const client = useQueryClient();
  const [all, setAll] = useState(false);
  const query = useQuery({
    queryKey: ["blind", extended],
    queryFn: () => request<AuditReport>("blind" + suffix),
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.run?.status === "running" ? 2000 : false,
  });
  const save = useMutation({
    mutationFn: (cmd: FindingCommand | { key: string }) =>
      request(("index" in cmd ? "blind/findings" : "blind") + suffix, cmd),
    onSuccess: async (_, cmd) => {
      client.invalidateQueries({ queryKey: ["activity"] });
      if ("choice" in cmd && cmd.choice === "apply") {
        setAll(false);
        await client.invalidateQueries({
          predicate: (q) => q.queryKey[0] !== "blind",
        });
      }
      await query.refetch();
    },
  });
  const data = query.data;
  if (!data || query.error)
    return <p role="status">{query.error?.message ?? "Opening review…"}</p>;
  const { run, comparisons: rows } = data;
  const ready = run?.status === "complete";
  const findings = rows.filter(needsReview);
  const matches = rows.filter((x) => x.approved === x.independent).length;
  const uncertain = rows.filter((x) => x.independent === "UNCERTAIN").length;
  const actions = run?.reviews ?? [];
  const choice = (i: number) =>
    actions.findLast((r) => r.index === i)?.choice ?? "reopen";
  const pending = rows.filter(
    (r, i) => needsReview(r) && choice(i) === "reopen",
  ).length;
  const calls = run?.calls ?? [];
  const count = calls.filter((c) => c.rows).length;
  const tokens = calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0);
  const progress = run?.status === "running";
  const last = run?.history?.at(-1);
  const target = 12 - (run?.reused?.length ?? 0);
  const requests = rows.filter(
    (r, i) => needsReview(r) && choice(i) === "amend",
  ).length;
  return (
    <div className="blind">
      <section className="panel blindTop">
        <h2>
          <ScanEye />
          Independent Oracle review
        </h2>
        <p>
          The independent reviewer determines the expected outcome before seeing
          any replies. It then assesses the replies in a fresh context using the
          same criteria and records. The approved answers and review history
          stay hidden.
        </p>
        {run &&
          [...run.calls, ...(run.reused ?? [])].some(
            (c) => c.rows && !c.inputHash,
          ) && (
            <p className="runWarn">
              Historical review · Structured policy facts were omitted from the
              reviewer input. The current source view includes them. See Test
              runs for individual rechecks.
            </p>
          )}
        {last && (
          <p role="status">
            <strong>
              Round {1 + new Set(run!.history!.map((h) => h.key)).size} ·{" "}
              {run!
                .history!.filter((h) => h.key === last.key)
                .map((h) => h.test + " revision " + h.revision)
                .join(", ")}
            </strong>{" "}
            · {ready ? "Reviewed again" : "New blind review"} · Unchanged tests
            retain their results. Usage and time cover this round.
          </p>
        )}
        {!ready && (
          <div role="status">
            {!data.ready ? (
              <p>
                Approve all six tests in {extended ? "T07–T12" : "T01–T06"} to
                unlock this review.
              </p>
            ) : progress ? (
              <>
                <p>
                  {count} of {target} assessments saved · Waiting for the full
                  set before comparison
                </p>
                <StatusPill tone="running">Reviewing</StatusPill>
                <Meter done={count} total={target} label="Assessments saved" />
              </>
            ) : !data.enabled ? (
              <p>
                Live review is off. Connect an independent reviewer to run it.
              </p>
            ) : (
              <>
                <p>
                  {run
                    ? "Review incomplete. Saved assessments will be reused."
                    : "This sends the six tests in this batch to the configured reviewer in 12 metered calls. Your approvals stay unchanged."}
                </p>
                <Button
                  disabled={save.isPending}
                  onClick={() => save.mutate({ key: data.key })}
                >
                  {run ? "Resume missing assessments" : "Run blind review"}
                </Button>
              </>
            )}
          </div>
        )}
        {ready && (
          <div className="blindStats">
            {[
              [
                "Agreement",
                matches + " / " + rows.length,
                ((100 * matches) / rows.length).toFixed(1) + "% of judgments",
              ],
              [
                "Needs review",
                String(pending),
                rows.length -
                  matches +
                  " differences · " +
                  findings.length +
                  " findings",
              ],
              [
                "Uncertain",
                String(uncertain),
                ((100 * uncertain) / rows.length).toFixed(1) + "% of judgments",
              ],
              [
                "Reported tokens",
                tokens.toLocaleString(),
                calls.length + " calls",
              ],
              [
                "Elapsed time",
                seconds(Date.parse(run.finished!) - Date.parse(run.started)),
                "Includes queue time",
              ],
            ].map(([label, n, sub]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{n}</strong>
                <span>{sub}</span>
              </div>
            ))}
          </div>
        )}
      </section>
      {save.error && <p role="alert">{save.error.message}</p>}
      {ready && (
        <>
          <div className="row flex-wrap">
            <h2>
              {pending || requests ? <AlertCircle /> : <CheckCircle2 />}
              {pending
                ? "Review findings"
                : requests
                  ? "Amendments requested"
                  : "Review complete"}
            </h2>
            <Button variant="outline" onClick={() => setAll(!all)}>
              {all
                ? "Show findings only"
                : "All judgments (" + rows.length + ")"}
            </Button>
          </div>
          <p className="muted">
            Agreement counts every judgment. Linked decision grades are resolved
            together. Independent issues stay separate.
          </p>
          {rows.map((row, i) => {
            const flagged = needsReview(row);
            if (!flagged && !all) return null;
            const decision = choice(i);
            const linked = rows.filter(
              (c) =>
                c.test === row.test &&
                c.parentItem === row.item &&
                row.duty === c.duty,
            );
            const reasonKey =
              data.key +
              "-" +
              i +
              "-" +
              actions.filter((a) => a.index === i).length;
            const reason = reasons[reasonKey] ?? "";
            const keeping = !!row.reversal && Object.hasOwn(reasons, reasonKey);
            const act = (value: FindingCommand["choice"]) =>
              save.mutate({
                rationale:
                  keeping && reason.trim() && value === "keep"
                    ? reason.trim()
                    : undefined,
                key: data.key,
                index: i,
                choice: value,
                sequence: actions.length,
              });
            return (
              <details
                key={i}
                open={flagged && decision === "reopen"}
                className={"panel finding" + (flagged ? " flagged" : "")}
              >
                <summary>
                  <strong>
                    {row.test} · Rev{" "}
                    {run.pins.find((p) => p.id === row.test)?.revision} ·{" "}
                    {locationLabel(row)} · {row.label}
                  </strong>{" "}
                  <span>
                    {flagged
                      ? decision === "amend"
                        ? "Amendment requested"
                        : decision === "keep"
                          ? "Approval retained"
                          : row.reversal
                            ? "Reviewer reversal"
                            : "Needs review"
                      : row.parentItem !== undefined
                        ? "Linked to the expected decision"
                        : options[row.approved] + " · Agreed"}
                  </span>
                </summary>
                {row.reversal && (
                  <section className="blindConflict">
                    <strong>Reviewer recommendation reversed</strong>
                    <p>
                      Revision {row.reversal.revision} was approved as{" "}
                      <b>{options[row.reversal.priorApproved]}</b>. The reviewer
                      recommended <b>{options[row.reversal.previous]}</b>. After
                      that change the reviewer recommended{" "}
                      <b>{options[row.independent]}</b> again.
                    </p>
                    <p>
                      Check the policy and records before deciding. Flag for
                      amendment if the rule needs clarification.
                    </p>
                  </section>
                )}
                <Evidence row={row} />
                {linked.length > 0 && (
                  <details className="blindLinked">
                    <summary>
                      {linked.length} linked reply grades · Resolve with this
                      decision
                    </summary>
                    {linked.map((c) => (
                      <p key={c.item}>
                        <b>
                          {locationLabel(c)} · Approved {options[c.approved]} ·
                          Reviewer {options[c.independent]}
                        </b>
                        <br />
                        {c.reason}
                      </p>
                    ))}
                  </details>
                )}
                {flagged && (
                  <fieldset disabled={save.isPending}>
                    {decision === "reopen" && keeping && (
                      <label className="blindReason">
                        Why keep the approved judgment?
                        <textarea
                          autoFocus
                          maxLength={1800}
                          rows={2}
                          value={reason}
                          onChange={(e) =>
                            setReasons({
                              ...reasons,
                              [reasonKey]: e.target.value,
                            })
                          }
                          placeholder="Which evidence or rule settles this reversal?"
                        />
                      </label>
                    )}
                    {decision === "reopen" && row.change && (
                      <p className="my-3">
                        Applying <b>{options[row.independent]}</b> approves{" "}
                        {row.test} revision{" "}
                        {run.pins.find((p) => p.id === row.test)!.revision + 1}
                        {row.change.linked > 0
                          ? " and recalculates " +
                            row.change.linked +
                            " linked decision grades"
                          : ""}
                        . The reviewer’s explanation is saved automatically.
                        Only this test runs again in two metered calls.
                        {!data.enabled &&
                          " Connect an independent reviewer to apply the change."}
                      </p>
                    )}
                    <div className="actions">
                      {decision === "reopen" ? (
                        <>
                          <Button
                            disabled={keeping && !reason.trim()}
                            onClick={() =>
                              row.reversal && !keeping
                                ? setReasons({ ...reasons, [reasonKey]: "" })
                                : act("keep")
                            }
                          >
                            {keeping
                              ? "Confirm original judgment"
                              : "Keep approved judgment"}
                          </Button>
                          {row.change && (
                            <Button
                              variant="outline"
                              disabled={!data.enabled}
                              onClick={() => act("apply")}
                            >
                              Apply reviewer change &amp; re-review
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            onClick={() => act("amend")}
                          >
                            Flag for amendment
                          </Button>
                        </>
                      ) : (
                        <Button variant="outline" onClick={() => act("reopen")}>
                          Reopen finding
                        </Button>
                      )}
                    </div>
                    {decision === "reopen" && (
                      <p className="muted">
                        Flagging records a request for a separate revision. It
                        leaves the approved test unchanged.
                      </p>
                    )}
                  </fieldset>
                )}
              </details>
            );
          })}
        </>
      )}
      {run && (
        <details
          className="panel auditTrace"
          open={run.status === "incomplete"}
        >
          <summary>Run details · {calls.length} calls</summary>
          <p>{run.pins.map((p) => p.id + " v" + p.revision).join(" · ")}</p>
          <p>Started {new Date(run.started).toLocaleString()}</p>
          {run.history?.map((h) => (
            <p key={h.key + h.test}>
              {new Date(h.at).toLocaleString()} · {h.test} revision {h.revision}{" "}
              · {h.detail}
            </p>
          ))}
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Test",
                    "Stage",
                    "Input",
                    "Output",
                    "Total",
                    "Queue",
                    "Elapsed",
                    "Result",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {calls.map((c, i) => (
                  <tr key={i}>
                    <td>{c.test}</td>
                    <td>{c.phase}</td>
                    <td>{c.usage?.input ?? "—"}</td>
                    <td>{c.usage?.output ?? "—"}</td>
                    <td>{c.usage?.total ?? "—"}</td>
                    <td>{seconds(c.queueMs)}</td>
                    <td>{seconds(c.elapsedMs)}</td>
                    <td>
                      {!c.failure
                        ? "Saved"
                        : c.failure.startsWith("Invalid")
                          ? "Invalid assessment"
                          : "Incomplete · Check the reviewer connection"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {actions.map((a, i) => (
            <p key={i}>
              {new Date(a.at).toLocaleString()} · {rows[a.index].test} ·{" "}
              {locationLabel(rows[a.index])} · {rows[a.index].label} ·{" "}
              {a.choice}
              {a.rationale ? " · " + a.rationale : ""}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
