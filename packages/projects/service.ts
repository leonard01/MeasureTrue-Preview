import { randomUUID } from "node:crypto";
import type { Adapter } from "../adapters/rest.ts";
import type {
  Project,
  ProjectCatalog,
  NewProject,
  Capture,
  Probe,
  SourceEnvelope,
} from "../contracts/projects.ts";
import { digest } from "../core/digest.ts";
import { Invalid, project } from "../oracle/index.ts";
import { validate, samplePack, type Sample } from "../oracle/pack.ts";
import type { openStore } from "../persistence/index.ts";
type Store = Awaited<ReturnType<typeof openStore>>;
export type Objective = {
  id: string;
  label: string;
  probe: string;
  criteria: string[];
  creator?: { version: string; create: (id: string) => Sample };
};
type Progress = (id: string) => (ok: boolean) => void;
export function savedSource(s: Sample): SourceEnvelope {
  return {
    id: s.id,
    project: "starter-workspace",
    suite: samplePack(s),
    revision: 1,
    source: { kind: "saved", version: samplePack(s) },
    objective: s.sourceId,
    criterionIds: s.duties.map((d) => d.id),
    variationIds: s.replies.map((_, i) => s.id + "-" + (i + 1)),
  };
}
export function projectService(
  store: Store,
  registrations: { adapter: Adapter; objective: Objective }[],
  start: Progress,
) {
  const db = store.projects;
  const active = new Map<string, AbortController>(),
    last = new Map<string, number>();
  const adapters = [
    ...new Map(
      registrations.map((r) => [r.adapter.connection.id, r.adapter.connection]),
    ).values(),
  ];
  async function find(id: string) {
    const p = (await db.projects()).find((p) => p.id === id);
    if (!p) throw new Invalid("Unknown project.");
    const entry = registrations.find(
      (r) =>
        r.objective.id === p.objective &&
        digest(r.adapter.connection) === digest(p.connection),
    );
    if (!entry)
      throw new Invalid("Connection version changed. Start a new project.");
    return { p, ...entry };
  }
  async function catalog(): Promise<ProjectCatalog> {
    const all = await db.projects();
    return {
      connections: adapters,
      objectives: registrations.map(({ adapter, objective }) => ({
        id: objective.id,
        label: objective.label,
        connection: adapter.connection.id,
        canGenerate: !!objective.creator,
      })),
      projects: await Promise.all(
        all.map(async (p) => ({
          project: p,
          running: active.has(p.id),
          captures: await db.captures(p.id),
          editions: await Promise.all(
            (await db.editions(p.id)).map(async ({ sample, meta }) => {
              const view = project(sample, await store.read(sample));
              return {
                ...meta,
                status: view.status,
                testRevision: view.revision,
              };
            }),
          ),
        })),
      ),
    };
  }
  async function create(cmd: NewProject) {
    const registration = registrations.find(
      (r) =>
        r.adapter.connection.id === cmd.connection &&
        r.objective.id === cmd.objective,
    );
    if (!registration)
      throw new Invalid("Select a supported connection and objective.");
    const p: Project = {
      id: randomUUID(),
      name: cmd.name.trim(),
      created: new Date().toISOString(),
      objective: cmd.objective,
      connection: registration.adapter.connection,
    };
    await db.add(p);
    return p;
  }
  async function probe(id: string) {
    const { p, adapter, objective } = await find(id);
    const { connection: c } = p,
      { limits } = c;
    const key = c.id;
    if (
      active.size > 0 ||
      Date.now() - (last.get(key) ?? 0) < limits.minIntervalMs
    )
      throw new Invalid(
        "A connection check is active or the rate limit has not reset.",
      );
    const controller = new AbortController();
    active.set(id, controller);
    last.set(key, Date.now());
    const request: Probe = {
      id: randomUUID(),
      version: c.version,
      request: objective.probe,
      readOnly: true,
      maxCostUsd: limits.maxCostUsd,
    };
    const created = new Date().toISOString(),
      began = performance.now();
    const done = start(p.name);
    const timer = setTimeout(
      () => controller.abort("timeout"),
      limits.timeoutMs,
    );
    let status: Capture["status"] = "complete",
      observation: Capture["observation"],
      problem: string | undefined;
    try {
      try {
        const stop = new Promise<never>((_, reject) =>
          controller.signal.addEventListener(
            "abort",
            () => reject(new Error("Stopped")),
            { once: true },
          ),
        );
        observation = await Promise.race([
          adapter.execute(request, controller.signal),
          stop,
        ]);
        controller.signal.throwIfAborted();
      } catch {
        observation = undefined;
        status = controller.signal.aborted
          ? controller.signal.reason === "timeout"
            ? "timeout"
            : "cancelled"
          : "failed";
        problem =
          status === "failed"
            ? "Unavailable endpoint, invalid evidence or limit exceeded. No fallback used."
            : "Check stopped. Remote delivery may be unknown. No retry sent.";
      }
      const data = {
        id: request.id,
        project: id,
        connection: c,
        created,
        request,
        elapsedMs: performance.now() - began,
        status,
        observation,
        problem,
      };
      const capture = { ...data, seal: digest(data) };
      await db.record(capture);
      done(status === "complete");
      return capture;
    } catch (err) {
      done(false);
      throw err;
    } finally {
      clearTimeout(timer);
      active.delete(id);
    }
  }
  async function generate(id: string, capture: string) {
    const { p, objective } = await find(id);
    const saved = (await db.captures(id)).find((r) => r.id === capture);
    if (!saved || saved.status !== "complete" || !objective.creator)
      throw new Invalid("Select a successful sample check for this project.");
    const prior = await db.editions(id);
    const testId = "G" + randomUUID().replaceAll("-", "").slice(0, 12);
    // Only the domain definition creates examples. A connection probe never supplies a proposed grade.
    const sample = objective.creator.create(testId);
    validate([sample]);
    if (
      sample.id !== testId ||
      !sample.source ||
      objective.criteria.some((k) => !sample.duties.some((d) => d.id === k))
    )
      throw new Invalid("Missing requirement or source.");
    const meta: SourceEnvelope = {
      id: testId,
      project: id,
      suite: "suite-" + p.id,
      revision: prior.length + 1,
      source: { kind: "generated", version: objective.creator.version },
      objective: p.objective,
      criterionIds: objective.criteria,
      variationIds: sample.replies.map((_, i) => testId + "-" + (i + 1)),
      capture,
      created: new Date().toISOString(),
    };
    await db.publishDraft({ meta, sample });
    return meta;
  }
  return {
    catalog,
    create,
    probe,
    generate,
    stop(id: string) {
      const c = active.get(id);
      if (!c) throw new Invalid("No active probe.");
      c.abort("cancelled");
      return { stopping: true };
    },
  };
}
