/* AgentEvalRow — an agent on the Eval Dashboard: name, model, last completed
   run, recall sparkline, RECALL · PREC · CITE, chevron. The whole row opens the
   agent's eval page. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, Sparkline } from "@devdigest/ui";
import type { EvalDashboardAgent } from "@devdigest/shared";
import { formatRunStamp, toPercent } from "@/lib/eval-format";
import { useLiveEvalRun } from "@/lib/hooks/eval";
import { routes } from "@/lib/routes";
import { recallPoints, shownRun } from "../EvalDashboardView/helpers";
import { s } from "./styles";

export interface AgentEvalRowProps {
  agent: EvalDashboardAgent;
}

const METRICS = [
  { key: "recall", label: "recall", color: "var(--accent)" },
  { key: "precision", label: "precision", color: "var(--ok)" },
  { key: "citation_accuracy", label: "citation", color: "var(--warn)" },
] as const;

export function AgentEvalRow({ agent }: AgentEvalRowProps) {
  const t = useTranslations("eval");
  const live = useLiveEvalRun(agent.latest_run);
  const run = live?.status === "completed" ? live : shownRun(agent);
  const points = recallPoints(agent);
  const progress =
    live?.status === "running"
      ? t("status.running", { done: live.cases_done, total: live.cases_total })
      : live?.status === "queued"
        ? t("status.queued", { ahead: live.queue_ahead })
        : null;

  return (
    <Link href={routes.agentEval(agent.agent_id)} style={s.row} aria-label={t("dashboard.openAgent", { name: agent.agent_name })}>
      <span style={s.icon}>
        <Icon.Cpu size={18} />
      </span>
      <div style={s.main}>
        <div style={s.nameRow}>
          <span style={s.name}>{agent.agent_name}</span>
          <Badge mono>{agent.model}</Badge>
          {progress && <Badge color="var(--accent-text)">{progress}</Badge>}
        </div>
        <div style={s.sub}>
          {run
            ? t("dashboard.lastRun", {
                version: run.agent_version,
                ranAt: formatRunStamp(run.started_at ?? run.created_at),
                pass: t("pass.plain", { passed: run.cases_passed, total: run.cases_total }),
              })
            : t("dashboard.noRunsYet")}
        </div>
      </div>
      {run && points.length > 1 && <Sparkline data={points} color="var(--accent)" w={90} h={28} />}
      <div style={s.metrics}>
        {METRICS.map(({ key, label, color }) => {
          const pct = run ? toPercent(run[key]) : null;
          return (
            <div key={key} style={s.metric}>
              <span style={s.metricLabel}>{t(`dashboard.${label}`)}</span>
              <span className="tnum" style={s.metricValue(color)}>
                {!run ? t("metrics.dash") : pct == null ? t("metrics.na") : `${pct}%`}
              </span>
            </div>
          );
        })}
      </div>
      <Icon.ChevronRight size={16} style={s.chevron} />
    </Link>
  );
}
