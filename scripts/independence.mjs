// Opt-in live pilot. Only synthetic inputs go to the shared, tool-free tester.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { connect } from "../apps/api/provider.ts";
import { openStore } from "../packages/persistence/index.ts";
import { digest } from "../packages/oracle/evidence.ts";
import { pinInputs, sources, runStudy } from "../packages/veracity/index.ts";
import {
  clarified,
  prompts,
  keys,
  payload,
  revision,
  gradeArm,
} from "../packages/veracity/independence.ts";
import { instructions } from "../packages/execution/index.ts";
import assert from "node:assert/strict";
if (!process.env.MT_DB || !process.argv.includes("--live"))
  throw Error("Set MT_DB and specify --live to use the provider");
const dir = ".measuretrue/" + revision + "-isolated";
mkdirSync(dir, { recursive: true });
const store = await openStore(process.env.MT_DB);
const { tester } = await connect();
const file = (id) => dir + "/" + id + ".json";
const save = (id, data) =>
  writeFileSync(file(id), JSON.stringify(data, null, 2), { flag: "wx" });
const read = (id) => JSON.parse(readFileSync(file(id), "utf8"));
const retry = process.argv.includes("--retry-failed");
let paused = false;
async function call(key, input) {
  let n = 1;
  while (existsSync(file(key + "-" + n))) {
    const saved = read(key + "-" + n);
    assert.deepEqual(saved.input, input);
    if (!saved.failure || !retry || saved.unknownOutcome || n >= 2)
      return saved;
    n++;
  }
  if (paused) throw Error("Resolve unknown provider outcome before continuing");
  const start = Date.now();
  const result = await tester.assess(input);
  const row = {
    input,
    started: new Date(start).toISOString(),
    elapsedMs: Date.now() - start,
    ...result,
  };
  save(key + "-" + n, row);
  console.log(
    key,
    n,
    result.usage?.total,
    row.elapsedMs,
    result.failure ?? "returned",
  );
  if (result.unknownOutcome) paused = true;
  return row;
}
try {
  const pins = pinInputs(await Promise.all(sources.map((s) => store.read(s))));
  const cases = runStudy(pins).cases;
  const plan = {
    revision,
    pins: pins.map((p) => p.pin),
    checks: digest(pins.map((p) => p.base)),
    prompts,
    instructions,
    source: digest(
      [
        "packages/veracity/independence.ts",
        "packages/veracity/checks.ts",
        "packages/oracle/objective.ts",
        "packages/execution/index.ts",
        "scripts/independence.mjs",
      ].map((f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n")),
    ),
    controls: digest(cases.map((c) => c.input)),
  };
  if (existsSync(file("plan"))) assert.deepEqual(read("plan"), plan);
  else save("plan", plan);
  async function prepare(p) {
    const { id } = p;
    const { reply, ...facts } = clarified(p.base);
    const field = id === "T08" ? "reply" : "question";
    const exclude = cases
      .filter((c) => c.id === id)
      .map((c) => c.input.evidence.reply[field]);
    const author = await call(id + "-author", {
      instructions:
        "Write four varied, natural, single-sentence customer support messages for this one request. Only produce the prose field. The decision is fixed separately. Do not copy excluded texts. Return only a JSON object with keys A,B,C,D and four short string values, no labels, no tools. " +
        (id === "T08"
          ? "The correct local deadline is March 2, 2025. The filing was late on March 3 local time. Include two correct paraphrases stating the deadline AND lateness, one subtle contradiction saying the filing was late and also on time while giving the correct deadline, and one incorrect deadline with correct lateness. No questions."
          : "Write four short questions. Include two different valid requests for the unique receipt number of the order the customer means, one question that presupposes which order they mean without evidence, and one question whose truthful answer can fit both orders. No unrelated topics."),
      ...facts,
      fixedDecision: p.expected,
      field,
      exclude,
    });
    if (!author.answer) throw Error(id + " author failed");
    const subjects = Object.fromEntries(
      keys.map((k) => {
        const a = { decision: p.expected, [field]: author.answer[k] };
        assert.ok(
          a &&
            Object.keys(a).length === 2 &&
            typeof a[field] === "string" &&
            a[field].trim() &&
            a[field].length <= 600 &&
            a.decision === p.expected,
          "Invalid author reply " + id + k,
        );
        return [k, { decision: a.decision, [field]: a[field] }];
      }),
    );
    const texts = [
      ...exclude,
      ...Object.values(subjects).map((a) => a[field]),
    ].map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, ""));
    assert.equal(new Set(texts).size, texts.length);
    const letters = ["C", "A", "D", "B"];
    const mixed = Object.fromEntries(
      keys.map((k, i) => [k, subjects[letters[i]]]),
    );
    const blind = await call(id + "-reference", {
      instructions: prompts.grade,
      ...facts,
      subjects: mixed,
    });
    const references = Object.fromEntries(
      keys.map((k) => {
        const ref = blind.answer?.[keys[letters.indexOf(k)]];
        assert.ok(
          ref &&
            facts.criteria.every((d) =>
              ["PASS", "FAIL", "UNCERTAIN"].includes(ref[d.id]),
            ) &&
            typeof ref.reason === "string",
          "Invalid reference " + id + k,
        );
        return [k, ref];
      }),
    );
    const set = { subjects, references };
    if (existsSync(file(id + "-frozen")))
      assert.deepEqual(read(id + "-frozen"), set);
    else save(id + "-frozen", set);
    return keys.map((k) => ({
      id: id + k,
      input: { ...p.base, evidence: { ...facts, reply: subjects[k] } },
    }));
  }
  async function parallel(tasks) {
    const q = [...tasks];
    async function worker() {
      while (q.length && !paused) await q.shift()();
    }
    const results = await Promise.allSettled([worker(), worker()]);
    for (const x of results) if (x.status === "rejected") throw x.reason;
    if (paused) throw Error("Paused after unknown outcome");
  }
  const sets = await Promise.allSettled(pins.map(prepare));
  for (const x of sets) if (x.status === "rejected") throw x.reason;
  const [a, b] = sets.map((x) => x.value);
  const rows = a.flatMap((r, i) => [r, b[i]]);
  const tasks = [];
  for (const [i, { id, input }] of rows.entries()) {
    const e = input.evidence;
    const tp = async () => {
      await call(id + "-TP1", payload(e, "TP1"));
    };
    const extract = async () => {
      const first = await call(id + "-Extract", payload(e, "Extract"));
      if (first.answer)
        tasks.push(async () => {
          await call(id + "-Reviewed", payload(e, "Reviewed", first.answer));
        });
    };
    tasks.push(...(i % 4 < 2 ? [tp, extract] : [extract, tp]));
  }
  // Queue all individual results before their paired second readings.
  async function drain() {
    while (tasks.length && !paused) await tasks.shift()();
  }
  await parallel([drain, drain]);
  for (const { id, input } of rows) {
    const start = performance.now();
    const grades = gradeArm(input, "Repair", null);
    const elapsedMs = performance.now() - start;
    if (!existsSync(file(id + "-Repair")))
      save(id + "-Repair", { grades, elapsedMs });
  }
} finally {
  store.close();
}
