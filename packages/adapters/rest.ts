import { Value } from "@sinclair/typebox/value";
import {
  connectionSchema,
  probeSchema,
  observationSchema,
  type Connection,
  type Probe,
  type Observation,
} from "../contracts/projects.ts";
import { Invalid } from "../oracle/index.ts";
import { digest } from "../core/digest.ts";
export type Transport = (
  input: Probe,
  signal: AbortSignal,
) => Promise<Response>;
export type Adapter = {
  connection: Connection;
  execute: (request: Probe, signal: AbortSignal) => Promise<Observation>;
};

// Connections are registered by the operator. A test cannot supply a URL, a credential or a write operation.
export function restAdapter(
  connection: Connection,
  send: Transport,
  secret?: string,
): Adapter {
  if (
    !Value.Check(connectionSchema, connection) ||
    connection.limits.timeoutMs < 1 ||
    connection.limits.timeoutMs > 60000
  )
    throw Error("Invalid AUT registration.");
  const { capabilities, limits } = connection;
  return {
    connection,
    async execute(request, signal) {
      if (
        !Value.Check(probeSchema, request) ||
        request.version !== connection.version ||
        request.maxCostUsd !== limits.maxCostUsd ||
        capabilities.reply !== "available"
      )
        throw new Invalid("Unsupported probe.");
      signal.throwIfAborted();
      const response = await send(request, signal);
      if (!response.ok || !response.body) throw new Invalid("AUT unavailable.");
      const reader = response.body.getReader();
      let size = 0;
      const parts: Uint8Array[] = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 65536) throw new Invalid("Response too large.");
          parts.push(value);
        }
      } finally {
        await reader.cancel();
      }
      const result: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
      if (
        (secret && JSON.stringify(result).includes(secret)) ||
        !Value.Check(observationSchema, result) ||
        result.version !== request.version ||
        !Object.keys(result.reply).length ||
        Object.values(result.reply).every((t) => !t.trim()) ||
        (result.usage?.costUsd ?? 0) > limits.maxCostUsd ||
        (result.trace && capabilities.trace !== "available") ||
        (result.usage && capabilities.usage !== "available")
      )
        throw new Invalid("Unexpected evidence or usage.");
      return result;
    },
  };
}
export function stagingAdapter(env: NodeJS.ProcessEnv): Adapter | undefined {
  if (!env.MT_AUT_URL) return;
  const url = new URL(env.MT_AUT_URL);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !env.MT_AUT_VERSION ||
    env.MT_AUT_READ_ONLY !== "true"
  )
    throw Error("Register a read-only HTTPS staging endpoint and version.");
  const secret = env.MT_AUT_TOKEN;
  const capability = (v?: string) =>
    v === "available" || v === "unavailable" ? v : "unknown";
  return restAdapter(
    {
      id: "staging-" + digest(url.href).slice(0, 16),
      name: "Registered staging service",
      version: env.MT_AUT_VERSION,
      environment: "staging",
      contract: "read-only-v1",
      capabilities: {
        reply: "available",
        trace: capability(env.MT_AUT_TRACE),
        usage: capability(env.MT_AUT_USAGE),
        reset: "unknown",
      },
      limits: {
        timeoutMs: 10000,
        maxCostUsd: Number(env.MT_AUT_MAX_COST_USD ?? 0),
        minIntervalMs: 5000,
        readOnly: true,
      },
    },
    async (request, signal) => {
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal,
        headers: {
          "Content-Type": "application/json",
          ...(secret ? { Authorization: "Bearer " + secret } : {}),
        },
        body: JSON.stringify(request),
      });
      return response;
    },
    secret,
  );
}
