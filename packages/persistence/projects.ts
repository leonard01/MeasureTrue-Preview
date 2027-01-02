import type { Client } from "@libsql/client";
import type {
  Project,
  Capture,
  SourceEnvelope,
} from "../contracts/projects.ts";
import type { Sample } from "../oracle/pack.ts";
import { Invalid } from "../oracle/index.ts";
import { digest } from "../core/digest.ts";

export type Edition = { meta: SourceEnvelope; sample: Sample };
export async function projectStore(db: Client) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS project_records (id TEXT PRIMARY KEY, project TEXT NOT NULL, kind TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, seal TEXT NOT NULL)",
  );
  await db.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS project_editions ON project_records(project,seq) WHERE kind='edition'",
  );
  async function insert(
    kind: string,
    id: string,
    project: string,
    value: unknown,
    seq = 0,
  ) {
    const data = JSON.stringify(value);
    const result = await db.execute({
      sql: "INSERT OR IGNORE INTO project_records VALUES(?,?,?,?,?,?)",
      args: [
        id,
        project,
        kind,
        seq,
        data,
        digest([id, project, kind, seq, data]),
      ],
    });
    if (!result.rowsAffected)
      throw new Invalid("Project changed. Refresh before continuing.");
  }
  async function list<T>(
    kind: string,
    project?: string,
    id?: string,
  ): Promise<T[]> {
    const records = await db.execute({
      sql: "SELECT * FROM project_records WHERE kind=? AND (? IS NULL OR project=?) AND (? IS NULL OR id=?) ORDER BY rowid DESC",
      args: [kind, project ?? null, project ?? null, id ?? null, id ?? null],
    });
    return records.rows.map((r) => {
      if (r.seal !== digest([r.id, r.project, r.kind, r.seq, r.data]))
        throw new Invalid("Project record changed.");
      return JSON.parse(String(r.data)) as T;
    });
  }
  return {
    projects: () => list<Project>("project"),
    add: (p: Project) => insert("project", p.id, p.id, p),
    captures: (id: string) => list<Capture>("capture", id),
    record: (c: Capture) => insert("capture", c.id, c.project, c),
    editions: (project: string) => list<Edition>("edition", project),
    publishDraft: (e: Edition) =>
      insert("edition", e.meta.id, e.meta.project, e, e.meta.revision),
    sample: async (id: string) =>
      (await list<Edition>("edition", undefined, id))[0]?.sample,
    source: async (id: string) =>
      (await list<Edition>("edition", undefined, id))[0]?.meta,
    samples: async () => (await list<Edition>("edition")).map((e) => e.sample),
  };
}
