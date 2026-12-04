/* /eval — Eval Dashboard: every agent with its latest eval metrics and the 20
   latest eval runs across agents (SPEC-007). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { ApiError } from "@/lib/api";
import { useEvalDashboard, useRunAllEvals } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { AgentEvalRow } from "../AgentEvalRow";
import { RecentEvalRunRow } from "../RecentEvalRunRow";
import { describeSkipped, extractSkipped } from "./helpers";
import { s } from "./styles";

const COLUMNS = ["agent", "ranAt", "version", "recall", "precision", "citation", "pass"] as const;

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const dashboard = useEvalDashboard();
  const runAll = useRunAllEvals();
  const agents = dashboard.data?.agents ?? [];
  const runs = dashboard.data?.recent_runs ?? [];

  const crumb = [{ label: t("dashboard.breadcrumbLab") }, { label: t("dashboard.breadcrumb") }];

  const onRunAll = () =>
    runAll.mutate(undefined, {
      onError: (e) => {
        const skipped = e instanceof ApiError ? extractSkipped(e.details) : [];
        notify.error(
          skipped.length > 0
            ? t("dashboard.runAllFailed", {
                reasons: describeSkipped(skipped, agents, (agent, reason) =>
                  t("dashboard.reason", { agent, reason: t(`skipReason.${reason}`) }),
                ),
              })
            : e instanceof Error
              ? e.message
              : t("dashboard.loadError"),
        );
      },
    });

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.head}>
          <div style={s.headText}>
            <h1 style={s.title}>{t("dashboard.title")}</h1>
            <div style={s.subtitle}>{t("dashboard.subtitle")}</div>
          </div>
          <Button kind="primary" size="sm" icon="Play" loading={runAll.isPending} onClick={onRunAll}>
            {t("dashboard.runAll")}
          </Button>
        </div>

        {dashboard.isLoading ? (
          <Skeleton height={240} />
        ) : dashboard.isError ? (
          <ErrorState title={t("dashboard.loadError")} onRetry={() => dashboard.refetch()} />
        ) : (
          <>
            <SectionLabel icon="Cpu">{t("dashboard.agents")}</SectionLabel>
            <div style={s.agents}>
              {agents.map((a) => (
                <AgentEvalRow key={a.agent_id} agent={a} />
              ))}
            </div>

            <SectionLabel icon="History">{t("dashboard.recentRuns")}</SectionLabel>
            <div style={s.tableWrap}>
              {runs.length === 0 ? (
                <div style={s.empty}>{t("dashboard.empty")}</div>
              ) : (
                <table style={s.table}>
                  <thead>
                    <tr>
                      {COLUMNS.map((c) => (
                        <th key={c} style={s.th}>
                          {t(`dashboard.table.${c}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => (
                      <RecentEvalRunRow key={r.id} run={r} />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
