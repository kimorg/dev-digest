/* MultiRunResultsView — /repos/:repoId/multi-agent/runs/:multiRunId. Polls the
   run while it is running; view, agent tab and open trace live in the URL. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import RunTraceDrawer from "@/components/run-trace-drawer";
import { useAgents } from "@/lib/hooks/agents";
import { useCancelMultiRunColumn, useMultiAgentRun } from "@/lib/hooks/multi-agent";
import { useRepoNotFound } from "@/lib/repo-context";
import { saveAgentSelection } from "@/lib/use-saved-agent-selection";
import { isNotFoundError } from "@/lib/api";
import { routes } from "@/lib/routes";
import { ResultsHeader } from "../ResultsHeader";
import { ColumnsView } from "../ColumnsView";
import { TabsView } from "../TabsView";
import { DisagreeBlock } from "../DisagreeBlock";
import { useMultiRunUrlState } from "./hooks/useMultiRunUrlState";
import { rerunnableAgentIds } from "./helpers";
import { s } from "./styles";

export function MultiRunResultsView() {
  const t = useTranslations("multiAgent");
  const router = useRouter();
  const { repoId, multiRunId } = useParams<{ repoId: string; multiRunId: string }>();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: run, isError, error, refetch } = useMultiAgentRun(multiRunId);
  const { data: agents } = useAgents();
  const cancel = useCancelMultiRunColumn(multiRunId);
  const url = useMultiRunUrlState();

  const crumb = [
    { label: t("title"), href: routes.multiAgent(repoId) },
    ...(run ? [{ label: `#${run.pr_number}`, mono: true }] : []),
  ];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  if (!run) {
    return (
      <AppShell crumb={crumb}>
        {!isError ? (
          <div style={s.page}>
            <Skeleton height={28} width={420} />
            <Skeleton height={16} width={300} />
            <Skeleton height={200} />
          </div>
        ) : isNotFoundError(error) ? (
          <div style={s.notFound}>
            <EmptyState icon="Users" title={t("results.notFound")} />
            <Link href={routes.multiAgent(repoId)} style={s.link}>
              {t("results.configureRun")}
            </Link>
          </div>
        ) : (
          <ErrorState fullScreen title={t("results.loadError")} onRetry={() => void refetch()} />
        )}
      </AppShell>
    );
  }

  // Only a run of this multi-run opens the drawer, whatever ?trace= says.
  const traced = run.columns.find((c) => c.run_id === url.traceRunId);

  const configure = () => {
    saveAgentSelection(rerunnableAgentIds(run.columns, agents));
    router.push(routes.multiAgent(repoId, { pr: String(run.pr_number) }));
  };

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <ResultsHeader
          run={run}
          view={url.view}
          onViewChange={url.setView}
          onConfigure={configure}
          onSelectRun={(id) => router.push(routes.multiAgentRun(repoId, id))}
        />
        {/* A failed poll keeps the last data on screen. */}
        {isError && (
          <div role="status" style={s.paused}>
            {t("results.paused")}
          </div>
        )}
        {url.view === "tabs" ? (
          <TabsView
            multiRunId={run.id}
            prId={run.pr_id}
            columns={run.columns}
            agentParam={url.agentParam}
            onSelectAgent={url.setAgent}
            onViewTrace={url.openTrace}
          />
        ) : (
          <ColumnsView columns={run.columns} onViewTrace={url.openTrace} onCancel={(runId) => cancel.mutate(runId)} />
        )}
        <DisagreeBlock columns={run.columns} groups={run.groups} />
      </div>

      {traced && (
        <RunTraceDrawer
          key={traced.run_id}
          runId={traced.run_id}
          prNumber={run.pr_number}
          agentName={traced.agent_name ?? t("results.deletedAgent")}
          findings={traced.findings}
          running={traced.status === "running"}
          onClose={url.closeTrace}
        />
      )}
    </AppShell>
  );
}
