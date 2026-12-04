/* Pure helpers for the Compare runs modal. */
import type { EvalCompareResult } from "@devdigest/shared";
import { formatCost } from "@/lib/format-cost";
import { toPercent } from "@/lib/eval-format";

/** "78%" or null (rendered "n/a"). */
export function percentText(ratio: number | null): string | null {
  const p = toPercent(ratio);
  return p == null ? null : `${p}%`;
}

/** Signed cost change as text for the Cost tile, e.g. "↑ +$0.02"; null when either cost is unknown. */
export function costDeltaText(base: number | null, head: number | null): string | null {
  if (base == null || head == null) return null;
  const d = head - base;
  if (d === 0) return `→ ${formatCost(0)}`;
  return `${d > 0 ? "↑ +" : "↓ −"}${formatCost(Math.abs(d))}`;
}

/** The two system prompts are identical. */
export function isPromptUnchanged(diff: EvalCompareResult["prompt_diff"]): boolean {
  return diff.every((l) => l.kind === "same");
}

/** The two runs did not cover the same set of cases. */
export function haveCaseSetsDiffered(c: Pick<EvalCompareResult, "only_in_base" | "only_in_head" | "changed_cases">): boolean {
  return c.only_in_base + c.only_in_head + c.changed_cases > 0;
}

/** "provider/model" label of one side of a model change. */
export function modelLabel(m: { provider: string; model: string }): string {
  return `${m.provider}/${m.model}`;
}
