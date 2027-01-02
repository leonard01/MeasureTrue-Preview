import { Facts } from "./Evidence.tsx";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import {
  BookOpenCheck,
  Library,
  History,
  FileCheck2,
  ArrowRight,
  Check,
  LockKeyhole,
  ShieldCheck,
  PencilLine,
  ChevronRight,
  ClipboardList,
  Package,
  MessageSquareText,
  Columns2,
  CircleAlert,
  Code2,
  FolderOpen,
  Scale,
  CheckCircle2,
  Bookmark,
} from "lucide-react";
import type {
  TestView,
  TestSummary,
  Command,
  Checks,
  Duty,
} from "../../packages/contracts/index.ts";
import { choices, options } from "../../packages/contracts/index.ts";
import {
  describe,
  allowed,
  operators,
  operation,
  same,
  gaps,
} from "../../packages/core/index.ts";
import { Button } from "../../packages/ui/button.tsx";
import "./style.css";
import { FlowPanel } from "./FlowPanel.tsx";

import { Execution, useRunCatalog } from "./Execution.tsx";
import { Dashboard } from "./Dashboard.tsx";
import { Veracity } from "./Veracity.tsx";
import { ActivityMenu, useActivity, Meter, StatusPill } from "./Activity.tsx";
import "./dashboard.css";
import type { PairedReport } from "../api/paired.ts";
import { SuggestedFixes } from "./SuggestedFixes.tsx";
import type {
  Flow,
  FlowCommand,
  Member,
} from "../../packages/contracts/flows.ts";

const BlindReview = React.lazy(() =>
  import("./BlindReview.tsx").then((m) => ({ default: m.BlindReview })),
);
const AML = React.lazy(() => import("./AML.tsx"));
const InventoryOracle = React.lazy(() => import("./InventoryOracle.tsx"));
const OracleProfiles = React.lazy(() => import("./OracleProfiles.tsx"));
const Disputes = React.lazy(() =>
  import("./Disputes.tsx").then(({ Disputes }) => ({ default: Disputes })),
);
const ReplySuggestions = React.lazy(() => import("./ReplySuggestions.tsx"));
const Projects = React.lazy(() =>
  import("./Projects.tsx").then((m) => ({ default: m.Projects })),
);
const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: Infinity },
    mutations: { retry: false },
  },
});
async function api<T>(route: string, cmd?: Command | FlowCommand): Promise<T> {
  const r = await fetch(
    "/api/" + route,
    cmd
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  if (!r.ok)
    throw new Error((await r.json()).message || "Unable to open this record.");
  return r.json();
}
type Send = (cmd: Omit<Command, "version">, done?: () => void) => void;
const steps = ["Expectations", "Checks", "Saved replies", "Approval"];
function nextStep(t: TestView) {
  return t.approved || t.ready ? 3 : !t.checks ? 0 : t.gaps.length ? 1 : 2;
}
const findNext = (t: TestView) =>
  Math.max(
    t.replies.findIndex((_, i) => t.reviews[i + 1]?.status !== "verified"),
    0,
  ) + 1;
const Examples = React.lazy(() => import("./Examples.tsx"));
function Brand() {
  return (
    <div className="brand">
      <svg width="36" height="34" viewBox="0 0 40 34" aria-hidden="true">
        <path
          d="M4 28V6L16 19L31 3"
          stroke="#63e2ca"
          strokeWidth="4"
          strokeLinejoin="round"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M18 7l5 5M31 17v11"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <strong>
        Measure<span>True</span>
      </strong>
    </div>
  );
}
function App() {
  const activity = useActivity();
  const logId = /^#log\/(T(?:0[1-9]|1[0-2])|G[a-f0-9]{12})$/.exec(
    location.hash,
  )?.[1];
  const generated = /^#review\/(T06|G[a-f0-9]{12})$/.exec(location.hash)?.[1];
  const [id, setId] = useState(generated ?? logId ?? "T04"),
    [page, setPage] = useState(
      /^#aml(?:\/|$)/.test(location.hash) ? 11 : location.hash.startsWith("#inventory")
        ? 10
        : location.hash === "#oracle-profiles"
          ? 9
          : location.hash === "#projects"
            ? 8
            : generated
              ? generated === "T06" ? 3 : 0
              : logId
                ? 2
                : [
                      "#veracity",
                      "#independence",
                      "#rp1",
                      "#rp1b",
                      "#rp1c",
                      "#rp1d",
                    ].includes(location.hash)
                  ? 7
                  : location.hash === "#suite"
                    ? 1
                    : location.hash === "#runs" ||
                        location.hash.startsWith("#matrix") ||
                        location.hash === "#profiles" ||
                        location.hash.startsWith("#replay")
                      ? 5
                      : ["#blind", "#investigate"].includes(location.hash)
                        ? 4
                        : location.hash === "#flows" ||
                            location.hash.startsWith("#exception-")
                          ? 3
                          : 6,
    );
  const paired = useQuery({
    queryKey: ["paired"],
    queryFn: () => api<PairedReport>("paired"),
    refetchInterval: (q) =>
      q.state.data?.tests.some(
        (t) => t.status === "running" || t.status === "queued",
      )
        ? 2000
        : false,
  });
  const [step, setStep] = useState<number | null>(null),
    [item, setItem] = useState<number | null>(null),
    [code, setCode] = useState(false);
  const [draft, setDraft] = useState<Checks | null>(null);
  const [manual, setManual] = useState<Record<string, number[]>>({});
  const suite = useQuery({
    queryKey: ["suite"],
    queryFn: () => api<TestSummary[]>("suite"),
  });
  const current = useQuery({
    queryKey: [id],
    queryFn: () => api<TestView>("tests/" + id),
  });
  const t = current.data;
  const flows = useQuery({
    queryKey: ["flows"],
    queryFn: () => api<Flow[]>("flows"),
    enabled: page === 3 || page === 6,
  });
  const flow = flows.data?.find((f) => f.members.some((m) => m.id === id));
  const assisted = useMutation({
    mutationFn: (cmd: FlowCommand) => api<Flow[]>("flows/" + flow!.id, cmd),
    onSuccess: (data, cmd) => {
      client.invalidateQueries({ queryKey: ["activity"] });
      client.setQueryData(["flows"], data);
      for (const target of cmd.targets)
        client.invalidateQueries({ queryKey: [target.id] });
      client.invalidateQueries({ queryKey: ["suite"] });
      if (cmd.action === "edit") setDraft(null);
      setId(cmd.targets[0].id);
    },
  });
  function request(
    action: FlowCommand["action"],
    members: Member[],
    checks?: Checks,
    duty?: string,
    resolution?: FlowCommand["resolution"],
  ) {
    if (!flow || !members.length) return;
    assisted.mutate({
      action,
      duty,
      resolution,
      pack: flow.pack,
      targets: members.map(({ id, version, revision }) => ({
        id,
        version,
        revision,
      })),
      checks,
    });
  }
  const mutation = useMutation({
    mutationFn: ({
      cmd,
      target,
    }: {
      cmd: Command;
      target?: string;
      done?: () => void;
    }) => api<TestView>("tests/" + (target ?? id), cmd),
    onSuccess: (v, { done }) => {
      client.setQueryData([v.id], v);
      client.invalidateQueries({ queryKey: ["projects"] });
      client.invalidateQueries({ queryKey: ["replays"] });
      client.invalidateQueries({ queryKey: ["replay-tests", v.id] });
      client.invalidateQueries({ queryKey: ["activity"] });
      client.invalidateQueries({ queryKey: ["flows"] });
      client.invalidateQueries({ queryKey: ["suite"] });
      done?.();
    },
  });
  const busy = mutation.isPending || assisted.isPending;
  if (!t || !suite.data)
    return (
      <main role="status">
        {current.error || suite.error
          ? "Cannot load the local project. Check the server and refresh."
          : "Opening Customer Returns…"}
      </main>
    );
  const list = suite.data,
    done = list.filter((x) => x.status === "Approved").length;
  const tab = t.checks ? (step ?? nextStep(t)) : 0,
    reply = item ?? findNext(t);
  const pending =
    tab === 2 && t.replySuggestions && !t.approved
      ? t.replies
          .map((_, i) => i + 1)
          .filter((i) => !t.reviews[i] && t.comparisons[i])
      : [];
  const grouped = pending.length > 0 && item === null;
  const generatedReview = page === 0 && t.id.startsWith("G");
  const quickStart =
    generatedReview &&
    tab === 0 &&
    step === null &&
    (!t.reviews[0] ||
      (t.reviews[0].acceptedProposal === false &&
        !t.reviews[0].confirmed.length &&
        t.reviews[0].status === "recorded"));
  const quickApproval = generatedReview && tab === 3 && (t.ready || t.approved);
  const aside = manual[t.id] ?? [];
  const changeSelection = (ids: number[]) =>
    setManual((previous) => ({ ...previous, [t.id]: ids }));
  const send: Send = (cmd, done) =>
    mutation.mutate({ cmd: { ...cmd, version: t.version }, done });
  function go(
    where: number,
    target = id,
    phase: number | null = null,
    selection: number | null = null,
    network = false,
  ) {
    if (draft && !confirm("Discard your unsaved check edits?")) return;
    const showPair =
      (where === 3 || where === 0) &&
      paired.data?.tests.some((t) => t.id === target);
    if (showPair) where = 6;
    setId(target);
    setPage(where);
    history.replaceState(
      null,
      "",
      where === 11 ? "#aml/shift" : where === 10
        ? "#inventory"
        : where === 9
          ? "#oracle-profiles"
          : where === 5 && network
            ? "#matrix/" + target
            : where === 8
              ? "#projects"
              : where === 0 && target.startsWith("G")
                ? "#review/" + target
                : where === 7
                  ? "#veracity"
                  : where === 1
                    ? "#suite"
                    : where === 2
                      ? "#log/" + target
                      : where === 5
                        ? "#runs"
                        : where === 4
                          ? paired.data?.tests.some((x) => x.id === target) ||
                            target === "T07"
                            ? "#investigate"
                            : "#blind"
                          : where === 3 || where === 0
                            ? "#flows"
                            : where === 6
                              ? "#paired"
                              : location.pathname,
    );
    setStep(phase);
    setItem(selection);
    setDraft(null);
    assisted.reset();
    mutation.reset();
    window.scrollTo(0, 0);
  }
  const nav = [
    "Oracle",
    "Test suite",
    "Review log",
    "Blind review",
    "Test runs",
  ];
  return (
    <>
      <header>
        <div className="wrap bar">
          <Brand />
          <nav>
            <button
              disabled={busy}
              aria-current={page === 8 ? "page" : undefined}
              onClick={() => go(8)}
            >
              <FolderOpen />
              Projects
            </button>
            {nav.map((n, index) => {
              const i = index >= 3 ? index + 1 : index;
              const Icon = [BookOpenCheck, Library, History, Scale, Columns2][
                index
              ];
              return (
                <button
                  key={n}
                  disabled={busy}
                  aria-current={
                    (page === 3 ||
                    page === 6 ||
                    page === 7 ||
                    page === 9 ||
                    page === 10
                      ? 0
                      : page) === i
                      ? "page"
                      : undefined
                  }
                  onClick={() => go(i === 0 ? 6 : i, i === 0 ? "T04" : id)}
                >
                  <Icon />
                  {n}
                </button>
              );
            })}
          </nav>
          <ActivityMenu data={activity.data} error={!!activity.error} />
        </div>
      </header>
      <main className="wrap">
        <div className="crumb">
          <FolderOpen />{" "}
          {page === 11 ? "AML Investigation" : page === 10
            ? "Inventory Operations"
            : page === 9
              ? "Customer Returns"
              : page === 8 || page === 5
                ? "Workspace"
                : t?.title.startsWith("Workshop room")
                  ? "Workshop Scheduling"
                  : "Customer Returns"}{" "}
          <ChevronRight />
          {page === 11 ? "Research demo" : page === 10
            ? "Oracle"
            : page === 9
              ? "Oracle · Policy study"
              : page === 8
                ? "Projects"
                : page === 7
                  ? "Oracle · Test assurance"
                  : page === 6
                    ? "Oracle"
                    : page === 5
                      ? "Workflow and profile runs"
                      : page === 4
                        ? "Oracle · Independent review"
                        : page === 3
                          ? "Oracle · Assisted review"
                          : page === 1
                            ? list.length + " predefined tests"
                            : t.id + " · Revision " + t.revision}
        </div>
        <div className="heading">
          <h1>
            {page === 11 ? "AML Oracle review" : page === 10
              ? "Review Inventory tests"
              : page === 9
                ? "Oracle profiles"
                : page === 8
                  ? "Testing projects"
                  : page === 7
                    ? "Test veracity"
                    : page === 6
                      ? "Approval dashboard"
                      : page === 3
                        ? "Review by customer flow"
                        : page === 0
                          ? t.title
                          : nav[page >= 4 ? page - 1 : page]}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            {(page === 6 || page === 8) && (
              <Button
                onClick={() => {
                  if (!draft || confirm("Discard your unsaved check edits?"))
                    location.hash = "examples";
                }}
              >
                <Library /> Browse AUT examples
              </Button>
            )}
            {(page === 0 || page === 2) && <Status text={t.status} />}
            {page === 9 || page === 10 || page === 11 ? (
              <Button variant="outline" onClick={() => go(6, "T04")}>
                Back to Oracle
              </Button>
            ) : page === 8 ||
              page === 5 ||
              (page !== 6 && id.startsWith("G")) ? null : page === 7 ? (
              <Button variant="outline" onClick={() => go(6)}>
                Back to Oracle
              </Button>
            ) : page === 6 ? (
              <>
                <Button variant="outline" onClick={() => go(11)}>AML investigation</Button>
                <Button variant="outline" onClick={() => go(10)}>
                  <Package /> Inventory review
                </Button>
                <Button variant="outline" onClick={() => go(9)}>
                  Oracle profiles
                </Button>
                <Button variant="outline" onClick={() => go(7)}>
                  Test veracity
                </Button>
                <Button variant="outline" onClick={() => go(3, "T04")}>
                  Review by customer flow
                </Button>
              </>
            ) : (
              page !== 1 &&
              page !== 2 && (
                <span className="muted">
                  {done} of {list.length} approved
                </span>
              )
            )}
          </div>
        </div>
        {(mutation.error || assisted.error || flows.error) && (
          <div role="alert" className="warning">
            {(mutation.error || assisted.error || flows.error)?.message}{" "}
            <button
              onClick={() => {
                if (
                  draft &&
                  !confirm(
                    "Discard unsaved check edits and reload the current review?",
                  )
                )
                  return;
                window.location.reload();
              }}
            >
              Refresh
            </button>
          </div>
        )}
        {page === 11 ? <React.Suspense fallback={<p role="status">Opening investigations…</p>}><AML /></React.Suspense> : page === 10 ? (
          <React.Suspense fallback={<p role="status">Opening inventory…</p>}>
            <InventoryOracle />
          </React.Suspense>
        ) : page === 9 ? (
          <React.Suspense fallback={<p role="status">Loading comparison…</p>}>
            <OracleProfiles paired={paired.data} />
          </React.Suspense>
        ) : page === 8 ? (
          <React.Suspense fallback={<p role="status">Opening projects…</p>}>
            <Projects
              compare={(target) => go(5, target, null, null, true)}
              tests={list}
              open={(target) => go(0, target)}
              saved={() => go(1)}
            />
          </React.Suspense>
        ) : page === 7 ? (
          <Veracity openOracle={() => go(6)} />
        ) : page === 6 ? (
          paired.error || suite.error || flows.error ? (
            <p role="alert">
              Could not confirm approval status.{" "}
              <Button
                variant="outline"
                onClick={() => client.invalidateQueries()}
              >
                Retry
              </Button>
            </p>
          ) : paired.data && flows.data ? (
            <>
              <React.Suspense fallback={null}>
                <Disputes open={(target) => go(0, target)} />
              </React.Suspense>
              <Dashboard
                suite={list}
                paired={paired.data}
                flows={flows.data}
                activity={activity.error ? undefined : activity.data}
                initial={id}
                go={go}
              />
            </>
          ) : (
            <p role="status">Loading approval queue…</p>
          )
        ) : page === 1 ? (
          <Suite tests={list} paired={paired.data} go={go} />
        ) : page === 5 ? (
          <Execution
            openOracle={() => go(6, "T04")}
            reviewReference={(target, selection, prefillVersion) => {
              const open = () =>
                go(
                  0,
                  target,
                  selection ? 2 : target.startsWith("G") ? null : 0,
                  prefillVersion === undefined ? selection : null,
                );
              if (prefillVersion === undefined) open();
              else if (!busy)
                mutation.mutate({
                  target,
                  cmd: { action: "prefill", version: prefillVersion },
                  done: open,
                });
            }}
            activity={activity.error ? undefined : activity.data}
          />
        ) : page === 4 ? (
          <React.Suspense fallback={<p role="status">Loading blind review…</p>}>
            <BlindReview paired={paired.data} failed={!!paired.error} />
          </React.Suspense>
        ) : page === 3 ? (
          <fieldset disabled={busy || flows.isFetching} className="layout">
            {flow && flows.data ? (
              <FlowPanel
                key={flow.id}
                flows={flows.data}
                flow={flow}
                request={request}
                fix={(m, duty) => request("fix", [m], undefined, duty)}
                resolve={(m, resolution) =>
                  request("resolve", [m], undefined, undefined, resolution)
                }
                go={go}
                active={id}
                edit={(m) => {
                  setId(m.id);
                  setDraft(structuredClone(m.proposal!.checks));
                }}
                editing={!!draft}
                editor={
                  draft &&
                  flow.members.find((m) => m.id === id)?.proposal && (
                    <Editor
                      t={flow.members.find((m) => m.id === id)!.proposal!}
                      draft={draft}
                      set={setDraft}
                      send={(cmd) =>
                        request(
                          "edit",
                          flow.members.filter((m) => m.id === id),
                          cmd.checks,
                        )
                      }
                      next={() => {}}
                    />
                  )
                }
              />
            ) : (
              <p>Opening review groups…</p>
            )}
          </fieldset>
        ) : (
          <fieldset
            disabled={busy}
            className={generatedReview ? "singleReview" : "layout"}
          >
            {page === 2 && (
              <label className="panel logPicker">
                Test history
                <select
                  value={id}
                  onChange={(event) => go(2, event.target.value)}
                >
                  {(id.startsWith("G") ? [t, ...list] : list).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} · {x.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!generatedReview && (
              <aside
                className={page === 2 ? "panel queue logQueue" : "panel queue"}
              >
                <h2>
                  <ClipboardList />{" "}
                  {page === 2 ? "Test history" : "Review queue"}
                </h2>
                {(id.startsWith("G") ? [t] : list).map((x) => (
                  <button
                    key={x.id}
                    className={id === x.id ? "active" : ""}
                    onClick={() => go(page === 2 ? 2 : 0, x.id)}
                  >
                    <div className="row">
                      <b>{x.id}</b>
                      {x.status === "Approved" ? (
                        <CheckCircle2 />
                      ) : (
                        <small>
                          {x.count} {x.count === 1 ? "reply" : "replies"}
                        </small>
                      )}
                    </div>
                    {x.title}
                  </button>
                ))}
                <div className="queueFoot">
                  <span>Approved</span>
                  <b>
                    {id.startsWith("G")
                      ? t.approved
                        ? "1/1"
                        : "0/1"
                      : done + "/" + list.length}
                  </b>
                  <progress
                    aria-label="Tests approved"
                    value={id.startsWith("G") ? Number(t.approved) : done}
                    max={id.startsWith("G") ? 1 : list.length}
                  />
                </div>
              </aside>
            )}
            <div className="work" key={id}>
              {page === 2 ? (
                <Log
                  t={t}
                  back={() => go(id.startsWith("G") ? 0 : t.approved ? 1 : 3)}
                />
              ) : (
                <>
                  <div className="row mb-3">
                    <Button
                      variant="outline"
                      onClick={() => go(id.startsWith("G") ? 8 : 3)}
                    >
                      {id.startsWith("G")
                        ? "Back to projects"
                        : "Back to group"}
                    </Button>
                    <span className="muted">
                      {t.id.startsWith("G")
                        ? t.exposed
                          ? "CP1 suggestions · Human review · No live Oracle calls"
                          : "Manual review · No live Oracle calls"
                        : t.exposed
                          ? "Assisted investigation · Proposals already shown"
                          : "Investigate · Manual review"}
                    </span>
                    {t.approved && (
                      <Button onClick={() => go(5, t.id, null, null, true)}>
                        Compare networks
                      </Button>
                    )}
                  </div>
                  {generatedReview && (
                    <details className="reviewSource">
                      <summary>Test details and evidence</summary>
                      <Evidence
                        t={t}
                        code={code}
                        setCode={setCode}
                        index={0}
                        draft={draft}
                      />
                      <details>
                        <summary>Full test record and review history</summary>
                        <pre>{JSON.stringify(t, null, 2)}</pre>
                      </details>
                      {t.checks && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            location.hash = "#replay/" + t.id;
                            location.reload();
                          }}
                        >
                          View replay history
                        </Button>
                      )}
                    </details>
                  )}
                  <div className="steps panel">
                    {steps.map((name, i) => (
                      <button
                        key={name}
                        disabled={i > 0 && !t.checks}
                        aria-current={tab === i ? "step" : undefined}
                        onClick={() => go(0, id, i)}
                      >
                        <i>
                          {(i === 0 && t.checks) ||
                          (i === 1 && t.checks && !t.gaps.length) ||
                          (i === 2 &&
                            t.replies.length &&
                            t.replies.every(
                              (_, idx) =>
                                t.reviews[idx + 1]?.status === "verified",
                            )) ||
                          (i === 3 && t.approved) ? (
                            <Check />
                          ) : (
                            i + 1
                          )}
                        </i>
                        {name}
                      </button>
                    ))}
                  </div>
                  {tab === 2 && !grouped && (
                    <div className="replyTabs">
                      {pending.length > 0 && (
                        <button
                          aria-pressed={grouped}
                          onClick={() => {
                            mutation.reset();
                            setItem(null);
                          }}
                        >
                          Group suggestions ({pending.length})
                        </button>
                      )}
                      {t.replies.map((r, i) => (
                        <button
                          key={i}
                          aria-pressed={!grouped && reply === i + 1}
                          onClick={() => {
                            mutation.reset();
                            setItem(i + 1);
                          }}
                        >
                          {t.reviews[i + 1]?.status === "verified" && <Check />}
                          {r.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {grouped || quickStart || quickApproval ? (
                    <React.Suspense
                      fallback={<p role="status">Opening suggestions…</p>}
                    >
                      <ReplySuggestions
                        key={t.id + "-" + t.version}
                        t={t}
                        mode={
                          quickStart
                            ? "start"
                            : quickApproval
                              ? "approval"
                              : "group"
                        }
                        send={send}
                        openStage={(stage) => go(0, id, stage)}
                        log={() => go(2, id)}
                        pending={pending}
                        aside={aside}
                        change={changeSelection}
                        edit={setItem}
                        confirm={(items, approve) => {
                          const remaining = t.replies.findIndex(
                            (_, i) =>
                              !items.includes(i + 1) &&
                              t.reviews[i + 1]?.status !== "verified",
                          );
                          send(
                            { action: approve ? "approve" : "accept", items },
                            () => {
                              if (remaining < 0)
                                go(0, id, t.gaps.length ? 1 : 3);
                              else {
                                setItem(remaining + 1);
                                window.scrollTo(0, 0);
                              }
                            },
                          );
                        }}
                      />
                    </React.Suspense>
                  ) : (
                    <div className="panes">
                      <Evidence
                        t={t}
                        code={code}
                        setCode={setCode}
                        index={tab === 2 ? reply : 0}
                        draft={draft}
                      />
                      {tab === 1 ? (
                        <Editor
                          t={t}
                          send={send}
                          draft={draft}
                          set={setDraft}
                          next={() => go(0, id, 2)}
                        />
                      ) : tab === 3 ? (
                        <Approval
                          key={t.id + "-" + t.version}
                          t={t}
                          send={send}
                          go={go}
                          next={
                            list.find(
                              (x) => x.status !== "Approved" && x.id !== t.id,
                            )?.id
                          }
                        />
                      ) : (
                        <Judgment
                          key={
                            id +
                            "-" +
                            tab +
                            "-" +
                            reply +
                            "-" +
                            (t.reviews[tab === 0 ? 0 : reply]?.status ?? "-") +
                            String(t.replySuggestions)
                          }
                          t={t}
                          send={send}
                          index={tab === 0 ? 0 : reply}
                          onEdit={() => {
                            if (
                              pending.includes(reply) &&
                              !aside.includes(reply)
                            )
                              changeSelection([...aside, reply]);
                          }}
                          next={() => {
                            if (!tab) go(0, id, 1);
                            else if (
                              t.replies.some(
                                (_, i) =>
                                  i + 1 !== reply &&
                                  t.reviews[i + 1]?.status !== "verified",
                              )
                            )
                              setItem(
                                t.replies.findIndex(
                                  (_, i) =>
                                    i + 1 !== reply &&
                                    t.reviews[i + 1]?.status !== "verified",
                                ) + 1,
                              );
                            else go(0, id, 3);
                          }}
                        />
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </fieldset>
        )}
        <footer>
          MeasureTrue v0.2.9 <span>Local workspace</span>
        </footer>
      </main>
    </>
  );
}
function Status({ text }: { text: string }) {
  return (
    <span
      className={
        "badge " +
        (text === "Approved" || text === "Ready"
          ? "good"
          : text === "On hold"
            ? "hold"
            : "")
      }
    >
      {text}
    </span>
  );
}
function pretty(x: string) {
  return x.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}
function Evidence({
  t,
  code,
  setCode,
  index,
  draft,
}: {
  t: TestView;
  code: boolean;
  setCode: (v: boolean) => void;
  index: number;
  draft: Checks | null;
}) {
  const r = t.replies[index - 1],
    checks = draft || t.checks;
  return (
    <section className="panel pad proof">
      <div className="row">
        <h2>
          <BookOpenCheck /> Evidence
        </h2>
        <div className="switch">
          <button aria-pressed={!code} onClick={() => setCode(false)}>
            English
          </button>
          <button aria-pressed={code} onClick={() => setCode(true)}>
            <Code2 /> Test code
          </button>
        </div>
      </div>
      <div className="quote">
        <label>
          <MessageSquareText /> Customer request
        </label>
        <p>“{t.request}”</p>
      </div>
      {r && (
        <div className="answer">
          <label>Saved {r.name.toLowerCase()}</label>
          {Object.entries(r.answer).map(([k, v]) => (
            <p key={k}>
              <b>{pretty(k)}</b> {v}
            </p>
          ))}
        </div>
      )}
      {code ? (
        <pre>
          {JSON.stringify(
            {
              test: t.id,
              revision: draft ? "draft" : t.revision,
              request: t.request,
              instructions: t.policy,
              policyFacts: t.policyFacts,
              records: t.records,
              obligations: t.duties,
              checks: checks ?? "Withheld during independent review",
              reply: r?.answer,
            },
            null,
            2,
          )}
        </pre>
      ) : (
        <>
          <h3>
            <Scale /> Instructions
          </h3>
          <p>{t.policy}</p>
          <Facts data={t.policyFacts} />
          <h3>
            <Package /> Source records
          </h3>
          <div className="records">
            {t.records.map((x) => (
              <div key={x.id}>
                <strong>{x.id}</strong>
                {Object.entries(x)
                  .filter(([k]) => k !== "id")
                  .map(([k, v]) => (
                    <div key={k}>
                      <span>{pretty(k)}</span>
                      <b>
                        {typeof v === "object" && v
                          ? Object.values(v).join(" ")
                          : v === null
                            ? "None"
                            : String(v)}
                      </b>
                    </div>
                  ))}
              </div>
            ))}
          </div>
          <h3>
            <Columns2 /> Obligations <small>{t.duties.length}</small>
          </h3>
          {t.duties.map((d, i) => (
            <div className="duty" key={d.id}>
              <b>
                {i + 1}. {d.label}
              </b>
              <p>{d.detail}</p>
              {checks && (
                <div
                  className={
                    checks[d.id].op === "none" ? "warnText" : "checkText"
                  }
                >
                  {describe(d, checks[d.id])}
                </div>
              )}
            </div>
          ))}
          {!checks && (
            <div className="muted inline">
              <LockKeyhole /> Check details withheld during independent review
            </div>
          )}
        </>
      )}
    </section>
  );
}
function Suite({
  tests,
  paired,
  go,
}: {
  tests: TestSummary[];
  paired?: PairedReport;
  go: (page: number, id?: string) => void;
}) {
  const catalog = useRunCatalog();
  const pilot = catalog.error ? undefined : catalog.data?.tests;
  const ready = pilot?.filter((x) => x.ready).length;
  const pending = tests.filter((x) => x.status !== "Approved");
  return (
    <div className="mtDashboard">
      <section className="panel mtOverall">
        <Meter
          label="Tests approved"
          done={tests.length - pending.length}
          total={tests.length}
        />
        <div className="suiteNext">
          <div>
            <h2>
              {pending.length
                ? pending.length +
                  (pending.length === 1
                    ? " test needs review"
                    : " tests need review")
                : "All revisions approved"}
            </h2>
            {pilot ? (
              <p>
                {ready} of {pilot.length} pilot tests available for Test runs.
                The remaining suite is for Oracle evaluation.
              </p>
            ) : catalog.error ? (
              <p role="alert">
                Unable to confirm pilot availability.{" "}
                <Button variant="outline" onClick={() => catalog.refetch()}>
                  Retry
                </Button>
              </p>
            ) : (
              <p>Checking pilot availability…</p>
            )}
          </div>
          {pending.length > 0 ? (
            <Button onClick={() => go(6, "T04")}>
              Continue in Oracle <ArrowRight />
            </Button>
          ) : (
            !!ready && (
              <Button onClick={() => go(5)}>
                Continue to Test runs <ArrowRight />
              </Button>
            )
          )}
        </div>
      </section>
      <section className="panel mtArchive">
        <h2>
          Customer Returns <span className="badge">Simulated AUT</span>
        </h2>
        {[...pending, ...tests.filter((t) => t.status === "Approved")].map(
          (x) => {
            const available = pilot?.find((p) => p.pin.id === x.id);
            const pair = paired?.tests.find((t) => t.id === x.id);
            const approved = x.status === "Approved";
            const running =
              pair?.status === "running" || pair?.status === "queued";
            return (
              <article key={x.id} className="suiteRow">
                <div>
                  <b>
                    {x.id} · {x.title}
                  </b>
                  <small>
                    Revision {x.revision} · {x.count}{" "}
                    {x.count === 1 ? "reply" : "replies"}
                    {pilot
                      ? available
                        ? available.ready
                          ? " · Available in Test runs"
                          : " · Pilot test · Unavailable"
                        : " · Oracle only"
                      : ""}
                  </small>
                </div>
                <StatusPill
                  tone={
                    approved
                      ? "done"
                      : running
                        ? "running"
                        : x.status === "On hold"
                          ? "held"
                          : pair?.ready
                            ? "ready"
                            : "attention"
                  }
                >
                  {running
                    ? pair?.status === "queued"
                      ? "Queued"
                      : "Reviewing"
                    : pair?.ready
                      ? "Ready for approval"
                      : x.status}
                </StatusPill>
                <Button
                  variant="outline"
                  onClick={() => go(approved ? 2 : 3, x.id)}
                >
                  {approved ? "Review log" : "Open review"} <ChevronRight />
                </Button>
              </article>
            );
          },
        )}
      </section>
    </div>
  );
}
function Log({ t, back }: { t: TestView; back: () => void }) {
  return (
    <section className="panel pad">
      <div className="row">
        <h2>{t.title}</h2>
        <Button variant="outline" onClick={back}>
          {t.approved ? "View test suite" : "Open review"}
        </Button>
      </div>
      <p className="muted">
        {t.id} · Revision {t.revision} · {t.log.length} entries · Newest first
      </p>
      {!t.log.length && (
        <p>No decisions recorded yet. Open the review to get started.</p>
      )}
      {t.log
        .slice()
        .reverse()
        .map((e, i) => (
          <details className="entry" key={e.version} open={i === 0}>
            <summary>
              {e.label} · Rev {e.revision}
              <small>{new Date(e.at).toLocaleString()}</small>
            </summary>
            <p>
              <b>{e.who}</b> · {e.detail}
            </p>
            <details className="logDetail">
              <summary>Recorded evidence · {t.pack}</summary>
              {e.judgment && <pre>{JSON.stringify(e.judgment, null, 2)}</pre>}
              {e.batch && (
                <p>
                  {e.batch.flowId} ·{" "}
                  {e.batch.targets
                    .map((x) => x.id + " rev " + x.revision)
                    .join(", ")}{" "}
                  · {e.batch.id}
                </p>
              )}
              {e.accepted && <pre>{JSON.stringify(e.accepted, null, 2)}</pre>}
              {e.messageResolution && (
                <pre>{JSON.stringify(e.messageResolution, null, 2)}</pre>
              )}
              {e.appliedFixes && (
                <pre>{JSON.stringify(e.appliedFixes, null, 2)}</pre>
              )}
              {e.checks && <pre>{JSON.stringify(e.checks, null, 2)}</pre>}
            </details>
          </details>
        ))}
    </section>
  );
}
type Tools = { t: TestView; send: Send };
function Judgment({
  t,
  send,
  index,
  next,
  onEdit,
}: Tools & { index: number; next: () => void; onEdit: () => void }) {
  const existing = t.reviews[index],
    ref = t.comparisons[index],
    confirmed = existing?.status === "verified";
  const proposal =
    !existing && index > 0 && t.replySuggestions ? ref : undefined;
  const [editing, setEditing] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>(
    existing?.answers ?? proposal?.answers ?? {},
  );
  const [customReason, setReason] = useState<string | null>(null),
    [resolution, setResolution] = useState(
      existing?.status === "recorded" &&
        (existing.assisted || t.id.startsWith("G")) &&
        existing.note !== ref?.reason &&
        t.duties.some((d) => existing.answers[d.id] !== ref?.answers[d.id])
        ? existing.note
        : "",
    );
  const [evidence, setEvidence] = useState<string[]>(
    existing?.evidence ?? proposal?.evidence ?? [],
  );
  const previousAnswers = existing?.answers ?? proposal?.answers;
  const preserved =
    previousAnswers &&
    t.duties.every((d) => answers[d.id] === previousAnswers[d.id]);
  const fromSelection =
    t.id.startsWith("G") &&
    evidence.length &&
    t.duties.every((d) => answers[d.id])
      ? "Based on " +
        evidence.join(", ") +
        ", " +
        t.duties
          .map((d) => d.label + " · " + options[answers[d.id]])
          .join(", ") +
        "."
      : "";
  const reason =
    customReason ??
    (preserved ? (existing?.note ?? proposal?.reason ?? "") : fromSelection);
  const unchanged =
    proposal &&
    t.duties.every((d) => answers[d.id] === proposal.answers[d.id]) &&
    evidence.length === proposal.evidence.length &&
    evidence.every((id) => proposal.evidence.includes(id)) &&
    reason === proposal.reason;
  const mismatch =
    !!existing &&
    !!ref &&
    Object.entries(ref.answers).some(([k, v]) => existing.answers[k] !== v);
  const needsReason = mismatch || existing?.status === "disputed";
  const blocked =
    !index &&
    existing &&
    Object.values(existing.answers).some((x) =>
      ["NA", "UNCERTAIN"].includes(x),
    );
  return (
    <section className="panel pad">
      <div className="row">
        <h2>
          {index
            ? "Assess reply " + String.fromCharCode(64 + index)
            : "Verify expectations"}
        </h2>
        {confirmed ? (
          <ShieldCheck className="teal" />
        ) : (
          <LockKeyhole className="teal" />
        )}
      </div>
      {!existing || editing ? (
        <form
          onChange={onEdit}
          onSubmit={(e) => {
            e.preventDefault();
            if (unchanged) {
              send({ action: "accept", item: index }, next);
              return;
            }
            send(
              {
                action: editing ? "amend" : "judge",
                item: index,
                note: reason,
                evidence,
                answers,
              },
              () => setEditing(false),
            );
          }}
        >
          {!editing && t.id.startsWith("G") && !proposal && (
            <div className="info">
              <Button
                type="button"
                onClick={() =>
                  send(
                    index
                      ? { action: "prefill" }
                      : { action: "suggest", item: index },
                  )
                }
              >
                {index ? "Use reply suggestions" : "Show assisted proposal"}
              </Button>
              <p>
                {index
                  ? "Prefill the remaining replies, or enter your own assessment below."
                  : "Open the saved suggestion, or assess the evidence independently below."}
              </p>
            </div>
          )}
          {proposal && (
            <div className="info">
              <b>Suggested assessment</b>
              <p>
                Check the answers, evidence and reason below. Change any field
                or confirm to continue.
              </p>
            </div>
          )}
          {!proposal && (
            <p className="muted">
              {editing
                ? "This revision will be recorded as assisted. Previous judgments stay in the log."
                : t.exposed
                  ? "You have seen the saved proposal. This judgment will be recorded as assisted."
                  : index
                    ? "Judge each duty from the saved reply."
                    : "Decide from the records before revealing the proposed answers."}
            </p>
          )}
          {t.duties.map((d, i) => (
            <label key={d.id}>
              {i + 1}. {d.label}
              <select
                required
                value={answers[d.id] ?? ""}
                onChange={(e) =>
                  setAnswers({ ...answers, [d.id]: e.target.value })
                }
              >
                <option value="">
                  Choose {index ? "an assessment" : "an expectation"}
                </option>
                {choices(d, index).map((v) => (
                  <option key={v} value={v}>
                    {options[v]}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>Evidence used</label>
          <div className="chips">
            {t.records.map((r) => (
              <button
                type="button"
                key={r.id}
                aria-pressed={evidence.includes(r.id)}
                onClick={() => {
                  onEdit();
                  setEvidence(
                    evidence.includes(r.id)
                      ? evidence.filter((x) => x !== r.id)
                      : [...evidence, r.id],
                  );
                }}
              >
                {evidence.includes(r.id) && <Check />}
                {r.id}
              </button>
            ))}
          </div>
          <label>
            Reason or missing evidence
            <textarea
              rows={3}
              required
              value={reason}
              maxLength={1800}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Which facts support your judgment?"
            />
          </label>
          <Button
            className="w-full"
            disabled={
              !reason.trim() ||
              !evidence.length ||
              !t.duties.every((d) => answers[d.id])
            }
          >
            {unchanged
              ? "Confirm suggestion"
              : editing || proposal
                ? "Record correction"
                : "Record and compare"}{" "}
            <ArrowRight />
          </Button>
          {proposal && (
            <Button
              type="button"
              className="mt-2 w-full"
              variant="outline"
              onClick={() => {
                onEdit();
                setAnswers(unchanged ? {} : proposal.answers);
                setReason(null);
                setEvidence(unchanged ? [] : proposal.evidence);
              }}
            >
              {unchanged ? "Clear and enter my own" : "Restore suggestion"}
            </Button>
          )}
          {editing && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          )}
        </form>
      ) : (
        <>
          <div className={mismatch ? "warning" : "info"}>
            {existing.changes
              ? "You applied a reviewer change. See the review log for the prior revision."
              : existing.messageResolution
                ? "You resolved the customer message separately. The other judgments were accepted as proposed."
                : existing.acceptedProposal
                  ? "Saved proposal accepted in Assisted review."
                  : mismatch
                    ? "Your judgment differs from the reference."
                    : "Your judgment matches the reference."}
          </div>
          {t.duties.map((d) => (
            <div className="duty" key={d.id}>
              <b>{d.label}</b>
              <div className="row">
                <span>
                  {existing.changes?.[d.id]
                    ? "Revised"
                    : existing.acceptedProposal ||
                        (existing.messageResolution && d.id !== "message")
                      ? "Accepted"
                      : "You"}
                </span>
                <strong>{options[existing.answers[d.id]]}</strong>
              </div>
              <div className="row">
                <span>Proposed</span>
                <strong>{options[ref.answers[d.id]]}</strong>
              </div>
              {existing.confirmed.includes(d.id) ? (
                <small className="teal">Confirmed</small>
              ) : (
                t.duties.length > 1 &&
                !blocked &&
                !needsReason && (
                  <Button
                    variant="ghost"
                    onClick={() =>
                      send(
                        { action: "confirm", item: index, duty: d.id },
                        existing.confirmed.length === t.duties.length - 1
                          ? next
                          : undefined,
                      )
                    }
                  >
                    Confirm {d.label.toLowerCase()} only
                  </Button>
                )
              )}
            </div>
          ))}
          <h3>Reference rationale</h3>
          <p>{ref.reason}</p>
          <p className="muted">{ref.evidence.join(", ")}</p>
          <h3>
            {existing.acceptedProposal ? "Accepted evidence" : "Your evidence"}
          </h3>
          <p>
            {existing.evidence.join(", ")} ·{" "}
            {existing.changes
              ? Object.values(existing.changes).join(" ")
              : existing.note}
          </p>
          {!confirmed ? (
            <>
              <label>
                Resolution {needsReason ? "reason" : "note (optional)"}
                <textarea
                  rows={2}
                  value={resolution}
                  maxLength={1800}
                  onChange={(e) => setResolution(e.target.value)}
                  placeholder="Required for a dispute or correction"
                />
              </label>
              {blocked && (
                <p className="warning">
                  Resolve the required expectations before continuing.
                </p>
              )}
              {existing.status === "disputed" && (
                <p className="warning">On hold · {existing.resolution}</p>
              )}
              <Button
                className="w-full"
                disabled={blocked || (needsReason && !resolution.trim())}
                onClick={() =>
                  send(
                    {
                      action: "confirm",
                      item: index,
                      note: resolution.trim() || undefined,
                    },
                    next,
                  )
                }
              >
                <Check />
                {mismatch ? "Confirm my correction" : "Confirm judgment"}
              </Button>
              <Button
                variant="outline"
                className="mt-2 w-full"
                disabled={!resolution.trim()}
                onClick={() =>
                  send(
                    { action: "dispute", item: index, note: resolution },
                    () => setResolution(""),
                  )
                }
              >
                Request evidence / put on hold
              </Button>
            </>
          ) : (
            <>
              <div className="info">
                Confirmed {existing.resolution && "· " + existing.resolution}
              </div>
              <Button className="w-full" onClick={next}>
                Continue <ArrowRight />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            className="mt-2"
            onClick={() => setEditing(true)}
          >
            Revise my judgment
          </Button>
        </>
      )}
    </section>
  );
}
function Editor({
  t,
  draft,
  set,
  send,
  next,
}: Tools & {
  draft: Checks | null;
  set: (x: Checks | null) => void;
  next: () => void;
}) {
  const baseline = t.checks!,
    values = draft ?? baseline,
    missing = gaps(
      t.duties,
      values,
      (t.reviews[0] ?? t.comparisons[0]).answers.decision,
      t.records,
    );
  const change = (d: Duty, patch: Partial<Checks[string]>) =>
    set({ ...values, [d.id]: { ...values[d.id], ...patch } });
  const changed = t.duties.filter((d) => !same(baseline[d.id], values[d.id]));
  return (
    <section className="panel pad">
      <div className="row">
        <h2>{draft ? "Edit checks" : "Inspect checks"}</h2>
        <PencilLine className="teal" />
      </div>
      <div className={missing.length ? "warning" : "info"}>
        {t.duties.length - missing.length}/{t.duties.length} suitable checks ·{" "}
        {missing.length ? "Review gaps" : "All duties mapped"}
      </div>
      <p>
        {t.reviews[0] ? "Verified decision" : "Proposed decision"} ·{" "}
        <strong>
          {options[(t.reviews[0] ?? t.comparisons[0]).answers.decision]}
        </strong>
      </p>
      {missing.length > 0 && t.duties.some((d) => d.kind === "window") && (
        <p>
          Check that the operator and day limit agree with both the inclusive
          policy and the expected decision.
        </p>
      )}
      {t.duties.map((d) => {
        let c = values[d.id];
        return (
          <div className="duty" key={d.id}>
            <div className="row">
              <b>{d.label}</b>
              {missing.includes(d.id) ? (
                <CircleAlert className="warnText" />
              ) : (
                <CheckCircle2 className="teal" />
              )}
            </div>
            {draft ? (
              <>
                <label>
                  Check type
                  <select
                    value={c.op}
                    onChange={(e) => change(d, operation(d, e.target.value))}
                  >
                    {allowed(d).map((op) => (
                      <option key={op} value={op}>
                        {operators[op]}
                      </option>
                    ))}
                  </select>
                </label>
                {c.op !== "none" && (
                  <label>
                    Evidence field
                    <select
                      value={c.field}
                      onChange={(e) => change(d, { field: e.target.value })}
                    >
                      {t.fields
                        .filter((f) =>
                          d.kind === "semantic"
                            ? f !== "reply.decision"
                            : f === d.field,
                        )
                        .map((f) => (
                          <option key={f}>{f}</option>
                        ))}
                    </select>
                  </label>
                )}
                {((d.kind === "window" && c.op !== "none") ||
                  c.op === "contains") && (
                  <label>
                    {d.kind === "window" ? "Days" : "Required phrase"}
                    <input
                      value={c.value}
                      maxLength={100}
                      onChange={(e) => change(d, { value: e.target.value })}
                    />
                  </label>
                )}
                {!same(c, baseline[d.id]) && (
                  <p className="muted">
                    Before · {describe(d, baseline[d.id])}
                  </p>
                )}
                <p>Draft · {describe(d, c)}</p>
              </>
            ) : (
              <p>{describe(d, c)}</p>
            )}
          </div>
        );
      })}
      <p className="muted">Planned checks only. No test has run.</p>
      {!draft && (
        <SuggestedFixes
          test={t}
          apply={(duty) => send({ action: "fix", duty })}
        />
      )}
      {draft ? (
        <>
          {!t.reviews[0] && (
            <details className="sources">
              <summary>Draft Test code</summary>
              <pre>{JSON.stringify(values, null, 2)}</pre>
            </details>
          )}
          {!!changed.length && (
            <p>
              Recheck {changed.map((d) => d.label).join(", ")}. Saving creates a
              new revision that needs approval. Existing reference judgments are
              retained.
            </p>
          )}
          <Button
            className="w-full"
            disabled={!changed.length}
            onClick={() =>
              send({ action: "edit", checks: values }, () => set(null))
            }
          >
            Save draft revision
          </Button>
          <Button
            className="mt-2 w-full"
            variant="ghost"
            onClick={() => set(null)}
          >
            Discard changes
          </Button>
        </>
      ) : (
        <>
          <Button
            variant={missing.length && !t.fixes?.length ? "default" : "outline"}
            className="w-full"
            onClick={() => set(structuredClone(baseline))}
          >
            <PencilLine /> Edit checks
          </Button>
          {t.id.startsWith("G") &&
          !t.replySuggestions &&
          t.replies.some((_, i) => !t.reviews[i + 1]) ? (
            <>
              <Button
                variant={missing.length ? "outline" : "default"}
                className="mt-2 w-full"
                onClick={() => send({ action: "prefill" }, next)}
              >
                Review with suggestions <ArrowRight />
              </Button>
              <Button variant="outline" className="mt-2 w-full" onClick={next}>
                {t.exposed ? "Enter replies manually" : "Review independently"}
              </Button>
              <p className="muted">
                Review the remaining suggestions together and set exceptions
                aside.
              </p>
            </>
          ) : (
            <Button
              variant={missing.length ? "outline" : "default"}
              className="mt-2 w-full"
              onClick={next}
            >
              Review saved replies <ArrowRight />
            </Button>
          )}
          {t.checks && (
            <Button
              className="w-full mt-2"
              variant="ghost"
              onClick={() => {
                location.hash = "#replay/" + t.id;
                location.reload();
              }}
            >
              Replay and edit groups
            </Button>
          )}
        </>
      )}
    </section>
  );
}
function Approval({
  t,
  send,
  go,
  next,
}: Tools & {
  go: (p: number, id?: string, step?: number, selection?: number) => void;
  next?: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  const rationale =
    note ??
    "Revision " +
      t.revision +
      " covers " +
      t.duties.map((d) => d.label).join(", ") +
      ". " +
      (t.replies.length - t.excluded.length) +
      " of " +
      t.replies.length +
      " replies are eligible for comparison." +
      (t.excluded.length
        ? " Excluded for uncertainty: " +
          t.excluded.map((i) => t.replies[i - 1].name).join(", ") +
          "."
        : "");
  const reviewed = t.replies.filter(
    (r, i) => t.reviews[i + 1]?.status === "verified",
  ).length;
  return (
    <section className="panel pad">
      <h2>
        <FileCheck2 />
        {t.approved ? "Approved revision" : "Approval review"}
      </h2>
      <p>
        Review scope · {t.id} / Rev {t.revision}
      </p>
      <div className="duty">
        <div className="row">
          <b>Checks mapped</b>
          <span>
            {t.duties.length - t.gaps.length}/{t.duties.length}
          </span>
        </div>
        <div className="row">
          <b>Replies reviewed</b>
          <span>
            {reviewed}/{t.count}
          </span>
        </div>
        <div className="row">
          <b>Execution coverage</b>
          <span>No runs</span>
        </div>
      </div>
      <h3>Verified expectations</h3>
      {t.duties.map((d) => (
        <div className="row" key={d.id}>
          <span>{d.label}</span>
          <b>{options[t.reviews[0].answers[d.id]]}</b>
        </div>
      ))}
      <h3>Reply judgments</h3>
      {t.replies.map((r, i) => {
        const j = t.reviews[i + 1];
        return (
          <div className="duty" key={r.name}>
            <div className="row">
              <b>{r.name}</b>
              <button className="teal" onClick={() => go(0, t.id, 2, i + 1)}>
                Review
              </button>
            </div>
            {j?.status === "verified" ? (
              t.duties.map((d) => (
                <div key={d.id} className="row">
                  <span>{d.label}</span>
                  <span>{options[j.answers[d.id]]}</span>
                </div>
              ))
            ) : (
              <p>
                {j?.status === "disputed" ? "On hold" : "Awaiting confirmation"}
              </p>
            )}
          </div>
        );
      })}
      {t.excluded.length > 0 && (
        <div className="warning">
          Inconclusive ·{" "}
          {t.excluded.map((i) => t.replies[i - 1].name).join(", ")} excluded
          from whole-reply scoring. Retain conclusive duties.
        </div>
      )}
      {t.approved ? (
        <>
          <div className="info">
            Saved for later execution. No testing profile has been evaluated.
          </div>
          <Button className="w-full" onClick={() => go(2)}>
            View review log
          </Button>
          {next && (
            <Button variant="ghost" onClick={() => go(0, next)}>
              Next test <ArrowRight />
            </Button>
          )}
        </>
      ) : !t.ready ? (
        <>
          <div className="warning">
            Resolve remaining gaps and confirm the saved replies before
            approval. At least one conclusive example is required.
          </div>
          <Button onClick={() => go(0, t.id, t.gaps.length ? 1 : 2)}>
            Resume review
          </Button>
        </>
      ) : (
        <>
          <p>
            Approve this definition and its reference scope for future testing.
            This does not approve the agent or its replies.
          </p>
          <p className="muted">
            If this batch has already had a blind review, changed tests will be
            reviewed again after approval. Each uses two metered calls when
            connected.
          </p>
          <label>
            Approval rationale (editable suggestion)
            <textarea
              value={rationale}
              maxLength={1800}
              rows={3}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Button
            className="w-full"
            disabled={!rationale.trim()}
            onClick={() => send({ action: "approve", note: rationale })}
          >
            <Bookmark />
            Approve revision {t.revision}
          </Button>
        </>
      )}
    </section>
  );
}
function Workbench() {
  const [preview, setPreview] = useState(() =>
    /^#examples(?:\/|$)/.test(location.hash),
  );
  React.useEffect(() => {
    function change() {
      setPreview(/^#examples(?:\/|$)/.test(location.hash));
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return preview ? (
    <React.Suspense fallback={<main role="status">Opening examples…</main>}>
      <Examples brand={<Brand />} />
    </React.Suspense>
  ) : (
    <App />
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <Workbench />
  </QueryClientProvider>,
);
