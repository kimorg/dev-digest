/** Helpers for MultiRunResultsView. */
import type { Agent, AgentColumn } from "@devdigest/shared";

/** The agents of a run that can be selected again: deleted ones have no id, and
    disabled ones are left out once the agent list is known. */
export function rerunnableAgentIds(columns: Pick<AgentColumn, "agent_id">[], agents: Agent[] | undefined): string[] {
  const ids = columns.flatMap((c) => (c.agent_id ? [c.agent_id] : []));
  if (!agents) return ids;
  const enabled = new Set(agents.filter((a) => a.enabled).map((a) => a.id));
  return ids.filter((id) => enabled.has(id));
}
