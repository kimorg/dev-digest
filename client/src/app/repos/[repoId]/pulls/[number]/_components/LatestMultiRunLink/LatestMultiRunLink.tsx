"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { MultiAgentRunStatus } from "@devdigest/shared";
import { routes } from "@/lib/routes";
import { s } from "./styles";

interface LatestMultiRunLinkProps {
  repoId: string;
  run: { id: string; status: MultiAgentRunStatus };
}

/** PR header link to the results of the PR's newest multi-agent run. */
export function LatestMultiRunLink({ repoId, run }: LatestMultiRunLinkProps) {
  const t = useTranslations("prReview");
  return (
    <Link href={routes.multiAgentRun(repoId, run.id)} style={s.link}>
      <Icon.Users size={14} />
      {t("header.latestMultiRun")}
      {run.status === "running" && (
        <>
          {" "}
          <span style={s.running}>{t("header.latestMultiRunRunning")}</span>
        </>
      )}
    </Link>
  );
}
