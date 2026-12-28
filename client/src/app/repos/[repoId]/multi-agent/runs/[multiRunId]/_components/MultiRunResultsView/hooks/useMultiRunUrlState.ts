"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type ResultsViewMode = "columns" | "tabs";

/** View mode, selected agent tab and open trace, kept in the query string. */
export function useMultiRunUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(search.toString());
    if (value === null) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const view: ResultsViewMode = search.get("view") === "tabs" ? "tabs" : "columns";

  return {
    view,
    agentParam: search.get("agent"),
    traceRunId: search.get("trace"),
    setView: (v: ResultsViewMode) => setParam("view", v),
    setAgent: (id: string) => setParam("agent", id),
    openTrace: (runId: string) => setParam("trace", runId),
    closeTrace: () => setParam("trace", null),
  };
}
