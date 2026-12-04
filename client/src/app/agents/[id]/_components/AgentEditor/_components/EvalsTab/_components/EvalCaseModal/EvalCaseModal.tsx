/* EvalCaseModal — New / Edit eval case (SPEC-007). Left: case type, name and
   the input (diff · files · PR meta). Right: expected output (JSON) over the
   actual output of a dry run. Footer: result banner, Run on save, Cancel,
   Run case, Save. Esc closes, Tab stays inside, focus returns to the opener.
   Diff, titles and findings are untrusted text — only ever shown as text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal, TextInput, Tabs, Toggle } from "@devdigest/ui";
import type { EvalCaseListItem } from "@devdigest/shared";
import { formatCost } from "@/lib/format-cost";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { diffFiles, type BannerTone } from "./helpers";
import { useEvalCaseForm } from "./hooks/useEvalCaseForm";
import { s } from "./styles";

export interface EvalCaseModalProps {
  agentId: string;
  /** The case being edited; null for a new one. */
  existing: EvalCaseListItem | null;
  onClose: () => void;
}

type InputTab = "diff" | "files" | "meta";

export function EvalCaseModal({ agentId, existing, onClose }: EvalCaseModalProps) {
  const t = useTranslations("eval");
  const ref = React.useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const form = useEvalCaseForm(agentId, existing, onClose);
  const [tab, setTab] = React.useState<InputTab>("diff");
  const isFindingBorn = existing?.source === "finding";
  const isNegative = form.kind === "must_not_flag";
  const files = React.useMemo(() => diffFiles(form.diff), [form.diff]);

  const tabs = [
    { key: "diff", label: t("caseModal.tabs.diff") },
    { key: "files", label: t("caseModal.tabs.files") },
    { key: "meta", label: t("caseModal.tabs.meta") },
  ];

  return (
    <div ref={ref}>
      <Modal
        width={1120}
        title={existing ? t("caseModal.titleEdit") : t("caseModal.titleNew")}
        onClose={onClose}
        footer={
          <div>
            <OutcomeBanner outcome={form.outcome} />
            <div style={s.footerRow}>
              <label style={s.runOnSave}>
                <Toggle on={form.isRunOnSave} onChange={form.setIsRunOnSave} size={16} />
                {t("caseModal.runOnSave")}
              </label>
              <Button kind="ghost" size="sm" onClick={onClose}>
                {t("caseModal.cancel")}
              </Button>
              <Button
                kind="secondary"
                size="sm"
                icon="Play"
                disabled={!form.isValid}
                loading={form.isRunning}
                onClick={form.run}
              >
                {t("caseModal.runCase")}
              </Button>
              <Button kind="primary" size="sm" disabled={!form.canSubmit} loading={form.isSaving} onClick={form.save}>
                {t("caseModal.save")}
              </Button>
            </div>
          </div>
        }
      >
        <div style={s.body}>
          <div style={s.left}>
            <button type="button" style={s.caseBanner(isNegative)} onClick={form.toggleKind} aria-pressed={isNegative}>
              <span style={s.bannerTitle}>{isNegative ? t("caseModal.negative") : t("caseModal.positive")}</span>
              <span style={s.bannerHint}>{isNegative ? t("caseModal.negativeHint") : t("caseModal.positiveHint")}</span>
            </button>
            <div>
              <div style={s.label}>
                {t("caseModal.name")} <span style={{ color: "var(--crit)" }}>*</span>
              </div>
              <TextInput
                value={form.name}
                onChange={form.setName}
                placeholder={t("caseModal.namePlaceholder")}
                aria-label={t("caseModal.name")}
                maxLength={200}
              />
            </div>
            <div>
              <div style={s.label}>{t("caseModal.input")}</div>
              {isFindingBorn && existing && (
                <div style={{ ...s.source, marginBottom: 8 }}>
                  {existing.input_meta.pr_number != null
                    ? t("caseModal.fromFinding", {
                        title: existing.expected_output[0]?.title ?? existing.name,
                        number: existing.input_meta.pr_number,
                      })
                    : t("caseModal.fromFindingNoPr", { title: existing.expected_output[0]?.title ?? existing.name })}
                </div>
              )}
              <Tabs tabs={tabs} value={tab} onChange={(k) => setTab(k as InputTab)} pad="0" />
              <div style={{ paddingTop: 14 }}>
                {tab === "diff" && (
                  <textarea
                    className="mono"
                    style={s.textarea(14)}
                    value={form.diff}
                    readOnly={isFindingBorn}
                    placeholder={t("caseModal.diffPlaceholder")}
                    aria-label={t("caseModal.tabs.diff")}
                    onChange={(e) => form.setDiff(e.target.value)}
                  />
                )}
                {tab === "files" && (
                  <div style={s.fileList}>
                    {files.length === 0 && <div style={s.source}>{t("caseModal.filesEmpty")}</div>}
                    {files.map((f) => (
                      <div key={f.path} style={s.fileRow}>
                        <span className="mono">{f.path}</span>
                        <span style={s.counts}>
                          <span style={s.added}>+{f.added}</span>
                          <span style={s.removed}>−{f.removed}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {tab === "meta" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div>
                      <div style={s.label}>{t("caseModal.prTitle")}</div>
                      <TextInput
                        value={form.prTitle}
                        onChange={form.setPrTitle}
                        maxLength={200}
                        readOnly={isFindingBorn}
                        aria-label={t("caseModal.prTitle")}
                      />
                    </div>
                    <div>
                      <div style={s.label}>{t("caseModal.prBody")}</div>
                      <textarea
                        style={s.textarea(6)}
                        value={form.prBody}
                        maxLength={4000}
                        readOnly={isFindingBorn}
                        aria-label={t("caseModal.prBody")}
                        onChange={(e) => form.setPrBody(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={s.right}>
            <div style={s.expectedHead}>
              <span style={s.expectedTitle}>{t("caseModal.expectedOutput")}</span>
              <span style={s.validity(form.isValid)} role="status">
                {form.isValid ? t("caseModal.validJson") : t("caseModal.invalidJson")}
              </span>
              <Button kind="ghost" size="sm" icon="Plus" onClick={form.addSkeleton}>
                {t("caseModal.skeleton")}
              </Button>
            </div>
            <textarea
              className="mono"
              style={s.textarea(10)}
              value={form.expectedText}
              aria-label={t("caseModal.expectedOutput")}
              aria-invalid={!form.isValid}
              onChange={(e) => form.setExpectedText(e.target.value)}
            />
            <div style={s.expectedTitle}>{t("caseModal.actualOutput")}</div>
            <textarea
              className="mono"
              style={s.textarea(10)}
              readOnly
              value={form.outcome?.kind === "result" ? form.outcome.actual : ""}
              placeholder={t("caseModal.actualPlaceholder")}
              aria-label={t("caseModal.actualOutput")}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function OutcomeBanner({ outcome }: { outcome: ReturnType<typeof useEvalCaseForm>["outcome"] }) {
  const t = useTranslations("eval");
  if (!outcome) return null;
  const tone: BannerTone = outcome.kind === "result" ? outcome.banner.tone : "warn";
  const Glyph = tone === "ok" ? Icon.CheckCircle : tone === "crit" ? Icon.XCircle : Icon.AlertTriangle;
  return (
    <div style={s.resultBanner(tone)} role="status">
      <Glyph size={16} style={{ color: `var(--${tone})` }} />
      {outcome.kind === "result" && (
        <>
          <span style={s.resultLabel(tone)}>{t(`caseModal.${outcome.banner.labelKey}`)}</span>
          <span>
            {t("caseModal.stats", {
              passed: outcome.banner.passed,
              seconds: outcome.banner.seconds,
              cost: formatCost(outcome.banner.costUsd),
            })}
          </span>
          {outcome.error && <span>{outcome.error}</span>}
        </>
      )}
      {outcome.kind === "timeout" && <span style={s.resultLabel(tone)}>{t("caseModal.timeout")}</span>}
      {outcome.kind === "error" && <span style={s.resultLabel(tone)}>{outcome.message}</span>}
    </div>
  );
}
