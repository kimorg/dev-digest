"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { usePrMultiAgentRuns } from "@/lib/hooks/multi-agent";
import { formatDateTime } from "@/lib/format-date";
import { s } from "../../styles";

interface RecentRunsSelectProps {
  prId: string;
  onSelect: (multiRunId: string) => void;
}

/** The PR's latest multi-runs; choosing one opens it. */
export function RecentRunsSelect({ prId, onSelect }: RecentRunsSelectProps) {
  const t = useTranslations("multiAgent");
  const { data: runs } = usePrMultiAgentRuns(prId);
  return (
    <div style={s.recent}>
      <select aria-label={t("results.recentRuns")} value="" onChange={(e) => onSelect(e.target.value)} style={s.select}>
        <option value="" disabled>
          {t("results.recentRuns")}
        </option>
        {(runs ?? []).map((r) => (
          <option key={r.id} value={r.id}>
            {t("results.recentRunOption", {
              date: formatDateTime(r.ran_at),
              count: r.agent_count,
              status: t(`results.status.${r.status}`),
            })}
          </option>
        ))}
      </select>
      <Icon.ChevronDown size={13} style={s.chevron} />
    </div>
  );
}
