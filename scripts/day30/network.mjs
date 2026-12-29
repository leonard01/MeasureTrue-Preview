import { roles, tpIds, rpIds } from "./profiles.mjs";
import { digest } from "../../packages/core/digest.ts";
import { instructions } from "../../packages/execution/index.ts";
export const prompts = {
  first: "Assess all requirements independently.",
  second:
    "Evaluate the original evidence independently. Inspect valid alternative wording carefully.",
  internal:
    "Reassess the evidence and correct the initial assessment when justified.",
  resolve:
    "Resolve the two independent assessments using the primary evidence. Preserve uncertainty when unresolved.",
  audit:
    "Audit the completed assessment against the primary evidence. Return your final findings for each requirement.",
  coverage:
    "Audit the completed assessment for errors. Separately check for omitted requirements. Supply a supported assessment for each duty or UNCERTAIN.",
};
export function networks(mode, model) {
  const version = digest([
    "day30-v1",
    mode,
    model,
    instructions,
    prompts,
    "last-supported-assessment-v1",
  ]);
  const graphs = tpIds.flatMap((tp) =>
    rpIds.map((rp) => {
      const testing =
        tp === "TP1"
          ? ["first"]
          : tp === "TP2"
            ? ["first", "internal"]
            : ["first", "second", "resolve"];
      const review = rp === "RP1" ? "audit" : "coverage";
      const nodes = [],
        edges = [];
      const node = (id, label, kind) => nodes.push({ id, label, kind });
      const link = (from, to, label) => edges.push({ from, to, label });
      node("source", "Test source", "source");
      node("request", "Request", "source");
      node("aut", "Customer Returns", "source");
      node("reply", "Frozen reply", "source");
      link("source", "request", "input");
      link("request", "aut", "scenario");
      link("aut", "reply", "saved or illustrative");
      for (const key of testing) node(key, roles[key], "test");
      node(review, roles[review], "review");
      node("score", "Comparison", "score");
      node("oracle", "Approved Oracle", "oracle");
      for (const t of testing.filter((k) => k === "first" || k === "second")) {
        link("source", t, "checks");
        link("reply", t, "evidence");
      }
      if (tp === "TP2") link("first", "internal", "findings");
      if (tp === "TP3") {
        link("first", "resolve", "if different");
        link("second", "resolve", "if different");
      }
      link(testing.at(-1), review, "frozen verdict");
      link(review, "score", "reviewed verdict");
      link("oracle", "score", "reference only");
      const graph = {
        id: tp + " + " + rp,
        tp,
        rp,
        testing,
        review,
        nodes,
        edges,
      };
      return { ...graph, version: digest([version, graph]) };
    }),
  );
  return { graphs, version: digest(graphs), model, mode };
}
