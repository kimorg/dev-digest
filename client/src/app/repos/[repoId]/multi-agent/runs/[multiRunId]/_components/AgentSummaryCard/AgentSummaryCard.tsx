"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { formatCost } from "@/lib/format-cost";
import { formatDuration, resultColor } from "../../../../helpers";
import { s } from "./styles";

interface AgentSummaryCardProps {
  column: AgentColumn;
  onViewTrace: (runId: string) => void;
}

/** The selected agent's score, summary, trace link, time and cost. */
export function AgentSummaryCard({ column, onViewTrace }: AgentSummaryCardProps) {
  const t = useTranslations("multiAgent");
  const color = resultColor(column);
  const isDone = column.status === "done";
  return (
    <div style={s.root(color)}>
      {isDone && column.score != null && <CircularScore score={column.score} />}
      <div style={s.text}>
        <div style={s.name(color)}>{column.agent_name ?? t("results.deletedAgent")}</div>
        {isDone && <div style={s.summary}>{column.summary ?? t("results.noSummary")}</div>}
      </div>
      <div style={s.side}>
        <button type="button" className="mono" style={s.traceButton} onClick={() => onViewTrace(column.run_id)}>
          {t("results.viewTrace")}
        </button>
        <span className="mono tnum" style={s.meta}>
          {t("results.columnMeta", {
            duration: formatDuration(column.duration_ms),
            cost: formatCost(column.cost_usd),
          })}
        </span>
      </div>
    </div>
  );
}
