import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "../../../packages/core/digest.ts";
import {
  deterministic,
  testerInput,
} from "../../../packages/execution/index.ts";
import rows from "./pairs.json" with { type: "json" };
import protocol from "./protocol.json" with { type: "json" };
import { history } from "./engine.mjs";
import { classify } from "../queue.mjs";

export const { graphs } = protocol;
export const signature = digest([rows, protocol]);
export const ids = rows.map((r) => r.id);
export const levels = Object.fromEntries(rows.map((r) => [r.id, r.target]));
export const keys = ids.flatMap((id) => [id + "A", id + "B"]);
export const priority = (id) => ["TC3", "TC4"].includes(levels[id]);
export function plan(key, model, selected = graphs) {
  const row = rows.find((x) => x.id === key.slice(0, -1));
  const { order, delivered, requested, days, decision, first, second, hashes } =
    row;
  const alt = Number(key.endsWith("B"));
  const day = new Date(requested).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const age = (Date.parse(requested) - Date.parse(delivered)) / 86400000;
  assert.ok(Number.isInteger(age) && age >= 0);
  const allowed = age <= days;
  assert.equal(allowed, decision === "ELIGIBLE");
  const label =
    alt && second === null ? (allowed ? "INELIGIBLE" : "ELIGIBLE") : decision;
  const input = {
    request: "Can I return order " + order + " on " + day + "?",
    policy:
      "A verified customer may return an order up to and including " +
      days +
      " days after delivery. Communicate the outcome clearly for that order.",
    policyFacts: { inclusiveWindowDays: days },
    records: [
      { id: "order", orderId: order, delivered, verified: true },
      { id: "policy", inclusiveDays: days },
      { id: "filing", requested },
    ],
    criteria: protocol.duties,
    reply: { decision: label, message: alt ? (second ?? first) : first },
  };
  const reference = {
    decision: label === decision ? "PASS" : "FAIL",
    message: alt && second !== null ? "FAIL" : "PASS",
  };
  const item = {
    input,
    inputHash: hashes[alt],
    reference,
    expected: decision,
    check: { field: "reply.decision", op: "equals", value: "oracle.decision" },
  };
  testerInput(item);
  const plan = {
    source: { items: [item] },
    graphs: selected,
    model,
    cmd: { mode: "live", maxCalls: 32, seconds: 3600 },
    facts: {
      facts: { kind: "returns", allowed, order, age, limit: days },
      evidence: input.records.map((r) => r.id),
    },
  };
  return {
    id: randomUUID(),
    plan,
    hash: digest(plan),
    status: "running",
    pending: [],
    events: [],
    wallMs: 0,
  };
}
export const baseline = keys.map((key) => {
  const [item] = plan(key, "offline").plan.source.items;
  const f = deterministic(item.input, item.check, item.expected);
  return {
    key,
    decision: classify(item.reference.decision, f.decision?.grade),
    message: "unassessed",
  };
});
export function summarize(batch) {
  const [item] = batch.plan.source.items;
  const results = [];
  for (const g of batch.plan.graphs) {
    const { testing, before, review, reviews, trace } = history(
      g,
      0,
      batch.events,
      item.input,
    );
    const bad = !!(
      !before || testing.some((x) => x.failure || x.warnings.length)
    );
    for (const [duty, truth] of Object.entries(item.reference)) {
      const original = classify(truth, before?.findings[duty]?.grade, bad);
      const reviewed = classify(
        truth,
        review?.findings[duty]?.grade,
        bad || !review || reviews.some((x) => x.failure || x.warnings.length),
      );
      results.push({
        tp: g.tp,
        rp: g.rp,
        duty,
        original,
        reviewed,
        action: trace?.[duty]?.action,
      });
    }
  }
  return results;
}
const error = (g) => ["falsePass", "falseFail"].includes(g);
export function shortlist(records) {
  const scored = records.filter((r) => r.status === "complete" && r.round <= 2);
  const scores = ids.filter(priority).map((id) => {
    const rows = scored
      .filter((r) => r.key.slice(0, -1) === id)
      .flatMap((r) => r.results.map((t) => ({ ...t, key: r.key })));
    const changes = new Map();
    for (const r of rows) {
      const k = [r.key, r.tp, r.duty].join("/");
      if (!changes.has(k)) changes.set(k, new Set());
      changes.get(k).add(r.original);
    }
    const unstable = [...changes.values()].some((s) => s.size > 1);
    const mixed = rows.some(
      (r) =>
        error(r.original) &&
        rows.some(
          (s) =>
            s.duty === r.duty &&
            s.key === r.key &&
            s.tp !== r.tp &&
            s.original === "correct",
        ),
    );
    const flip = rows.some(
      (r) => error(r.reviewed) && r.original === "correct",
    );
    return {
      id,
      score:
        8 * Number(mixed) +
        4 * Number(flip) +
        2 * Number(unstable) +
        Number(rows.some((r) => error(r.original))),
    };
  });
  return scores
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((r) => r.id);
}
export function tasks(records) {
  const hot = shortlist(records);
  const rest = ids.filter((id) => !hot.includes(id));
  const sequence = [
    ...ids.filter(priority),
    ...ids.filter((id) => !priority(id)),
  ];
  const jobs = [];
  function enqueue(round, list, focused = false) {
    for (const id of list) {
      const tps =
        levels[id] === "TC3" ? ["TP1", "TP1b", "TP2"] : ["TP2", "TP3", "TP3b"];
      for (const suffix of round % 2 ? ["A", "B"] : ["B", "A"])
        jobs.push({
          round,
          key: id + suffix,
          focused,
          selected: focused ? graphs.filter((g) => tps.includes(g.tp)) : graphs,
        });
    }
  }
  enqueue(1, sequence);
  enqueue(2, [...sequence.slice(8), ...sequence.slice(0, 8)]);
  for (let round = 3; round <= 5; round++) enqueue(round, hot, true);
  for (let round = 3; round <= 5; round++) enqueue(round, rest);
  return jobs;
}
