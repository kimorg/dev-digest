/** Time a single case may run before its model call is cancelled (AC-59, AC-60). */
export const EVAL_CASE_TIMEOUT_MS = 120_000;
/** Cases of one eval run that execute at the same time (AC-58). */
export const MAX_CONCURRENT_CASES = 2;
/** A `running` run with no progress for this long is failed as `stale_run` (AC-74). */
export const STALE_RUN_MS = 900_000;
/** Largest frozen / hand-authored case diff, in bytes (AC-12, AC-44). */
export const MAX_CASE_DIFF_BYTES = 204_800;
export const MAX_PR_TITLE_CHARS = 200;
export const MAX_PR_BODY_CHARS = 4000;
/** Eval runs on the dashboard's recent-runs table (AC-97). */
export const RECENT_EVAL_RUNS_LIMIT = 20;
/** Points of the recall sparkline on an agent row (AC-93). */
export const RECALL_TREND_POINTS = 10;
/** Upper bound of runs read for one agent's history. */
export const AGENT_RUNS_LIMIT = 200;
/** Longest error text stored on a case result or run. */
export const MAX_ERROR_CHARS = 500;
/** Longest case name the API accepts. */
export const MAX_CASE_NAME_CHARS = 200;

export const EVAL_ERROR_TIMEOUT = 'timeout';
export const EVAL_ERROR_SERVER_RESTART = 'server_restart';
export const EVAL_ERROR_STALE_RUN = 'stale_run';

export const EVAL_RUN_RATE_LIMIT = { max: 5, timeWindow: '1 minute' } as const;
export const RUN_ALL_RATE_LIMIT = { max: 2, timeWindow: '1 minute' } as const;
export const CASE_RUN_RATE_LIMIT = { max: 20, timeWindow: '1 minute' } as const;
export const DRY_RUN_RATE_LIMIT = { max: 20, timeWindow: '1 minute' } as const;
