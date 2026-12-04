import type { Metadata } from "next";
import { Suspense } from "react";
import { EvalDashboardView } from "./_components/EvalDashboardView";

export const metadata: Metadata = { title: "Eval Dashboard" };

/* Route: /eval — regression harness across all reviewer agents. Thin route
   entry; the view lives in _components. */
export default function EvalDashboardPage() {
  return (
    <Suspense fallback={null}>
      <EvalDashboardView />
    </Suspense>
  );
}
