import type { BlindInput } from "../../packages/oracle/blind.ts";
import type { AuditCall } from "../../packages/contracts/blind.ts";
import type { Tester, TesterInput } from "../../packages/execution/index.ts";

export type ProviderResult = Pick<
  AuditCall,
  "model" | "usage" | "attempt" | "queueMs" | "failure"
> & { answer?: unknown; unknownOutcome?: boolean };
export type Provider = (input: BlindInput) => Promise<ProviderResult>;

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
// The inspection build does not load external providers.
export async function connect(_options?:{captureInvalid?:boolean}):Promise<{reviewer:Provider;tester:Tester}|undefined>{return undefined}
export async function reviewProvider():Promise<Provider|undefined>{return undefined}
