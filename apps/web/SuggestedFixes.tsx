import { Wrench, CheckCircle2 } from "lucide-react";
import type { TestView } from "../../packages/contracts/index.ts";
import { Button } from "../../packages/ui/button.tsx";

export function SuggestedFixes({
  test,
  apply,
  disabled = false,
}: {
  test: TestView;
  apply: (duty?: string) => void;
  disabled?: boolean;
}) {
  const { fixes = [], revision, log } = test;
  const saved = log.at(-1)?.appliedFixes;
  const multiple = fixes.length > 1;
  return (
    <>
      {saved && (
        <div role="status" className="fixReceipt">
          <CheckCircle2 />
          Revision {revision} saved ·{" "}
          {saved.length === 1 ? "1 fix" : saved.length + " fixes"} applied.
          Approval pending.
        </div>
      )}
      {!!fixes.length && (
        <div className="fixPanel">
          <div className="fixHead">
            <Wrench />
            Oracle {multiple ? "suggestions" : "suggestion"}
          </div>
          {fixes.map((f) => (
            <div key={f.duty} className="fixRow">
              <div>
                <b>{test.duties.find((d) => d.id === f.duty)?.label}</b>
                <p>{f.explanation}</p>
                {f.before.field !== f.after.field && (
                  <p>
                    {f.before.field} → {f.after.field}
                  </p>
                )}
              </div>
              <Button
                disabled={disabled}
                variant={multiple ? "outline" : "default"}
                onClick={() => apply(f.duty)}
              >
                {multiple ? "Apply fix" : "Apply suggested fix"}
              </Button>
            </div>
          ))}
          <div className="fixRow">
            <span>Saves a new revision for approval.</span>
            {multiple && (
              <Button disabled={disabled} onClick={() => apply()}>
                Apply all {fixes.length} fixes
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
