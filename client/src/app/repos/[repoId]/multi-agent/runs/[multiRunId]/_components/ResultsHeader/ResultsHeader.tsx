"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { formatCost } from "@/lib/format-cost";
import { formatDuration } from "../../../../helpers";
import type { ResultsViewMode } from "../MultiRunResultsView/hooks/useMultiRunUrlState";
import { RecentRunsSelect } from "./_components/RecentRunsSelect";
import { s } from "./styles";

const VIEW_MODES: ResultsViewMode[] = ["columns", "tabs"];

interface ResultsHeaderProps {
  run: MultiAgentRun;
  view: ResultsViewMode;
  onViewChange: (view: ResultsViewMode) => void;
  onConfigure: () => void;
  onSelectRun: (multiRunId: string) => void;
}

/** Row 1: actions and title; row 2: the PR and the totals. */
export function ResultsHeader({ run, view, onViewChange, onConfigure, onSelectRun }: ResultsHeaderProps) {
  const t = useTranslations("multiAgent");
  const intent =
    run.intent_cost_usd === 0
      ? t("results.intentReused")
      : t("results.intent", { cost: formatCost(run.intent_cost_usd) });
  const totals = [
    t("results.meta", {
      count: run.agent_count,
      elapsed: formatDuration(run.elapsed_ms),
      cost: formatCost(run.total_cost_usd),
    }),
    run.cost_incomplete ? t("results.costIncomplete") : null,
    `· ${intent}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <div style={s.row}>
        <Button kind="secondary" size="sm" icon="Settings" onClick={onConfigure}>
          {t("results.configureRun")}
        </Button>
        <h1 style={s.title}>{t("title")}</h1>
        <span style={s.subtitle}>{t("results.selectedAgents", { count: run.agent_count })}</span>
        <div style={s.right}>
          <RecentRunsSelect prId={run.pr_id} onSelect={onSelectRun} />
          <div role="group" aria-label={t("results.viewLabel")} style={s.segmented}>
            {VIEW_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={view === mode}
                style={s.segment(view === mode)}
                onClick={() => onViewChange(mode)}
              >
                {t(`results.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div style={s.row}>
        <span className="mono" style={s.prNumber}>
          #{run.pr_number}
        </span>
        <span style={s.prTitle}>{run.pr_title}</span>
        <span className="tnum" style={s.totals}>
          <Icon.Cpu size={14} style={s.totalsIcon} />
          {totals}
        </span>
      </div>
    </div>
  );
}
