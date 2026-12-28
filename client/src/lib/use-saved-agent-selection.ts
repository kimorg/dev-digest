/* use-saved-agent-selection.ts — the agent selection persisted in localStorage.
   SSR-safe: storage is only touched in the browser and may be unavailable. */
"use client";

import React from "react";
import { AGENT_SELECTION_STORAGE_KEY, restoreSelection } from "./agent-selection";

function readSaved(): string[] | null {
  try {
    const raw = window.localStorage.getItem(AGENT_SELECTION_STORAGE_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

export function saveAgentSelection(ids: string[]): void {
  try {
    window.localStorage.setItem(AGENT_SELECTION_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    /* storage blocked: the selection just isn't remembered */
  }
}

/** The selection among `enabledIds` and its setter (which also persists it). */
export function useSavedAgentSelection(enabledIds: string[]): [string[], (ids: string[]) => void] {
  const [saved, setSaved] = React.useState<string[] | null>(() =>
    typeof window === "undefined" ? null : readSaved(),
  );
  const select = React.useCallback((ids: string[]) => {
    setSaved(ids);
    saveAgentSelection(ids);
  }, []);
  return [restoreSelection(saved, enabledIds), select];
}
