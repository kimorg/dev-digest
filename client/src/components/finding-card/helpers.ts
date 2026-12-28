import type { AgentColumnFindingState, FindingRecord } from "@devdigest/shared";

/** What the card renders. A persisted `FindingRecord` (decision timestamps) and a
    multi-run column finding (`state`) both fit. */
export type FindingCardFinding = Pick<
  FindingRecord,
  | "id"
  | "severity"
  | "category"
  | "title"
  | "file"
  | "start_line"
  | "end_line"
  | "rationale"
  | "suggestion"
  | "confidence"
> & {
  accepted_at?: string | null;
  dismissed_at?: string | null;
  state?: AgentColumnFindingState;
};

/** The reviewer's decision, from whichever form the finding carries it in. */
export function cardState(f: FindingCardFinding): { accepted: boolean; dismissed: boolean } {
  return {
    accepted: !!f.accepted_at || f.state === "accepted",
    dismissed: !!f.dismissed_at || f.state === "dismissed",
  };
}
