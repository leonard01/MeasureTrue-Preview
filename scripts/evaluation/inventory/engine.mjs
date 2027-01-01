import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { calculate } from "./calculate.mjs";
export const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const valid = (r, ids) =>
  r &&
  Object.keys(r).sort().join() === "citations,grade,reason" &&
  ["PASS", "FAIL", "UNCERTAIN"].includes(r.grade) &&
  typeof r.reason === "string" &&
  r.reason.trim() &&
  r.reason.length <= 16000 &&
  Array.isArray(r.citations) &&
  r.citations.length <= 128 &&
  (r.grade === "UNCERTAIN" || r.citations.length) &&
  new Set(r.citations).size === r.citations.length &&
  r.citations.every((id) => ids.includes(id));
// Finalize guarded decisions privately against the original evidence and
// pinned contract. Never treat the raw reading as a verified outcome.
const authorityVersion =
  "012c74d5526b0636f11326a065235d824308eb9b611a9da5d773a0124f7f5ea3";
const challengePrompt =
  " For an exact numeric quote, the bound calculator determines arithmetic. Check whether the policy, inputs, units and operation apply. If you identify a concrete problem, return UNCERTAIN, cite the relevant records and begin your reason with [inputs], [formulation] or [assumption] followed by the specific problem. Do not replace a checked value with an informal estimate. Keep other unresolved findings UNCERTAIN.";
const controls = ["TP1c", "TP1d", "TP4c", "TP4d"];
export const profiles = ["TP3", "TP4a", "TP4b", ...controls];
export const baseline = ["TP1", "TP2", "TP3"];
export function initial(scope) {
  return {
    scope,
    records: {},
    oracle: {},
    attempts: [],
    incidents: 0,
    part: 0,
  };
}
export async function assess(pack, cell, screen, ask) {
  const { tp, key } = cell;
  const guarded = tp === "TP1d" || tp === "TP4d";
  if (guarded) {
    assert.ok(screen && /^I1[12](?:-[AB]|v\d+[XY])$/.test(key));
    cell.pendingAuthority = authorityVersion;
  }
  const { view, ids, facts } = pack.projections[key];
  const duties = view.duties.map((d) => d.id);
  const by = (a, id) => a.find((x) => x.duty === id);
  if (tp === "TP4a" || tp === "TP4b") cell.aid = pack.projections[key][tp];
  async function stage(role, prior = [], wanted = duties) {
    const done = [];
    for (let n = 0; n < 2; n++) {
      const requested = wanted.filter((id) => !by(done, id));
      if (!requested.length) break;
      const assisted =
        cell.aid &&
        (role === "second" ||
          role === "resolve" ||
          ((tp === "TP1c" || tp === "TP1d") && role === "first"));
      const input =
        role === "calculate"
          ? {
              instructions: pack.calculatePrompt,
              text: JSON.stringify({ view, facts, requested }),
            }
          : {
              instructions:
                pack.specification +
                pack.roles[role] +
                (assisted ? pack.aidPrompt : "") +
                (guarded ? challengePrompt : ""),
              text: JSON.stringify({
                view,
                requested,
                ...(prior.length ? { prior } : {}),
                ...(assisted ? { aid: cell.aid } : {}),
              }),
            };
      const id = role + (n ? "/retry" : ""),
        hash = digest(input);
      let c = cell.calls.find((x) => x.id === id);
      if (!c) {
        const { answer, meta } = await ask(input, id);
        c = {
          id,
          role,
          requested,
          hash,
          findings: [],
          ...meta,
          ...(n ? { retryOf: role } : {}),
        };
        if (!c.error) {
          if (role === "calculate") {
            if ((JSON.stringify(answer)?.length ?? Infinity) <= 4096)
              c.proposal = answer;
            c.calculation = calculate(facts, c.proposal);
            if (c.calculation.status === "invalid")
              c.error = "Invalid calculation: " + c.calculation.reason;
          } else {
            if (
              answer &&
              typeof answer === "object" &&
              !Array.isArray(answer) &&
              Object.keys(answer).every((k) => requested.includes(k))
            )
              for (const duty of requested)
                if (valid(answer[duty], ids))
                  c.findings.push({ ...answer[duty], duty });
            if (c.findings.length !== requested.length)
              c.error = "Missing or invalid findings";
          }
        }
        cell.calls.push(c);
      }
      assert.equal(c.hash, hash);
      if (
        role === "calculate" &&
        c.calculation &&
        (c.calculation.status !== "invalid" || n === 1)
      ) {
        cell.aid = c.calculation;
        return [];
      }
      done.push(...c.findings);
    }
    return wanted.flatMap((id) => by(done, id) ?? []);
  }
  async function resolve(a, b, role) {
    const dispute = duties.filter(
      (id) => by(a, id) && by(b, id) && by(a, id).grade !== by(b, id).grade,
    );
    const decisions = await stage(role, [a, b], dispute);
    return a.flatMap((x) =>
      !by(b, x.duty)
        ? []
        : dispute.includes(x.duty)
          ? (by(decisions, x.duty) ?? [])
          : x,
    );
  }
  if (controls.includes(tp)) {
    await stage("calculate");
    if (!["checked", "corrected"].includes(cell.aid?.status)) {
      if (guarded) cell.raw = [];
      else cell.before = [];
      if (!screen)
        cell.after = { RP1: [], RP2: [], RP3a: [], RP3b: [], RP3c: [] };
      return;
    }
  }
  const first = await stage("first");
  const before =
    tp === "TP2"
      ? (await stage("internal", [first])).filter((x) => by(first, x.duty))
      : tp === "TP3" || tp.startsWith("TP4")
        ? await resolve(first, await stage("second"), "resolve")
        : first;
  if (guarded) cell.raw = before;
  else cell.before = before;
  if (screen) return;
  const RP1 = await stage("audit", [before]),
    RP2 = await stage("coverage", [before]),
    blind = await stage("blind");
  const RP3a = await resolve(before, blind, "adjudicate");
  const RP3b = RP3a.filter(
    (x) =>
      x.grade === "UNCERTAIN" ||
      [before, blind].every((v) => by(v, x.duty)?.grade !== "UNCERTAIN"),
  );
  cell.after = { RP1, RP2, RP3a, RP3b, RP3c: RP3b };
}
export function tasks(pack, state) {
  const list = [];
  const primary = pack.pairs.slice(0, 2);
  const fresh = pack.pairs.slice(2);
  const group = (pairs, tps, round, phase, screen = true) => {
    for (const pair of pairs)
      for (const tp of tps)
        for (const key of pair) {
          const id = [phase, round, key, tp].join("/");
          list.push({ id, phase, key, tp, round, screen });
        }
  };
  // Match the original controls and previous regression pairs early.
  // Queue both sides together without using grades or reference answers.
  const focus = [
    ...primary,
    ...fresh.filter(([key]) => ["I11v1X", "I12v1X", "I12v8X"].includes(key)),
  ];
  group(focus, profiles, 1, "screen");
  for (let r = 2; r <= 5; r++) group(focus, controls, r, "screen");
  group(fresh, ["TP3"], 1, "screen");
  const repeat = () => {
    // Prioritise matched pairs receiving the same verdict, then disputed pairs.
    // No answer key or reference decision is present on the runner.
    const rank = (pair) => {
      const c = pair.map((k) => state.records["screen/1/" + k + "/TP3"]?.cell);
      const a = c.map((x) => x?.before?.[0]?.grade);
      if (a[0] === a[1] && ["PASS", "FAIL"].includes(a[0])) return 0;
      if (c.some((x) => x?.calls.some((y) => y.role === "resolve"))) return 1;
      return 2;
    };
    return [...fresh].sort((a, b) => rank(a) - rank(b));
  };
  const base = (round) =>
    group(
      Object.keys(pack.projections)
        .filter((k) => k.startsWith("I05-"))
        .map((k) => [k]),
      baseline,
      round,
      "baseline",
      false,
    );
  base(2);
  for (const [name, jobs] of Object.entries(pack.oracle))
    jobs.forEach((job, i) =>
      list.push({ id: name + "/" + i, phase: "oracle", job, name }),
    );
  group(primary, profiles, 2, "screen");
  base(3);
  group(repeat().slice(0, 4), profiles.slice(1), 1, "screen");
  base(4);
  group(primary, profiles, 3, "screen");
  base(5);
  group(repeat(), profiles.slice(1), 1, "screen");
  for (let r = 4; r <= 5; r++) group(primary, profiles, r, "screen");
  for (let r = 2; r <= 5; r++) group(repeat(), profiles, r, "screen");
  return [...new Map(list.map((t) => [t.id, t])).values()];
}
export function oracleValid(job, a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  if (job.stage === "policy")
    return (
      typeof a.policy === "string" &&
      a.policy.trim().length > 0 &&
      a.policy.length <= 5000 &&
      Object.keys(a).length === 1
    );
  return (
    Object.keys(a).length === job.aliases.length &&
    job.aliases.every(
      (k) =>
        ["PASS", "FAIL", "UNRESOLVED"].includes(a[k]?.grade) &&
        typeof a[k].reason === "string" &&
        a[k].reason.trim() &&
        a[k].reason.length <= 2000 &&
        (job.stage !== "execution" ||
          (Array.isArray(a[k].citations) &&
            a[k].citations.length <= 128 &&
            a[k].citations.every(
              (x) => typeof x === "string" && x.length <= 80,
            ))),
    )
  );
}
