"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRunReview } from "@/lib/hooks/reviews";
import { ApiError } from "@/lib/api";
import { activeMultiRunId } from "@/lib/multi-run";
import { notify } from "@/lib/toast";
import { routes } from "@/lib/routes";

/** Start a multi-run from Configure run and go to its results.
    `onAgentDisabled` reloads the agents so the selection drops the disabled one. */
export function useStartMultiRun(repoId: string, onAgentDisabled: () => void) {
  const t = useTranslations("multiAgent");
  const router = useRouter();
  const run = useRunReview({ silent: true });

  const start = async (prId: string, agentIds: string[]) => {
    try {
      const res = await run.mutateAsync({ prId, agentIds });
      if (res.multi_run_id) router.push(routes.multiAgentRun(repoId, res.multi_run_id));
    } catch (error) {
      const activeId = activeMultiRunId(error);
      if (activeId) {
        notify.toast(t("configure.alreadyRunning"), "error", {
          label: t("openResults"),
          href: routes.multiAgentRun(repoId, activeId),
        });
      } else if (error instanceof ApiError && error.code === "agent_disabled") {
        notify.error(t("configure.agentDisabled"));
        onAgentDisabled();
      } else {
        notify.error((error as Error).message);
      }
    }
  };

  return { start, isStarting: run.isPending };
}
