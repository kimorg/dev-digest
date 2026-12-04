/* Pure helpers for the eval case modal: diff files, expected-output parsing,
   the skeleton element, and the result banner. */
import type { EvalCaseResult, EvalExpectation } from "@devdigest/shared";

export interface DiffFile {
  path: string;
  added: number;
  removed: number;
}

/** Files of a unified diff with their added / removed line counts. */
export function diffFiles(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let inHunk = false;
  let hasPlusHeader = true;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      current = { path: m?.[2] ?? line.slice("diff --git ".length), added: 0, removed: 0 };
      files.push(current);
      inHunk = false;
      hasPlusHeader = false;
    } else if (line.startsWith("+++ ") && !inHunk) {
      const path = line.slice(4).replace(/^b\//, "");
      if (current && !hasPlusHeader) {
        if (path !== "/dev/null") current.path = path;
      } else {
        // A diff without `diff --git` headers: the +++ line names the file.
        current = { path, added: 0, removed: 0 };
        files.push(current);
      }
      hasPlusHeader = true;
    } else if (line.startsWith("@@")) {
      inHunk = true;
    } else if (current && inHunk) {
      if (line.startsWith("+")) current.added += 1;
      else if (line.startsWith("-")) current.removed += 1;
    }
  }
  return files;
}

function isPositiveInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1;
}

function isExpectation(v: unknown): v is EvalExpectation {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.file === "string" &&
    e.file.length > 0 &&
    isPositiveInt(e.start_line) &&
    isPositiveInt(e.end_line) &&
    e.end_line >= e.start_line &&
    (e.severity === undefined || e.severity === "CRITICAL" || e.severity === "WARNING" || e.severity === "SUGGESTION") &&
    (e.category === undefined || ["bug", "security", "perf", "style", "test"].includes(e.category as string)) &&
    (e.title === undefined || typeof e.title === "string")
  );
}

export type ParsedExpected = { ok: true; value: EvalExpectation[] } | { ok: false };

/** Expected-output text → expectations, or `{ ok: false }` when it is not a valid array of them.
    Mirrors the `EvalExpectation` contract (the client only imports contract types, never schemas). */
export function parseExpected(text: string): ParsedExpected {
  try {
    const raw: unknown = JSON.parse(text);
    return Array.isArray(raw) && raw.every(isExpectation) ? { ok: true, value: raw } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export function formatExpected(value: readonly EvalExpectation[]): string {
  return JSON.stringify(value, null, 2);
}

/** A starter element for "+ Finding skeleton": the first file of the diff. */
export function skeletonExpectation(diff: string, title: string): EvalExpectation {
  return {
    file: diffFiles(diff)[0]?.path ?? "",
    start_line: 1,
    end_line: 1,
    severity: "WARNING",
    category: "bug",
    title,
  };
}

/** Append a skeleton to the current expected-output text (a broken text is replaced by a fresh array). */
export function appendSkeleton(text: string, diff: string, title: string): string {
  const parsed = parseExpected(text);
  return formatExpected([...(parsed.ok ? parsed.value : []), skeletonExpectation(diff, title)]);
}

export type BannerTone = "ok" | "crit" | "warn";

export interface ResultBanner {
  tone: BannerTone;
  labelKey: "lastPassed" | "lastFailed" | "lastErrored";
  passed: number;
  seconds: string;
  costUsd: number | null;
}

/** Result banner of a finished dry run. */
export function toResultBanner(r: Pick<EvalCaseResult, "status" | "duration_ms" | "cost_usd">): ResultBanner {
  const labelKey = r.status === "passed" ? "lastPassed" : r.status === "errored" ? "lastErrored" : "lastFailed";
  const tone: BannerTone = r.status === "passed" ? "ok" : r.status === "errored" ? "warn" : "crit";
  return {
    tone,
    labelKey,
    passed: r.status === "passed" ? 1 : 0,
    seconds: ((r.duration_ms ?? 0) / 1000).toFixed(1),
    costUsd: r.cost_usd,
  };
}
