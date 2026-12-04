import type { Metadata } from "next";
import { Suspense } from "react";
import { AgentEvalView } from "./_components/AgentEvalView";

export const metadata: Metadata = { title: "Agent evals" };

/* Route: /eval/[agentId]?range=7|30|90|all — one agent's eval runs. The view
   reads the route param and ?range=, so it renders inside its own Suspense boundary. */
export default function AgentEvalPage() {
  return (
    <Suspense fallback={null}>
      <AgentEvalView />
    </Suspense>
  );
}
