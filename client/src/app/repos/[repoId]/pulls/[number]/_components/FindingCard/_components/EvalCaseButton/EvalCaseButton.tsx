/* EvalCaseButton — "Turn into eval case" on a finding card (SPEC-007).
   Disabled until the finding is accepted or dismissed; once an active case
   exists for the finding it becomes an "In eval set ✓" link to the agent's
   Evals tab. A failed create relies on the global mutation toast, and the
   button stays enabled. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useAgentEvalCases, useCreateEvalCaseFromFinding } from "@/lib/hooks/eval";
import { routes } from "@/lib/routes";
import { s } from "./styles";

export interface EvalCaseButtonProps {
  findingId: string;
  /** Agent that produced the finding's review; null when the review has none. */
  agentId?: string | null;
  isDecided: boolean;
}

export function EvalCaseButton({ findingId, agentId, isDecided }: EvalCaseButtonProps) {
  const t = useTranslations("prReview");
  const hintId = React.useId();
  const create = useCreateEvalCaseFromFinding();
  const cases = useAgentEvalCases(agentId);
  const isInSet = !!agentId && (cases.data ?? []).some((c) => c.source_finding_id === findingId);

  if (isInSet && agentId) {
    return (
      <Link href={routes.agent(agentId, { tab: "evals" })} style={s.inSet}>
        <Icon.FlaskConical size={13} />
        {t("finding.evalCase.inSet")}
      </Link>
    );
  }

  if (!isDecided) {
    const hint = t("finding.evalCase.disabledHint");
    return (
      <span title={hint} style={s.hintWrap}>
        <Button kind="ghost" size="sm" icon="FlaskConical" disabled aria-describedby={hintId}>
          {t("finding.evalCase.button")}
        </Button>
        <span id={hintId} hidden>
          {hint}
        </span>
      </span>
    );
  }

  return (
    <Button
      kind="ghost"
      size="sm"
      icon="FlaskConical"
      disabled={create.isPending}
      onClick={() => create.mutate({ findingId })}
    >
      {t("finding.evalCase.button")}
    </Button>
  );
}
