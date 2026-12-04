/* CompareRunsModal — two eval runs of one agent over their common case set:
   metric tiles "old → new", strict precision / unexpected, newly failing /
   passing cases, skill and model changes, and the system-prompt diff. Prompt
   text and case names are untrusted: only ever rendered as text. Esc, × and
   Close return focus to the Compare button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Icon, Modal, SectionLabel, Skeleton } from "@devdigest/ui";
import type { EvalCompareResult } from "@devdigest/shared";
import { EvalMetricTile } from "@/components/eval-metric-tile";
import { deltaPoints } from "@/lib/eval-format";
import { formatCost } from "@/lib/format-cost";
import { useEvalCompare } from "@/lib/hooks/eval";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { costDeltaText, haveCaseSetsDiffered, isPromptUnchanged, modelLabel, percentText } from "./helpers";
import { s } from "./styles";

export interface CompareRunsModalProps {
  baseId: string;
  headId: string;
  /** The Compare button: focus goes back to it on close. */
  restoreFocusTo: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}

export function CompareRunsModal({ baseId, headId, restoreFocusTo, onClose }: CompareRunsModalProps) {
  const t = useTranslations("eval");
  const ref = React.useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose, restoreFocusTo);
  const compare = useEvalCompare(baseId, headId);
  const c = compare.data;

  return (
    <div ref={ref}>
      <Modal
        width={980}
        title={c ? t("compare.title", { base: c.base.agent_version, head: c.head.agent_version }) : t("compare.loading")}
        subtitle={c ? t("compare.subtitle", { cases: c.common_cases }) : undefined}
        onClose={onClose}
        footer={
          <Button kind="secondary" size="sm" onClick={onClose}>
            {t("compare.close")}
          </Button>
        }
      >
        <div style={s.body}>
          {compare.isLoading && <Skeleton height={160} />}
          {compare.isError && <ErrorState title={t("compare.loadError")} onRetry={() => compare.refetch()} />}
          {c && <CompareContent c={c} />}
        </div>
      </Modal>
    </div>
  );
}

function ChangeText({ from, to }: { from: string | null; to: string | null }) {
  const t = useTranslations("eval");
  return <>{t("metrics.change", { from: from ?? t("metrics.na"), to: to ?? t("metrics.na") })}</>;
}

function CompareContent({ c }: { c: EvalCompareResult }) {
  const t = useTranslations("eval");
  const { base_metrics: bm, head_metrics: hm } = c;
  const ratioTiles = [
    { key: "recall", label: t("metrics.recall"), color: "var(--accent)" },
    { key: "precision", label: t("metrics.precision"), color: "var(--ok)" },
    { key: "citation_accuracy", label: t("metrics.citationShort"), color: "var(--warn)" },
  ] as const;
  const costDelta = costDeltaText(bm.cost_usd, hm.cost_usd);
  const vBase = c.base.agent_version;
  const vHead = c.head.agent_version;

  return (
    <>
      <div style={s.tiles}>
        {ratioTiles.map(({ key, label, color }) => (
          <EvalMetricTile
            key={key}
            label={label}
            color={color}
            display={<ChangeText from={percentText(bm[key])} to={percentText(hm[key])} />}
            deltaPts={deltaPoints(hm[key], bm[key])}
          />
        ))}
        <EvalMetricTile
          label={t("metrics.cost")}
          display={<ChangeText from={bm.cost_usd == null ? null : formatCost(bm.cost_usd)} to={hm.cost_usd == null ? null : formatCost(hm.cost_usd)} />}
        >
          {costDelta}
        </EvalMetricTile>
      </div>

      {haveCaseSetsDiffered(c) && (
        <div style={s.note}>
          {t("compare.caseSetsDiffer", {
            onlyBase: c.only_in_base,
            onlyHead: c.only_in_head,
            changed: c.changed_cases,
            common: c.common_cases,
            base: vBase,
            head: vHead,
          })}
        </div>
      )}
      {c.same_config && <div style={s.note}>{t("compare.sameConfig")}</div>}

      <div style={s.facts}>
        <div>
          {t("compare.strict")}: <ChangeText from={percentText(bm.strict_precision)} to={percentText(hm.strict_precision)} />
        </div>
        <div>
          {t("compare.unexpected")}: <ChangeText from={String(bm.unexpected_findings)} to={String(hm.unexpected_findings)} />
        </div>
      </div>

      <div style={s.lists}>
        <NameList title={t("compare.newlyFailing")} names={c.newly_failing} />
        <NameList title={t("compare.newlyPassing")} names={c.newly_passing} />
      </div>

      <div style={s.facts}>
        {c.skills_changes.added.length + c.skills_changes.removed.length + c.skills_changes.body_changed.length === 0 ? (
          <div>{t("compare.skillsUnchanged")}</div>
        ) : (
          <>
            {c.skills_changes.added.length > 0 && <div>{t("compare.skillsAdded", { names: c.skills_changes.added.join(", ") })}</div>}
            {c.skills_changes.removed.length > 0 && <div>{t("compare.skillsRemoved", { names: c.skills_changes.removed.join(", ") })}</div>}
            {c.skills_changes.body_changed.length > 0 && (
              <div>{t("compare.skillsBodyChanged", { names: c.skills_changes.body_changed.join(", ") })}</div>
            )}
          </>
        )}
        <div>
          {c.model_change
            ? t("compare.modelChange", { from: modelLabel(c.model_change.from), to: modelLabel(c.model_change.to) })
            : t("compare.modelUnchanged")}
        </div>
      </div>

      <div>
        <SectionLabel icon="FileText">{t("compare.promptDiff")}</SectionLabel>
        {isPromptUnchanged(c.prompt_diff) ? (
          <div style={s.muted}>{t("compare.promptUnchanged")}</div>
        ) : (
          <>
            <div style={s.legend}>
              <span>
                <span style={s.swatch("var(--crit)")} />
                {t("compare.legendOld", { base: vBase })}
              </span>
              <span>
                <span style={s.swatch("var(--ok)")} />
                {t("compare.legendNew", { head: vHead })}
              </span>
            </div>
            <div className="mono" style={s.diff}>
              {c.prompt_diff.map((l, i) => (
                <div key={i} style={s.line(l.kind)}>
                  {l.text || " "}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function NameList({ title, names }: { title: string; names: readonly string[] }) {
  const t = useTranslations("eval");
  return (
    <div>
      <div style={s.listTitle}>{title}</div>
      {names.length === 0 ? (
        <div style={s.muted}>{t("compare.none")}</div>
      ) : (
        names.map((n) => (
          <div key={n} className="mono" style={s.listItem}>
            {n}
          </div>
        ))
      )}
    </div>
  );
}
