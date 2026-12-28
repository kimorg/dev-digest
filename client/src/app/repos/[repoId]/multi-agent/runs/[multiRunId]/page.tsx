import type { Metadata } from "next";
import { Suspense } from "react";
import { MultiRunResultsView } from "./_components/MultiRunResultsView";

export const metadata: Metadata = { title: "Multi-Agent Review" };

/* Route: /repos/:repoId/multi-agent/runs/:multiRunId?view=columns|tabs&agent=&trace=.
   The view reads the query string, so it renders inside its own Suspense boundary. */
export default function MultiRunResultsPage() {
  return (
    <Suspense fallback={null}>
      <MultiRunResultsView />
    </Suspense>
  );
}
