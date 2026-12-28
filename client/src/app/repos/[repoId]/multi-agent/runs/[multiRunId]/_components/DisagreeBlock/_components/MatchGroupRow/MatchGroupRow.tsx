"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { MatchGroup, MatchGroupTake } from "@devdigest/shared";
import { lineLabel, sortBySeverity } from "@/components/findings-severity";
import { s } from "../../styles";

/** One agent's stance on the location; all text is plain (model output). */
function TakeCell({ take }: { take: MatchGroupTake }) {
  const t = useTranslations("multiAgent");
  const severity = take.state === "flagged" && take.severity ? SEV[take.severity] : null;
  const stance =
    take.state === "did_not_flag"
      ? t("disagree.didNotFlag")
      : take.state === "did_not_run"
        ? t("disagree.didNotRun")
        : take.state === "pending"
          ? t("disagree.pending")
          : null;
  return (
    <div style={s.take}>
      <div style={s.takeAgent}>{take.agent_name ?? t("results.deletedAgent")}</div>
      <div style={s.takeState(severity?.c)}>
        <span style={s.dot(severity?.c)} />
        {severity ? <span style={s.severity}>{severity.label}</span> : stance}
      </div>
      {take.state === "flagged" && take.note && <div style={s.note}>{take.note}</div>}
    </div>
  );
}

/** A code location: header (expands to the original findings) and one cell per agent. */
export function MatchGroupRow({ group }: { group: MatchGroup }) {
  const t = useTranslations("multiAgent");
  const [isExpanded, setExpanded] = React.useState(false);
  return (
    <div style={s.group}>
      <button type="button" aria-expanded={isExpanded} style={s.groupHead} onClick={() => setExpanded((e) => !e)}>
        <Icon.Code size={13} style={s.muted} />
        <span className="mono" style={s.location}>
          {group.file}:{lineLabel(group)}
        </span>
        <span style={s.groupTitle}>{group.title}</span>
      </button>
      <div style={s.takes}>
        {group.takes.map((take, i) => (
          // One take per column, in column order: the position identifies it.
          <TakeCell key={i} take={take} />
        ))}
      </div>
      {isExpanded && (
        <ul style={s.originals}>
          {sortBySeverity(group.findings).map((f) => (
            <li key={f.finding_id} style={s.original}>
              <span style={s.takeAgent}>{f.agent_name ?? t("results.deletedAgent")}</span>
              <span style={{ ...s.severity, color: SEV[f.severity].c }}>{SEV[f.severity].label}</span>
              <span style={s.originalTitle}>{f.title}</span>
              <span className="mono" style={s.originalLocation}>
                {f.file}:{lineLabel(f)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
