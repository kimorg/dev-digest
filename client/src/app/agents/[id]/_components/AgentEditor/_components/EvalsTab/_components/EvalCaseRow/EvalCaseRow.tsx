/* EvalCaseRow — one eval case in the Evals tab: status icon, name, "expected N,
   got M" (or "never run"), chip, source tag and the run / edit / delete icons.
   Names and titles are user text and are only ever rendered as text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, IconBtn, type IconName } from "@devdigest/ui";
import type { EvalCaseListItem } from "@devdigest/shared";
import { caseChip, caseStatus, expectedAndGot, expectedChipText, sourceTag, type CaseStatus } from "../../helpers";
import { s } from "./styles";

const STATUS_ICON: Record<Exclude<CaseStatus, "running">, IconName> = {
  passed: "CheckCircle",
  failed: "XCircle",
  errored: "AlertTriangle",
  never: "Dot",
};

export interface EvalCaseRowProps {
  c: EvalCaseListItem;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function EvalCaseRow({ c, onRun, onEdit, onDelete }: EvalCaseRowProps) {
  const t = useTranslations("eval");
  const status = caseStatus(c);
  const result = c.latest_result;
  const counts = expectedAndGot(c);
  const chip = caseChip(c);
  const tag = sourceTag(c);
  const StatusIcon = Icon[status === "running" ? "RefreshCw" : STATUS_ICON[status]];
  const sourceLabel = result
    ? result.source === "single"
      ? t("source.single")
      : t("source.suite", { version: result.agent_version ?? "?" })
    : null;

  return (
    <div style={s.row} data-testid="eval-case-row">
      <span style={s.statusIcon(status)} role="img" aria-label={t("evalsTab.statusAria", { status: t(`evalsTab.statusLabel.${status}`) })}>
        <StatusIcon size={18} style={status === "running" ? s.spin : undefined} />
      </span>
      <div style={s.main}>
        <div className="mono" style={s.name} title={c.name}>
          {c.name}
        </div>
        <div style={s.meta}>
          <span>
            {counts ? t("evalsTab.expected", { expected: counts.expected, got: counts.got }) : t("evalsTab.neverRun")}
          </span>
          {sourceLabel && <span>{sourceLabel}</span>}
          {tag && (
            <span style={s.tag}>
              {tag.kind === "pr"
                ? t("evalsTab.tagPr", { number: tag.number })
                : tag.kind === "finding"
                  ? t("evalsTab.tagFinding")
                  : t("evalsTab.tagManual")}
            </span>
          )}
        </div>
      </div>
      <Badge mono>
        {chip.kind === "expected"
          ? expectedChipText(chip)
          : chip.kind === "mustNotFlag"
            ? t("evalsTab.mustNotFlag")
            : t("evalsTab.emptyExpectation")}
      </Badge>
      <div style={s.actions}>
        {status === "running" ? (
          <span role="img" aria-label={t("evalsTab.runningCase", { name: c.name })} style={s.statusIcon("running")}>
            <Icon.RefreshCw size={14} style={s.spin} />
          </span>
        ) : (
          <IconBtn icon="Play" label={t("evalsTab.runCase", { name: c.name })} onClick={onRun} />
        )}
        <IconBtn icon="Edit" label={t("evalsTab.editCase", { name: c.name })} onClick={onEdit} />
        <IconBtn icon="Trash" danger label={t("evalsTab.deleteCase", { name: c.name })} onClick={onDelete} />
      </div>
    </div>
  );
}
