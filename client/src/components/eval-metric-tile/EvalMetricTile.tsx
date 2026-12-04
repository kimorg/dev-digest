/* EvalMetricTile — a KPI tile for eval metrics: value (or "n/a"), a delta in
   points with an arrow glyph and sign (never colour alone), an optional
   sparkline and a slot for one extra line. Used by the Evals tab and the
   per-agent eval page. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import { deltaDirection, deltaParts } from "@/lib/eval-format";
import { s } from "./styles";

export interface EvalMetricTileProps {
  label: string;
  /** Whole percent, or null → "n/a". Ignored when `display` is given. */
  percent?: number | null;
  /** Pre-built value (a pass figure, "—"); wins over `percent`. */
  display?: React.ReactNode;
  /** Change in whole points against the previous run; null / undefined hides it. */
  deltaPts?: number | null;
  color?: string;
  trend?: number[];
  children?: React.ReactNode;
}

export function EvalMetricTile({ label, percent, display, deltaPts, color, trend, children }: EvalMetricTileProps) {
  const t = useTranslations("eval");
  const value = display ?? (percent == null ? t("metrics.na") : `${percent}%`);
  const parts = deltaPts == null ? null : deltaParts(deltaPts);
  return (
    <div style={s.tile} data-testid={`eval-tile-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div style={s.head}>
        <span style={s.label}>{label}</span>
        {trend && trend.length > 1 && <Sparkline data={trend} color={color ?? "var(--accent)"} w={56} h={20} />}
      </div>
      <div style={s.row}>
        <span className="tnum" style={s.value(percent == null && display == null ? undefined : color)}>
          {value}
        </span>
        {parts && deltaPts != null && (
          <span className="tnum" style={s.delta(deltaDirection(deltaPts))}>
            {t("metrics.delta", { arrow: parts.arrow, sign: parts.sign, value: parts.value })}
          </span>
        )}
      </div>
      {children && <div style={s.extra}>{children}</div>}
    </div>
  );
}
