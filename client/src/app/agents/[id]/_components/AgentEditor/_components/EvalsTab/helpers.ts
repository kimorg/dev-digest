/* Pure helpers for the Evals tab: row status, chip, counters. */
import type { EvalCaseListItem } from "@devdigest/shared";

export type CaseStatus = "passed" | "failed" | "errored" | "running" | "never";

/** Status of a row from the case's latest result of any kind. */
export function caseStatus(c: EvalCaseListItem): CaseStatus {
  return c.latest_result?.status ?? "never";
}

/** The "X / Y passing" counter: active cases whose latest result is `passed`. */
export function countPassing(cases: readonly EvalCaseListItem[]): { passed: number; total: number } {
  return { passed: cases.filter((c) => caseStatus(c) === "passed").length, total: cases.length };
}

export type CaseChip =
  | { kind: "expected"; severity: string; category: string }
  | { kind: "mustNotFlag" }
  | { kind: "empty" };

/** Chip of a row: "SEVERITY · category", "must not flag" (with ranges) or "empty []". */
export function caseChip(c: EvalCaseListItem): CaseChip {
  if (c.case_kind === "must_not_flag") return c.expected_output.length > 0 ? { kind: "mustNotFlag" } : { kind: "empty" };
  const first = c.expected_output[0];
  return { kind: "expected", severity: first?.severity ?? "", category: first?.category ?? "" };
}

/** Text of a "SEVERITY · category" chip; empty parts are left out. */
export function expectedChipText(chip: { severity: string; category: string }): string {
  return [chip.severity.toUpperCase(), chip.category].filter(Boolean).join(" · ");
}

/** How many findings a case expected / the agent kept in its latest result. */
export function expectedAndGot(c: EvalCaseListItem): { expected: number; got: number } | null {
  const r = c.latest_result;
  if (!r || r.status === "running") return null;
  return { expected: r.expected_count ?? c.expected_output.length, got: r.kept.length };
}

export type SourceTag = { kind: "pr"; number: number } | { kind: "finding" } | { kind: "manual" };

/** Source tag of a row (AC-21): "from PR #N" for a finding-born case, "manual" for a
 *  hand-authored one. Once the source finding is deleted (`source_finding_id` set to null)
 *  the case stays but loses its tag (EC-4). */
export function sourceTag(c: EvalCaseListItem): SourceTag | null {
  if (c.source !== "finding") return { kind: "manual" };
  if (c.source_finding_id == null) return null;
  const n = c.input_meta.pr_number;
  return n != null ? { kind: "pr", number: n } : { kind: "finding" };
}
