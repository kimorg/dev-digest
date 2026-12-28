"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { s } from "../../styles";

interface AgentPickRowProps {
  agent: Agent;
  isChecked: boolean;
  isDisabled: boolean;
  onToggle: (agentId: string) => void;
}

/** One picker row: checkbox, icon, name and the time estimate. */
export function AgentPickRow({ agent, isChecked, isDisabled, onToggle }: AgentPickRowProps) {
  const t = useTranslations("prReview");
  return (
    <div style={s.row}>
      <Checkbox
        checked={isChecked}
        disabled={isDisabled}
        onChange={() => onToggle(agent.id)}
        label={
          <span style={s.rowLabel}>
            <Icon.Cpu size={14} style={s.rowIcon} />
            <span style={s.rowName}>{agent.name}</span>
            <span className="mono tnum" style={s.rowEstimate}>
              {agent.has_history && agent.est_duration_ms != null
                ? t("runReview.estimate", { seconds: Math.round(agent.est_duration_ms / 1000) })
                : t("runReview.noEstimate")}
            </span>
          </span>
        }
      />
    </div>
  );
}
