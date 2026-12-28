"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrMeta } from "@/lib/types";
import { s } from "../../styles";

interface PullRequestSelectProps {
  pulls: PrMeta[];
  value: string;
  onChange: (prNumber: string) => void;
}

/** Native select over every PR of the repo; merged and closed ones are marked. */
export function PullRequestSelect({ pulls, value, onChange }: PullRequestSelectProps) {
  const t = useTranslations("multiAgent");
  return (
    <div style={s.select}>
      <Icon.GitPullRequest size={14} style={s.selectIcon} />
      <select
        aria-label={t("configure.stepPullRequest")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={s.selectControl}
      >
        <option value="" disabled>
          {t("configure.pickPlaceholder")}
        </option>
        {pulls.map((p) => {
          const mark =
            p.status === "merged" ? t("configure.prMerged") : p.status === "closed" ? t("configure.prClosed") : null;
          const label = t("configure.prOption", { number: p.number, title: p.title });
          return (
            <option key={p.number} value={String(p.number)}>
              {mark ? `${label} ${mark}` : label}
            </option>
          );
        })}
      </select>
      <Icon.ChevronDown size={14} style={s.selectIcon} />
    </div>
  );
}
