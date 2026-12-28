/* multi-run.ts — what both "start a multi-agent run" screens share. */
import { ApiError } from "./api";

/** The id of the multi-run that blocked a start with 409, or null for any other error. */
export function activeMultiRunId(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "multi_run_active") return null;
  const details = error.details as { multi_run_id?: unknown } | null | undefined;
  return typeof details?.multi_run_id === "string" ? details.multi_run_id : null;
}
