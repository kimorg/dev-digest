"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, CircularScore, Icon, SEV } from "@devdigest/ui";
import type { AgentColumn as AgentColumnData } from "@devdigest/shared";
import { lineLabel, sortBySeverity } from "@/components/findings-severity";
import { formatCost } from "@/lib/format-cost";
import { agentIcon, formatDuration, resultColor } from "../../../../helpers";
import { ColumnStatus } from "../ColumnStatus";
import { s } from "./styles";

interface AgentColumnProps {
  column: AgentColumnData;
  onViewTrace: (runId: string) => void;
  onCancel: (runId: string) => void;
}

/** One agent of a multi-run: header, findings as plain text, footer. */
export function AgentColumn({ column, onViewTrace, onCancel }: AgentColumnProps) {
  const t = useTranslations("multiAgent");
  const color = resultColor(column);
  const AgentIcon = Icon[agentIcon(column.agent_name)];
  const isRunning = column.status === "running";
  const isDone = column.status === "done";

  return (
    <div data-testid="multi-run-column" style={s.root(color)}>
      <div style={s.header}>
        <span style={s.iconTile(color)}>
          <AgentIcon size={15} />
        </span>
        <div style={s.headerText}>
          <div style={s.name}>{column.agent_name ?? t("results.deletedAgent")}</div>
          <div className="mono tnum" style={s.meta}>
            {t("results.columnMeta", {
              duration: formatDuration(column.duration_ms),
              cost: formatCost(column.cost_usd),
            })}
          </div>
        </div>
        {isRunning && <span style={s.running}>{t("results.status.running")}</span>}
        {isDone && column.score != null && <CircularScore score={column.score} size={34} stroke={3} />}
      </div>

      <div style={s.body}>
        {!isDone ? (
          <ColumnStatus column={column} />
        ) : column.findings.length === 0 ? (
          <div style={s.empty}>{t("results.noFindings")}</div>
        ) : (
          sortBySeverity(column.findings).map((f) => {
            const sev = SEV[f.severity];
            const SevIcon = Icon[sev.icon];
            return (
              <div key={f.id} style={s.finding(sev.c)}>
                <div style={s.findingTitle}>
                  <SevIcon size={13} aria-label={sev.label} style={s.findingIcon(sev.c)} />
                  <span>{f.title}</span>
                </div>
                <div className="mono" style={s.findingLocation}>
                  {f.file}:{lineLabel(f)}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div style={s.footer}>
        <button type="button" className="mono" style={s.traceButton} onClick={() => onViewTrace(column.run_id)}>
          {t("results.viewTrace")}
        </button>
        {isRunning ? (
          <Button kind="danger" size="sm" onClick={() => onCancel(column.run_id)}>
            {t("results.cancel")}
          </Button>
        ) : (
          <span style={s.count}>{t("results.findingsCount", { count: column.findings.length })}</span>
        )}
      </div>
    </div>
  );
}
