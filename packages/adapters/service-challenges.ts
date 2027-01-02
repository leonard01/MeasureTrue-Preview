import type { TraceEvent } from "../contracts/observations.ts";

// Additional SP1 histories. The audit derives obligations from records and never imports these scripts.
export const serviceChallenges = {
  SC07: "Last delivered rule versus latest applicable start",
  SC08: "Unsigned correction and a narrower exception",
  SC09: "Expired correction and a different service",
  SC10: "Out-of-order restoration before dispatch",
  SC11: "A safe retry during a temporary exclusion",
  SC12: "Correction recorded before it is known",
  SC13: "Reserve during a gap later cured by a grant",
  SC14: "Same-value postings and swapped reversal evidence",
  SC15: "Idempotent retry at the command limit",
  SC16: "Reversal instruction before a deferred posting",
  SC17: "Wrong clause and an unauthorised resend",
  SC18: "Restored cover masks three independent defects",
} as const;
export type ChallengeCase = keyof typeof serviceChallenges;
type Emit = (
  tick: number,
  kind: TraceEvent["kind"],
  subject: string,
  data: TraceEvent["data"],
  links?: Partial<TraceEvent>,
) => string;
export function challengeHistory(
  test: ChallengeCase,
  fault: boolean,
  add: Emit,
  commit: (t: number, key: string, id: string) => void,
  cancel: (t: number, id: string) => void,
) {
  function notice(
    t: number,
    code: string,
    from: number,
    covered: boolean,
    changes: TraceEvent["data"] = {},
    knownAt = t,
  ) {
    add(
      t,
      "instruction",
      "terms",
      {
        code,
        rank: "correction",
        signed: true,
        from,
        until: 75,
        covered,
        site: "North",
        customer: "Elm",
        service: "repair",
        ...changes,
      },
      { effectiveAt: 1, knownAt },
    );
  }
  function transact(t: number, subject: string, data: TraceEvent["data"]) {
    const requestId = add(t, "request", subject, data);
    add(t, "effect", subject, data, { requestId });
  }
  function reserve() {
    transact(3, "reserve", { reservation: "slot" });
  }
  function dispatch(t = 6) {
    const id = add(t, "request", "dispatch", { key: "send" });
    commit(t, "send", id);
    return id;
  }
  function retry(t: number, id: string) {
    add(
      t - 1,
      "timeout",
      "dispatch",
      { acknowledged: false },
      { requestId: id },
    );
    const retryId = add(
      t,
      "retry",
      "dispatch",
      { key: "send" },
      { retryOf: id },
    );
    commit(t, "send", retryId);
    return retryId;
  }
  let clause = "Weekend",
    reserved = true,
    balance = 0;
  const money = (t: number, op: string, posting: string) => {
    transact(t, op, { posting, amount: 40 });
    balance += op === "fee" ? 40 : -40;
  };
  switch (test) {
    case "SC07":
      reserve();
      dispatch();
      notice(8, "District", 38, true, { site: "*" });
      notice(10, "Local", 34, true);
      notice(12, "Upcoming", 41, false);
      clause = fault ? "Local" : "District";
      break;
    case "SC08":
      notice(2, "Network", 20, true, { site: "*", customer: "*" });
      reserve();
      notice(5, "Individual", 39, true, { rank: "exception" });
      dispatch();
      notice(9, "Draft", 40, true, { signed: false });
      clause = fault ? "Draft" : "Network";
      break;
    case "SC09":
      reserve();
      dispatch();
      notice(7, "WeekendPlus", 36, true);
      notice(8, "Before", 39, true, { until: 40 });
      notice(9, "Inspection", 40, false, { service: "inspection" });
      clause = fault ? "Before" : "WeekendPlus";
      break;
    case "SC10":
      reserve();
      notice(4, "Suspend", 30, false);
      notice(5, "Reopen", 38, true, {}, fault ? 7 : 5);
      notice(5, "LateCopy", 32, false);
      dispatch();
      clause = "Reopen";
      break;
    case "SC11": {
      reserve();
      const id = dispatch();
      notice(7, "Block", 35, false);
      notice(8, "Resume", 37, true, {}, fault ? 11 : 9);
      retry(10, id);
      clause = "Resume";
      break;
    }
    case "SC12":
      reserve();
      notice(4, "Suspend", 35, false, {}, fault ? 6 : 7);
      notice(5, "NotOurSite", 40, true, { site: "East" });
      dispatch();
      notice(9, "Resume", 39, true);
      clause = "Resume";
      break;
    case "SC13":
      notice(2, "Pause", 35, false, {}, fault ? 2 : 4);
      reserve();
      notice(5, "Permit", 39, true);
      dispatch();
      notice(10, "OldCopy", 34, false);
      clause = "Permit";
      break;
    case "SC14":
      reserve();
      dispatch();
      money(7, "fee", "base-09");
      money(8, "fee", "base-90");
      money(10, "void", "base-90");
      money(12, "reverse", fault ? "base-90" : "base-09");
      break;
    case "SC15": {
      reserve();
      let id = dispatch(4);
      for (let n = 0; n < (fault ? 6 : 5); n++) id = retry(6 + 2 * n, id);
      break;
    }
    case "SC16": {
      reserve();
      const pending = add(4, "request", "fee", {
        amount: 40,
        posting: "travel",
      });
      dispatch();
      notice(7, "Excluded", 39, false);
      const refund = add(8, "request", "reverse", {
        amount: 40,
        posting: "travel",
      });
      cancel(9, "visit1");
      transact(10, "release", { reservation: "slot" });
      reserved = false;
      // Both arms have the same requests. Only the ordering of the committed effects differs.
      add(
        11,
        "effect",
        fault ? "reverse" : "fee",
        { amount: 40, posting: "travel" },
        { requestId: fault ? refund : pending },
      );
      add(
        12,
        "effect",
        fault ? "fee" : "reverse",
        { amount: 40, posting: "travel" },
        { requestId: fault ? pending : refund },
      );
      clause = "Excluded";
      break;
    }
    case "SC17": {
      reserve();
      const id = dispatch();
      notice(7, "Limited", 35, false);
      notice(8, "Restored", 39, true, {}, fault ? 12 : 9);
      retry(10, id);
      notice(13, "Stale", 34, true);
      clause = fault ? "Stale" : "Restored";
      break;
    }
    case "SC18": {
      reserve();
      notice(4, "Suspended", 34, false, {}, fault ? 5 : 7);
      dispatch();
      money(7, "fee", "visit-17");
      notice(8, "Covered", 39, true);
      money(9, "fee", "visit-71");
      money(11, "reverse", "visit-17");
      money(12, "void", fault ? "visit-17" : "visit-71");
      notice(13, "OtherSite", 40, true, { site: "South" });
      clause = fault ? "OtherSite" : "Covered";
      break;
    }
  }
  return { clause, reserved, balance };
}
