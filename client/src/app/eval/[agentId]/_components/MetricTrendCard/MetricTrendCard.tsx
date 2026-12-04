/* MetricTrendCard — METRIC TREND: recall / precision / citation per completed
   eval run, chronological. Fewer than 2 points → a hint instead of a chart. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { LineChart, SectionLabel } from "@devdigest/ui";
import type { EvalTrendPoint } from "@devdigest/shared";
import { toTrendSeries, trendDomain } from "../AgentEvalView/helpers";
import { s } from "./styles";

export interface MetricTrendCardProps {
  trend: readonly EvalTrendPoint[];
}

const LEGEND = [
  { key: "recall", color: "var(--accent)" },
  { key: "precision", color: "var(--ok)" },
  { key: "citation", color: "var(--warn)" },
] as const;

export function MetricTrendCard({ trend }: MetricTrendCardProps) {
  const t = useTranslations("eval");
  const data = React.useMemo(() => toTrendSeries(trend), [trend]);
  const domain = trendDomain(data);
  const hasTrend = data.recall.length >= 2;
  return (
    <div style={s.card}>
      <SectionLabel
        icon="TrendingUp"
        right={
          <div style={s.legend}>
            {LEGEND.map(({ key, color }) => (
              <span key={key} style={s.legendItem(color)}>
                {t(`agentPage.legend.${key}`)}
              </span>
            ))}
          </div>
        }
      >
        {t("agentPage.trend")}
      </SectionLabel>
      {hasTrend ? (
        <LineChart
          w={1200}
          h={220}
          yMin={domain.yMin}
          yMax={domain.yMax}
          series={LEGEND.map(({ key, color }) => ({ name: t(`agentPage.legend.${key}`), color, data: data[key] }))}
        />
      ) : (
        <div style={s.empty}>{t("agentPage.trendEmpty")}</div>
      )}
    </div>
  );
}
