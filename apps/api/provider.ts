import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import type { BlindInput } from "../../packages/oracle/blind.ts";
import type { AuditCall } from "../../packages/contracts/blind.ts";
import type { Tester, TesterInput } from "../../packages/execution/index.ts";

export type ProviderResult = Pick<
  AuditCall,
  "model" | "usage" | "attempt" | "queueMs" | "failure"
> & { answer?: unknown; unknownOutcome?: boolean };
export type Provider = (input: BlindInput) => Promise<ProviderResult>;

// Only the operator can configure trusted local modules. The private adapter
// owns credentials, private inference and bounded wire capture outside the app.
export function toolFree(
  preview: Record<string, unknown>,
  input: TesterInput | BlindInput | { instructions: string; text: string },
) {
  const { instructions, ...evidence } = input;
  const expected = [
    { role: "system", content: instructions },
    { role: "user", content: JSON.stringify(evidence) },
  ];
  return (
    typeof preview.model === "string" &&
    Object.keys(preview).every((key) =>
      ["model", "stream", "temperature", "max_tokens", "messages"].includes(
        key,
      ),
    ) &&
    JSON.stringify(preview.messages) === JSON.stringify(expected)
  );
}
export async function connect() {
  const { MT_PROVIDER_POOL: pool, MT_PROVIDER_ADAPTER: adapter } = process.env;
  if (!pool || !adapter) return;
  const { loadLiveAdapter } = await import(pathToFileURL(pool).href);
  const client = await loadLiveAdapter(adapter);
  if (
    client.managed !== true ||
    typeof client.run !== "function" ||
    typeof client.preview !== "function"
  )
    throw Error("Expected a managed provider adapter.");
  async function send(
    input: BlindInput | TesterInput | { instructions: string; text: string },
  ) {
    const preview = client.preview(input, 8192);
    const model = preview.model;
    if (!toolFree(preview, input))
      return {
        model,
        attempt: "",
        queueMs: 0,
        dispatched: 0,
        failure: "Tool isolation unavailable.",
      };
    const result = await client.run(
      { side: "run", input },
      {
        role: "independent",
        id: randomUUID(),
        experiment: "at-005-tester",
        retries: 0,
        maxCompletions: 1,
        tokenLimit: 32768,
        outputLimit: 8192,
        timeoutMs: 150000,
      },
    );
    const entry = result.entries?.[0];
    const usage = entry?.usage;
    const measured =
      usage &&
      [usage.input, usage.output, usage.total].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) &&
      usage.input + usage.output === usage.total;
    const success =
      !result.error &&
      !result.outcomeUnknown &&
      result.dispatched === 1 &&
      result.entries.length === 1 &&
      entry.stop === "final-response" &&
      measured;
    return {
      model,
      dispatched: result.dispatched,
      attempt: result.attemptId,
      queueMs: result.queueMs,
      usage: measured
        ? {
            input: usage.input,
            output: usage.output,
            total: usage.total,
            reasoning: usage.reasoning,
          }
        : undefined,
      unknownOutcome: !!result.outcomeUnknown,
      failure: success
        ? undefined
        : result.outcomeUnknown
          ? "Unknown provider outcome. Check the shared provider ledger."
          : entry?.stop === "invalid-json"
            ? "Invalid JSON"
            : "The provider did not return a complete, metered response.",
      answer: success ? entry.answer : undefined,
    };
  }
  const reviewer: Provider = send;
  const tester: Tester = {
    tools: "none",
    extract: send,
    assess: (input) => send(input),
  };
  return { reviewer, tester };
}
export async function reviewProvider(): Promise<Provider | undefined> {
  return (await connect())?.reviewer;
}
