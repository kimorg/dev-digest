"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { s } from "./styles";

interface ColumnStatusProps {
  column: Pick<AgentColumn, "status" | "error">;
  /** Name the running state too (the column header already does). */
  showsRunningLabel?: boolean;
}

/** What stands in for the findings of an agent that is not done. */
export function ColumnStatus({ column, showsRunningLabel = false }: ColumnStatusProps) {
  const t = useTranslations("multiAgent");

  if (column.status === "running") {
    return (
      <div style={s.root}>
        {showsRunningLabel && <div style={s.label}>{t("results.status.running")}</div>}
        <Skeleton height={52} />
        <Skeleton height={52} />
      </div>
    );
  }
  if (column.status === "cancelled") {
    return (
      <div style={s.root}>
        <div style={s.label}>{t("results.status.cancelled")}</div>
      </div>
    );
  }
  // A run reaped after a server restart is failed with no error text.
  return (
    <div style={s.root}>
      {column.error ? (
        <>
          <div style={s.failed}>{t("results.status.failed")}</div>
          <div style={s.error}>{column.error}</div>
        </>
      ) : (
        <div style={s.failed}>{t("results.interrupted")}</div>
      )}
    </div>
  );
}
