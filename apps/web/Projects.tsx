import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  Plus,
  Plug,
  Library,
  LoaderCircle,
} from "lucide-react";
import { Button } from "../../packages/ui/button.tsx";
import type { TestSummary } from "../../packages/contracts/index.ts";
import type {
  ProjectCatalog,
  Project,
  ProjectView,
  Capture,
  Connection,
} from "../../packages/contracts/projects.ts";
import "./projects.css";

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/projects" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.message || "Unable to read project.");
  return result;
}
function Capabilities({ c }: { c: Connection }) {
  return (
    <details>
      <summary>Connection and limits · {c.version}</summary>
      <dl>
        {Object.entries(c.capabilities).map(([name, status]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{status}</dd>
          </div>
        ))}
      </dl>
      <p>
        Read-only · one request at a time · {c.limits.timeoutMs / 1000}s timeout
        · spending limit ${c.limits.maxCostUsd} per request. Missing evidence
        remains unverified.
      </p>
    </details>
  );
}
const date = (s: string) => new Date(s).toLocaleString("en-GB");
function Evidence({ result: r }: { result: Capture }) {
  return (
    <details>
      <summary>
        {r.connection.environment === "sample" ? "Synthetic" : "Staging"} ·{" "}
        {date(r.created)} · {r.status} · {Math.round(r.elapsedMs)} ms
      </summary>
      <p>{r.request.request}</p>
      {r.observation ? (
        <>
          <pre>{JSON.stringify(r.observation.reply, null, 2)}</pre>
          <p>Trace · {r.observation.trace?.join(" → ") || "Unavailable"}</p>
          <p>
            Tokens · {r.observation.usage?.tokens ?? "Unknown"} · Cost ·{" "}
            {r.observation.usage?.costUsd ?? "Unknown"}
          </p>
        </>
      ) : (
        <p>{r.problem}</p>
      )}
      <small>
        Capture {r.id} · {r.connection.version}
      </small>
    </details>
  );
}
function Workspace({
  compare,
  view,
  objective,
  refresh,
  open,
}: {
  view: ProjectView;
  compare: (id: string) => void;
  objective?: ProjectCatalog["objectives"][number];
  refresh: () => Promise<void>;
  open: (id: string) => void;
}) {
  const { project: p, captures, editions } = view;
  const workshop = p.connection.id === "workshop";
  const base = "/" + p.id;
  const probe = useMutation({
    mutationFn: () => request<Capture>(base + "/probe", {}),
    onSettled: refresh,
  });
  const cancel = useMutation({
    mutationFn: () => request(base + "/cancel", {}),
    onSettled: refresh,
  });
  const latest = captures[0];
  const create = useMutation({
    mutationFn: () => request(base + "/generate", { capture: latest.id }),
    onSuccess: refresh,
  });
  const checking = view.running || probe.isPending;
  const busy = checking || create.isPending;
  const ok = latest?.status === "complete";
  const error = probe.error ?? create.error ?? cancel.error;
  return (
    <div className="projectStack">
      <section className="panel pad">
        <div className="row">
          <h2>
            <Plug />
            {p.name}
          </h2>
          <span className="projectBadge">{p.connection.environment}</span>
        </div>
        <p>
          {objective?.label ?? "Connection unavailable"} · {p.connection.name}
        </p>
        <Capabilities c={p.connection} />
        <div className="projectAction">
          <div>
            <b>
              {checking
                ? "Checking connection…"
                : ok
                  ? "Connection verified"
                  : latest
                    ? "Connection check " + latest.status
                    : "Check the connection"}
            </b>
            <p>
              {checking
                ? "Waiting for the agent to respond."
                : ok
                  ? "The agent replied. Its accuracy still needs evaluation."
                  : (latest?.problem ??
                    "Send one harmless read-only request. The reply stays separate from test examples.")}
            </p>
          </div>
          {checking ? (
            <Button
              variant="outline"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              <LoaderCircle className="animate-spin" /> Cancel check
            </Button>
          ) : (
            <Button
              variant={ok ? "outline" : "default"}
              disabled={busy || !objective}
              onClick={() => probe.mutate()}
            >
              {ok ? "Check again" : "Check connection"}
            </Button>
          )}
        </div>
        {captures.length > 0 && (
          <>
            <h3>Connection history</h3>
            {captures.map((r) => (
              <Evidence key={r.id} result={r} />
            ))}
          </>
        )}
      </section>
      {editions.length > 0 && (
        <section className="panel pad">
          <h2>
            <CheckCircle2 />
            Oracle review
          </h2>
          {editions.map((e) => (
            <div className="projectAction" key={e.id}>
              <div>
                <b>
                  {workshop ? "Workshop room" : "Final-day refund"} · suite v
                  {e.revision}
                </b>
                <p>
                  {e.status} · test r{e.testRevision} · {e.variationIds.length}{" "}
                  generated replies
                </p>
                <details>
                  <summary>Source and scope</summary>
                  <p>
                    {e.source.version} · {e.criterionIds.join(" and ")}
                    {e.created && " · " + date(e.created)}
                  </p>
                  <small>
                    {e.suite} · {e.id}
                  </small>
                </details>
              </div>
              <Button disabled={busy} onClick={() => open(e.id)}>
                {e.status === "Approved"
                  ? "Inspect approval"
                  : "Open in Oracle"}{" "}
                <ArrowRight />
              </Button>
              {e.status === "Approved" && (
                <Button onClick={() => compare(e.id)}>Compare networks</Button>
              )}
            </div>
          ))}
        </section>
      )}
      {ok && objective?.canGenerate && (
        <section className="panel pad">
          <h2>Optional CP1 example</h2>
          <p>
            {workshop
              ? "Six proposed rooms for the same workshop. Check feasibility, price, capacity, date and equipment."
              : "One request at the 30-day boundary, two required duties and six generated replies."}{" "}
            This teaching draft deliberately omits a check. Find it in the
            Oracle before approval.
          </p>
          <Button
            disabled={busy}
            variant={editions.length ? "outline" : "default"}
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? "Preparing draft…"
              : editions.length
                ? "Create another suite revision"
                : "Create teaching draft"}
          </Button>
        </section>
      )}
      {error && (
        <p role="alert" className="warning">
          {error.message}
        </p>
      )}
    </div>
  );
}
export function Projects({
  compare,
  tests,
  open,
  saved,
}: {
  tests: TestSummary[];
  compare: (id: string) => void;
  open: (id: string) => void;
  saved: () => void;
}) {
  const client = useQueryClient();
  const catalog = useQuery({
    queryKey: ["projects"],
    queryFn: () => request<ProjectCatalog>(""),
    refetchInterval: (q) =>
      q.state.data?.projects.some((p) => p.running) ? 1000 : false,
  });
  const [selected, set] = useState(""),
    [connection, choose] = useState("sample"),
    [name, rename] = useState("Customer Returns"),
    [existing, pick] = useState("T06");
  const data = catalog.data;
  const view =
    data?.projects.find((v) => v.project.id === selected) ??
    (selected === "new" ? undefined : data?.projects[0]);
  const c = data?.connections.find((v) => v.id === connection);
  const [objectiveId, chooseObjective] = useState("");
  const objectives =
    data?.objectives.filter((o) => o.connection === connection) ?? [];
  const objective =
    objectives.find((o) => o.id === objectiveId) ?? objectives[0];
  async function refresh() {
    await Promise.all(
      ["projects", "replays", "activity"].map((k) =>
        client.invalidateQueries({ queryKey: [k] }),
      ),
    );
  }
  const create = useMutation({
    mutationFn: () =>
      request<Project>("", {
        name: name.trim(),
        connection,
        objective: objective?.id,
      }),
    onSuccess: async (p) => {
      await refresh();
      set(p.id);
    },
  });
  return (
    <div className="projects">
      <section className="panel pad savedProject">
        <div>
          <h2>
            <Library />
            Review an existing test
          </h2>
          <p>Start with saved evidence. No connection or generator required.</p>
        </div>
        <div>
          <select
            aria-label="Saved test"
            value={existing}
            onChange={(e) => pick(e.target.value)}
          >
            {tests.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} · {t.title}
              </option>
            ))}
          </select>
          <Button onClick={() => open(existing)}>Open saved test</Button>
          <Button variant="outline" onClick={saved}>
            View suite
          </Button>
        </div>
      </section>
      {!data ? (
        <p role="status">{catalog.error?.message ?? "Opening projects…"}</p>
      ) : (
        <div className="projectGrid">
          <aside className="panel pad">
            <h2>
              <FolderOpen />
              Projects
            </h2>
            {data.projects.map((v) => (
              <button
                className="projectLink"
                key={v.project.id}
                aria-pressed={view?.project.id === v.project.id}
                onClick={() => set(v.project.id)}
              >
                {v.project.name}
                <small>
                  {v.project.connection.name} · {v.editions.length} suite{" "}
                  {v.editions.length === 1 ? "revision" : "revisions"}
                </small>
              </button>
            ))}
            <Button variant="outline" onClick={() => set("new")}>
              <Plus />
              New project
            </Button>
          </aside>
          {view ? (
            <Workspace
              key={view.project.id}
              view={view}
              objective={data.objectives.find(
                (o) => o.id === view.project.objective,
              )}
              refresh={refresh}
              compare={compare}
              open={open}
            />
          ) : (
            <section className="panel pad">
              <h2>New testing project</h2>
              <p>
                <b>Credential-free walkthrough</b> · Choose a sample, check the
                connection, then open the teaching draft in the Oracle. After
                approval, compare networks in offline simulation.
              </p>
              <p>
                Choose an evaluation objective and a registered agent under
                test. The sample starts with fresh synthetic data for every
                request.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (name.trim() && objective && !create.isPending)
                    create.mutate();
                }}
              >
                <label>
                  Project name
                  <input
                    value={name}
                    required
                    maxLength={60}
                    onChange={(e) => rename(e.target.value)}
                  />
                </label>
                <label>
                  Agent under test
                  <select
                    value={connection}
                    onChange={(e) => {
                      choose(e.target.value);
                      rename(e.target.selectedOptions[0].label);
                    }}
                  >
                    {data.connections.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Testing objective
                  <select
                    value={objective?.id}
                    onChange={(e) => chooseObjective(e.target.value)}
                  >
                    {objectives.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                {c && <Capabilities c={c} />}
                <Button
                  type="submit"
                  disabled={!name.trim() || create.isPending}
                >
                  {create.isPending ? "Creating…" : "Create project"}
                </Button>
                {create.error && <p role="alert">{create.error.message}</p>}
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
