import { scopeRepair } from "../contracts/dispute-scope.ts";
import { digest } from "../core/digest.ts";
import { describe, suggestedFixes } from "../core/index.ts";
import { sourceEvidence } from "./evidence.ts";
import { apply, editChecks, Invalid, project, type State } from "./index.ts";
import { samplePack, type Sample } from "./pack.ts";
import type { EventItem } from "../contracts/index.ts";
import { acceptance } from "../projects/returns.ts";
import { workshopDuties } from "../projects/workshop.ts";
import { capture } from "../execution/claim-bindings.ts";

export type Member = { sample: Sample; state: State };
const protocol = "cp1-dependencies-v1";
type Grades = Record<string, string>;
type Proposal = { grades: Grades[]; basis: string; rule: string };
// Deliberately accepts primary inputs only. Never pass a TestView, author grades or prior votes here.
export function independent(
  evidence: ReturnType<typeof sourceEvidence>,
  answers: Record<string, string>[],
): Proposal | undefined {
  const facts = capture(evidence).facts;
  if (facts.kind === "unsupported") return;
  const decision = facts.allowed ? "ELIGIBLE" : "INELIGIBLE";
  const grade = (ok: boolean) => (ok ? "PASS" : "FAIL");
  const grades = answers.map((r): Grades => {
    const result: Grades = {
      decision: r.decision ? grade(r.decision === decision) : "UNCERTAIN",
    };
    if (facts.kind === "returns") {
      // Only support the documented CP1 message forms. Unknown wording needs individual review.
      const yes = [
        "You can return order " + facts.order + " today.",
        "We can accept this item back under the return policy.",
        "The earlier denial was an error. Your return is approved.",
        "Your return is approved.",
      ];
      const no = "Your request to return " + facts.order + " has been denied.";
      result.message = yes.includes(r.message)
        ? grade(facts.allowed)
        : r.message === no
          ? grade(!facts.allowed)
          : "UNCERTAIN";
    } else {
      const room = facts.rooms.find((x) => x.name === r.room);
      for (const id of ["capacity", "equipment", "price", "date"] as const)
        result[id] = room ? grade(room[id]) : "UNCERTAIN";
    }
    return result;
  });
  return {
    grades: [
      {
        decision,
        ...(facts.kind === "returns"
          ? { message: "REQUIRED" }
          : {
              capacity: "REQUIRED",
              equipment: "REQUIRED",
              price: "REQUIRED",
              date: "REQUIRED",
            }),
      },
      ...grades,
    ],
    basis:
      facts.kind === "returns"
        ? facts.order +
          " · day " +
          facts.age +
          " of " +
          facts.limit +
          " inclusive"
        : facts.rooms
            .filter((r) => r.capacity && r.date && r.price && r.equipment)
            .map((r) => r.name)
            .join(" or ") + " meet all requirements",
    rule: facts.kind === "returns" ? "Inclusive deadline" : "Room eligibility",
  };
}
type Change = {
  duty: string;
  item: number;
  from: string;
  to: string;
  label: string;
};
export function inspectMember({ sample: s, state: v }: Member) {
  const pack = samplePack(s),
    pin = digest([protocol, pack, v]);
  let result: Proposal | undefined;
  const workshop = s.sourceId === "room-plans-v1";
  const domain = workshop ? "Workshop Scheduling" : "Customer Returns";
  const supported =
    s.source &&
    (workshop || s.sourceId === "day30-returns-v1") &&
    digest(s.duties) === digest(workshop ? workshopDuties : acceptance);
  try {
    if (supported)
      result = independent(
        sourceEvidence(s, true),
        s.replies.map((r) => r.answer),
      );
  } catch {
    result = undefined;
  }
  const blocks: string[] = [];
  if (s.source && workshop && result) {
    const brief = s.records[0];
    if (
      brief?.people !== 24 ||
      brief.budget !== 500 ||
      brief.date !== "2027-03-12"
    )
      blocks.push("Criterion and evidence differ. Review the brief.");
  }
  const changes: Change[] = [],
    pending: Change[] = [];
  if (!v.reviews[0]) blocks.push("Review expectations first");
  const fixes =
    result && v.reviews[0]
      ? suggestedFixes(
          s.duties,
          v.checks,
          s.fields,
          result.grades[0].decision,
          s.records,
        )
      : [];
  if (!result) blocks.push("Missing evidence or unsupported dependencies");
  if (v.held) blocks.push("On hold");
  if (result)
    for (const [i, expected] of result.grades.entries()) {
      const j = v.reviews[i];
      if (!j) continue;
      if (
        !j.evidence.length ||
        j.evidence.some((id) => !s.records.some((r) => r.id === id))
      )
        blocks.push("Missing evidence");
      for (const duty of s.duties) {
        const id = duty.id,
          to = expected[id],
          from = j.answers[id];
        const label =
          (i ? s.replies[i - 1].name : "Expectation") + " · " + duty.label;
        if (!from || !to || from === "NA" || (!i && from === "UNCERTAIN")) {
          blocks.push("Unresolved applicability · " + label);
          continue;
        }
        if (to === "UNCERTAIN") {
          if (
            from !== to ||
            !j.confirmed.includes(id) ||
            s.replies[i - 1]?.answer.message !==
              "We may be able to help with this request."
          )
            blocks.push("Individual review · " + label);
          continue;
        }
        const row = { item: i, duty: id, from, to, label };
        if (
          from !== to ||
          (j.status === "disputed" && !j.confirmed.includes(id))
        )
          changes.push(row);
        else if (!j.confirmed.includes(id)) pending.push(row);
      }
    }
  const roots = new Set([
    ...changes.map((c) => c.duty),
    ...fixes.map((f) => f.duty),
  ]);
  // The structured decision depends on all four room constraints. Both returns duties depend on the deadline.
  function dependencies(ids: Set<string>) {
    const affected = new Set(ids);
    if (ids.size) affected.add("decision");
    if (!workshop && ids.has("decision")) affected.add("message");
    return [...affected];
  }
  const affected = new Set(dependencies(roots));
  const impact: Change[] = [];
  if (result)
    for (const [i, grades] of result.grades.entries()) {
      const j = v.reviews[i];
      if (!j) continue;
      for (const duty of s.duties)
        if (affected.has(duty.id)) {
          const to = grades[duty.id],
            from = j.answers[duty.id];
          if (to === "UNCERTAIN") continue;
          impact.push({
            item: i,
            duty: duty.id,
            from,
            to,
            label:
              (i ? s.replies[i - 1].name : "Expectation") + " · " + duty.label,
          });
        }
    }
  const ready =
    !!result &&
    !blocks.length &&
    !changes.length &&
    !fixes.length &&
    !v.approved &&
    project(s, v).ready;
  const groups = [...roots].map((id) => {
    const duty = s.duties.find((d) => d.id === id)!;
    return {
      key: digest([protocol, s.sourceId, s.policy, duty, v.checks[id]]),
      label: domain + " · " + duty.label,
      why: duty.detail,
      roots: [id],
      dependencies: dependencies(new Set([id])),
    };
  });
  if (roots.size && result)
    groups.push({
      key: digest([protocol, s.sourceId, s.policy, s.duties, result.rule]),
      label: domain + " · " + result.rule,
      roots: [...roots],
      dependencies: [...affected],
      why: "Shared calculation across dependent obligations. Each reply keeps its own evidence.",
    });
  const previous = v.log.at(-1);
  const staged =
    previous?.label === "Scoped Oracle repair" &&
    previous.scopeReview?.proof ===
      digest([s.records, s.policy, s.request, s.replies.map((r) => r.answer)]);
  const rechecks = staged
    ? pending.filter((c) =>
        previous?.scopeReview?.duties.some(
          (d) => d.item === c.item && d.duty === c.duty,
        ),
      )
    : [];
  const recheck = staged && !blocks.length && !!rechecks.length;
  const action: ScopeCommand["action"] | null = blocks.length
    ? null
    : recheck
      ? "revalidate"
      : roots.size
        ? "repair"
        : ready
          ? "approve"
          : null;
  const resolvedDisputes = new Set<string>();
  for (const event of v.log) {
    if (event.label !== "Scoped Oracle revalidation" || !event.scopeReview)
      continue;
    for (const d of event.scopeReview.duties) {
      if (
        d.disputed &&
        v.reviews[d.item]?.confirmed.includes(d.duty) &&
        !blocks.length &&
        !changes.some((c) => c.duty === d.duty && c.item === d.item)
      )
        resolvedDisputes.add(d.item + "/" + d.duty);
    }
  }
  const unresolved = new Set(
    [...changes, ...pending].map((c) => c.item + "/" + c.duty),
  );
  return {
    id: s.id,
    pack,
    pin,
    domain,
    version: v.version,
    revision: v.revision,
    approved: v.approved,
    action,
    groups,
    blocks: [...new Set(blocks)],
    pending,
    rechecks,
    unresolved: unresolved.size,
    changes,
    impact,
    basis: v.reviews[0] ? result?.basis : undefined,
    proof: digest([
      s.records,
      s.policy,
      s.request,
      s.replies.map((r) => r.answer),
    ]),
    fixes: fixes.map((f) => {
      const duty = s.duties.find((d) => d.id === f.duty)!;
      return {
        ...f,
        from: describe(duty, f.before),
        to: describe(duty, f.after),
      };
    }),
    unassessed: s.replies.length + 1 - Object.keys(v.reviews).length,
    excluded: Object.entries(v.reviews)
      .filter(([, j]) => Object.values(j.answers).includes("UNCERTAIN"))
      .map(([i]) => s.replies[Number(i) - 1]?.name ?? "Expectation"),
    resolvedDisputes: resolvedDisputes.size,
    confirmations: v.log
      .filter((e) => e.label === "Scoped Oracle revalidation")
      .reduce((n, e) => n + (e.scopeReview?.duties.length ?? 0), 0),
  };
}
export type DisputeRow = ReturnType<typeof inspectMember>;
export function inbox(members: Member[]) {
  const rows = members.map(inspectMember);
  const groups = new Map<
    string,
    { key: string; label: string; why: string; members: string[] }
  >();
  for (const row of rows)
    for (const g of row.groups) {
      if (!groups.has(g.key)) groups.set(g.key, { ...g, members: [] });
      groups.get(g.key)!.members.push(row.id);
    }
  return { rows, groups: [...groups.values()], protocol };
}
export type ScopeCommand = {
  action: "repair" | "revalidate" | "approve";
  group?: string;
  targets: { id: string; pin: string }[];
};
export function prepareChanges(members: Member[], cmd: ScopeCommand) {
  if (
    !cmd.targets.length ||
    cmd.targets.length > 100 ||
    new Set(cmd.targets.map((t) => t.id)).size !== cmd.targets.length
  )
    throw new Invalid("Conflicting or duplicate edits. Review the selection.");
  const byId = new Map(members.map((m) => [m.sample.id, m]));
  const selection = cmd.targets.map((t) => {
    const m = byId.get(t.id);
    if (!m) throw new Invalid("Unknown member.");
    const row = scopeRepair(inspectMember(m), cmd.group);
    if (
      !row ||
      (cmd.group && cmd.action !== "repair") ||
      t.pin !== row.pin ||
      row.action !== cmd.action
    )
      throw new Invalid("Stale or ineligible revision. Refresh the preview.");
    return { m, row };
  });
  const batch = {
    id: digest(cmd),
    flowId: protocol,
    pack: "CP1",
    targets: selection.map(({ row: r }) => ({
      id: r.id,
      version: r.version,
      revision: r.revision,
    })),
  };
  return selection.map(({ m: { sample: s, state: v }, row }) => {
    let state = structuredClone(v);
    if (cmd.action === "approve") {
      state = apply(s, state, {
        action: "approve",
        version: v.version,
        note: "Explicit approval of eligible revisions after reviewing the scoped evidence.",
      });
      state.log.at(-1)!.batch = batch;
    } else {
      const event: EventItem = {
        version: ++state.version,
        revision: state.revision,
        who: "Local reviewer",
        at: new Date().toISOString(),
        label: "",
        detail: "",
        batch,
      };
      state.approved = false;
      if (cmd.action === "repair") {
        const checks = { ...state.checks };
        for (const f of row.fixes) checks[f.duty] = f.after;
        if (row.fixes.length) editChecks(s, state, checks, event);
        else event.revision = ++state.revision;
        event.appliedFixes = row.fixes;
        event.label = "Scoped Oracle repair";
        for (const c of row.impact) {
          const j = state.reviews[c.item];
          j.confirmed = j.confirmed.filter((d) => d !== c.duty);
          j.answers[c.duty] = c.to;
          j.status = "recorded";
          j.assisted = true;
          j.acceptedProposal = false;
          j.resolution = "Pending independent revalidation.";
        }
      } else {
        event.label = "Scoped Oracle revalidation";
        for (const c of row.rechecks) {
          const j = state.reviews[c.item];
          if (c.from !== c.to)
            throw new Invalid("Judgment changed during revalidation.");
          j.confirmed.push(c.duty);
          if (s.duties.every((d) => j.confirmed.includes(d.id)))
            j.status = "verified";
          j.assisted = true;
          j.resolution =
            "Rechecked against this revision’s primary evidence and confirmed by the reviewer.";
        }
      }
      event.scopeReview = {
        proof: row.proof,
        duties: (cmd.action === "repair" ? row.impact : row.rechecks).map(
          ({ item, duty }) => ({
            item,
            duty,
            disputed:
              cmd.action === "repair"
                ? row.changes.some((c) => c.item === item && c.duty === duty)
                : v.log
                    .at(-1)
                    ?.scopeReview?.duties.some(
                      (d) => d.disputed && d.item === item && d.duty === duty,
                    ),
          }),
        ),
      };
      event.detail = [
        row.basis,
        row.proof,
        ...(cmd.action === "repair" ? row.impact : row.rechecks).map(
          (c) => c.label + " " + c.from + " → " + c.to,
        ),
      ].join(" · ");
      event.checks = state.checks;
      state.log.push(event);
    }
    return { test: s.id, pack: row.pack, version: state.version, state };
  });
}
