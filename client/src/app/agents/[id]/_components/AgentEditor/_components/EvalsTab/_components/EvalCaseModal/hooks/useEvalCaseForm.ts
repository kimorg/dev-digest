"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseDryRunInput, EvalCaseKind, EvalCaseListItem, EvalCaseUpsertInput } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateEvalCase, useDryRunEvalCase, useRunEvalCase, useUpdateEvalCase } from "@/lib/hooks/eval";
import { appendSkeleton, formatExpected, parseExpected, toResultBanner, type ResultBanner } from "../helpers";

export type DryRunOutcome =
  | { kind: "result"; banner: ResultBanner; actual: string; error: string | null }
  | { kind: "timeout" }
  | { kind: "error"; message: string }
  | null;

/** State, validation and actions of the New / Edit eval case modal. */
export function useEvalCaseForm(agentId: string, existing: EvalCaseListItem | null, onSaved: () => void) {
  const t = useTranslations("eval");
  const create = useCreateEvalCase(agentId);
  const update = useUpdateEvalCase(agentId);
  const runCase = useRunEvalCase(agentId);
  const dryRun = useDryRunEvalCase(agentId);

  const [name, setName] = React.useState(existing?.name ?? "");
  const [kind, setKind] = React.useState<EvalCaseKind>(existing?.case_kind ?? "must_find");
  const [diff, setDiff] = React.useState(existing?.input_diff ?? "");
  const [prTitle, setPrTitle] = React.useState(existing?.input_meta.title ?? "");
  const [prBody, setPrBody] = React.useState(existing?.input_meta.body ?? "");
  const [expectedText, setExpectedText] = React.useState(formatExpected(existing?.expected_output ?? []));
  const [isRunOnSave, setIsRunOnSave] = React.useState(false);
  const [outcome, setOutcome] = React.useState<DryRunOutcome>(null);

  const expected = parseExpected(expectedText);
  const isValid = expected.ok;
  const canSubmit = isValid && name.trim().length > 0;

  const payload = (): EvalCaseDryRunInput & { name: string } => ({
    name: name.trim(),
    case_kind: kind,
    input_diff: diff,
    input_meta: {
      title: prTitle,
      body: prBody,
      ...(existing?.input_meta.pr_number != null ? { pr_number: existing.input_meta.pr_number } : {}),
      ...(existing?.input_meta.author != null ? { author: existing.input_meta.author } : {}),
    },
    expected_output: expected.ok ? expected.value : [],
  });

  const save = () => {
    if (!canSubmit) return;
    const input: EvalCaseUpsertInput = payload();
    const done = (saved: { id: string }) => {
      if (isRunOnSave) runCase.mutate(saved.id);
      onSaved();
    };
    if (existing) update.mutate({ id: existing.id, input }, { onSuccess: done });
    else create.mutate(input, { onSuccess: done });
  };

  const run = () => {
    if (!isValid) return;
    const { name: _name, ...input } = payload();
    dryRun.mutate(input, {
      onSuccess: (r) =>
        setOutcome({
          kind: "result",
          banner: toResultBanner(r),
          actual: JSON.stringify(r.kept, null, 2),
          error: r.error,
        }),
      onError: (e) => {
        if (e instanceof ApiError && (e.status === 504 || e.code === "eval_case_timeout")) setOutcome({ kind: "timeout" });
        else setOutcome({ kind: "error", message: e instanceof Error ? e.message : t("caseModal.saveFailed") });
      },
    });
  };

  return {
    name,
    setName,
    kind,
    toggleKind: () => setKind((k) => (k === "must_find" ? "must_not_flag" : "must_find")),
    diff,
    setDiff,
    prTitle,
    setPrTitle,
    prBody,
    setPrBody,
    expectedText,
    setExpectedText,
    addSkeleton: () => setExpectedText((cur) => appendSkeleton(cur, diff, t("caseModal.skeletonTitle"))),
    isValid,
    canSubmit,
    isRunOnSave,
    setIsRunOnSave,
    outcome,
    isSaving: create.isPending || update.isPending,
    isRunning: dryRun.isPending,
    save,
    run,
  };
}
