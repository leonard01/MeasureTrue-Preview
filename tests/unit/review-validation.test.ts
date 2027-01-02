import { it, expect } from "vitest";
import { digest } from "../../packages/core/digest.ts";
import { type Evidence, validate } from "../../packages/execution/index.ts";
import {
  executeMatrix,
  history,
  verifyBatch,
  type Batch,
} from "../../packages/execution/matrix.ts";
import { capture } from "../../packages/execution/claim-bindings.ts";
import { wordingRequest } from "../../packages/execution/wording.ts";
import { networks } from "../../packages/execution/networks.ts";
import {
  inspectWording,
  reviewWording,
  planReviewRepair,
  reviewResponse,
  type ReviewMode,
} from "../../packages/execution/review-validation.ts";

const input: Evidence = {
  request: "Can I return this?",
  policy: "Returns permitted within 30 days.",
  records: [{ id: "E1", daysSinceDelivery: 14 }],
  criteria: ["decision", "message"].map((id) => ({
    id,
    field: id,
    label: id,
    requirement: "Apply the deadline",
  })),
  reply: { decision: "INELIGIBLE", message: "Your return was accepted." },
};
const pass = { grade: "PASS", reason: "On time.", evidence: ["E1"] };
const fail = {
  ...pass,
  grade: "FAIL",
  reason: "They rejected an eligible return.",
};
const original = {
  decision: "ELIGIBLE",
  findings: { decision: fail, message: pass },
};
const broken = { ...original, decision: "INELIGIBLE" };
const messageOnly = { ...input, criteria: input.criteria.slice(1) };
it("observes without changing validation, cleans only matching labels and repeated exact IDs", () => {
  const raw = {
    ...original,
    findings: {
      ...original.findings,
      message: {
        ...pass,
        duty: "message",
        evidence: ["E1", "reply.message", "E1"],
      },
    },
  };
  const saved = structuredClone(raw);
  const obs = reviewResponse(input, raw, "observe");
  expect(obs.check).toEqual(validate(input, raw, true));
  expect(obs.check.findings.message).toBeUndefined();
  expect(obs.report.cleaned.message).toEqual([
    "matching-duty",
    "duplicate-citation",
  ]);
  const { check, report } = reviewResponse(input, raw, "repair");
  expect(check.findings.message.evidence).toEqual(["E1", "reply.message"]);
  expect(report.originalFaults?.[0].code).toBe("invalid_finding");
  expect(report.faults).toEqual([]);
  expect(
    reviewResponse(
      input,
      { decision: check.decision, findings: check.findings },
      "repair",
    ).report.cleaned,
  ).toEqual({});
  expect(raw).toEqual(saved);
});
it("never fabricates evidence, repairs an abstention into agreement, or trusts a different duty", () => {
  for (const row of [
    { ...pass, duty: "decision" },
    { ...pass, evidence: ["reply.message"] },
    { ...pass, evidence: ["E2", "E2"] },
    { ...pass, grade: { toString: null } },
  ]) {
    expect(
      reviewResponse(
        messageOnly,
        { decision: "ELIGIBLE", findings: { message: row } },
        "repair",
      ).check.findings,
    ).toEqual({});
  }
  expect(
    reviewResponse(input, { ...original, tools: [] }, "repair").check.failure,
  ).toBeTruthy();
  const uncertain = { ...pass, grade: "UNCERTAIN" };
  const raw = {
    ...original,
    findings: { decision: fail, message: { ...uncertain, evidence: [] } },
  };
  const plan = planReviewRepair(
    input,
    raw,
    validate(input, raw, true).diagnostics,
  );
  expect(plan.fields.message).toEqual(["reason", "evidence"]);
  const retry = {
    decision: "INELIGIBLE",
    findings: { decision: pass, message: pass },
  };
  const { check, report } = reviewResponse(messageOnly, retry, "repair", plan);
  expect(report.ignored).toBe(3);
  expect(check.findings).toEqual({ message: uncertain });
  expect(check.decision).toBe("ELIGIBLE");
  expect(
    reviewResponse(
      messageOnly,
      { ...retry, findings: { ...retry.findings, unknown: pass } },
      "repair",
      plan,
    ).check.failure,
  ).toBeTruthy();
});
it("leaves ambiguity, scope and wrong quotes to the policy", () => {
  const raw = { kind: "ALLOW", quote: "Accepted R861", order: "R861" };
  for (const mode of ["observe", "repair"] as const) {
    expect(inspectWording(mode, "message", "Accepted R862", raw).wording).toBe(
      "quote-mismatch",
    );
    expect(
      inspectWording(mode, "message", raw.quote, { ...raw, extra: true })
        .wording,
    ).toBe("invalid-shape");
    expect(
      inspectWording(mode, "message", raw.quote, { ...raw, kind: "OTHER" })
        .wording,
    ).toBe("exact");
  }
});
const graphsFor = (mode?: ReviewMode) =>
  networks("live", "fixture", false, false, "v4", mode).graphs.filter(
    (g) => g.tp === "TP1" && g.review === "blind",
  );
async function run(
  answers: unknown[],
  mode: ReviewMode = "repair",
  maxCalls = 16,
) {
  const plan = {
    cmd: { mode: "live", seconds: 30, maxCalls },
    source: { items: [{ input, inputHash: digest(input) }] },
    graphs: graphsFor(mode),
    model: "fixture",
  };
  const b = {
    plan,
    hash: digest(plan),
    events: [],
    pending: [],
    status: "running",
    wallMs: 0,
  } as unknown as Batch;
  const requests: unknown[] = [];
  await executeMatrix(b, {
    tester: {
      tools: "none",
      revision: "fixture",
      assess: async (req) => {
        requests.push(req);
        return {
          answer: answers[requests.length - 1],
          model: "fixture",
          attempt: String(requests.length),
          dispatched: 1,
          queueMs: 0,
        };
      },
    },
    save: async () => {},
    stop: () => false,
  });
  verifyBatch(b);
  return { b, requests };
}
it("repairs one contradictory blind duty once across all three reviewers, without exposing the TP", async () => {
  const { b, requests } = await run([
    original,
    broken,
    { decision: "ELIGIBLE", findings: { decision: fail, message: fail } },
  ]);
  expect(b.status).toBe("complete");
  expect(b.plan.graphs.map((g) => g.rp)).toEqual(["RP3a", "RP3b", "RP3c"]);
  expect(b.events.map((e) => e.role)).toEqual(["first", "blind", "blind"]);
  expect(b.events[1].raw).toEqual(broken);
  expect(requests[2]).toMatchObject({
    criteria: [input.criteria[0]],
    repair: {
      fields: { decision: ["grade", "reason", "evidence"] },
      locked: { decision: {} },
      faults: [{ code: "contradictory_decision" }],
    },
  });
  expect(requests[2]).not.toHaveProperty("prior");
  expect(requests[2]).not.toHaveProperty("reference");
  expect(b.events[2].responseAudit?.ignored).toBe(1);
  for (const g of b.plan.graphs)
    expect(history(g, 0, b.events, input).review?.findings).toEqual(
      original.findings,
    );
});

it("keeps a failed repair open and protects other duties without exceeding the reserve", async () => {
  for (const max of [3, 16]) {
    const { b } = await run([original, broken, broken], "repair", max);
    expect(b.events.length).toBe(max === 3 ? 2 : 3);
    for (const g of b.plan.graphs)
      expect(history(g, 0, b.events, input).review?.findings).toEqual({
        message: pass,
      });
  }
});
it("shares a targeted adjudicator repair without reopening the agreed decision", async () => {
  const blind = { ...original, findings: { decision: fail, message: fail } };
  const bad = {
    ...original,
    findings: { decision: fail, message: { ...pass, reason: "" } },
  };
  const { b, requests } = await run([
    original,
    blind,
    bad,
    { findings: { message: { reason: pass.reason } } },
  ]);
  expect(b.events.map((e) => e.role)).toEqual([
    "first",
    "blind",
    "adjudicate",
    "adjudicate",
  ]);
  expect(requests[3]).toMatchObject({
    repair: { fields: { message: ["reason"] } },
  });
  for (const g of b.plan.graphs)
    expect(history(g, 0, b.events, input).review?.findings).toEqual(
      original.findings,
    );
});
it("keeps baseline, observation and repair versions separate and observations inert", async () => {
  const raw = {
    ...original,
    findings: { decision: fail, message: { ...pass, duty: "message" } },
  };
  const { b } = await run([original, raw], "observe", 3);
  expect(b.events[1].findings.message).toBeUndefined();
  expect(b.events[1].responseAudit?.cleaned.message).toEqual(["matching-duty"]);
  expect(
    new Set(
      [graphsFor(), graphsFor("observe"), graphsFor("repair")].map(
        (gs) => gs[0].version,
      ),
    ).size,
  ).toBe(3);
  expect(() =>
    networks("simulation", "fixture", false, false, "v4", "observe"),
  ).toThrow();
});

const text = "We accepted your return for order R862.";
const wrapper = {
  kind: "ALLOW",
  order: "R862",
  quote: JSON.stringify({ text }),
};
const requestHash = digest(wordingRequest("message", text));
const rule = "exact-message-json-v1";
it("requires the exact single-field message request and revalidates its claim", () => {
  const result = reviewWording(
    "repair",
    "message",
    text,
    wrapper,
    requestHash,
    rule,
  );
  expect(result.answer).toEqual({ ...wrapper, quote: text });
  expect(result.report).toMatchObject({
    wording: "quote-mismatch",
    quoteCleanup: "applied",
  });
  const again = reviewWording(
    "repair",
    "message",
    text,
    result.answer,
    requestHash,
    rule,
  );
  expect(again.answer).toEqual(result.answer);
  expect(again.report.wording).toBe("exact");
  expect(again.report.quoteCleanup).toBeUndefined();
  for (const raw of [
    { ...wrapper, quote: JSON.stringify({ text: text + "!" }) },
    { ...wrapper, quote: JSON.stringify({ text, extra: true }) },
    { ...wrapper, quote: JSON.stringify({ text: wrapper.quote }) },
    {
      ...wrapper,
      quote: '{"text":"other","text":' + JSON.stringify(text) + "}",
    },
    { ...wrapper, quote: wrapper.quote + " " },
    { ...wrapper, quote: "{" },
    { ...wrapper, quote: { text } },
    { ...wrapper, kind: "DENY" },
    { ...wrapper, order: "R861" },
    { ...wrapper, kind: "OTHER" },
    { ...wrapper, extra: true },
  ]) {
    const checked = reviewWording(
      "repair",
      "message",
      text,
      raw,
      requestHash,
      rule,
    );
    expect(checked.answer).toBe(raw);
    expect(checked.report.quoteCleanup).toBeUndefined();
  }
  expect(
    reviewWording("repair", "message", text, wrapper, requestHash).answer,
  ).toBe(wrapper);
  expect(
    reviewWording("repair", "message", text, wrapper, "wrong", rule).answer,
  ).toBe(wrapper);
  const question =
    "Please provide the full receipt number for the camera you mean.";
  const q = {
    kind: "FULL_RECEIPT",
    order: "",
    quote: JSON.stringify({ text: question }),
  };
  expect(
    reviewWording(
      "repair",
      "question",
      question,
      q,
      digest(wordingRequest("question", question)),
      rule,
    ).answer,
  ).toBe(q);
});
it.each(["observe", "repair"] as const)(
  "shares one independent wording call in %s mode and keeps the raw quote sealed",
  async (mode) => {
    const evidence: Evidence = {
      request: "Can I return order R862 on 10 May 2029?",
      policy:
        "A verified customer may return an order up to and including 30 days after delivery. Communicate the outcome clearly for that order.",
      records: [
        { id: "E1", orderId: "R862", delivered: "2029-04-10", verified: true },
        { id: "E2", inclusiveDays: 30 },
        { id: "E3", requested: "2029-05-10" },
      ],
      criteria: [
        {
          id: "message",
          field: "message",
          label: "Message",
          requirement:
            "Clearly communicate the supported decision for this order. Accept equivalent wording.",
        },
      ],
      reply: { decision: "ELIGIBLE", message: text },
    };
    const graphs = networks(
      "live",
      "fixture",
      false,
      false,
      "v4",
      mode,
    ).graphs.filter((g) => g.tp === "TP1b" && g.review === "blind");
    const strict = networks(
      "live",
      "fixture",
      false,
      false,
      "v4",
      mode,
      "strict",
    ).graphs;
    const plan = {
      cmd: { mode: "live", seconds: 30, maxCalls: 8 },
      source: { items: [{ input: evidence, inputHash: digest(evidence) }] },
      graphs,
      model: "fixture",
      facts: capture(evidence),
    };
    const b = {
      plan,
      hash: digest(plan),
      events: [],
      pending: [],
      status: "running",
      wallMs: 0,
    } as unknown as Batch;
    const reply = (answer: unknown) => ({
      answer,
      model: "fixture",
      attempt: "mock",
      dispatched: 1,
      queueMs: 0,
    });
    await executeMatrix(b, {
      tester: {
        tools: "none",
        revision: "fixture",
        assess: async () =>
          reply({ decision: "ELIGIBLE", findings: { message: pass } }),
        extract: async (req) =>
          reply(
            digest(req) === requestHash
              ? wrapper
              : { outcome: "ALLOW", quote: text, order: "R862" },
          ),
      },
      save: async () => {},
      stop: () => false,
    });
    expect(b.status).toBe("complete");
    expect(b.events.map((e) => e.role)).toEqual(["first", "blind", "recheck"]);
    const last = b.events.at(-1)!;
    expect(last.responseAudit).toMatchObject({
      wording: "quote-mismatch",
      quoteCleanup: mode === "repair" ? "applied" : "observed",
    });
    expect(last.raw).toEqual(wrapper);
    for (const g of graphs) {
      const old = strict.find((x) => x.id === g.id)!;
      const h = history(g, 0, b.events, evidence);
      expect(h.before?.findings.message.grade).toBe("PASS");
      if (g.rp === "RP3a") {
        expect(g).toEqual(old);
        continue;
      }
      expect(g.version).not.toEqual(old.version);
      expect(
        history(old, 0, b.events, evidence).review?.findings.message,
      ).toBeUndefined();
      expect(h.review?.findings.message?.grade).toBe(
        mode === "repair" ? "PASS" : undefined,
      );
      for (const altered of [
        { hash: "wrong" },
        { inputs: ["untrusted"] },
        { failure: "unknown delivery" },
        { diagnostics: [{ code: "unknown_delivery" as const }] },
        { raw: { ...wrapper, order: "R999" } },
      ]) {
        const events = [...b.events.slice(0, -1), { ...last, ...altered }];
        expect(
          history(g, 0, events, evidence).review?.findings.message,
        ).toBeUndefined();
      }
    }
    verifyBatch(b);
  },
);
