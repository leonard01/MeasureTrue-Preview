import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Duty } from "../../packages/contracts/index.ts";
import {
  groups,
  type Rule,
  type Rules,
  type Group,
  type Edit,
} from "../../packages/contracts/replay.ts";
import {
  explain,
  hasHuman,
  mapping,
  validRules,
} from "../../packages/core/replay.ts";
import { allowed, operation, operators } from "../../packages/core/index.ts";
import type {
  Definition,
  Replay,
  Workspace,
} from "../../packages/execution/replay.ts";
import { Button } from "../../packages/ui/button.tsx";
import { api } from "./Replay.tsx";

const base = (d: Duty) =>
  operation(
    d,
    d.kind === "semantic" ? "assess" : d.kind === "window" ? "lte" : "equals",
  );
function Condition({
  d,
  rule,
  change,
  depth = 0,
  remove,
}: {
  d: Duty;
  rule: Rule;
  change: (v: Rule) => void;
  depth?: number;
  remove?: () => void;
}) {
  function pick(op: string) {
    if (groups.includes(op as Group))
      change({
        op: op as Group,
        children:
          "children" in rule
            ? rule.children
            : [rule.op === "none" ? base(d) : rule],
      });
    else change(operation(d, op));
  }
  return (
    <div className="wfCondition">
      <div className="wfButtons">
        <select
          aria-label={d.label + " condition " + (depth + 1)}
          value={rule.op}
          onChange={(e) => pick(e.target.value)}
        >
          {allowed(d)
            .filter((o) => o !== "none" || !depth)
            .map((o) => (
              <option key={o} value={o}>
                {operators[o]}
              </option>
            ))}
          {depth < 3 &&
            groups.map((g) => (
              <option key={g} value={g}>
                {g} group
              </option>
            ))}
        </select>
        {remove && (
          <button type="button" className="wfLink" onClick={remove}>
            Remove
          </button>
        )}
      </div>
      {"children" in rule ? (
        <div>
          {rule.children.map((c, i) => (
            <Condition
              key={i}
              d={d}
              rule={c}
              depth={depth + 1}
              change={(v) =>
                change({
                  ...rule,
                  children: rule.children.map((a, j) => (i === j ? v : a)),
                })
              }
              remove={() =>
                change({
                  ...rule,
                  children: rule.children.filter((_, j) => i !== j),
                })
              }
            />
          ))}
          {!rule.children.length && (
            <p className="runWarn">
              Empty groups cannot run. Add a condition or select No check.
            </p>
          )}
          <button
            className="wfLink"
            disabled={rule.children.length >= 8}
            onClick={() =>
              change({ ...rule, children: [...rule.children, base(d)] })
            }
          >
            + Add condition
          </button>
        </div>
      ) : rule.op === "none" ? (
        <button className="wfLink" onClick={() => change(base(d))}>
          + Add missing check
        </button>
      ) : (
        <>
          <small>Evidence · {rule.field}</small>
          {rule.op === "contains" ? (
            <label>
              Fixed text · case-sensitive
              <input
                maxLength={100}
                value={rule.value}
                onChange={(e) => change({ ...rule, value: e.target.value })}
              />
            </label>
          ) : d.kind === "window" ? (
            <label>
              Fixed day limit
              <input
                type="number"
                min={0}
                max={999}
                step={1}
                value={rule.value}
                onChange={(e) => change({ ...rule, value: e.target.value })}
              />
            </label>
          ) : (
            <small>
              {rule.op === "assess"
                ? "Human judgment · " + d.label
                : "Oracle binding · " + rule.value}
            </small>
          )}
        </>
      )}
    </div>
  );
}
type Approvals = Workspace["approvals"][string];
export function Assertions({
  plan,
  approvals,
  saved,
  oracle,
  editing,
}: {
  editing: (v: boolean) => void;
  plan: Definition;
  approvals: Approvals;
  saved: (p: Definition) => void;
  oracle: () => void;
}) {
  const [draft, set] = useState<Rules | null>(null),
    [code, show] = useState(false);
  const values = draft ?? plan.rules;
  const changes = plan.duties.filter(
    (d) => JSON.stringify(values[d.id]) !== JSON.stringify(plan.rules[d.id]),
  );
  const save = useMutation({
    mutationFn: (cmd: Edit) => api<Definition>("/drafts", cmd),
    onSuccess: (p) => {
      editing(false);
      set(null);
      saved(p);
    },
  });
  return (
    <section className="panel">
      <div className="runHead">
        <h2>
          {draft ? "Edit replay checks" : "Checks"} · {plan.label}
        </h2>
        <div className="wfButtons">
          {["English", "Test code"].map((s, i) => (
            <button
              className="wfLink"
              key={i}
              aria-pressed={code === !!i}
              onClick={() => show(!!i)}
            >
              {s}
            </button>
          ))}
          {!draft && (
            <Button
              variant="outline"
              onClick={() => {
                editing(true);
                set(structuredClone(plan.rules));
              }}
            >
              Edit checks
            </Button>
          )}
        </div>
      </div>
      {draft && (
        <p className="runNote">
          Changes apply to a new replay draft. ALL requires every condition, ANY
          requires one, and NONE rejects any match. An unresolved condition
          stays open unless another condition settles the group.
        </p>
      )}
      <div className={draft ? "wfEdit" : ""}>
        {plan.duties.map((d) => {
          const r = values[d.id],
            before = plan.rules[d.id],
            changed = changes.includes(d);
          const prior = mapping(d, before),
            after = mapping(d, r);
          return (
            <div className="wfTrace" key={d.id}>
              <b>
                {d.label} · {prior}
                {changed && " → " + after}
              </b>
              {draft && (
                <Condition
                  d={d}
                  rule={r}
                  change={(v) => set({ ...values, [d.id]: v })}
                />
              )}
              {changed && (
                <div>
                  <b>Before</b>
                  {code ? (
                    <pre>{JSON.stringify(before, null, 2)}</pre>
                  ) : (
                    <p>{explain(d, before)}</p>
                  )}
                  <b>After</b>
                </div>
              )}
              {code ? (
                <pre>{JSON.stringify(r, null, 2)}</pre>
              ) : (
                <p>{explain(d, r)}</p>
              )}
              {after === "Text only" && (
                <p className="runWarn">
                  A phrase match cannot establish this obligation. Add a meaning
                  check for human assessment.
                </p>
              )}
              <small>
                {changed
                  ? "Review " +
                    d.label +
                    " again on " +
                    approvals.length +
                    " saved replies."
                  : approvals
                      .map(
                        (a, i) => String.fromCharCode(65 + i) + " · " + a[d.id],
                      )
                      .join(" / ")}
              </small>
            </div>
          );
        })}
      </div>
      {draft && (
        <div className="wfButtons">
          <Button
            disabled={
              !changes.length ||
              !validRules(plan.duties, plan.fields, values) ||
              save.isPending
            }
            onClick={() =>
              save.mutate({
                schemaVersion: "assertions-v2",
                test: plan.pin.id,
                parent: plan.id,
                rules: values,
              })
            }
          >
            Save replay draft
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              editing(false);
              set(null);
            }}
          >
            Discard changes
          </Button>
        </div>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      <button className="wfLink" onClick={oracle}>
        Wrong reference? Review in Oracle
      </button>
    </section>
  );
}
export function HumanReview({
  run,
  approvals,
  done,
}: {
  run: Replay;
  approvals?: Approvals;
  done: (id: string) => void;
}) {
  if (!approvals || run.status === "Partial" || run.status === "Blocked")
    return null;
  return (
    <>
      {run.plan.duties.map((d) => (
        <ReviewDuty
          key={d.id}
          d={d}
          run={run}
          status={approvals[run.reply - 1][d.id]}
          done={done}
        />
      ))}
    </>
  );
}
function ReviewDuty({
  d,
  run,
  status,
  done,
}: {
  d: Duty;
  run: Replay;
  status: string;
  done: (id: string) => void;
}) {
  const [grade, choose] = useState(""),
    [reason, edit] = useState("");
  const human = hasHuman(run.plan.rules[d.id]);
  const result = run.obligations.find((o) => o.id === d.id)!;
  const prior = run.assessments.find((a) => a.duty === d.id);
  const submit = useMutation({
    mutationFn: async (confirm: boolean) => {
      const body = { run: run.id, duty: d.id };
      if (confirm) {
        await api("/confirmations", body);
        return run.id;
      }
      return (await api<Replay>("/assessments", { ...body, grade, reason })).id;
    },
    onSuccess: done,
  });
  if (!human && status !== "Review required") return null;
  return (
    <div className="wfTrace">
      <b>
        {d.label} · {status}
      </b>
      {human && (
        <>
          <p>{d.detail}</p>
          <p className="wfDiff">
            {String(
              (run.trace[2].outputs as Record<string, string>)?.[
                d.field.slice(6)
              ] ?? "Missing field",
            )}
          </p>
          {prior && (
            <p>
              Saved assessment · {prior.grade} · {prior.reason}
            </p>
          )}
          <details open={!prior}>
            <summary>{prior ? "Reassess meaning" : "Assess meaning"}</summary>
            <label>
              Your assessment · {d.label}
              <select value={grade} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose a judgment</option>
                <option value="PASS">Met</option>
                <option value="FAIL">Violated</option>
                <option value="UNCERTAIN">Insufficient evidence</option>
              </select>
            </label>
            <label>
              Reason · {d.label}
              <textarea
                maxLength={1200}
                value={reason}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <Button
              disabled={!grade || !reason.trim() || submit.isPending}
              onClick={() => submit.mutate(false)}
            >
              Save assessment and replay
            </Button>
          </details>
        </>
      )}
      {status === "Review required" &&
        (result.match ? (
          <Button
            variant="outline"
            disabled={submit.isPending}
            onClick={() => submit.mutate(true)}
          >
            Confirm {d.label} for {run.name}
          </Button>
        ) : (
          <small>
            Confirm this mapping after a conclusive match with a verified
            reference.
          </small>
        ))}
      {submit.error && <p role="alert">{submit.error.message}</p>}
    </div>
  );
}
