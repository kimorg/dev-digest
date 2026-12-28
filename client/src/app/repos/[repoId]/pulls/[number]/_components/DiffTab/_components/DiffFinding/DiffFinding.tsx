/* DiffFinding — a FindingCard under a diff line, wired to accept/dismiss. */
"use client";

import React from "react";
import type { FindingRecord } from "@devdigest/shared";
import { useFindingAction } from "@/lib/hooks/reviews";
import { FindingCard } from "@/components/finding-card";

interface DiffFindingProps {
  f: FindingRecord;
  prId: string | null;
  /** Agent of the finding's review (for "Turn into eval case"). */
  agentId?: string | null;
}

export function DiffFinding({ f, prId, agentId }: DiffFindingProps) {
  const action = useFindingAction();
  return (
    <FindingCard
      f={f}
      defaultExpanded
      agentId={agentId}
      pending={action.isPending}
      onAction={(kind, reply) => action.mutate({ findingId: f.id, action: kind, reply, prId: prId ?? undefined })}
    />
  );
}
