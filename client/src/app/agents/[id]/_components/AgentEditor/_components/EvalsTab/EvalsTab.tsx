/* Agent Evals tab — latest eval metrics, the agent's eval cases with their
   latest result, run-all, and the New / Edit case modal (SPEC-007). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { Agent, EvalCaseListItem } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EvalMetricTile } from "@/components/eval-metric-tile";
import { useAgentEvalCases, useDeleteEvalCase, useRunEvalCase, useStartEvalRun } from "@/lib/hooks/eval";
import { definedValues, deltaPoints, toPercent } from "@/lib/eval-format";
import { routes } from "@/lib/routes";
import { EvalCaseModal } from "./_components/EvalCaseModal";
import { EvalCaseRow } from "./_components/EvalCaseRow";
import { useActiveEvalRun } from "./hooks/useActiveEvalRun";
import { countPassing } from "./helpers";
import { s } from "./styles";

export interface EvalsTabProps {
  agent: Agent;
}

type ModalState = { mode: "new" } | { mode: "edit"; item: EvalCaseListItem } | null;

export function EvalsTab({ agent }: EvalsTabProps) {
  const t = useTranslations("eval");
  const { runs, active } = useActiveEvalRun(agent.id);
  const cases = useAgentEvalCases(agent.id, { isPolling: !!active });
  const startRun = useStartEvalRun(agent.id);
  const runCase = useRunEvalCase(agent.id);
  const deleteCase = useDeleteEvalCase(agent.id);
  const [modal, setModal] = React.useState<ModalState>(null);
  const [toDelete, setToDelete] = React.useState<EvalCaseListItem | null>(null);

  const latest = runs.data?.latest_completed ?? null;
  const previous = runs.data?.previous_completed ?? null;
  const items = cases.data ?? [];
  const { passed, total } = countPassing(items);
  const trend = definedValues((runs.data?.trend ?? []).map((p) => p.recall));

  const runLabel = active
    ? active.status === "queued"
      ? t("evalsTab.queued", { ahead: active.queue_ahead })
      : t("evalsTab.running", { done: active.cases_done, total: active.cases_total })
    : t("evalsTab.runAll");

  const metric = (key: "recall" | "precision" | "citation_accuracy") => ({
    percent: latest ? toPercent(latest[key]) : null,
    deltaPts: latest && previous ? deltaPoints(latest[key], previous[key]) : null,
  });

  return (
    <div style={s.wrap}>
      <section>
        <div style={s.metricsHead}>
          <SectionLabel icon="Gauge">{t("evalsTab.metricsHeading")}</SectionLabel>
          <Link href={routes.agentEval(agent.id)} style={s.dashLink}>
            {t("evalsTab.viewDashboard")}
          </Link>
        </div>
        <div style={s.tiles}>
          <EvalMetricTile
            label={t("metrics.recall")}
            color="var(--accent)"
            trend={trend}
            display={latest ? undefined : t("metrics.dash")}
            {...metric("recall")}
          />
          <EvalMetricTile
            label={t("metrics.precision")}
            color="var(--ok)"
            display={latest ? undefined : t("metrics.dash")}
            {...metric("precision")}
          />
          <EvalMetricTile
            label={t("metrics.citation")}
            color="var(--warn)"
            display={latest ? undefined : t("metrics.dash")}
            {...metric("citation_accuracy")}
          />
          <EvalMetricTile
            label={t("metrics.tracesPassed")}
            display={latest ? t("pass.plain", { passed: latest.cases_passed, total: latest.cases_total }) : t("metrics.dash")}
          />
        </div>
        {!latest && !runs.isLoading && <div style={s.noRuns}>{t("metrics.noRuns")}</div>}
      </section>

      <section>
        <div style={s.casesHead}>
          <h2 style={s.casesTitle}>{t("evalsTab.casesHeading")}</h2>
          {!cases.isLoading && !cases.isError && <span style={s.passing}>{t("evalsTab.passing", { passed, total })}</span>}
          <div style={s.headActions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Play"
              disabled={!!active || items.length === 0 || startRun.isPending}
              onClick={() => startRun.mutate()}
            >
              {runLabel}
            </Button>
            <Button kind="primary" size="sm" icon="Plus" onClick={() => setModal({ mode: "new" })}>
              {t("evalsTab.newCase")}
            </Button>
          </div>
        </div>

        <div style={{ ...s.list, marginTop: 14 }}>
          {cases.isLoading ? (
            <Skeleton height={64} />
          ) : cases.isError ? (
            <ErrorState title={t("evalsTab.loadError")} onRetry={() => cases.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState icon="FlaskConical" title={t("evalsTab.empty")} />
          ) : (
            items.map((c) => (
              <EvalCaseRow
                key={c.id}
                c={c}
                onRun={() => runCase.mutate(c.id)}
                onEdit={() => setModal({ mode: "edit", item: c })}
                onDelete={() => setToDelete(c)}
              />
            ))
          )}
        </div>
      </section>

      {modal && (
        <EvalCaseModal agentId={agent.id} existing={modal.mode === "edit" ? modal.item : null} onClose={() => setModal(null)} />
      )}
      {toDelete && (
        <ConfirmDialog
          title={t("evalsTab.confirmTitle")}
          message={t("evalsTab.confirmBody", { name: toDelete.name })}
          confirmLabel={t("evalsTab.confirmLabel")}
          isPending={deleteCase.isPending}
          onCancel={() => setToDelete(null)}
          onConfirm={() => deleteCase.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })}
        />
      )}
    </div>
  );
}

export default EvalsTab;
