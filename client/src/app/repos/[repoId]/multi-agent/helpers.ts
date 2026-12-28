/** Helpers shared by the Multi-Agent Review screens. */
import type { AgentColumn } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";
import { AGENT_ICONS, COLUMN_PALETTE } from "./constants";

/** The colour of the nth agent card on the Configure screen. */
export function paletteColor(index: number): string {
  return COLUMN_PALETTE[index % COLUMN_PALETTE.length]!;
}

/** Same thresholds as the score ring (`CircularScore`). */
export function scoreColor(score: number): string {
  return score >= 75 ? "var(--ok)" : score >= 50 ? "var(--warn)" : "var(--crit)";
}

/** The colour of an agent's result: its score ring's, neutral while there is no score. */
export function resultColor({ status, score }: Pick<AgentColumn, "status" | "score">): string {
  return status === "done" && score != null ? scoreColor(score) : "var(--text-muted)";
}

/** The agent's icon, picked by its name; Cpu for a deleted agent or an unknown topic. */
export function agentIcon(name: string | null): IconName {
  return AGENT_ICONS.find(([topic]) => name != null && topic.test(name))?.[1] ?? "Cpu";
}

/** Milliseconds as "8.2s"; "—" when unknown. */
export function formatDuration(ms: number | null | undefined): string {
  return ms == null ? "—" : `${(ms / 1000).toFixed(1)}s`;
}
