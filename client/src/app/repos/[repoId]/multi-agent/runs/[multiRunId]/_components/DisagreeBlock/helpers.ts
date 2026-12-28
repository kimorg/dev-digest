import type { MatchGroup } from "@devdigest/shared";
import { sortBySeverity } from "@/components/findings-severity";

/** Groups by their most severe finding, CRITICAL first; ties keep the API's file:line order. */
export function sortGroupsBySeverity(groups: MatchGroup[]): MatchGroup[] {
  const ranked = groups.flatMap((group) => {
    const [top] = sortBySeverity(group.findings);
    return top ? [{ severity: top.severity, group }] : [];
  });
  return sortBySeverity(ranked).map((r) => r.group);
}
