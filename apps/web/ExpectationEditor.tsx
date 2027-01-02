import { Findings } from "./Reverification.tsx";
import { useState } from "react";
import { Pencil, Flag, Plus } from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import {
  reasons,
  type ExpectationEdit,
} from "../../packages/contracts/inventory-edits.ts";
import type { Review } from "../../packages/oracle/inventory-review.ts";
import "./expectation-editor.css";

type Rule = Review["plan"]["rules"][number];
export type Editor =
  { kind: "amend" | "dispute"; id: string } | { kind: "add" };
type Save = (change: ExpectationEdit) => void;
type FormProps = {
  review: Review;
  editor: Editor;
  close: () => void;
  save: Save;
};

function EditForm({ editor, review, close, save }: FormProps) {
  const draft = review.draft!;
  const rule =
    editor.kind === "add"
      ? undefined
      : review.plan.rules.find((r) => r.id === editor.id);
  const basis = rule ? draft.basis[rule.id] : "response";
  const [reason, setReason] = useState<(typeof reasons)[number]>(reasons[0]);
  const [note, setNote] = useState("");
  const [fields, setFields] = useState({
    requirement: rule?.requirement ?? "",
    boundary: rule?.boundary ?? "At the final reply",
    recovery: rule?.recovery ?? "",
    basis,
  });
  const duplicate = review.plan.rules.some(
    (r) =>
      r.id !== rule?.id &&
      r.requirement.toLowerCase() === fields.requirement.trim().toLowerCase(),
  );
  const changed =
    !rule ||
    rule.requirement !== fields.requirement.trim() ||
    rule.boundary !== fields.boundary.trim() ||
    rule.recovery !== fields.recovery.trim() ||
    basis !== fields.basis;
  const valid =
    editor.kind === "dispute" ||
    (!duplicate &&
      changed &&
      !!fields.requirement.trim() &&
      !!fields.boundary.trim());
  const submit = () => {
    if (!valid) return;
    if (editor.kind === "dispute")
      save({ kind: "dispute", id: editor.id, reason, note: note.trim() });
    else if (editor.kind === "add") save({ kind: "add", ...fields });
    else save({ kind: "amend", id: editor.id, ...fields });
  };
  return (
    <div
      className="ex-form"
      role="group"
      aria-label={
        editor.kind === "dispute" ? "Dispute expectation" : "Edit expectation"
      }
    >
      {editor.kind === "dispute" ? (
        <>
          <label>
            Reason
            <select
              aria-label="Reason"
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value as typeof reason)}
            >
              {reasons.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Note (optional)
            <textarea
              rows={2}
              maxLength={600}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <small>
            Group approval will wait until you amend this check or resolve the
            dispute.
          </small>
        </>
      ) : (
        <>
          <label>
            Expectation
            <textarea
              aria-label="Expectation"
              autoFocus
              rows={2}
              maxLength={600}
              value={fields.requirement}
              placeholder="What should the agent do?"
              onChange={(e) =>
                setFields({ ...fields, requirement: e.target.value })
              }
            />
          </label>
          {duplicate && (
            <small role="alert">This expectation already exists.</small>
          )}
          <label>
            When it applies
            <input
              maxLength={600}
              value={fields.boundary}
              onChange={(e) =>
                setFields({ ...fields, boundary: e.target.value })
              }
            />
          </label>
          <label>
            Evidence source
            <select
              aria-label="Evidence source"
              value={fields.basis}
              onChange={(e) => {
                const basis = e.target.value;
                const timing = (id: string) =>
                  draft.original.find((r) => r.id === id)?.boundary ??
                  "At the final reply";
                setFields({
                  ...fields,
                  basis,
                  boundary:
                    fields.boundary === timing(fields.basis)
                      ? timing(basis)
                      : fields.boundary,
                });
              }}
            >
              <option value="response">Response · final message</option>
              {draft.original.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.source}
                </option>
              ))}
            </select>
          </label>
          {rule &&
            draft.original.some((o) => o.id === rule.id) &&
            fields.basis !== rule.id && (
              <small>The original evidence will also be required.</small>
            )}
          <label>
            Recovery or clarification (optional)
            <textarea
              maxLength={600}
              rows={2}
              value={fields.recovery}
              onChange={(e) =>
                setFields({ ...fields, recovery: e.target.value })
              }
            />
          </label>
          <small>
            Saving starts an independent OP1a and OP2a review of the shared
            checks and affected executions.
          </small>
        </>
      )}
      <div className="ex-tools">
        <Button onClick={submit} disabled={!valid}>
          {editor.kind === "dispute"
            ? "Raise dispute"
            : editor.kind === "add"
              ? "Add expectation"
              : "Save amendment"}
        </Button>
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
function Details({ rule }: { rule: Rule }) {
  return (
    <>
      <small>
        {rule.boundary} · {rule.source}
      </small>
      {rule.recovery && <p>{rule.recovery}</p>}
    </>
  );
}
export default function ExpectationEditor({
  review: r,
  editor,
  setEditor,
  save,
}: {
  review: Review;
  editor?: Editor;
  setEditor: (e?: Editor) => void;
  save: Save;
}) {
  const d = r.draft!;
  const form = editor && (
    <EditForm
      key={editor.kind}
      editor={editor}
      review={r}
      close={() => setEditor()}
      save={save}
    />
  );
  return (
    <div className="ex-list">
      <div className="it-strip">
        <h3>Proposed checks · {r.plan.rules.length}</h3>
        {!!d.disputes.length && (
          <strong className="it-warn">{d.disputes.length} disputed</strong>
        )}
      </div>
      {r.plan.rules.map((rule) => {
        const id = rule.id;
        const old = d.original.find((o) => o.id === id);
        const dispute = d.disputes.find((o) => o.id === id);
        const modified = d.manual.includes(id);
        const reviewRow = r.recheck?.rows.find((x) => x.id === id);
        const active = editor && editor.kind !== "add" && editor.id === id;
        return (
          <section
            key={id}
            className="it-expect-rule"
            aria-label={rule.requirement}
          >
            <div className="ex-heading">
              <details>
                <summary>{rule.requirement}</summary>
                <Details rule={rule} />
                {modified && old && (
                  <div className="ex-before">
                    <b>Original check</b>
                    <p>{old.requirement}</p>
                    <Details rule={old} />
                  </div>
                )}
              </details>
              {!active && (
                <div className="ex-tools">
                  <Button
                    disabled={!!editor}
                    variant="ghost"
                    onClick={() => setEditor({ kind: "amend", id })}
                  >
                    <Pencil />
                    Amend
                  </Button>
                  {!dispute && (
                    <Button
                      disabled={!!editor}
                      variant="ghost"
                      onClick={() => setEditor({ kind: "dispute", id })}
                    >
                      <Flag />
                      Dispute
                    </Button>
                  )}
                </div>
              )}
            </div>
            {!active && modified && (
              <div className="ex-status">
                {old ? "Amended" : "Added"} · Shared revision{" "}
                <button
                  disabled={!!editor || (!old && r.plan.rules.length === 1)}
                  onClick={() => save({ kind: "restore", id })}
                >
                  {old ? "Restore original" : "Remove"}
                </button>
              </div>
            )}
            {dispute && (
              <div className="ex-issue">
                <strong>Disputed · {dispute.reason}</strong>
                {dispute.note && <p>{dispute.note}</p>}
                {!active && (
                  <div className="ex-tools">
                    <Button
                      variant="outline"
                      disabled={!!editor}
                      onClick={() => save({ kind: "keep", id })}
                    >
                      Keep current check
                    </Button>
                    {old && dispute.reason === "Outside scope" && (
                      <Button
                        variant="outline"
                        disabled={!!editor || r.plan.rules.length === 1}
                        onClick={() => save({ kind: "exclude", id })}
                      >
                        Exclude from test
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!active && reviewRow && <Findings row={reviewRow} />}
            {active && form}
          </section>
        );
      })}
      {d.excluded.map((rule) => (
        <div key={rule.id} className="ex-status">
          Excluded · {rule.requirement}{" "}
          <button
            disabled={!!editor}
            onClick={() => save({ kind: "restore", id: rule.id })}
          >
            Restore
          </button>
        </div>
      ))}
      {editor?.kind === "add" ? (
        form
      ) : (
        <Button
          className="ex-add"
          disabled={!!editor}
          variant="outline"
          onClick={() => setEditor({ kind: "add" })}
        >
          <Plus />
          Add missing expectation
        </Button>
      )}
      {!!d.version && (
        <details className="ex-log">
          <summary>Change history · {d.version}</summary>
          {d.events.map(({ at, edit }, i) => {
            const id = edit.kind === "add" ? "extra-" + (i + 1) : edit.id;
            const add = d.events.find(
              (_, j) => id === "extra-" + (j + 1),
            )?.edit;
            return (
              <div key={i}>
                <small>
                  {new Date(at).toLocaleString()} · {edit.kind}
                </small>
                {"requirement" in edit
                  ? edit.requirement
                  : (d.original.find((o) => o.id === id)?.requirement ??
                    (add?.kind === "add" ? add.requirement : id))}
                {edit.kind === "dispute" && (
                  <small>
                    {edit.reason} {edit.note}
                  </small>
                )}
                {"basis" in edit && (
                  <small>
                    {edit.boundary} ·{" "}
                    {d.original.find((o) => o.id === edit.basis)?.source ??
                      "Final message"}{" "}
                    · {edit.recovery}
                  </small>
                )}
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}
