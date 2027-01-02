import { Facts } from "./Evidence.tsx";
import { useState, type ReactNode } from "react";
import {
  Layers,
  CheckCircle2,
  ArrowRight,
  ChevronRight,
  ShieldCheck,
  Search,
  FileCheck2,
  AlertCircle,
  PencilLine,
  History,
} from "lucide-react";
import type {
  Flow,
  FlowCommand,
  Member,
  Proposal,
} from "../../packages/contracts/flows.ts";
import { options } from "../../packages/contracts/index.ts";
import { describe } from "../../packages/core/index.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./flows.css";
import { SuggestedFixes } from "./SuggestedFixes.tsx";
import { MessageException } from "./MessageException.tsx";
import type { ResolutionCommand } from "../../packages/contracts/flows.ts";

type Props = {
  flows: Flow[];
  flow: Flow;
  active: string;
  editing: boolean;
  editor: ReactNode;
  request: (action: FlowCommand["action"], members: Member[]) => void;
  go: (page: number, id: string) => void;
  edit: (member: Member) => void;
  fix: (member: Member, duty?: string) => void;
  resolve: (member: Member, resolution: ResolutionCommand) => void;
};
function ProposalDetails({ p }: { p: Proposal }) {
  const expected = p.comparisons[0];
  return (
    <>
      <p className="customerQuote">“{p.request}”</p>
      <Facts data={p.policyFacts} />
      <div className="reviewFacts">
        <div>
          <small>Expected outcome</small>
          <strong>{options[expected.answers.decision]}</strong>
          <p>{expected.reason}</p>
        </div>
        <div>
          <small>Test {p.duties.length === 1 ? "check" : "checks"}</small>
          {p.duties.map((d) => (
            <p className={p.gaps.includes(d.id) ? "warnText" : ""} key={d.id}>
              {p.duties.length > 1 && <b>{d.label} · </b>}
              {d.kind === "decision" && p.checks[d.id].op === "equals"
                ? "The agent’s decision must be “" +
                  options[expected.answers[d.id]] +
                  "”."
                : describe(d, p.checks[d.id])}
            </p>
          ))}
        </div>
      </div>
      <div className="examples">
        <small>Saved replies · Proposed assessments</small>
        {p.replies.map(({ name, answer }, i) => {
          const ref = p.comparisons[i + 1];
          const resolved = p.messageExceptions.find(
            (e) => e.item === i + 1,
          )?.resolution;
          const answers = resolved
            ? { ...ref.answers, message: resolved.outcome }
            : ref.answers;
          return (
            <div key={name} className="example">
              <div>
                <b>{name}</b>
                {Object.entries(answer).map(([k, v]) => (
                  <p key={k}>{k === "decision" ? (options[v] ?? v) : v}</p>
                ))}
              </div>
              <div>
                {p.duties.map((d) => (
                  <div
                    key={d.id}
                    className={answers[d.id] === "PASS" ? "teal" : "warnText"}
                  >
                    {d.label} ·{" "}
                    <b>
                      {resolved &&
                      d.id === "message" &&
                      resolved.outcome === "UNCERTAIN"
                        ? "Inconclusive"
                        : options[answers[d.id]]}
                    </b>
                    {resolved && d.id === "message" ? " · Your decision" : ""}
                  </div>
                ))}
                <p className="muted">{resolved?.reason ?? ref.reason}</p>
              </div>
            </div>
          );
        })}
      </div>
      <details className="sources">
        <summary>Evidence and Test code</summary>
        <p>{p.policy}</p>
        <pre>
          {JSON.stringify(
            {
              records: p.records,
              policyFacts: p.policyFacts,
              obligations: p.duties,
              checks: p.checks,
              replies: p.replies,
            },
            null,
            2,
          )}
        </pre>
      </details>
    </>
  );
}
export function FlowPanel({
  flows,
  flow,
  request,
  go,
  active,
  editor,
  editing,
  edit,
  fix,
  resolve,
}: Props) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [exceptions, setExceptions] = useState(false);
  const ready = flow.members.filter(
    (m) => m.proposal && !m.proposal.blockers.length,
  );
  const pending = flow.members.filter((m) => !m.exposed && !m.started);
  const selected = ready.filter((m) => !skipped.includes(m.id));
  const needs = (m: Member) =>
    m.status !== "Approved" && (m.started || !!m.proposal?.blockers.length);
  const attention = flow.members.filter(needs);
  const showExceptions = exceptions && attention.length > 0 && !editing;
  const multiple = ready.length > 1;
  return (
    <>
      <aside className="panel queue flowQueue">
        <h2>
          <Layers /> Review groups
        </h2>
        {flows.map((f) => {
          const count = f.members.filter((m) => m.status === "Approved").length;
          return (
            <button
              key={f.id}
              aria-current={f.id === flow.id ? "true" : undefined}
              className={f.id === flow.id ? "active" : ""}
              onClick={() => go(3, f.members[0].id)}
            >
              <div className="row">
                <strong>{f.title}</strong>
                {count === f.members.length ? (
                  <CheckCircle2 />
                ) : (
                  <ChevronRight />
                )}
              </div>
              <small>
                {f.members.length} {f.members.length === 1 ? "test" : "tests"} ·{" "}
                {count} approved
              </small>
            </button>
          );
        })}
      </aside>
      <div className="work flowWork">
        <section className="panel template">
          <div className="row">
            <h2>{flow.title}</h2>
            <span className="badge">Shared flow</span>
          </div>
          <p>{flow.criterion}</p>
          <ol>
            {flow.steps.map((step, i) => (
              <li key={step}>
                <i>{i + 1}</i>
                {step}
                {i < flow.steps.length - 1 && <ArrowRight />}
              </li>
            ))}
          </ol>
        </section>
        <div className="flowBar">
          <div>
            <h2>
              {flow.members.length}{" "}
              {flow.members.length === 1 ? "test" : "tests"} in this group
            </h2>
            {pending.length > 0 ? (
              <p>
                Review reveals saved proposals. Choose Investigate first for a
                blind review.
              </p>
            ) : (
              <p>
                {ready.length} ready · {attention.length}{" "}
                {attention.length === 1 ? "needs" : "need"} attention ·{" "}
                {flow.members.filter((m) => m.status === "Approved").length}{" "}
                approved
              </p>
            )}
          </div>
          {attention.length > 0 && !editing && (
            <Button
              variant="outline"
              onClick={() => setExceptions(!showExceptions)}
            >
              {showExceptions ? "Show all" : "Exceptions only"} (
              {attention.length})
            </Button>
          )}
          {pending.length > 1 && (
            <Button onClick={() => request("preview", pending)}>
              <Layers /> Review group
            </Button>
          )}
          {multiple && !editing && !showExceptions && (
            <Button
              disabled={!selected.length}
              onClick={() => request("approve", selected)}
            >
              <ShieldCheck />
              Approve selected ({selected.length})
            </Button>
          )}
        </div>
        {multiple && !editing && !showExceptions && (
          <div className="scope" role="status">
            Approval includes{" "}
            {selected.map((m) => m.id + " rev " + m.revision).join(", ") ||
              "no tests"}
            . Only selected revisions and their proposed judgments will be
            approved.
          </div>
        )}
        {flow.members
          .filter((m) => !showExceptions || needs(m))
          .map((m) => {
            const p = m.proposal,
              approved = m.status === "Approved",
              blocked = !!p?.blockers.length;
            const current = editing && active === m.id;
            return (
              <section
                className={"panel member" + (current ? " editing" : "")}
                key={m.id}
                aria-label={m.id + " " + m.title}
              >
                <div className="memberHead">
                  <div>
                    <h2>
                      {multiple && p && !blocked && (
                        <input
                          aria-label={"Include " + m.id}
                          type="checkbox"
                          disabled={editing}
                          checked={!skipped.includes(m.id)}
                          onChange={(e) =>
                            setSkipped(
                              e.target.checked
                                ? skipped.filter((x) => x !== m.id)
                                : [...skipped, m.id],
                            )
                          }
                        />
                      )}
                      <span className="testId">{m.id}</span>
                      {m.title}
                    </h2>
                    <p>
                      {m.variant} · {m.count}{" "}
                      {m.count === 1 ? "reply" : "replies"} · Rev {m.revision}
                    </p>
                  </div>
                  {p || m.started ? (
                    <span
                      className={
                        "badge " + (approved ? "good" : blocked ? "hold" : "")
                      }
                    >
                      {approved
                        ? "Approved"
                        : blocked
                          ? "Needs attention"
                          : m.started
                            ? m.status
                            : "Ready to approve"}
                    </span>
                  ) : (
                    <div className="actions">
                      <Button
                        disabled={editing}
                        variant="outline"
                        onClick={() => go(0, m.id)}
                      >
                        <Search />
                        Investigate
                      </Button>
                      <Button
                        disabled={editing}
                        onClick={() => request("preview", [m])}
                      >
                        Review {m.id}
                        <ArrowRight />
                      </Button>
                    </div>
                  )}
                </div>
                {current ? (
                  editor
                ) : p ? (
                  <>
                    <SuggestedFixes
                      reveal={active === m.id && flow.members.length === 1}
                      test={p}
                      disabled={editing}
                      apply={(duty) => fix(m, duty)}
                    />
                    {p.messageExceptions.map((e) => (
                      <MessageException
                        key={e.item + "-" + p.version}
                        test={p}
                        exception={e}
                        disabled={editing}
                        save={(resolution) => resolve(m, resolution)}
                      />
                    ))}
                    {flow.members.length > 1 && !blocked ? (
                      <>
                        <p>
                          <b>{options[p.comparisons[0].answers.decision]}</b> ·{" "}
                          {p.duties.length} checks · {p.replies.length} replies
                        </p>
                        <p>{p.comparisons[0].reason}</p>
                        <details>
                          <summary>
                            Evidence, checks and reply judgments
                          </summary>
                          <ProposalDetails p={p} />
                        </details>
                      </>
                    ) : (
                      <ProposalDetails p={p} />
                    )}
                    <div className="actionBar">
                      {blocked ? (
                        <div className="warnText">
                          <AlertCircle />
                          {p.blockers.join(" · ")}
                          {p.messageExceptions.map(({ item, resolution }) =>
                            resolution ? null : (
                              <a
                                key={item}
                                className="underline font-semibold"
                                href={"#exception-" + p.id + "-" + item}
                              >
                                Resolve {p.replies[item - 1].name}
                              </a>
                            ),
                          )}
                        </div>
                      ) : (
                        <div className="teal">
                          <FileCheck2 />
                          {p.excluded.length
                            ? p.excluded
                                .map((i) => p.replies[i - 1].name)
                                .join(", ") +
                              " excluded from whole-reply scoring"
                            : "All checks mapped · No unresolved proposals"}
                        </div>
                      )}
                      <div className="actions">
                        <Button
                          disabled={editing}
                          variant="ghost"
                          onClick={() => go(0, m.id)}
                        >
                          <Search />
                          {p.messageExceptions.length
                            ? "Investigate entire test"
                            : "Investigate"}
                        </Button>
                        <Button
                          disabled={editing}
                          variant="outline"
                          onClick={() => edit(m)}
                        >
                          <PencilLine />
                          Edit
                        </Button>
                        {!multiple && (
                          <Button
                            disabled={blocked || editing}
                            onClick={() => request("approve", [m])}
                          >
                            <ShieldCheck />
                            Approve {m.id}
                          </Button>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  m.started && (
                    <div className="actionBar">
                      <span>
                        {approved
                          ? "Approved revision " +
                            m.revision +
                            (m.exposed ? " · Assisted" : "")
                          : "Complete the existing investigation before approval."}
                      </span>
                      <div className="actions">
                        <Button
                          disabled={editing}
                          variant="ghost"
                          onClick={() => go(2, m.id)}
                        >
                          <History />
                          Review log
                        </Button>
                        <Button
                          disabled={editing}
                          variant="outline"
                          onClick={() => go(0, m.id)}
                        >
                          {approved ? "View approval" : "Investigate"}
                        </Button>
                      </div>
                    </div>
                  )
                )}
              </section>
            );
          })}
        <p className="flowNote">
          <ShieldCheck />
          Assisted approval accepts the displayed checks and saved judgments. It
          creates no execution or performance score.
        </p>
      </div>
    </>
  );
}
