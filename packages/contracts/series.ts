import { Type as T, type Static } from "@sinclair/typebox";
import {
  maxMatrixCalls,
  matrixSchema,
  limits,
  type Network,
} from "./matrix.ts";

const p = matrixSchema.properties;
export const maxRounds = 20,
  maxTests = 20;
export const seriesSchema = T.Object(
  {
    tests: T.Array(
      T.Object(
        { test: p.test, scope: p.scope, network: p.network },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: maxTests },
    ),
    testers: p.testers,
    reviewers: p.reviewers,
    mode: p.mode,
    acknowledgeFree: p.acknowledgeFree,
    rounds: T.Integer({ minimum: 1, maximum: maxRounds }),
    seconds: p.seconds,
    maxCalls: T.Integer({
      minimum: 0,
      maximum: maxMatrixCalls * maxTests * maxRounds,
    }),
  },
  { additionalProperties: false },
);
export type SeriesRequest = Static<typeof seriesSchema>;

// Counts include excluded replies in workload but never in the verification denominator.
export function forecast(
  tests: { replies: number; excluded: string[]; duties: string[] }[],
  selections: Network[][],
  rounds: number,
) {
  // Workshop and returns can have different optional stages in the same batch.
  const projected = tests.map((test, i) =>
    limits(selections[i], test.replies * rounds),
  );
  const pairs = selections[0]?.length ?? 0;
  const scored =
    tests.reduce(
      (n, t) => n + (t.replies - t.excluded.length) * t.duties.length,
      0,
    ) * rounds;
  return {
    min: projected.reduce((n, p) => n + p.min, 0),
    max: projected.reduce((n, p) => n + p.max, 0),
    evaluations: projected.reduce((n, p) => n + p.evaluations, 0),
    trials: tests.length * rounds,
    configurations: tests.length * pairs * rounds,
    scored,
    checks: scored * pairs,
  };
}
