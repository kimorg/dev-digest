/* hooks/query-keys.ts — the one place query keys are built. Domain hook files
   use these for both their queries and their invalidations, so a key can't drift
   between the hook that reads it and the mutation that refreshes it.
   Shape: ["<kebab-resource>", id?] — singular for detail, plural for list. */

export const queryKeys = {
  settings: () => ["settings"] as const,
  secretsStatus: () => ["secrets-status"] as const,
  /** No provider → every provider's model list (for invalidation). */
  providerModels: (provider?: string | null) =>
    provider === undefined ? (["provider-models"] as const) : (["provider-models", provider] as const),

  repos: () => ["repos"] as const,
  pulls: (repoId: string | null | undefined) => ["pulls", repoId] as const,
  pull: (prId: string | number | null | undefined) => ["pull", prId] as const,
  /** No repo → every repo's document list (for invalidation). */
  contextFiles: (repoId?: string | null) =>
    repoId === undefined ? (["context-files"] as const) : (["context-files", repoId] as const),
  /** No path → every file of the repo (for invalidation). */
  contextFile: (repoId: string | null, path?: string | null) =>
    path === undefined ? (["context-file", repoId] as const) : (["context-file", repoId, path] as const),
  /** No agent → every agent's attachments (for invalidation). */
  agentContext: (agentId?: string | null) =>
    agentId === undefined ? (["agent-context"] as const) : (["agent-context", agentId] as const),
  skillContext: (skillId: string | null | undefined) => ["skill-context", skillId] as const,
  repoIntelState: (repoId: string | null | undefined) => ["repo-intel-state", repoId] as const,

  agents: () => ["agents"] as const,
  agent: (id: string | null | undefined) => ["agent", id] as const,
  /** No agent → every agent's skill links (for invalidation). */
  agentSkills: (agentId?: string | null) =>
    agentId === undefined ? (["agent-skills"] as const) : (["agent-skills", agentId] as const),

  skills: () => ["skills"] as const,
  skill: (id: string | null | undefined) => ["skill", id] as const,
  skillVersions: (id: string | null | undefined) => ["skill-versions", id] as const,

  repoConventions: (repoId: string | null | undefined) => ["repo-conventions", repoId] as const,
  conventionSkillDraft: (repoId: string | null | undefined) => ["convention-skill-draft", repoId] as const,

  evalDashboard: () => ["eval-dashboard"] as const,
  /** No days → every range of the agent (for invalidation). */
  agentEvalRuns: (agentId: string | null | undefined, days?: number | null) =>
    days === undefined ? (["agent-eval-runs", agentId] as const) : (["agent-eval-runs", agentId, days] as const),
  agentEvalCases: (agentId: string | null | undefined) => ["agent-eval-cases", agentId] as const,
  evalRun: (id: string | null | undefined) => ["eval-run", id] as const,
  evalCompare: (base: string | null | undefined, head: string | null | undefined) =>
    ["eval-compare", base, head] as const,

  prActiveRuns: (prId: string | null | undefined) => ["pr-active-runs", prId] as const,
  prRuns: (prId: string | null | undefined) => ["pr-runs", prId] as const,
  prReviews: (prId: string | null | undefined) => ["pr-reviews", prId] as const,
  prComments: (prId: string | null | undefined) => ["pr-comments", prId] as const,
  prSmartDiff: (prId: string | null | undefined) => ["pr-smart-diff", prId] as const,
  prIntent: (prId: string | null | undefined) => ["pr-intent", prId] as const,
  prBrief: (prId: string | null | undefined) => ["pr-brief", prId] as const,
  prBlast: (prId: string | null | undefined) => ["pr-blast", prId] as const,
  prHistory: (prId: string | null | undefined) => ["pr-history", prId] as const,
  runTrace: (runId: string | null | undefined) => ["run-trace", runId] as const,

  multiAgentRun: (id: string | null | undefined) => ["multi-agent-run", id] as const,
  /** No limit → every list of the PR (for invalidation). */
  prMultiAgentRuns: (prId: string | null | undefined, limit?: number) =>
    limit === undefined ? (["pr-multi-agent-runs", prId] as const) : (["pr-multi-agent-runs", prId, limit] as const),
};
