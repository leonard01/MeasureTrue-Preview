import { scopeRepair } from "../../packages/contracts/dispute-scope.ts";
import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Button } from "../../packages/ui/button.tsx";
import type {
  inbox,
  ScopeCommand,
  DisputeRow,
} from "../../packages/oracle/disputes.ts";
import "./disputes.css";

type Inbox = ReturnType<typeof inbox>;
async function load(cmd?: ScopeCommand): Promise<Inbox> {
  const res = await fetch(
    "/api/disputes",
    cmd
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.message ?? "Refresh the inbox.");
  return data;
}
const actions = {
  repair: "Apply scoped changes",
  revalidate: "Confirm rechecked judgments",
  approve: "Approve selected revisions",
};
export function Disputes({ open }: { open: (id: string) => void }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["disputes"],
    queryFn: () => load(),
    refetchOnMount: "always",
  });
  const [key, filter] = useState("");
  const [omitted, omit] = useState<string[]>([]);
  const [preview, show] = useState<{
    cmd: ScopeCommand;
    rows: DisputeRow[];
  } | null>(null);
  const save = useMutation({
    mutationFn: load,
    onSuccess: async (data) => {
      client.setQueryData(["disputes"], data);
      show(null);
      filter("");
      omit([]);
      await client.invalidateQueries();
    },
  });
  const data = query.data;
  if (query.error)
    return (
      <Button variant="outline" onClick={() => query.refetch()}>
        Reload Oracle disputes
      </Button>
    );
  if (!data?.rows.length) return null;
  const needs = data.rows.filter(
    (r) => r.action || r.blocks.length || r.unresolved,
  );
  const group = data.groups.find((g) => g.key === key);
  const rows = group
    ? needs
        .filter(
          (r) => group.members.includes(r.id) && r.action !== "revalidate",
        )
        .map((r) => scopeRepair(r, group.key)!)
    : needs;
  const total = (count: (r: DisputeRow) => number) =>
    needs.reduce((n, r) => n + count(r), 0);
  function choose(action: ScopeCommand["action"]) {
    const picked = rows.filter(
      (r) => r.action === action && !omitted.includes(r.id),
    );
    save.reset();
    show({
      cmd: {
        action,
        group: group?.key,
        targets: picked.map(({ id, pin }) => ({ id, pin })),
      },
      rows: picked,
    });
  }
  return (
    <details className="panel mtDisputes">
      <summary>
        Oracle disputes · Generated tests{" "}
        <span>{needs.length} need attention</span>
      </summary>
      <p>
        {total((r) => r.unresolved)} unresolved obligations ·{" "}
        {total((r) => r.changes.length)} disputed obligations ·{" "}
        {total((r) => r.fixes.length)} check defects · {data.groups.length}{" "}
        overlapping groups · {total((r) => r.pending.length)} pending
        confirmations · {total((r) => r.blocks.length)} exceptions
      </p>
      <p>
        {data.rows.reduce((n, r) => n + r.resolvedDisputes, 0)} distinct
        disputes resolved · {data.rows.reduce((n, r) => n + r.confirmations, 0)}{" "}
        revalidation confirmations in history. Grouping leaves judgments
        unchanged.
      </p>
      {preview ? (
        <section aria-label="Review proposed changes">
          <h3>
            {actions[preview.cmd.action]} · {preview.rows.length} tests
          </h3>
          <p>
            {needs.length - preview.rows.length} outside this selection.{" "}
            {preview.cmd.action === "repair"
              ? "Changed revisions lose approval. Recheck affected obligations and reassess prior defaults."
              : "Every selected member is checked on its own evidence."}
          </p>
          {preview.rows.map((r) => (
            <article key={r.id}>
              <b>
                {r.domain} · {r.id} · revision {r.revision}
                {preview.cmd.action === "repair"
                  ? " → " + (r.revision + 1)
                  : ""}
              </b>
              <p>
                {r.basis} · Evidence {r.proof.slice(0, 10)}{" "}
                {r.approved ? "· Previously approved" : ""}
              </p>
              {r.fixes.map((f) => (
                <p key={f.duty}>
                  {f.from} → {f.to}
                </p>
              ))}
              {r.excluded.length > 0 && (
                <p>Excluded from scoring · {r.excluded.join(", ")}</p>
              )}
              {(preview.cmd.action === "repair" ? r.impact : r.rechecks).map(
                (c) => (
                  <div key={c.label}>
                    {c.label} · {c.from} → {c.to}{" "}
                    {c.from === c.to ? "· dependent check" : ""}
                  </div>
                ),
              )}
              {r.unassessed > 0 && (
                <p>{r.unassessed} unassessed items need individual review.</p>
              )}
              <Button variant="outline" onClick={() => open(r.id)}>
                Inspect {r.id}
              </Button>
            </article>
          ))}
          {save.error && <p role="alert">{save.error.message}</p>}
          <div className="mtActions">
            <Button
              disabled={save.isPending}
              onClick={() => save.mutate(preview.cmd)}
            >
              {save.isPending ? "Saving…" : actions[preview.cmd.action]}
            </Button>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                show(null);
                query.refetch();
              }}
            >
              Discard preview
            </Button>
          </div>
        </section>
      ) : (
        <>
          {needs.length === 0 ? (
            <p>No unresolved disputes.</p>
          ) : (
            <>
              <label>
                Group by cause{" "}
                <select
                  value={group?.key ?? ""}
                  onChange={(e) => {
                    filter(e.target.value);
                    omit([]);
                  }}
                >
                  <option value="">All affected tests</option>
                  {data.groups.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.label} ({g.members.length})
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {group?.why ??
                  "Select a shared cause or review all tests. Deselect any exceptions to defer them."}
              </p>
              {rows.map((r) => (
                <article key={r.id}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={!r.action}
                      checked={!!r.action && !omitted.includes(r.id)}
                      onChange={(e) =>
                        omit(
                          e.target.checked
                            ? omitted.filter((id) => id !== r.id)
                            : [...omitted, r.id],
                        )
                      }
                    />{" "}
                    <b>
                      {r.domain} · {r.id} · r{r.revision}
                    </b>
                  </label>
                  <p>
                    {r.blocks.join(" · ") ||
                      (r.action
                        ? actions[r.action]
                        : "Individual assessment needed")}{" "}
                    · {r.basis}
                  </p>
                  {r.groups
                    .filter((g) => !group || group.key === g.key)
                    .map((g) => (
                      <small key={g.key}>{g.label} </small>
                    ))}
                  <Button variant="outline" onClick={() => open(r.id)}>
                    Inspect {r.id}
                  </Button>
                </article>
              ))}
              <div className="mtActions">
                {(["repair", "revalidate", "approve"] as const).map((a) => {
                  const n = rows.filter(
                    (r) => r.action === a && !omitted.includes(r.id),
                  ).length;
                  return n ? (
                    <Button
                      key={a}
                      disabled={n > 100}
                      onClick={() => choose(a)}
                    >
                      Preview{" "}
                      {a === "repair"
                        ? "repairs"
                        : a === "revalidate"
                          ? "revalidation"
                          : "approval"}{" "}
                      · {n}
                    </Button>
                  ) : null;
                })}
              </div>
              {rows.length > 100 && <p>Select up to 100 tests at a time.</p>}
            </>
          )}
        </>
      )}
    </details>
  );
}
