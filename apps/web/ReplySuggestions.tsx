import { useState } from "react";
import type { Command } from "../../packages/contracts/index.ts";
import { ListChecks } from "lucide-react";
import { options, type TestView } from "../../packages/contracts/index.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./replySuggestions.css";

export default function ReplySuggestions({
  t,
  mode,
  send,
  openStage,
  log,
  pending,
  aside,
  change,
  edit,
  confirm,
}: {
  t: TestView;
  mode: "start" | "group" | "approval";
  send: (cmd: Omit<Command, "version">, done?: () => void) => void;
  openStage: (index: number) => void;
  log: () => void;
  pending: number[];
  aside: number[];
  change: (ids: number[]) => void;
  edit: (i: number) => void;
  confirm: (ids: number[], approve?: boolean) => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const scope = t.duties
    .map((d) => d.label + " · " + options[t.reviews[0]?.answers[d.id]])
    .join("   /   ");
  if (mode === "start") {
    const preview = t.reviews[0];
    const fixes = t.fixes ?? [];
    return (
      <section className="panel pad replyGroup">
        <h2>
          {preview
            ? "Confirm the expected outcome"
            : "What should the agent do?"}
        </h2>
        <p className="reviewRequest">{t.request}</p>
        {preview ? (
          <>
            <p>
              <strong>{scope}</strong>
            </p>
            <p>{preview.note}</p>
            {fixes.map((f) => (
              <div className="warning" key={f.duty}>
                <b>{t.duties.find((d) => d.id === f.duty)?.label}</b> ·{" "}
                {f.explanation}
              </div>
            ))}
            <p className="muted">
              Confirm these expectations
              {fixes.length
                ? " and save the displayed fix in a new revision"
                : ""}
              . Then review the {t.count} suggested reply judgments together.
            </p>
            <div className="reviewActions">
              <Button
                onClick={() => send({ action: "prepare" }, () => openStage(2))}
              >
                {fixes.length
                  ? "Confirm and apply fix"
                  : "Confirm and review replies"}
              </Button>
              <Button variant="outline" onClick={() => openStage(0)}>
                Review step by step
              </Button>
            </div>
          </>
        ) : (
          <>
            <p>{t.policy}</p>
            <p className="muted">
              {t.duties.length} requirements · {t.count} saved replies. Opening
              CP1 suggestions records an assisted review.
            </p>
            <div className="reviewActions">
              <Button onClick={() => send({ action: "suggest", item: 0 })}>
                Show assisted proposal
              </Button>
              <Button variant="outline" onClick={() => openStage(0)}>
                Review independently
              </Button>
            </div>
          </>
        )}
      </section>
    );
  }
  const exclusions = t.excluded.map((i) => t.replies[i - 1].name);
  const scored = t.count - exclusions.length;
  if (mode === "approval") {
    const rationale =
      note ??
      "Revision " +
        t.revision +
        " covers " +
        t.duties.map((d) => d.label).join(", ") +
        ". " +
        scored +
        " of " +
        t.count +
        " replies are eligible for comparison." +
        (exclusions.length
          ? " Excluded for uncertainty · " + exclusions.join(", ") + "."
          : "");
    return (
      <section className="panel pad replyGroup">
        <h2>
          {t.approved ? "Approved revision" : "Approve the test for comparison"}
        </h2>
        <p className="reviewRequest">{t.request}</p>
        <p>{scope}</p>
        <p>
          <b>
            {scored} of {t.count} replies eligible · {scored * t.duties.length}{" "}
            judgments to verify
          </b>
        </p>
        {!!exclusions.length && (
          <p className="warning">
            {exclusions.join(", ")} excluded from scoring due to uncertainty.
          </p>
        )}
        {!t.approved && (
          <details>
            <summary>Review or change approval rationale</summary>
            <label>
              Approval rationale
              <textarea
                value={rationale}
                maxLength={1800}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </details>
        )}
        <div className="reviewActions">
          {!t.approved && (
            <Button
              disabled={!rationale.trim()}
              onClick={() => send({ action: "approve", note: rationale })}
            >
              Approve revision {t.revision}
            </Button>
          )}
          <Button variant="outline" onClick={() => openStage(2)}>
            Inspect replies
          </Button>
          <Button variant="ghost" onClick={log}>
            View review log
          </Button>
        </div>
      </section>
    );
  }
  const grade = (i: number) => {
    const values = Object.values(t.comparisons[i].answers);
    return values.includes("UNCERTAIN")
      ? "uncertain"
      : values.includes("FAIL")
        ? "fail"
        : "pass";
  };
  const labels = {
    pass: "All requirements met",
    fail: "One or more requirements violated",
    uncertain: "Uncertain · excluded from scoring",
  };
  const selected = pending.filter((i) => !aside.includes(i));
  const excluded = selected
    .filter((i) => grade(i) === "uncertain")
    .map((i) => t.replies[i - 1].name);
  const remaining = t.replies.filter(
    (_, i) => t.reviews[i + 1]?.status !== "verified",
  ).length;
  const canApprove =
    selected.length === remaining && !t.gaps.length && scored > excluded.length;
  const toggle = (ids: number[], include: boolean) =>
    change(
      include
        ? aside.filter((i) => !ids.includes(i))
        : [...new Set([...aside, ...ids])],
    );
  return (
    <section className="panel pad replyGroup">
      <div className="row">
        <h2>
          <ListChecks /> Review suggested judgments
        </h2>
        <button type="button" className="teal" onClick={() => edit(pending[0])}>
          Inspect individual replies
        </button>
        <strong>
          {t.replies.length - remaining} of {t.replies.length} confirmed
        </strong>
      </div>
      <p className="reviewRequest">{t.request}</p>
      <p className="muted">{scope}</p>
      {(["fail", "uncertain", "pass"] as const).map((kind) => {
        const ids = pending.filter((i) => grade(i) === kind);
        if (!ids.length) return null;
        const all = ids.every((i) => selected.includes(i));
        return (
          <section key={kind} className={"replyBucket " + kind}>
            <div className="row">
              <h3>
                {labels[kind]} ({ids.length})
              </h3>
              {ids.length > 1 && (
                <button
                  className="teal"
                  type="button"
                  onClick={() => toggle(ids, !all)}
                >
                  {all ? "Set group aside" : "Select group"}
                </button>
              )}
            </div>
            {ids.map((i) => {
              const reply = t.replies[i - 1],
                suggestion = t.comparisons[i];
              return (
                <div key={i} className="replyLine">
                  <label>
                    <input
                      type="checkbox"
                      aria-label={"Include " + reply.name}
                      checked={selected.includes(i)}
                      onChange={(e) => toggle([i], e.target.checked)}
                    />
                    {reply.name}
                  </label>
                  <div>
                    <div className="replyContent">
                      {Object.entries(reply.answer).map(([key, value]) => (
                        <span key={key}>
                          <b>{key}</b> {value}
                        </span>
                      ))}
                    </div>
                    {kind !== "pass" && (
                      <div className="replyGrades">
                        {t.duties
                          .filter((d) => suggestion.answers[d.id] !== "PASS")
                          .map((d) => (
                            <span
                              key={d.id}
                              data-grade={suggestion.answers[d.id]}
                            >
                              {d.label} · {options[suggestion.answers[d.id]]}
                            </span>
                          ))}
                      </div>
                    )}
                    <details>
                      <summary>Why this judgment?</summary>
                      <p className="replyReason">{suggestion.reason}</p>
                      <div className="replyGrades">
                        {t.duties.map((d) => (
                          <span
                            key={d.id}
                            data-grade={suggestion.answers[d.id]}
                          >
                            {d.label} · {options[suggestion.answers[d.id]]}
                          </span>
                        ))}
                      </div>
                      <small>Evidence · {suggestion.evidence.join(", ")}</small>
                    </details>
                  </div>
                  <button
                    type="button"
                    className="teal"
                    aria-label={"Edit " + reply.name}
                    onClick={() => {
                      toggle([i], false);
                      edit(i);
                    }}
                  >
                    Edit
                  </button>
                </div>
              );
            })}
          </section>
        );
      })}
      <div className="row replyConfirm">
        <div>
          <b>
            {selected.length} selected · {remaining - selected.length} left for
            individual review
          </b>
          {!!excluded.length && (
            <p>{excluded.join(", ")} will be excluded from scoring.</p>
          )}
          {!!exclusions.length && (
            <p>Already excluded · {exclusions.join(", ")}</p>
          )}
          <p className="muted">
            {canApprove
              ? "Approval uses " +
                (scored - excluded.length) +
                " of " +
                t.count +
                " replies for scoring."
              : "Untick any reply to review it separately."}
          </p>
        </div>
        <div className="reviewActions">
          {canApprove && (
            <Button onClick={() => confirm(selected, true)}>
              Confirm and approve revision {t.revision}
            </Button>
          )}
          <Button
            variant={canApprove ? "outline" : "default"}
            disabled={!selected.length}
            onClick={() => confirm(selected)}
          >
            {canApprove
              ? "Confirm only"
              : "Confirm " +
                selected.length +
                " suggestion" +
                (selected.length === 1 ? "" : "s")}
          </Button>
        </div>
      </div>
    </section>
  );
}
