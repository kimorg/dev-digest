/* ConfigureRunView — /repos/:repoId/multi-agent: pick a PR, then the agents to
   fan out. The selection is shared with the PR page picker. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/pulls";
import { useRepoNotFound } from "@/lib/repo-context";
import {
  estimateSelection,
  MAX_MULTI_RUN_AGENTS,
  MIN_MULTI_RUN_AGENTS,
  selectFirst,
  toggleAgent,
} from "@/lib/agent-selection";
import { useSavedAgentSelection } from "@/lib/use-saved-agent-selection";
import { formatCost } from "@/lib/format-cost";
import { routes } from "@/lib/routes";
import { AgentChoiceCard } from "../AgentChoiceCard";
import { formatDuration, paletteColor } from "../../helpers";
import { PullRequestSelect } from "./_components/PullRequestSelect";
import { useStartMultiRun } from "./hooks/useStartMultiRun";
import { s } from "./styles";

export function ConfigureRunView() {
  const t = useTranslations("multiAgent");
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  const repoNotFound = useRepoNotFound(repoId);
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const [picked, setPicked] = React.useState<string | null>(null);

  const prNumber = picked ?? search.get("pr");
  const pr = pulls.data?.find((p) => String(p.number) === prNumber);
  const enabled = (agents.data ?? []).filter((a) => a.enabled);
  const enabledIds = enabled.map((a) => a.id);
  const [selected, select] = useSavedAgentSelection(enabledIds);
  const estimate = estimateSelection(enabled.filter((a) => selected.includes(a.id)));
  const isFull = selected.length >= MAX_MULTI_RUN_AGENTS;
  const hasEnough = selected.length >= MIN_MULTI_RUN_AGENTS;
  const { start, isStarting } = useStartMultiRun(repoId, () => void agents.refetch());

  const crumb = [{ label: t("title"), href: routes.multiAgent(repoId) }, { label: t("configure.breadcrumb") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  // A failed background poll keeps the cached list, so only a missing list is an error.
  if (pulls.isError && !pulls.data) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState fullScreen title={t("configure.loadError")} onRetry={() => void pulls.refetch()} />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <h1 style={s.heading}>{t("configure.heading")}</h1>
        <p style={s.subtitle}>{t("configure.subtitle")}</p>

        <div style={s.stepHead}>
          <span style={s.stepNumber(true)}>1</span>
          <h2 style={s.stepTitle(true)}>{t("configure.stepPullRequest")}</h2>
        </div>
        <div style={s.stepBody}>
          {pulls.isLoading ? (
            <Skeleton height={34} width={240} />
          ) : (
            <PullRequestSelect pulls={pulls.data ?? []} value={pr ? String(pr.number) : ""} onChange={setPicked} />
          )}
        </div>

        <div style={s.stepHead}>
          <span style={s.stepNumber(!!pr)}>2</span>
          <h2 style={s.stepTitle(!!pr)}>{t("configure.stepAgents")}</h2>
          {pr && enabled.length > 0 && (
            <button type="button" style={s.selectAll} onClick={() => select(selectFirst(enabledIds))}>
              {t("configure.selectAll")}
            </button>
          )}
        </div>
        <div style={s.stepBody}>
          {!pr ? (
            <div style={s.empty}>
              <span style={s.emptyIcon}>
                <Icon.GitPullRequest size={20} />
              </span>
              <div style={s.emptyTitle}>{t("configure.emptyTitle")}</div>
              <div style={s.emptyBody}>{t("configure.emptyBody")}</div>
            </div>
          ) : agents.isLoading ? (
            <Skeleton height={90} />
          ) : agents.isError && !agents.data ? (
            <ErrorState title={t("configure.agentsLoadError")} onRetry={() => void agents.refetch()} />
          ) : enabled.length === 0 ? (
            <div style={s.emptyBody}>
              {t("configure.noEnabled")}{" "}
              <Link href={routes.agents()} style={s.link}>
                {t("configure.agentsLink")}
              </Link>
            </div>
          ) : (
            <div style={s.cards}>
              {enabled.map((a, i) => {
                const isChecked = selected.includes(a.id);
                return (
                  <AgentChoiceCard
                    key={a.id}
                    agent={a}
                    color={paletteColor(i)}
                    isChecked={isChecked}
                    isDisabled={!isChecked && isFull}
                    onToggle={(id) => select(toggleAgent(selected, id))}
                  />
                );
              })}
            </div>
          )}

          <div style={s.runRow}>
            <Button
              kind="primary"
              size="lg"
              icon="Users"
              loading={isStarting}
              disabled={!pr || !hasEnough}
              onClick={() => pr?.id && void start(pr.id, selected)}
            >
              {hasEnough ? t("configure.runCount", { count: selected.length }) : t("configure.run")}
            </Button>
            {pr && !hasEnough && <span style={s.hint}>{t("configure.minHint")}</span>}
            {pr && hasEnough && (
              <span className="mono tnum" style={s.hint}>
                {t("configure.estimate", {
                  duration: formatDuration(estimate.durationMs),
                  cost: formatCost(estimate.costUsd),
                })}
                {estimate.noHistory > 0 && ` ${t("configure.estimateNoHistory", { count: estimate.noHistory })}`}
              </span>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
