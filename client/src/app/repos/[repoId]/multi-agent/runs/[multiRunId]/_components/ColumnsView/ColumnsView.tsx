"use client";

import React from "react";
import type { AgentColumn as AgentColumnData } from "@devdigest/shared";
import { AgentColumn } from "../AgentColumn";
import { s } from "./styles";

interface ColumnsViewProps {
  columns: AgentColumnData[];
  onViewTrace: (runId: string) => void;
  onCancel: (runId: string) => void;
}

/** One column per agent: up to 4 share the width, more scroll sideways. */
export function ColumnsView({ columns, onViewTrace, onCancel }: ColumnsViewProps) {
  return (
    <div style={s.grid(columns.length)}>
      {columns.map((c) => (
        <AgentColumn
          key={c.run_id}
          column={c}
          onViewTrace={onViewTrace}
          onCancel={onCancel}
        />
      ))}
    </div>
  );
}
