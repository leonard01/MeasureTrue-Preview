import type { Assumption } from "../../packages/contracts/blind.ts";
const show = (value: unknown): string =>
  value === null
    ? "Unknown"
    : typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : Array.isArray(value)
        ? value.map(show).join(", ")
        : typeof value === "object"
          ? Object.entries(value as Record<string, unknown>)
              .map(([k, v]) => label(k) + " · " + show(v))
              .join(" · ")
          : String(value);
function label(key: string) {
  return (key[0].toUpperCase() + key.slice(1))
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^./, (s) => s.toUpperCase());
}
export function Facts({ data }: { data?: Record<string, unknown> }) {
  if (!data || !Object.keys(data).length) return null;
  return (
    <div className="policyFacts">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          {label(k)} · <b>{show(v)}</b>
        </div>
      ))}
    </div>
  );
}
export function Assumptions({ items }: { items?: Assumption[] }) {
  if (!items?.length) return null;
  return (
    <details open={items.some((x) => !x.evidence.length)}>
      <summary>Assumptions and evidence ({items.length})</summary>
      {items.map(({ claim, evidence }, i) => (
        <p key={i}>
          {claim}
          <br />
          <small>
            {evidence.length
              ? evidence.join(", ")
              : "Missing support · human review required"}
          </small>
        </p>
      ))}
    </details>
  );
}
