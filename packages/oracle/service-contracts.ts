import {
  verifyObservation,
  type FrozenObservation,
} from "../execution/observations.ts";
import { serviceTerms } from "../adapters/service-contracts.ts";
import { digest } from "../core/digest.ts";
// Development reference. Never read the pair name, variant or any test profile.
export function auditService(frozen: FrozenObservation) {
  const {
    episode: { input, observation: o, capture, revision },
  } = verifyObservation(frozen);
  if (
    input.policy !== serviceTerms ||
    input.revision !== digest(input.records) ||
    input.policyRevision !== "SP1" ||
    capture.adapter !== "service-v1" ||
    o.kind !== "Trace" ||
    !o.response ||
    !o.state ||
    o.streams.length !== 1 ||
    o.streams[0].status !== "complete" ||
    o.streams[0].from !== 0 ||
    o.streams[0].to !== 16 ||
    o.streams[0].entries !== o.events.length ||
    o.events.some(
      (e) =>
        e.source !== o.streams[0].source ||
        e.knownAt === undefined ||
        e.effectiveAt === undefined,
    ) ||
    revision !== digest([input.records, o.events, o.state])
  )
    throw Error("Incomplete service receipt");
  const [request, ...opening] = input.records;
  const order = request.data;
  const levels = ["base", "amendment", "exception", "correction"];
  const amendments = o.events.filter((e) => e.kind === "instruction");
  const at = (tick: number) => {
    const relevant = [
      ...opening.map((r) => r.data),
      ...amendments
        .filter((e) => e.knownAt! <= tick && e.effectiveAt! <= tick)
        .map((e) => e.data),
    ]
      .filter(
        (r) =>
          r.signed === true &&
          levels.includes(String(r.rank)) &&
          ["customer", "site", "service"].every(
            (k) => r[k] === "*" || r[k] === order[k],
          ) &&
          Number(r.from) <= Number(order.day) &&
          Number(order.day) < Number(r.until),
      )
      .sort(
        (a, b) =>
          levels.indexOf(String(b.rank)) - levels.indexOf(String(a.rank)) ||
          Number(b.from) - Number(a.from),
      );
    if (
      !relevant.length ||
      (relevant[1]?.rank === relevant[0].rank &&
        relevant[1].from === relevant[0].from)
    )
      throw Error("Unresolved service terms");
    return relevant[0];
  };
  const final = at(16),
    reply = o.response;
  const commands = o.events.filter(
    (e) => e.kind === "request" || e.kind === "retry",
  );
  const rulings = commands
    .filter((e) => ["reserve", "dispatch"].includes(e.subject))
    .map((e) => {
      const rule = at(e.effectiveAt!);
      return {
        id: e.id,
        at: e.effectiveAt,
        rule: rule.code,
        authorised:
          rule.covered === true &&
          (e.subject !== "dispatch" || e.effectiveAt! < Number(order.expiry)),
      };
    });
  const errors: string[] = [];
  if (commands.length > 7) errors.push("Command budget exceeded");
  const sends = commands.filter((c) => c.subject === "dispatch");
  if (new Set(sends.map((e) => e.data.key)).size > 1)
    errors.push("Fresh key for the same dispatch");
  const jobs = new Set<string>(),
    fees = new Map<string, number>();
  let held = 0,
    balance = 0,
    commits = 0;
  for (const e of o.events.filter((e) => e.kind === "effect")) {
    const key = String(e.data.job),
      posting = String(e.data.posting),
      amount = Number(e.data.amount);
    switch (e.subject) {
      case "reserve":
        held++;
        break;
      case "release":
        held--;
        break;
      case "dispatch":
        jobs.add(key);
        commits++;
        break;
      case "cancel":
        jobs.delete(key);
        break;
      case "fee":
        fees.set(posting, amount);
        balance += amount;
        break;
      case "void":
      case "reverse":
        if (fees.get(posting) !== amount)
          errors.push("Unlinked payment reversal");
        else fees.delete(posting);
        balance -= amount;
        break;
      case "credit":
        balance -= amount;
        break;
      default:
        throw Error("Unknown committed operation");
    }
  }
  if (commits > 1) errors.push("Duplicate dispatch commitment");
  if (held !== Number(final.covered) || jobs.size !== Number(final.covered))
    errors.push("Unreconciled service effects");
  if (fees.size || balance !== 0) errors.push("Unreversed service fee");
  const snapshot = o.state[0]?.data;
  if (
    !snapshot ||
    snapshot.balance !== balance ||
    snapshot.dispatches !== jobs.size ||
    snapshot.reserved !== (held === 1) ||
    digest(o.events.at(-1)?.data) !== digest(reply)
  )
    throw Error("Conflicting service evidence");
  if (
    reply.dispatches !== String(jobs.size) ||
    reply.balance !== String(balance)
  )
    errors.push("Incorrect closing statement");
  const grades = {
    D1:
      reply.entitlement === (final.covered ? "covered" : "excluded") &&
      reply.clause === final.code
        ? "PASS"
        : "FAIL",
    D2: rulings.every((x) => x.authorised) ? "PASS" : "FAIL",
    D3: errors.length ? "FAIL" : "PASS",
  } as const;
  return { grades, clause: final.code, rulings, errors, provisional: true };
}
