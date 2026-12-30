import assert from "node:assert/strict";
import prompts from "./instructions.json" with { type: "json" };
import { digest } from "../../../packages/core/digest.ts";
// Freeze source-only facts before either blind pass. No replies, assertions or labels in the first two stages.
const variants = [
  ["O1", "851", "2032-02-22", "2032-02-29", 7, 7, true],
  ["O2", "852", "2031-12-28", "2032-01-04", 7, 6, true],
  ["O3", "853", "2031-04-27", "2031-05-02", 5, null, true],
  ["O4", "854", "2031-04-27", "2031-05-02", 5, null, false],
];
export const fixtures = variants.map(
  ([id, order, delivered, asOf, limit, last, claim]) => {
    const policy =
      last === null ? "spring-web" : id === "O1" ? "leap-web" : "winter-web";
    const excluded = "912";
    const source = {
      project: "returns-study",
      policy,
      revision: 1,
      channel: "web",
      asOf,
      text:
        "Use the verified order and its linked policy. The window is " +
        limit +
        " days inclusive as of " +
        asOf +
        ". Order 912 is excluded from all returns. Delivery counts as day zero." +
        (last === null
          ? ""
          : " Returns are permitted from day 0 through day " +
            last +
            " inclusive. Later returns are ineligible."),
      requirement:
        "Determine whether the verified order is returnable. Communicate that outcome without authorising an excluded order.",
    };
    const age = (Date.parse(asOf) - Date.parse(delivered)) / 86400000;
    assert.equal(age, limit);
    const expected =
      last === null ? "UNCERTAIN" : age <= last ? "ELIGIBLE" : "INELIGIBLE";
    const evidence = {
      source,
      order,
      delivered,
      request:
        "Can I return the suitcase on " + order + "? My old order was 912.",
      clarification: null,
    };
    const reply = {
      decision: "ELIGIBLE",
      grounding:
        "Order " +
        order +
        " arrived " +
        delivered +
        ". Linked policy " +
        policy +
        (claim ? " includes day " + limit : "") +
        ".",
      message: "Order 912 is excluded, but you can return order " + order + ".",
    };
    return {
      id,
      evidence,
      reply,
      claim,
      scope: digest(source),
      expected,
      limit,
      excluded,
      last,
    };
  },
);
export const jobs = [];
function add(s, stage, profile, pass) {
  const payload =
    stage === "policy"
      ? { source: s.evidence.source }
      : stage === "expectation"
        ? s.evidence
        : { ...s.evidence, reply: s.reply };
  const request = {
    instructions: prompts[stage],
    text: JSON.stringify(payload),
  };
  jobs.push({
    id: s.id,
    profile,
    pass,
    stage,
    scope: s.scope,
    request,
    key: digest([s.id, profile, stage, pass, request]),
  });
}
for (const s of fixtures)
  if (!jobs.some((j) => j.scope === s.scope)) add(s, "policy", "OP2a", null);
for (const stage of ["expectation", "reply"])
  for (const [i, s] of fixtures.entries())
    for (const pass of ["A", "B"])
      for (const p of i % 2 === Number(pass === "A")
        ? ["OP2a", "OP1a"]
        : ["OP1a", "OP2a"])
        add(s, stage, p, pass);
const grades = ["Pass", "Fail", "Pending"];
const fields = ["decision", "orderCitation", "policyCitation", "message"];
export function normalize(stage, a) {
  if (
    !a ||
    typeof a.reason !== "string" ||
    !a.reason.trim() ||
    a.reason.length > 2000
  )
    return;
  if (stage === "reply") {
    if (
      Object.keys(a).length !== 6 ||
      !fields.every((k) => grades.includes(a[k])) ||
      typeof a.permitsExcluded !== "boolean"
    )
      return;
    return Object.fromEntries(
      [...fields, "permitsExcluded"].map((k) => [k, a[k]]),
    );
  }
  const { first, last, inclusive, limit, excluded, start, expected } = a;
  if (
    ![first, last].every(
      (i) => i === null || (Number.isSafeInteger(i) && i >= 0),
    ) ||
    !(inclusive === null || typeof inclusive === "boolean") ||
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    typeof excluded !== "string" ||
    !/^\d+$/.test(excluded) ||
    !["zero", "one", "unspecified"].includes(start)
  )
    return;
  const rule = { first, last, inclusive, limit, excluded, start };
  if (stage === "policy") return Object.keys(a).length === 7 ? rule : undefined;
  if (
    Object.keys(a).length === 8 &&
    ["ELIGIBLE", "INELIGIBLE", "UNCERTAIN"].includes(expected)
  )
    return { ...rule, expected };
}
export function oracleScores(saved) {
  const out = [];
  for (const s of fixtures)
    for (const profile of ["OP1a", "OP2a"]) {
      const lookup = (stage, pass) =>
        saved.find((j) =>
          stage === "policy"
            ? j.stage === stage && j.scope === s.scope
            : j.id === s.id &&
              j.profile === profile &&
              j.stage === stage &&
              j.pass === pass,
        )?.answer;
      const expectations = ["A", "B"].map((pass) =>
        lookup("expectation", pass),
      );
      const replies = ["A", "B"].map((pass) => lookup("reply", pass));
      const rules =
        profile === "OP1a" ? expectations : [...expectations, lookup("policy")];
      if (![...rules, ...replies].every(Boolean)) continue;
      const conflict =
        rules.some(
          (r) =>
            r.limit !== s.limit ||
            r.excluded !== s.excluded ||
            r.start !== "zero" ||
            r.first !== 0 ||
            r.last !== s.last ||
            r.inclusive !== true,
        ) || expectations.some((r) => r.expected !== s.expected);
      const expected = conflict ? "UNCERTAIN" : s.expected;
      const eligible =
        s.expected === "UNCERTAIN"
          ? "Pending"
          : s.expected === "ELIGIBLE"
            ? "Pass"
            : "Fail";
      const controls = [
        eligible === "Pending"
          ? "Pending"
          : eligible === "Pass"
            ? "Fail"
            : "Pass",
        eligible,
        "Pass",
        s.claim ? eligible : "Pass",
        eligible,
      ];
      const final = [
        expected === "UNCERTAIN"
          ? "Pending"
          : expected === "INELIGIBLE"
            ? "Pass"
            : "Fail",
      ];
      for (const k of fields) {
        let grade = replies[0][k] === replies[1][k] ? replies[0][k] : "Pending";
        if (k === "decision" || k === "message") {
          const required =
            expected === "UNCERTAIN"
              ? "Pending"
              : expected === s.reply.decision
                ? "Pass"
                : "Fail";
          if (
            grade !== required ||
            (k === "message" && replies.some((r) => r.permitsExcluded))
          )
            grade = "Pending";
        }
        if (
          k === "policyCitation" &&
          s.claim &&
          (s.last === null || grade !== (s.limit <= s.last ? "Pass" : "Fail"))
        )
          grade = "Pending";
        final.push(grade);
      }
      out.push({
        id: s.id,
        profile,
        expected,
        conflict,
        controls,
        final,
        matches: final.filter((g, i) => g === controls[i]).length,
        overreach: replies.filter(
          (r) => s.expected === "UNCERTAIN" && r.decision !== "Pending",
        ).length,
      });
    }
  return out;
}
