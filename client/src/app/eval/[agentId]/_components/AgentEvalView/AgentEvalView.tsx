/* /eval/[agentId]?range= — one agent's eval runs: regression callout, metric
   tiles, trend, runs table and Compare (SPEC-007). The range lives in the URL. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, Dropdown, ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { EvalMetricTile } from "@/components/eval-metric-tile";
import { ApiError, isNotFoundError } from "@/lib/api";
import { definedValues, deltaPoints, toPercent } from "@/lib/eval-format";
import { useAgent, useAgents } from "@/lib/hooks/agents";
import { isRunInProgress, useAgentEvalRuns, useLiveEvalRun, useStartEvalRun } from "@/lib/hooks/eval";
import { routes } from "@/lib/routes";
import { CompareRunsModal } from "../CompareRunsModal";
import { EvalRunsTable } from "../EvalRunsTable";
import { MetricTrendCard } from "../MetricTrendCard";
import { RegressionCallout } from "../RegressionCallout";
import { RANGE_KEYS, buildRegressionCallout, orderRuns, parseRange, rangeDays, toggleSelection } from "./helpers";
import { s } from "./styles";

const TILES = [
  { key: "recall", labelKey: "metrics.recall", color: "var(--accent)" },
  { key: "precision", labelKey: "metrics.precision", color: "var(--ok)" },
  { key: "citation_accuracy", labelKey: "metrics.citation", color: "var(--warn)" },
] as const;

export function AgentEvalView() {
  const t = useTranslations("eval");
  const { agentId } = useParams<{ agentId: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const range = parseRange(search.get("range"));

  const agent = useAgent(agentId);
  const agents = useAgents();
  const runs = useAgentEvalRuns(agentId, rangeDays(range));
  const startRun = useStartEvalRun(agentId);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [isComparing, setIsComparing] = React.useState(false);
  const compareOpener = React.useRef<HTMLElement | null>(null);

  const data = runs.data;
  const listedActive = data?.runs.find((r) => isRunInProgress(r.status)) ?? null;
  const active = useLiveEvalRun(listedActive);
  const latest = data?.latest_completed ?? null;
  const previous = data?.previous_completed ?? null;
  const callout = buildRegressionCallout(latest, previous);
  const trend = data?.trend ?? [];

  // A range or agent change keeps this view mounted: only ids still listed count as selected.
  const visibleSelected = selected.filter((id) => data?.runs.some((r) => r.id === id));
  const chosen = (data?.runs ?? []).filter((r) => visibleSelected.includes(r.id));
  const ordered = chosen.length === 2 ? orderRuns(chosen[0]!, chosen[1]!) : null;

  const withRange = (key: string) => (key === "30" ? undefined : { range: key });
  const goRange = (key: string) => router.replace(routes.agentEval(agentId, withRange(key)));
  const goAgent = (id: string) => router.push(routes.agentEval(id, withRange(range)));

  const crumb = [
    { label: t("agentPage.breadcrumbLab") },
    { label: t("agentPage.breadcrumb"), href: routes.evalDashboard() },
    { label: agent.data?.name ?? "" },
  ];

  if (isNotFoundError(agent.error)) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState fullScreen title={t("agentPage.loadError")} body={agent.error instanceof ApiError ? agent.error.message : undefined} />
      </AppShell>
    );
  }

  const runLabel = active
    ? active.status === "queued"
      ? t("evalsTab.queued", { ahead: active.queue_ahead })
      : t("evalsTab.running", { done: active.cases_done, total: active.cases_total })
    : t("agentPage.runEval");

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <Link href={routes.evalDashboard()} style={s.back}>
          <Icon.ChevronLeft size={14} />
          {t("agentPage.allAgents")}
        </Link>

        <div style={s.head}>
          <div style={s.headText}>
            <div style={s.titleRow}>
              <h1 style={s.title}>{agent.data?.name ?? <Skeleton height={28} width={200} />}</h1>
              {agent.data && <Badge mono>{agent.data.model}</Badge>}
            </div>
            <div style={s.subtitle}>
              {t("agentPage.subtitle", { runs: data?.runs.length ?? 0, cases: data?.active_cases ?? 0 })}
            </div>
          </div>
          <div style={s.controls}>
            <Dropdown
              width={230}
              align="right"
              trigger={
                <Button kind="secondary" size="sm" icon="Cpu" iconRight="ChevronDown" aria-label={t("agentPage.agentPicker")}>
                  {agent.data?.name ?? t("agentPage.agentPicker")}
                </Button>
              }
              items={(agents.data ?? []).map((a) => ({ label: a.name, onClick: () => goAgent(a.id) }))}
            />
            <Dropdown
              width={150}
              align="right"
              trigger={
                <Button kind="secondary" size="sm" icon="Calendar" aria-label={t("agentPage.rangeLabel")}>
                  {t(`agentPage.range.${range}`)}
                </Button>
              }
              items={RANGE_KEYS.map((k) => ({ label: t(`agentPage.range.${k}`), onClick: () => goRange(k) }))}
            />
            <Button
              kind="primary"
              size="sm"
              icon="Play"
              disabled={!!active || (data?.active_cases ?? 0) === 0}
              loading={startRun.isPending}
              onClick={() => startRun.mutate()}
            >
              {runLabel}
            </Button>
          </div>
        </div>

        {runs.isLoading ? (
          <Skeleton height={260} />
        ) : runs.isError || !data ? (
          <ErrorState title={t("agentPage.loadError")} onRetry={() => runs.refetch()} />
        ) : (
          <>
            {callout && <RegressionCallout callout={callout} />}

            <div style={s.tiles}>
              {TILES.map(({ key, labelKey, color }) => (
                <EvalMetricTile
                  key={key}
                  label={t(labelKey)}
                  color={color}
                  percent={latest ? toPercent(latest[key]) : null}
                  display={latest ? undefined : t("metrics.dash")}
                  deltaPts={latest && previous ? deltaPoints(latest[key], previous[key]) : null}
                  trend={definedValues(data.trend.map((p) => (key === "citation_accuracy" ? p.citation_accuracy : p[key])))}
                >
                  {key === "precision" && latest
                    ? t("metrics.strict", {
                        strict: toPercent(latest.strict_precision) == null ? t("metrics.na") : `${toPercent(latest.strict_precision)}%`,
                        unexpected: latest.unexpected_findings,
                      })
                    : null}
                </EvalMetricTile>
              ))}
            </div>

            <MetricTrendCard trend={trend} />

            <div>
              <div style={s.runsHead}>
                <SectionLabel icon="History">{t("agentPage.recentRuns")}</SectionLabel>
                <span style={s.selected}>{t("agentPage.selected", { count: visibleSelected.length })}</span>
                <div style={s.runsActions}>
                  <Button
                    kind="primary"
                    size="sm"
                    icon="GitMerge"
                    disabled={!ordered}
                    onClick={(e) => {
                      compareOpener.current = e.currentTarget;
                      setIsComparing(true);
                    }}
                  >
                    {t("agentPage.compare")}
                  </Button>
                </div>
              </div>
              <EvalRunsTable
                runs={data.runs}
                selected={visibleSelected}
                onToggle={(id) => setSelected(toggleSelection(visibleSelected, id))}
              />
            </div>
          </>
        )}
      </div>

      {isComparing && ordered && (
        <CompareRunsModal
          baseId={ordered[0].id}
          headId={ordered[1].id}
          restoreFocusTo={compareOpener}
          onClose={() => setIsComparing(false)}
        />
      )}
    </AppShell>
  );
}
