/* EvalRunCells — the recall · precision · citation cells of an eval-run table
   row, shared by the Eval Dashboard and the per-agent runs table. A completed
   run shows three bars with percentages ("n/a" for an undefined metric); a
   running, queued or failed run shows its state across all three cells. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ProgressBar } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { toPercent } from "@/lib/eval-format";
import { s } from "./styles";

export interface EvalRunCellsProps {
  run: Pick<
    EvalSuiteRun,
    "status" | "recall" | "precision" | "citation_accuracy" | "cases_done" | "cases_total" | "queue_ahead" | "error"
  >;
}

const BARS = [
  { key: "recall", color: "var(--accent)" },
  { key: "precision", color: "var(--ok)" },
  { key: "citation_accuracy", color: "var(--warn)" },
] as const;

export function EvalRunCells({ run }: EvalRunCellsProps) {
  const t = useTranslations("eval");

  if (run.status === "completed") {
    return (
      <>
        {BARS.map(({ key, color }) => {
          const pct = toPercent(run[key]);
          return (
            <td key={key} style={s.cell}>
              <div style={s.bar}>
                <div style={s.barTrack}>
                  <ProgressBar value={pct ?? 0} color={color} />
                </div>
                <span className="tnum" style={s.pct}>
                  {pct == null ? t("metrics.na") : `${pct}%`}
                </span>
              </div>
            </td>
          );
        })}
      </>
    );
  }

  const state =
    run.status === "running"
      ? { text: t("status.running", { done: run.cases_done, total: run.cases_total }), tone: "accent" as const }
      : run.status === "queued"
        ? { text: t("status.queued", { ahead: run.queue_ahead }), tone: "muted" as const }
        : { text: t("status.failed"), tone: "crit" as const };
  return (
    <td colSpan={3} style={s.cell}>
      <span style={s.state(state.tone)} title={run.status === "failed" ? (run.error ?? undefined) : undefined}>
        {state.text}
      </span>
    </td>
  );
}
