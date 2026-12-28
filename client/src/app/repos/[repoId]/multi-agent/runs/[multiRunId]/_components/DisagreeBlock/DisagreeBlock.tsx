"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { AgentColumn, MatchGroup } from "@devdigest/shared";
import { MatchGroupRow } from "./_components/MatchGroupRow";
import { sortGroupsBySeverity } from "./helpers";
import { s } from "./styles";

/** Comparing needs at least this many finished agents. */
const MIN_DONE_AGENTS = 2;

interface DisagreeBlockProps {
  columns: Pick<AgentColumn, "status">[];
  groups: MatchGroup[];
}

/** "Where agents disagree": findings of all agents grouped by code location. */
export function DisagreeBlock({ columns, groups }: DisagreeBlockProps) {
  const t = useTranslations("multiAgent");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const shown = onlyConflicts ? groups.filter((g) => g.is_conflict) : groups;
  const emptyText =
    columns.filter((c) => c.status === "done").length < MIN_DONE_AGENTS
      ? t("disagree.needTwo")
      : groups.length === 0
        ? t("disagree.nothing")
        : shown.length === 0
          ? t("disagree.noConflicts")
          : null;

  return (
    <section style={s.root}>
      <div style={s.head}>
        <Icon.Activity size={14} style={s.muted} />
        <h2 style={s.title}>{t("disagree.title")}</h2>
        <span style={s.toggle}>
          <span aria-hidden="true">{t("disagree.onlyConflicts")}</span>
          <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={14} label={t("disagree.onlyConflicts")} />
        </span>
      </div>
      {emptyText ? (
        <div style={s.empty}>{emptyText}</div>
      ) : (
        sortGroupsBySeverity(shown).map((g) => <MatchGroupRow key={`${g.file}:${g.start_line}-${g.end_line}`} group={g} />)
      )}
    </section>
  );
}
