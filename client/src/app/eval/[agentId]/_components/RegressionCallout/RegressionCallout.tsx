/* RegressionCallout — amber banner when the latest completed eval run dropped
   ≥ 1 point in a metric against the previous one. The sentence is built from
   the numbers in `RegressionCallout` data and the message templates. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { RegressionCallout as CalloutData } from "../AgentEvalView/helpers";
import { s } from "./styles";

export interface RegressionCalloutProps {
  callout: CalloutData;
}

export function RegressionCallout({ callout }: RegressionCalloutProps) {
  const t = useTranslations("eval");
  const [a, b] = callout.others;
  const name = (m: CalloutData["metric"]) => t(`callout.metric.${m}`);
  let others = "";
  if (a && b) {
    others =
      a.direction === b.direction
        ? t(
            a.direction === "up" ? "callout.others.bothUp" : a.direction === "down" ? "callout.others.bothDown" : "callout.others.bothFlat",
            { a: name(a.metric), b: name(b.metric).toLowerCase() },
          )
        : t("callout.others.mixed", {
            a: name(a.metric),
            dirA: t(`callout.dir.${a.direction}`),
            b: name(b.metric).toLowerCase(),
            dirB: t(`callout.dir.${b.direction}`),
          });
  }
  const reason =
    callout.reason.kind === "none"
      ? t("callout.reason.none")
      : t(`callout.reason.${callout.reason.kind}`, { count: callout.reason.count });

  return (
    <div style={s.box} role="status" data-testid="eval-regression-callout">
      <Icon.AlertTriangle size={16} style={s.icon} />
      <span>
        <b>{t("callout.dipped", { metric: name(callout.metric), pts: callout.pts })}</b>{" "}
        {t("callout.tail", { version: callout.version, reason, others })}
        {callout.isSameConfig && <> {t("callout.sameConfig")}</>}
      </span>
    </div>
  );
}
