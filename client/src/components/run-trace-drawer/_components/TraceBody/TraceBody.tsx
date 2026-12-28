/* TraceBody — the Trace tab content: Configuration, Stats, Findings, Prompt
   assembly, Tool calls, and Raw output sections for one persisted RunTrace. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import type { TraceFinding } from "../FindingsSection/FindingsSection";
import { PROMPT_COLORS } from "../../constants";
import { formatSeconds, formatTokens, stripSkillHeaders } from "../../helpers";
import { formatCost } from "@/lib/format-cost";
import { s } from "../../styles";
import { TraceSection } from "../TraceSection";
import { ToolCallRow } from "../ToolCallRow";
import { PromptBlock } from "../PromptBlock";
import { SkillRefs } from "../SkillRefs";
import { SpecRefs } from "../SpecRefs";
import { FindingsSection } from "../FindingsSection";
import { Row, Stat } from "../atoms";

export function TraceBody({ trace, findings }: { trace: RunTrace; findings: TraceFinding[] }) {
  const t = useTranslations("runs");
  const stats = trace.stats;
  const pa = trace.prompt_assembly;
  return (
    <>
      <TraceSection icon="Settings" title={t("trace.configuration")}>
        <div style={s.configList}>
          <Row label={t("trace.config.model")}>
            <span className="mono" style={s.configModel}>
              {trace.config.model}
            </span>
          </Row>
          <Row label={t("trace.config.provider")}>
            <span className="mono" style={s.configProvider}>
              {trace.config.provider ?? "—"}
            </span>
          </Row>
          <Row label={t("trace.config.memoryPulled")}>
            <span>{t("trace.config.items", { count: trace.memory_pulled.length })}</span>
          </Row>
          <Row label={t("trace.config.specsRead")}>
            <div style={s.specsWrap}>
              {trace.specs_read.length === 0 ? (
                <span style={s.specsNone}>{t("trace.config.none")}</span>
              ) : (
                trace.specs_read.map((sp, i) => (
                  <span key={i} className="mono" style={s.spec}>
                    {sp}
                  </span>
                ))
              )}
            </div>
          </Row>
        </div>
      </TraceSection>

      <TraceSection
        icon="Gauge"
        title={t("trace.stats")}
        right={
          <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
            {stats.grounding}
          </Badge>
        }
      >
        <div style={s.statsRow}>
          <Stat label={t("trace.stat.duration")} val={formatSeconds(stats.duration_ms)} />
          <Stat label={t("trace.stat.tokens")} val={formatTokens(stats.tokens_in, stats.tokens_out)} />
          <Stat label={t("trace.stat.cost")} val={formatCost(stats.cost_usd)} />
          <Stat label={t("trace.stat.findings")} val={stats.findings} />
        </div>
      </TraceSection>


      <FindingsSection findings={findings} />

      <TraceSection icon="FileText" title={t("trace.promptAssembly")} defaultOpen={false}>
        <PromptBlock label={t("trace.prompt.system")} text={pa.system} color={PROMPT_COLORS.system} />
        {pa.skills != null && (
          <PromptBlock
            label={t("trace.prompt.skills")}
            text={stripSkillHeaders(pa.skills)}
            color={PROMPT_COLORS.skills}
            // Only the skills block shows its token weight — absent on traces written before L02.
            tokens={pa.tokens?.skills}
            details={pa.skill_refs ? <SkillRefs refs={pa.skill_refs} /> : undefined}
          />
        )}
        {pa.memory != null && (
          <PromptBlock label={t("trace.prompt.memory")} text={pa.memory} color={PROMPT_COLORS.memory} />
        )}
        {pa.repo_map != null && (
          <PromptBlock label={t("trace.prompt.repoMap")} text={pa.repo_map} color={PROMPT_COLORS.repoMap} />
        )}
        {pa.specs != null && (
          <PromptBlock
            label={t("trace.prompt.specs")}
            text={pa.specs}
            color={PROMPT_COLORS.specs}
            // Absent on traces written before project context carried per-doc refs.
            tokens={pa.tokens?.specs}
            details={pa.spec_refs ? <SpecRefs refs={pa.spec_refs} specs={pa.specs} /> : undefined}
          />
        )}
        {pa.intent != null && (
          <PromptBlock
            label={t("trace.prompt.intent")}
            text={pa.intent}
            color={PROMPT_COLORS.intent}
            tokens={pa.tokens?.intent}
          />
        )}
        {pa.callers != null && (
          <PromptBlock label={t("trace.prompt.callers")} text={pa.callers} color={PROMPT_COLORS.callers} />
        )}
        <PromptBlock label={t("trace.prompt.user")} text={pa.user} color={PROMPT_COLORS.user} />
      </TraceSection>

      <TraceSection
        icon="Wrench"
        title={t("trace.toolCalls")}
        right={<Badge color="var(--text-muted)">{trace.tool_calls.length}</Badge>}
      >
        {trace.tool_calls.length === 0 ? (
          <span style={s.noToolCalls}>{t("trace.noToolCalls")}</span>
        ) : (
          trace.tool_calls.map((tc, i) => <ToolCallRow key={i} tc={tc} />)
        )}
      </TraceSection>

      <TraceSection icon="Code" title={t("trace.rawOutput")} defaultOpen={false}>
        <pre className="mono" style={s.rawPre}>
          {trace.raw_output || "—"}
        </pre>
      </TraceSection>
    </>
  );
}
