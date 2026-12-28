"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { isMultiRun, MAX_MULTI_RUN_AGENTS, toggleAgent } from "@/lib/agent-selection";
import { useSavedAgentSelection } from "@/lib/use-saved-agent-selection";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { routes } from "@/lib/routes";
import { AgentPickRow } from "../AgentPickRow";
import { s } from "../../styles";

interface AgentPickerProps {
  position: { top: number; right: number };
  popoverRef: React.RefObject<HTMLDivElement | null>;
  warnMerged: boolean;
  onRun: (agentIds: string[], repoId: string) => void;
  onClose: () => void;
}

/** The popover of the "Run Review" button. Mounted only while open, so the saved
    selection is read again every time it opens. */
export function AgentPicker({ position, popoverRef, warnMerged, onRun, onClose }: AgentPickerProps) {
  const t = useTranslations("prReview");
  const { repoId, number } = useParams<{ repoId: string; number: string }>();
  const { data: agents } = useAgents();
  const enabled = (agents ?? []).filter((a) => a.enabled);
  const [selected, select] = useSavedAgentSelection(enabled.map((a) => a.id));
  const isFull = selected.length >= MAX_MULTI_RUN_AGENTS;
  useFocusTrap(popoverRef, onClose);

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("runReview.pickTitle")}
      style={s.popover(position.top, position.right)}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={s.head}>
        <span style={s.title}>{t("runReview.pickTitle")}</span>
        <button type="button" style={s.clear} onClick={() => select([])}>
          {t("runReview.clear")}
        </button>
      </div>
      {warnMerged && (
        <div style={s.warning}>
          <Icon.AlertTriangle size={13} style={s.rowIcon} />
          {t("runReview.mergedWarning")}
        </div>
      )}
      {agents && enabled.length === 0 ? (
        <div style={s.empty}>
          <div>{t("runReview.noEnabled")}</div>
          <Link href={routes.agents()} style={s.emptyLink} onClick={onClose}>
            {t("runReview.agentsLink")}
          </Link>
        </div>
      ) : (
        <div style={s.rows}>
          {enabled.map((a) => {
            const isChecked = selected.includes(a.id);
            return (
              <AgentPickRow
                key={a.id}
                agent={a}
                isChecked={isChecked}
                isDisabled={!isChecked && isFull}
                onToggle={(id) => select(toggleAgent(selected, id))}
              />
            );
          })}
        </div>
      )}
      <div style={s.runWrap}>
        <Button
          kind="primary"
          size="sm"
          icon="Users"
          full
          disabled={selected.length === 0}
          onClick={() => onRun(selected, repoId)}
        >
          {isMultiRun(selected) ?t("runReview.runMulti", { count: selected.length }) : t("runReview.runSingle")}
        </Button>
      </div>
      <Link href={routes.multiAgent(repoId, { pr: number })} style={s.configure} onClick={onClose}>
        <Icon.Settings size={14} />
        {t("runReview.configureAgents")}
      </Link>
    </div>
  );
}
