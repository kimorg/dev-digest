import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfigureRunView } from "./_components/ConfigureRunView";

export const metadata: Metadata = { title: "Multi-Agent Review" };

/* Route: /repos/:repoId/multi-agent?pr=<number> — Configure run. The view reads
   ?pr=, so it renders inside its own Suspense boundary. */
export default function MultiAgentPage() {
  return (
    <Suspense fallback={null}>
      <ConfigureRunView />
    </Suspense>
  );
}
