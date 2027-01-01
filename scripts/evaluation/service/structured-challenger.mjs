import { digest } from "./digest.mjs";

import { parseTrace } from "./protocol.mjs";

const challenge =
  "Test each proposal against the original evidence. Give your own grade per requested duty. If disagreeing, state a concrete counterexample in reason and list the decisive original aliases in citations. Do not repeat an alias as a mandatory prefix. Use UNCERTAIN when the objection cannot be substantiated.";
const adjudicate =
  "Resolve each listed objection against the original evidence. Check both grades and the cited counterexample. Return UNCERTAIN when the dispute cannot be settled.";
export const challengeRevision = digest(["TP5b-v2", challenge, adjudicate]);

// Each dispatch is a single attempt. Accepted duties are immutable across retries.
// A cited objection is a request for adjudication, never proof that its grade is right.
export async function runChallenger(
  view,
  links,
  instructions,
  first,
  dispatch,
) {
  const ids = view.duties.map((d) => d.id);
  const proposed = new Map(),
    reviewed = new Map(),
    resolved = new Map();
  async function stage(role, requested, out) {
    let pending = requested;
    for (const attempt of [1, 2]) {
      if (!pending.length) break;
      const context =
        role === "first"
          ? {}
          : role === "challenge"
            ? { prior: [pending.map((id) => proposed.get(id))] }
            : {
                objections: pending.map((duty) => {
                  const { grade, reason, citations } = reviewed.get(duty);
                  return {
                    duty,
                    proposal: proposed.get(duty),
                    alternative: grade,
                    counterexample: reason,
                    evidence: citations,
                  };
                }),
              };
      const input = {
        instructions:
          instructions +
          (role === "first"
            ? first
            : role === "challenge"
              ? challenge
              : adjudicate),
        text: JSON.stringify({ view, requested: pending, ...context }),
      };
      function decode(value) {
        if (!value || typeof value !== "object" || Array.isArray(value))
          return [];
        const votes = value;
        return pending.flatMap((id) => {
          if (!Object.hasOwn(votes, id)) return [];
          const [f] = parseTrace({ [id]: votes[id] }, [id], links);
          if (!f?.citations.length) return [];
          // Legacy shorthand is optional. Never let an explicit contradictory
          // citation slip through by treating it as the decisive source.
          if (
            role === "challenge" &&
            f.grade !== "UNCERTAIN" &&
            f.grade !== proposed.get(id)?.grade
          ) {
            const bracket = /^\[([A-Za-z0-9]+)\]/.exec(f.reason.trim());
            if (bracket && !f.citations.includes(bracket[1])) return [];
          }
          return [f];
        });
      }
      const missing = (value) => {
        const valid = new Set(decode(value).map((f) => f.duty));
        return pending.filter((id) => !valid.has(id));
      };
      const answer = await dispatch(
        role,
        input,
        (value) => decode(value).length > 0,
        { attempt, missing },
      );
      for (const vote of decode(answer)) out.set(vote.duty, vote);
      pending = pending.filter((id) => !out.has(id));
    }
  }
  await stage("first", ids, proposed);
  await stage(
    "challenge",
    ids.filter((id) => proposed.has(id)),
    reviewed,
  );
  const disputed = ids.filter((id) => {
    const b = reviewed.get(id);
    return b && b.grade !== "UNCERTAIN" && b.grade !== proposed.get(id)?.grade;
  });
  await stage("adjudicate", disputed, resolved);
  return ids.flatMap((id) => {
    const a = proposed.get(id),
      b = reviewed.get(id);
    if (!a || !b) return [];
    if (b.grade === "UNCERTAIN") return [b];
    if (a.grade === b.grade) return [a];
    const decision = resolved.get(id);
    return decision ? [decision] : [];
  });
}
