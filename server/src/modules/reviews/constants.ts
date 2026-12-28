/**
 * Review module constants.
 */
import type { Severity } from '@devdigest/shared';

/**
 * Studio review strategy. 'single-pass' = send the WHOLE diff in ONE LLM call.
 * We deliberately do NOT use 'auto'/map-reduce by default: map-reduce makes one
 * call PER FILE, which is slow and fragile (any single file's transient 5xx
 * fails the entire run) and unnecessary — the whole diff already fits the
 * model's context.
 */
export const REVIEW_STRATEGY = 'single-pass' as const;

/** How many agents one multi-agent run may have. */
export const MIN_MULTI_RUN_AGENTS = 2;
export const MAX_MULTI_RUN_AGENTS = 8;

/** A match group's title and a take's note are cut to this length. */
export const MATCH_TEXT_MAX_CHARS = 120;

/** Page size of `GET /pulls/:id/multi-agent-runs`. */
export const DEFAULT_MULTI_RUN_LIST_LIMIT = 10;
export const MAX_MULTI_RUN_LIST_LIMIT = 20;

/** Higher = more severe. */
export const SEVERITY_RANK: Record<Severity, number> = {
  SUGGESTION: 1,
  WARNING: 2,
  CRITICAL: 3,
};
