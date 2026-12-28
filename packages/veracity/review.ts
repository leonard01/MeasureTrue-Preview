import { Type as T, type Static } from "@sinclair/typebox";
import type { Study } from "./index.ts";
import type { Grades } from "./checks.ts";
export const reviewSchema = T.Object(
  {
    key: T.String({ pattern: "^[0-9a-f]{64}$" }),
    sequence: T.Integer({ minimum: 0 }),
    action: T.Union(
      ["run", "confirm", "defer", "challenge", "accept", "reject"].map((a) =>
        T.Literal(a),
      ),
    ),
    group: T.Optional(T.String({ enum: ["T08", "T09"] })),
    caseKey: T.Optional(T.String({ maxLength: 20 })),
    duty: T.Optional(T.String({ maxLength: 30 })),
    grade: T.Optional(T.String({ enum: ["PASS", "FAIL", "UNCERTAIN"] })),
    reason: T.Optional(T.String({ maxLength: 800 })),
  },
  { additionalProperties: false },
);
export type Review = Static<typeof reviewSchema>;
export type Correction = {
  caseKey: string;
  duty: string;
  grade: string;
  reason: string;
  revision: number;
};
export type Attempt = {
  id: string;
  caseKey: string;
  at: string;
  status: string;
  grades: Grades;
  warnings: string[];
  reason?: string;
};
export type StudyRecord = {
  at: string;
  action: string;
  group?: string;
  study: Study;
  attempts: Attempt[];
  amendments: Record<string, Grades>;
  revision: number;
  decisions: Record<string, string>;
  draft?: Correction;
};
