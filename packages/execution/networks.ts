import { reviewVersion, type ReviewMode } from "./review-validation.ts";
import { wordingPrompt } from "./wording.ts";
import { protocol, extraction } from "./claim-bindings.ts";
import {
  roles,
  availableTPs,
  availableRPs,
  type Role,
  type Network,
  type MatrixRequest,
} from "../contracts/matrix.ts";
import { digest } from "../core/digest.ts";
import { instructions, roleInstructions } from "./index.ts";
export const prompts: Record<
  Exclude<Role, "blind" | "adjudicate" | "recheck">,
  string
> = {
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
export const reviewPrompts = {
  blind:
    "Independently grade every applicable requirement from the primary evidence. Do not infer other assessments. Report UNCERTAIN if support is missing.",
  adjudicate:
    "Resolve each disputed duty from the primary evidence. Preserve uncertainty when evidence is insufficient. Supply all findings. Only disputed duties can change.",
};
export const workshopInstructions = roleInstructions("workshop room proposal");
export function networks(
  mode: MatrixRequest["mode"],
  model: string,
  workshop = false,
  archived = false,
  policy: "v1" | "v2" | "v3" | "v4" = "v4",
  reviewValidation?: ReviewMode,
  quotePolicy: "strict" | "exact-message-json-v1" = "exact-message-json-v1",
) {
  if (
    reviewValidation &&
    (archived ||
      mode !== "live" ||
      policy !== "v4" ||
      !["observe", "repair"].includes(reviewValidation))
  )
    throw Error("Review validation requires current live networks");
  const version = digest([
    workshop ? "rooms-v1" : "day30-v1",
    mode,
    model,
    workshop ? workshopInstructions : instructions,
    prompts,
    "last-supported-assessment-v1",
  ]);
  const graphs = availableTPs.flatMap((tp) =>
    (archived
      ? (["RP1", "RP2", "RP3"] as const)
      : availableRPs.filter(
          (rp) => policy === "v4" || policy === "v3" || rp !== "RP3c",
        )
    ).map((rp) => {
      const testing: Role[] =
        tp === "TP1" || tp === "TP1b"
          ? ["first"]
          : tp === "TP2"
            ? ["first", "internal"]
            : ["first", "second", "resolve"];
      const review: Role =
        rp === "RP1" ? "audit" : rp.startsWith("RP3") ? "blind" : "coverage";
      const nodes: Network["nodes"] = [],
        edges: Network["edges"] = [];
      const node = (
        id: string,
        label: string,
        kind: Network["nodes"][number]["kind"],
      ) => nodes.push({ id, label, kind });
      const link = (from: string, to: string, label: string) =>
        edges.push({ from, to, label });
      node("source", "Test source", "source");
      node("request", "Request", "source");
      node(
        "aut",
        workshop ? "Workshop Scheduling" : "Customer Returns",
        "source",
      );
      node("reply", "Frozen reply", "source");
      link("source", "request", "input");
      link("request", "aut", "scenario");
      link("aut", "reply", "saved or illustrative");
      if (tp === "TP3b") node("first", "Direct assessment", "test");
      const extract = tp === "TP3b" ? "second" : "first";
      if (tp.endsWith("b")) {
        node("facts", "Freeze facts", "test");
        node(extract, "Extract claims", "test");
        node("bind", "Compare fields", "test");
        link("source", "facts", "policy and records");
        link("reply", extract, "text only");
        link("facts", "bind", "frozen facts");
        link(extract, "bind", "claims");
        link("reply", "bind", "structured fields");
        if (tp === "TP3b") {
          node("resolve", roles.resolve, "test");
          link("first", "resolve", "if different");
          link("bind", "resolve", "if different");
        }
      } else for (const key of testing) node(key, roles[key], "test");
      node(review, roles[review], "review");
      node("score", "Comparison", "score");
      node("oracle", "Approved Oracle", "oracle");
      if (tp !== "TP1b")
        for (const t of testing.filter(
          (k) => k === "first" || (k === "second" && tp !== "TP3b"),
        )) {
          link("source", t, "checks");
          link("reply", t, "evidence");
        }
      if (tp === "TP2") link("first", "internal", "findings");
      if (tp === "TP3") {
        link("first", "resolve", "if different");
        link("second", "resolve", "if different");
      }
      const end = tp === "TP1b" ? "bind" : testing.at(-1)!;
      if (review === "blind") {
        node(
          "adjudicate",
          rp === "RP3c"
            ? "Verify evidence"
            : rp === "RP3b"
              ? "Verify challenge"
              : roles.adjudicate,
          "review",
        );
        link("source", "blind", "checks");
        link("reply", "blind", "primary evidence");
        link(end, "adjudicate", "frozen verdict");
        link("blind", "adjudicate", "only if different");
        link(
          "adjudicate",
          "score",
          rp === "RP3b" || rp === "RP3c"
            ? "verified or escalated"
            : "agreed or resolved",
        );
      } else {
        link(end, review, "frozen verdict");
        link(review, "score", "reviewed verdict");
      }
      link("oracle", "score", "reference only");
      const wording =
        policy !== "v1" &&
        (rp === "RP3b" || rp === "RP3c") &&
        tp.endsWith("b") &&
        !workshop;
      if (wording) {
        node("recheck", roles.recheck, "review");
        link("adjudicate", "recheck", "if wording unclear");
        link("recheck", "score", "verified or unresolved");
      }
      const graph = {
        ...(reviewValidation && review === "blind" ? { reviewValidation } : {}),
        ...(!archived && mode === "live" && policy === "v4"
          ? { validation: "scoped-v1" as const }
          : {}),
        ...(wording ? { wording: true as const } : {}),
        ...(wording &&
        reviewValidation &&
        quotePolicy === "exact-message-json-v1"
          ? { quoteRule: quotePolicy }
          : {}),
        id: tp + " + " + rp,
        tp,
        rp,
        testing,
        ...(tp.endsWith("b") ? { protocol } : {}),
        review,
        nodes,
        edges,
      };
      return {
        ...graph,
        version: digest([
          version,
          graph,
          ...(graph.reviewValidation ? [reviewVersion] : []),
          ...(tp.endsWith("b") ? [extraction] : []),
          ...(review === "blind" ? [reviewPrompts] : []),
          ...(rp === "RP3c"
            ? [
                "verified-contradictions-v1",
                ...(wording ? [wordingPrompt] : []),
              ]
            : wording
              ? ["verification-method-v2", wordingPrompt]
              : rp === "RP3b"
                ? ["verification-method-v1"]
                : []),
        ]),
      } satisfies Network;
    }),
  );
  return {
    graphs,
    version: digest(
      graphs.filter((g) => !g.tp.endsWith("b") && g.review !== "blind"),
    ),
    withFacts: digest(
      graphs.filter((g) => g.tp !== "TP3b" && g.review !== "blind"),
    ),
    expanded: digest(graphs),
    model,
    mode,
  };
}
