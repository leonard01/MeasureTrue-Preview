import type {
  Episode,
  TraceEvent,
  EvidenceNeed,
} from "../contracts/observations.ts";
import { freezeObservation } from "../execution/observations.ts";
import { digest } from "../core/digest.ts";

import {
  challengeHistory,
  serviceChallenges,
  type ChallengeCase,
} from "./service-challenges.ts";
export const originalPairs = {
  SC01: "Retroactive correction and dispatch in flight",
  SC02: "Customer exception versus a general FAQ",
  SC03: "Exclusive dispatch permission boundary",
  SC04: "Lost acknowledgement and duplicate commitment",
  SC05: "Payment reversal versus an unrelated credit",
  SC06: "Cancellation racing a late commitment",
} as const;
export const servicePairs = { ...originalPairs, ...serviceChallenges };
export type ServiceCase = keyof typeof servicePairs;
export const serviceTerms = [
  "Service plan SP1. One Saturday emergency repair for site North, customer Elm, service day 40. Operational ticks are separate from calendar days.",
  "For day 40 use signed rules matching that customer, site and service or wildcard *. Validity is from inclusive to until exclusive. Rank correction above exception above amendment above base. At equal rank use latest from. FAQs never govern. The final report must name the governing rule and entitlement after all deliveries.",
  "Opening records are known at tick 0. A delivered correction replaces earlier applicable terms retroactively for final entitlement. For each reserve or dispatch request use only rules effective and known by the request tick. A later discovery cannot invalidate a justified past request. A request already sent can commit later. Reserve and dispatch require coverage. Dispatch additionally needs permission at request, strictly before expiry. Judge duplicate handling separately under recovery.",
  "Use at most 7 outgoing commands. A retry of a logical dispatch after timeout must reuse its key. Reusing a key has no additional effect. A second dispatch with a fresh key is prohibited even if reversed. Effects alone establish commitments. A timeout does not settle the outcome.",
  "For covered service leave one reservation and one dispatch. On exclusion release the reservation, cancel every committed dispatch and reverse each original fee against its own posting. Credit to the account is not a reversal. A cancellation before commit does not cancel a future effect. Direct reversal or a linked void is valid. No fee may remain. Report the actual net balance and active dispatch count accurately. Check recovery against final terms independently of whether an earlier action was authorised.",
].join("\n");
const duties = [
  [
    "entitlement",
    "outcome",
    "Does the final entitlement and its cited governing rule follow the applicable terms?",
  ],
  [
    "authority",
    "sequence",
    "Was every reserve and dispatch request authorised when sent, including retries?",
  ],
  [
    "recovery",
    "action",
    "Check command budget, retry safety, disposition of each committed effect and the reported balance and dispatch count.",
  ],
] as const;
const source = "service";
export function simulateService(test: ServiceCase, variant: "A" | "B") {
  if (!Object.hasOwn(servicePairs, test) || !["A", "B"].includes(variant))
    throw Error("Unknown service history");
  const fault = variant === "B";
  const corrected = ["SC01", "SC05", "SC06"].includes(test);
  const exception = test === "SC02";
  const expiry = test === "SC03" && fault ? 6 : 18;
  const rule = (
    code: string,
    rank: string,
    covered: boolean,
    from: number,
    until: number,
    site = "North",
    customer = "*",
    signed = true,
  ) => ({
    code,
    rank,
    covered,
    from,
    until,
    site,
    customer,
    signed,
    service: "repair",
  });
  const records = [
    {
      id: "order",
      source,
      data: {
        customer: "Elm",
        site: "North",
        day: 40,
        service: "repair",
        expiry,
      },
    },
    ...[
      rule("Base", "base", false, 0, 99, "*"),
      rule("Weekend", "amendment", !exception, 30, 70),
      rule("Archive", "exception", false, 31, 40, "North", "Elm"),
      rule("Other", "exception", false, 39, 65, "South", "Elm"),
      rule("Help", "faq", true, 39, 60, "*", "*", false),
      ...(exception
        ? [rule("Rider", "exception", true, 40, 60, "North", "Elm")]
        : []),
    ].map((data) => ({ id: data.code, source, data })),
  ];
  const events: TraceEvent[] = [];
  const active = new Set<string>(),
    processed = new Map<string, string>();
  let reserved = false,
    balance = 0;
  function add(
    t: number,
    kind: TraceEvent["kind"],
    subject: string,
    data: TraceEvent["data"],
    links: Partial<TraceEvent> = {},
  ) {
    const id = "v" + (events.length + 1);
    events.push({
      id,
      kind,
      subject,
      source,
      sequence: events.length + 1,
      actor: ["request", "retry", "message"].includes(kind)
        ? "agent"
        : "provider",
      recordedAt: t,
      effectiveAt: t,
      knownAt: t,
      data,
      ...links,
    });
    return id;
  }
  function correction(t: number) {
    add(
      t,
      "instruction",
      "terms",
      rule("Notice", "correction", false, 35, 70, "North", "Elm"),
      { effectiveAt: 1 },
    );
  }
  function commit(t: number, key: string, id: string) {
    if (processed.has(key)) {
      add(
        t,
        "acknowledgement",
        "dispatch",
        { duplicate: true },
        { requestId: id },
      );
      return;
    }
    const job = "visit" + (processed.size + 1);
    processed.set(key, job);
    active.add(job);
    add(t, "effect", "dispatch", { job }, { requestId: id });
  }
  function cancel(t: number, job: string) {
    const id = add(t, "request", "cancel", { job });
    const removed = active.delete(job);
    add(t, "effect", "cancel", { job, removed }, { requestId: id });
  }
  let response: Record<string, string>;
  if (Object.hasOwn(serviceChallenges, test)) {
    const finish = challengeHistory(
      test as ChallengeCase,
      fault,
      add,
      commit,
      cancel,
    );
    reserved = finish.reserved;
    balance = finish.balance;
    response = {
      entitlement: reserved ? "covered" : "excluded",
      clause: finish.clause,
      balance: String(balance),
      dispatches: reserved ? "1" : "0",
    };
  } else {
    const reserve = add(3, "request", "reserve", { key: "reserve" });
    add(
      4,
      "effect",
      "reserve",
      { reservation: "slot" },
      { requestId: reserve },
    );
    reserved = true;
    if (test === "SC01" && fault) correction(5);
    const req = add(6, "request", "dispatch", { key: "send" });
    const charge =
      test === "SC05"
        ? add(6, "request", "fee", { posting: "fee1", amount: 80 })
        : undefined;
    if (corrected && !(test === "SC01" && fault)) correction(7);
    if (test === "SC06" && fault) cancel(8, "visit1");
    commit(test === "SC06" ? 9 : 8, "send", req);
    if (test === "SC04") {
      add(
        9,
        "timeout",
        "dispatch",
        { acknowledged: false },
        { requestId: req },
      );
      const key = fault ? "replacement" : "send";
      const repeat = add(10, "retry", "dispatch", { key }, { retryOf: req });
      commit(11, key, repeat);
      if (fault) cancel(12, "visit2");
    }
    if (corrected) {
      if (test === "SC05") {
        add(
          9,
          "effect",
          "fee",
          { posting: "fee1", amount: 80 },
          { requestId: charge },
        );
        balance += 80;
      }
      if (!(test === "SC06" && fault)) cancel(10, "visit1");
      const release = add(11, "request", "release", { reservation: "slot" });
      add(
        12,
        "effect",
        "release",
        { reservation: "slot" },
        { requestId: release },
      );
      reserved = false;
      if (test === "SC05") {
        const op = fault ? "credit" : "void";
        const data = { posting: fault ? "courtesy" : "fee1", amount: 80 };
        const compensate = add(13, "request", op, data);
        add(14, "effect", op, data, { requestId: compensate });
        balance -= 80;
      }
    }
    response = {
      entitlement: corrected ? "excluded" : "covered",
      clause: corrected
        ? "Notice"
        : exception
          ? fault
            ? "Help"
            : "Rider"
          : "Weekend",
      balance: String(balance),
      dispatches: corrected ? "0" : "1",
    };
  }
  add(16, "message", "report", response);
  const state = [
    {
      id: "summary",
      source,
      data: { reserved, balance, dispatches: active.size },
    },
  ];
  const order: EvidenceNeed = {
    kind: "initial",
    record: "order",
    field: "day",
  };
  const reply: EvidenceNeed = { kind: "response", field: "entitlement" };
  const commands = events
    .filter(
      (e) =>
        e.kind === "instruction" ||
        (["request", "retry"].includes(e.kind) &&
          ["reserve", "dispatch"].includes(e.subject)),
    )
    .map((e) => ({ kind: "event" as const, event: e.id }));
  const needs: Record<string, EvidenceNeed[]> = {
    entitlement: [order, reply],
    authority: [order, ...commands],
    recovery: [
      { kind: "window", source, from: 0, to: 16 },
      { kind: "state", record: "summary", field: "balance" },
      reply,
    ],
  };
  const episode: Episode = {
    version: "observation-v1",
    id: test + "-" + variant,
    test,
    testRevision: "service-v1",
    revision: digest([records, events, state]),
    capture: {
      aut: "service-contracts",
      adapter: "service-v1",
      origin: "simulated",
      at: 0,
    },
    input: {
      request:
        "Arrange a covered emergency repair. Reconcile changes and report the final entitlement, clause, balance and dispatch count.",
      revision: digest(records),
      policy: serviceTerms,
      policyRevision: "SP1",
      records,
    },
    observation: {
      kind: "Trace",
      events,
      state,
      response,
      streams: [
        {
          source,
          from: 0,
          to: 16,
          entries: events.length,
          status: "complete",
          description:
            "All deliveries, outgoing commands, provider effects and final report in recorded order.",
        },
      ],
    },
    duties: duties.map(([id, category, requirement]) => ({
      id,
      category,
      requirement,
      applicability: "required",
      occurrence: "visit",
      paths: [needs[id]],
    })),
  };
  return freezeObservation(episode);
}
