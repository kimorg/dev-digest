/* use-focus-trap.ts — keyboard handling for a hand-rolled modal: Escape closes,
   Tab / Shift+Tab stay inside the container, and focus returns to the opener on
   close. The kit `Modal` does none of this (client INSIGHTS 2026-11-03). */
"use client";

import React from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * @param containerRef wraps the whole dialog (header × and footer buttons included)
 * @param onEscape called on Escape
 * @param restoreFocusTo element to focus on unmount; defaults to whatever had focus when the modal opened
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  onEscape: () => void,
  restoreFocusTo?: React.RefObject<HTMLElement | null>,
) {
  const onEscapeRef = React.useRef(onEscape);
  onEscapeRef.current = onEscape;

  React.useEffect(() => {
    const container = containerRef.current;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () => (container ? Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)) : []);
    // Land on the first control that is not the × button, when there is one.
    const initial = focusables();
    (initial[1] ?? initial[0])?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (!container?.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (restoreFocusTo?.current ?? opener)?.focus?.();
    };
  }, [containerRef, restoreFocusTo]);
}
