/** Constants shared by the Multi-Agent Review screens. */
import type { IconName } from "@devdigest/ui";

/** Agent colour by position on the Configure screen, where there is no score yet. */
export const COLUMN_PALETTE = [
  "var(--crit)",
  "var(--warn)",
  "var(--sugg)",
  "#a855f7",
  "var(--ok)",
  "#06b6d4",
  "#ec4899",
  "#f97316",
] as const;

/** Agent icon by the topic in its name; the first match wins. */
export const AGENT_ICONS: readonly (readonly [RegExp, IconName])[] = [
  [/\bsecurity\b/i, "Shield"],
  [/\bperf(ormance)?\b/i, "Zap"],
  [/\btest(s|ing)?\b/i, "FlaskConical"],
  [/\b(api|contract)\b/i, "Globe"],
  [/\barchitect(ure)?\b/i, "Boxes"],
  [/\bcustomer\b/i, "Users"],
  [/\b(junior|mentor)\b/i, "Lightbulb"],
  [/\bgeneral\b/i, "Code"],
];
