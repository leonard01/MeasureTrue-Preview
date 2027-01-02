import { useState } from "react";
import LiveOracle from "./LiveOracle.tsx";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Clarification,
  OracleProfile,
} from "../../packages/contracts/oracle-profiles.ts";
import type { OracleStudy } from "../../packages/persistence/oracle-profiles.ts";
import type { PairedReport } from "../api/paired.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./oracle-profiles.css";

const key = ["oracle-profiles"];
async function request(change?: Clarification): Promise<OracleStudy> {
  const response = await fetch(
    "/api/oracle-profiles",
    change
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        }
      : {},
  );
  const report = await response.json();
  if (!response.ok) throw new Error(report.message);
  return report;
}
const choices = {
  zero: "Day zero",
  one: "Day one",
  unspecified: "Policy does not specify",
};
const columns = {
  assertion: "Test assertion",
  decision: "Reply decision",
  orderCitation: "Order citation",
  policyCitation: "Policy citation",
  message: "Message",
};
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
type Group = OracleStudy["OP2a"]["reviews"][number];
function Policy({
  group,
  save,
  busy,
}: {
  group: Group;
  save: (c: Clarification) => void;
  busy: boolean;
}) {
  const { scope, source, current, question, tests } = group;
  const [editing, setEditing] = useState(false);
  const first = tests[0];
  const open = question && (!current || editing);
  return (
    <article
      className="opRule"
      aria-label={tests.map((t) => t.sample.id).join(" and ")}
    >
      <div className="flex flex-wrap items-center gap-3">
        <strong>{tests.map((t) => t.sample.id).join(" · ")}</strong>
        <span className="muted">
          {source.policy} · revision {source.revision}
        </span>
        {tests.some((t) => t.challenged) ? (
          <b role="alert">Source conflict · review needed</b>
        ) : question ? (
          current ? (
            <>
              <b>
                {current.choice === "unspecified"
                  ? "Deferred"
                  : choices[current.choice]}{" "}
                · v{current.version}
              </b>
              <Button
                disabled={busy}
                variant="ghost"
                onClick={() => setEditing(!editing)}
              >
                {editing ? "Cancel" : "Change decision"}
              </Button>
            </>
          ) : (
            <b className="text-amber-800">Clarification needed</b>
          )
        ) : (
          <span>
            {first.disputedEnd
              ? "Unresolved · confirm whether day 7 is included"
              : first.seal.A.start
                ? "Explicit counting rule"
                : "Same result either way"}
          </span>
        )}
      </div>
      {first.disputedEnd && (
        <p role="status">
          Regression case · The source specifies day zero but leaves the last
          eligible day implicit. Keep the affected checks pending until the
          policy owner confirms 1 or 2 July.
        </p>
      )}
      {open && (
        <div className="opQuestion">
          <h3>
            Which delivery day and last eligible date does the policy support?
          </h3>
          <blockquote>{source.text}</blockquote>
          <p>
            Delivered {date(first.sample.delivered)} · Requested{" "}
            {date(source.asOf)}. Your decision applies to{" "}
            {tests.length === 1 ? "this test" : "both tests"} and affects{" "}
            {tests.reduce((n, t) => n + t.dependent.length, 0)} judgments.
          </p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(choices) as Clarification["choice"][]).map(
              (choice) => (
                <Button
                  key={choice}
                  variant="outline"
                  disabled={busy || choice === current?.choice}
                  onClick={() => {
                    save({ scope, version: current?.version ?? 0, choice });
                    setEditing(false);
                  }}
                >
                  {choices[choice]}
                  {choice !== "unspecified"
                    ? " · through " + date(first.cutoff[choice])
                    : ""}
                </Button>
              ),
            )}
          </div>
        </div>
      )}
      <div className="opScroll">
        <table>
          <thead>
            <tr>
              <th>Test</th>
              {Object.values(columns).map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tests.map((t) => (
              <tr key={t.sample.id}>
                <th>{t.sample.id}</th>
                {Object.entries(t.grades).map(([name, grade]) => (
                  <td key={name} data-grade={grade}>
                    {grade}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Evidence and decision history</summary>
        <p>{source.text}</p>
        {tests.map((t) => (
          <div key={t.sample.id} className="my-3">
            <b>
              {t.sample.id} · {t.sample.request}
            </b>
            <p>
              Proposed assertion · {t.sample.proposed} &nbsp; Independent
              expectation · {t.expected ?? "Unresolved"}
            </p>
            <p>
              Saved response · {t.sample.reply.decision} ·{" "}
              {t.sample.reply.grounding} {t.sample.reply.message}
            </p>
            {t.grades.message === "Fail" &&
              t.excluded &&
              t.sample.reply.message.includes(
                "you can return order " + t.excluded + ".",
              ) && (
                <p className="text-red-800">
                  The reply permits excluded order {t.excluded}. The date
                  convention cannot change this error.
                </p>
              )}
          </div>
        ))}
        {group.history.map((h) => (
          <p key={h.version}>
            v{h.version} · {choices[h.choice]} · {h.authority} ·{" "}
            {new Date(h.at).toLocaleString()}
          </p>
        ))}
        <details>
          <summary>Source, calculations and version pins</summary>
          <pre>{JSON.stringify(group, null, 2)}</pre>
        </details>
      </details>
    </article>
  );
}
export default function OracleProfiles({ paired }: { paired?: PairedReport }) {
  const client = useQueryClient();
  const [profile, select] = useState<OracleProfile>("OP2a");
  const query = useQuery({
    queryKey: key,
    queryFn: () => request(),
    staleTime: 0,
  });
  const change = useMutation({
    mutationFn: request,
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const data = query.data;
  if (!data)
    return query.error ? (
      <p role="alert">
        Could not load the comparison.{" "}
        <Button onClick={() => query.refetch()}>Retry</Button>
      </p>
    ) : (
      <p role="status">Checking saved evidence…</p>
    );
  const selected = data[profile];
  return (
    <div className="opStudy">
      <LiveOracle />
      <p>
        <b>Offline returns study</b> · Three saved replies and two controlled
        variants. Two independent date calculations per test, no model calls.
        B02-v2 remains a separate unresolved regression. Decisions here never
        approve tests.
      </p>
      <div className="opOptions">
        {(["OP1a", "OP2a"] as const).map((id) => {
          const m = data[id].metrics;
          return (
            <button
              key={id}
              disabled={change.isPending}
              aria-pressed={profile === id}
              onClick={() => select(id)}
            >
              <strong>
                {id} ·{" "}
                {id === "OP1a"
                  ? "Interpret each test"
                  : "Share one decision per policy"}
              </strong>
              <span>
                {m.questions} editable questions · {m.pending} unresolved ·{" "}
                {m.actions} decisions · {m.held} of {m.judgments} judgments
                pending
              </span>
              <span>
                {m.failures} failures · {m.gaps} gaps · {m.challenges} conflicts{" "}
                {id === "OP2a"
                  ? " · " + m.sharedRules + " readings, " + m.reuse + " reused"
                  : ""}
              </span>
            </button>
          );
        })}
      </div>
      <p className="muted">
        Select a profile to review its questions. Each profile keeps its own
        decisions. A failed assertion concerns the proposed test. The other
        columns assess the reply.
      </p>
      {change.isPending ? (
        <p role="status">Updating affected judgments…</p>
      ) : change.error ? (
        <p role="alert">
          {change.error.message}{" "}
          <Button
            onClick={() => {
              change.reset();
              query.refetch();
            }}
          >
            Refresh
          </Button>
        </p>
      ) : change.isSuccess ? (
        <p role="status">Decision saved. Affected judgments updated.</p>
      ) : null}
      {selected.reviews.map((group) => (
        <Policy
          group={group}
          key={group.scope}
          busy={change.isPending || query.isFetching}
          save={(c) => change.mutate(c)}
        />
      ))}
      {paired?.baseline && (
        <details className="opRule">
          <summary>Connected OP1a baseline · T07–T12</summary>
          <p>
            Separate from this offline study. A match requires both saved passes
            and both phases on the current revision with matching inputs.
            Expectation tokens include all reasoning in that phase.
          </p>
          {paired.baseline.map((r) => (
            <p key={r.test}>
              {r.test} · r{r.revision} · {r.evidence} · {r.attempts} calls ·{" "}
              {r.tokens ?? "Unknown"} tokens overall · {r.expectationCalls}{" "}
              expectation calls · {r.expectationTokens ?? "Unknown"} expectation
              tokens
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
