import type { CSSProperties } from "react";

export const s = {
  card: (isChecked: boolean, color: string): CSSProperties => ({
    padding: "14px 16px",
    borderRadius: 9,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: isChecked ? color : "var(--border)",
    background: isChecked ? `color-mix(in srgb, ${color} 8%, var(--bg-elevated))` : "var(--bg-elevated)",
  }),
  content: { display: "flex", flex: 1, minWidth: 0, alignItems: "flex-start", gap: 14 } satisfies CSSProperties,
  iconTile: (color: string): CSSProperties => ({
    display: "grid",
    placeItems: "center",
    width: 32,
    height: 32,
    flexShrink: 0,
    borderRadius: 8,
    color,
    background: `color-mix(in srgb, ${color} 14%, transparent)`,
  }),
  text: { display: "flex", flex: 1, minWidth: 0, flexDirection: "column", gap: 3 } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  description: {
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    fontSize: 13,
    lineHeight: 1.35,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  estimate: { flexShrink: 0, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
