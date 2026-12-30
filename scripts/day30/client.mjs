// Never log live requests, responses or exceptions.
import Client from "tester-sdk";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
const { revision, endpoint } = JSON.parse(
  readFileSync(
    new URL("./node_modules/.settings.json", import.meta.url),
    "utf8",
  ),
);
export function liveAdapter({ timeoutMs = 150000 } = {}) {
  const apiKey = process.env.MT_TESTER_KEY?.trim();
  if (!apiKey) throw Error("No live credential configured.");
  const client = new Client({
    apiKey,
    baseURL: endpoint,
    privateInference: true,
    // Let the explicit signal expire first so transport errors stay distinguishable.
    timeout: timeoutMs + 5000,
  });
  return {
    revision,
    tools: "none",
    async assess({ instructions, ...input }) {
      const meta = { attempt: randomUUID(), model: revision, queueMs: 0 };
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        const result = await client.chat.completions.create(
          {
            model: revision,
            temperature: 0,
            stream: false,
            max_tokens: 8192,
            messages: [
              { role: "system", content: instructions },
              { role: "user", content: JSON.stringify(input) },
            ],
          },
          { signal },
        );
        const choice = result.choices?.[0],
          u = result.usage;
        const usage = {
          input: u?.prompt_tokens,
          output: u?.completion_tokens,
          total: u?.total_tokens,
        };
        if (
          result.model !== revision ||
          !Object.values(usage).every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          ) ||
          usage.input + usage.output !== usage.total
        )
          return {
            ...meta,
            dispatched: 1,
            failure: "Unverified response metadata.",
          };
        const base = { ...meta, dispatched: 1, usage };
        if (
          choice?.message?.role !== "assistant" ||
          choice.message.tool_calls?.length ||
          choice.finish_reason !== "stop"
        )
          return { ...base, failure: "Incomplete or unsupported response." };
        try {
          return { ...base, answer: JSON.parse(choice.message.content) };
        } catch {
          return { ...base, failure: "Invalid JSON." };
        }
      } catch (error) {
        const timedOut =
          signal.aborted ||
          error?.name === "TimeoutError" ||
          error?.name === "APIConnectionTimeoutError";
        return {
          ...meta,
          ...(timedOut ? { timedOut: true } : {}),
          dispatched: 0,
          unknownOutcome: true,
          failure: "Delivery could not be confirmed.",
        };
      }
    },
  };
}
