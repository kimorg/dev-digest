"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { formatCost } from "@/lib/format-cost";
import { agentIcon, formatDuration } from "../../helpers";
import { s } from "./styles";

interface AgentChoiceCardProps {
  agent: Agent;
  color: string;
  isChecked: boolean;
  isDisabled: boolean;
  onToggle: (agentId: string) => void;
}

/** One selectable agent with its description and run estimate. */
export function AgentChoiceCard({ agent, color, isChecked, isDisabled, onToggle }: AgentChoiceCardProps) {
  const t = useTranslations("multiAgent");
  const AgentIcon = Icon[agentIcon(agent.name)];
  return (
    <div style={s.card(isChecked, color)}>
      <Checkbox
        align="flex-start"
        checked={isChecked}
        disabled={isDisabled}
        onChange={() => onToggle(agent.id)}
        label={
          <span style={s.content}>
            <span style={s.iconTile(color)}>
              <AgentIcon size={16} />
            </span>
            <span style={s.text}>
              <span style={s.name}>{agent.name}</span>
              <span style={s.description}>{agent.description}</span>
            </span>
            <span className="mono tnum" style={s.estimate}>
              {agent.has_history
                ? t("configure.cardEstimate", {
                    duration: formatDuration(agent.est_duration_ms),
                    cost: formatCost(agent.est_cost_usd),
                  })
                : t("configure.noHistory")}
            </span>
          </span>
        }
      />
    </div>
  );
}
