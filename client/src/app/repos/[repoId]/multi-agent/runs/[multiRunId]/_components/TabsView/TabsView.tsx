"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { sortBySeverity } from "@/components/findings-severity";
import { useFindingAction } from "@/lib/hooks/reviews";
import { agentIcon, resultColor } from "../../../../helpers";
import { AgentSummaryCard } from "../AgentSummaryCard";
import { ColumnStatus } from "../ColumnStatus";
import { s } from "./styles";

/** How a tab is addressed in `?agent=`: a deleted agent has no id, so its run's. */
const tabKey = (c: AgentColumn) => c.agent_id ?? c.run_id;

interface TabsViewProps {
  multiRunId: string;
  prId: string;
  columns: AgentColumn[];
  /** `?agent=`; an unknown or absent value selects the first agent. */
  agentParam: string | null;
  onSelectAgent: (key: string) => void;
  onViewTrace: (runId: string) => void;
}

/** One tab per agent: summary card and the shared finding cards. */
export function TabsView({ multiRunId, prId, columns, agentParam, onSelectAgent, onViewTrace }: TabsViewProps) {
  const t = useTranslations("multiAgent");
  const action = useFindingAction({ multiRunId });
  const found = columns.findIndex((c) => tabKey(c) === agentParam);
  const index = found === -1 ? 0 : found;
  const column = columns[index];
  if (!column) return null;

  return (
    <div>
      <div role="tablist" style={s.tabList}>
        {columns.map((c, i) => {
          const color = resultColor(c);
          const AgentIcon = Icon[agentIcon(c.agent_name)];
          return (
            <button
              key={c.run_id}
              type="button"
              role="tab"
              aria-selected={i === index}
              style={s.tab(i === index, color)}
              onClick={() => onSelectAgent(tabKey(c))}
            >
              <AgentIcon size={14} style={s.tabIcon(i === index, color)} />
              {c.agent_name ?? t("results.deletedAgent")}
              {c.status === "done" && c.score != null && (
                <span className="mono tnum" style={s.score(c.score)}>
                  {c.score}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" style={s.panel}>
        <AgentSummaryCard column={column} onViewTrace={onViewTrace} />
        {column.status !== "done" ? (
          <ColumnStatus column={column} showsRunningLabel />
        ) : column.findings.length === 0 ? (
          <div style={s.empty}>{t("results.noFindings")}</div>
        ) : (
          sortBySeverity(column.findings).map((f) => (
            <FindingCard
              key={f.id}
              f={f}
              agentId={column.agent_id}
              pending={action.isPending}
              onAction={(kind) => action.mutate({ findingId: f.id, action: kind, prId })}
            />
          ))
        )}
      </div>
    </div>
  );
}
