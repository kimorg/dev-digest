/* RecentEvalRunRow — one row of the RECENT EVAL RUNS table. A running or
   queued run is polled so its progress and final metrics appear without a reload. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { EvalRunCells } from "../EvalRunCells";
import { formatRunStamp } from "@/lib/eval-format";
import { useLiveEvalRun } from "@/lib/hooks/eval";
import { s } from "./styles";

export interface RecentEvalRunRowProps {
  run: EvalSuiteRun;
}

export function RecentEvalRunRow({ run: listed }: RecentEvalRunRowProps) {
  const t = useTranslations("eval");
  const run = useLiveEvalRun(listed) ?? listed;
  return (
    <tr style={s.row} data-testid="eval-recent-run">
      <td style={s.agent}>{run.agent_name}</td>
      <td className="mono" style={s.cell}>
        {formatRunStamp(run.started_at ?? run.created_at)}
      </td>
      <td className="mono" style={s.version}>
        v{run.agent_version}
      </td>
      <EvalRunCells run={run} />
      <td className="tnum" style={s.pass}>
        {run.status !== "completed"
          ? t("metrics.dash")
          : run.cases_errored > 0
            ? t("pass.errored", { passed: run.cases_passed, total: run.cases_total, errored: run.cases_errored })
            : t("pass.plain", { passed: run.cases_passed, total: run.cases_total })}
      </td>
    </tr>
  );
}
