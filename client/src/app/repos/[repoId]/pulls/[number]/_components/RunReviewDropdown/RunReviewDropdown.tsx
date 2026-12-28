/* RunReviewDropdown — the "Run Review" button and its agent picker. One agent
   starts a single review, several start a multi-agent run (POST /pulls/:id/review);
   the runIds go up so the parent can stream SSE live status. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useRunReview } from "@/lib/hooks/reviews";
import { isMultiRun } from "@/lib/agent-selection";
import { activeMultiRunId } from "@/lib/multi-run";
import { notify } from "@/lib/toast";
import { routes } from "@/lib/routes";
import { AgentPicker } from "./_components/AgentPicker";
import { PICKER_GAP } from "./constants";
import { s } from "./styles";

export function RunReviewDropdown({
  prId,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Fired the moment a run is kicked off (before it completes). */
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  // Errors are shown here: the 409 one needs a link.
  const run = useRunReview({ silent: true });
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<{ top: number; right: number } | null>(null);
  const close = React.useCallback(() => setPosition(null), []);
  const isOpen = position !== null;

  React.useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!popoverRef.current?.contains(target) && !triggerRef.current?.contains(target)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [isOpen, close]);

  const toggle = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition(isOpen ? null : { top: rect.bottom + PICKER_GAP, right: window.innerWidth - rect.right });
  };

  const resultsLink = (repoId: string, multiRunId: string) => ({
    label: t("runReview.openResults"),
    href: routes.multiAgentRun(repoId, multiRunId),
  });

  const start = async (agentIds: string[], repoId: string) => {
    close();
    onRunStart?.();
    const [first] = agentIds;
    try {
      const res = await run.mutateAsync(isMultiRun(agentIds) ? { prId, agentIds } : { prId, agentId: first });
      onRunsStarted?.(res.runs.map((r) => r.run_id));
      if (res.multi_run_id) {
        notify.toast(t("runReview.started"), "success", resultsLink(repoId, res.multi_run_id));
      }
    } catch (error) {
      const activeId = activeMultiRunId(error);
      if (activeId) notify.toast(t("runReview.alreadyRunning"), "error", resultsLink(repoId, activeId));
      else notify.error((error as Error).message);
    } finally {
      onRunSettled?.();
    }
  };

  return (
    <>
      <span
        ref={triggerRef}
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        style={s.trigger(warnMerged)}
      >
        <Button
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          loading={run.isPending}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          onClick={toggle}
        >
          {run.isPending ? t("runReview.running") : t("runReview.runReview")}
        </Button>
      </span>
      {position &&
        createPortal(
          <AgentPicker
            position={position}
            popoverRef={popoverRef}
            warnMerged={warnMerged}
            onRun={start}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}
