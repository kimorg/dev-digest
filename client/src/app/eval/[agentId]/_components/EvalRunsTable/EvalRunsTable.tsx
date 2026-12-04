/* EvalRunsTable — RECENT RUNS of one agent with a keyboard-operable checkbox
   per run. Only completed runs can be selected; once two are selected the other
   boxes are disabled. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { EvalRunCells } from "@/app/eval/_components/EvalRunCells";
import { formatRunStamp } from "@/lib/eval-format";
import { formatCost } from "@/lib/format-cost";
import { useLiveEvalRun } from "@/lib/hooks/eval";
import { s } from "./styles";

export interface EvalRunsTableProps {
  runs: readonly EvalSuiteRun[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}

const COLUMNS = ["ranAt", "version", "recall", "precision", "citation", "pass", "cost"] as const;

export function EvalRunsTable({ runs, selected, onToggle }: EvalRunsTableProps) {
  const t = useTranslations("eval");
  if (runs.length === 0) {
    return (
      <div style={s.wrap}>
        <div style={s.empty}>{t("agentPage.noRunsInRange")}</div>
      </div>
    );
  }
  return (
    <div style={s.wrap}>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th} />
            {COLUMNS.map((c) => (
              <th key={c} style={s.th}>
                {t(`agentPage.table.${c}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <EvalRunRow
              key={r.id}
              run={r}
              isSelected={selected.includes(r.id)}
              isLocked={selected.length >= 2 && !selected.includes(r.id)}
              onToggle={() => onToggle(r.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface EvalRunRowProps {
  run: EvalSuiteRun;
  isSelected: boolean;
  isLocked: boolean;
  onToggle: () => void;
}

function EvalRunRow({ run: listed, isSelected, isLocked, onToggle }: EvalRunRowProps) {
  const t = useTranslations("eval");
  const run = useLiveEvalRun(listed) ?? listed;
  const isCompleted = run.status === "completed";
  return (
    <tr style={s.row(isSelected)} data-testid="eval-run-row">
      <td style={s.check}>
        <input
          type="checkbox"
          checked={isSelected}
          disabled={!isCompleted || isLocked}
          aria-label={t("agentPage.selectRun", { version: run.agent_version })}
          onChange={onToggle}
        />
      </td>
      <td className="mono" style={s.cell}>
        {formatRunStamp(run.started_at ?? run.created_at)}
      </td>
      <td className="mono" style={s.version}>
        v{run.agent_version}
      </td>
      <EvalRunCells run={run} />
      <td className="tnum" style={s.pass}>
        {!isCompleted
          ? t("metrics.dash")
          : run.cases_errored > 0
            ? t("pass.errored", { passed: run.cases_passed, total: run.cases_total, errored: run.cases_errored })
            : t("pass.plain", { passed: run.cases_passed, total: run.cases_total })}
      </td>
      <td className="mono" style={s.cell}>
        {formatCost(run.cost_usd)}
      </td>
    </tr>
  );
}
