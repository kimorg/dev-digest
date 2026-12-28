# Development Plan: Multi-Agent Review and live statuses (SPEC-008)
Status: READY · Packages: server, client (+ both `vendor/shared` copies, one new e2e flow) · Spec: `specs/008-multi-agent-review.md` (approved, incl. Amendments 2026-12-21 and 2026-12-22, A-1…A-19)
Execution mode: multi-agent (chosen by the user)
Target file: `docs/plans/010-multi-agent-review.md`

## Decided (from the planner review, recorded in the spec's Amendment 2026-12-21)
- **A-1:** "Latest multi-agent run" link in the PR header. Flow 11 reaches the seeded results page through it (AC-132…137, NFR-9).
- **A-2:** the Tabs view reuses the PR page's `FindingCard`, promoted to `src/components/finding-card/`. There is no `MultiRunFindingCard`.
- **A-3:** `multi_agent_runs.intent_cost_usd` is stored as soon as the intent resolves. The value is no longer read from traces.
- **A-4:** `Markdown` makes only http/https links clickable, app-wide (AC-118, AC-131).
- **A-5:** a stale multi-run (every column terminal, `finished_at` null) is settled before the 409 check (AC-129).
- **A-6:** a non-uuid id in `agentIds` → 422 (AC-128). A well-formed unknown or foreign id → 404.
- **A-7:** `agent_name: null` → the client shows "Deleted agent" (AC-32, AC-130).
- **A-8:** the agents of AC-78 are preselected through the shared saved selection.
- **A-9:** the server truncates the group title and the take note to 120 characters.
- **A-10:** the demo multi-run is seeded only by the `pnpm db:seed` CLI.
- **A-11:** `cost_incomplete` is read literally (any failed or cancelled column makes it true).
- **A-12:** "Recent runs" sits in row 1, left of Columns|Tabs. The "paused" banner sits under row 2.
- **A-14:** code corrections taken into the spec: AC-18 path, 422 vs 400, `end_line` NOT NULL.
- **A-15:** `agent_runs.finished_at` records when each run became terminal. Every settle uses the latest one (AC-28, AC-129).
- **A-16:** deleting an agent run drops its column and settles the multi-run (AC-138).
- **A-17:** the default selection is capped at the first 8 enabled agents (AC-40).
- **A-18:** `?agent=` holds the `run_id` when the agent was deleted (AC-92).
- **A-19:** a failed refetch keeps the last latest-run link (AC-137).

## Requirements check
| ID | Requirement (short) | Status | Proof | Evidence / note |
|---|---|---|---|---|
| AC-1, AC-2, AC-33 | `agentIds` → 200 `{multi_run_id, pr_id, runs[]}`; runs reference the multi-run, in request order | OK | test (T-9) | runs are created per target at `server/src/modules/reviews/service.ts:135-145`; the link and position columns are new in S2 |
| AC-3…AC-6, AC-8 | 400 codes for a schema-valid body | OK | test (T-4, T-10) | a request-schema failure is 422 (`server/src/app.ts:120-130`), so these checks are domain checks and are not put in the body schema |
| AC-128 | non-uuid id → 422 before the 400 checks | OK | test (T-10) | `RunRequest.agentIds: z.array(z.string().uuid())` |
| AC-7, AC-9 | unknown or foreign agent / PR → 404 | OK | test (T-10) | — |
| AC-10, AC-11 | 409 `multi_run_active`; a concurrent double start creates one | OK (planned) | test (T-11) | there is no state today (`runs.ts:43-52`). Plan: `finished_at` + partial unique index; 23505 → 409 |
| AC-129 | settle a stale multi-run before the 409 check | OK (planned) | test (T-36) | no per-run end time is stored today; S2 adds `agent_runs.finished_at` (A-15) |
| AC-138 | deleting a run drops its column and settles | OK (planned) | test (T-45) | `deleteAgentRun` does not settle today (`run.repo.ts:78-91`) |
| AC-12 | 429 after 10 per minute | OK | test (T-18) | `routes.ts:38`; the limit is off under test (`app.ts:99`) |
| AC-13 | failed create stores nothing | OK | test (T-12) | single transaction; tested at the repository seam |
| AC-14 | `{agentId}` / `{all}` unchanged, no multi-run | OK | test (T-9) | `routes.ts:43-53` |
| AC-15…AC-17 | parallel; isolated; diff and intent loaded once | OK (planned change) | test (T-5, T-6) | the loop is sequential today (`run-executor.ts:126-153`); diff and intent are loaded once (`:111-124`) |
| AC-18 | `pr_files` read failure → every column `failed` with the same text | OK | test (T-6) | `diff-loader.ts:19-29` |
| AC-19, AC-20, AC-124 | first terminal status wins; no findings after cancel | OK (planned fix) | test (T-13) | the update has no condition (`run.repo.ts:162-176`), and review and findings are inserted **before** completion (`run-executor.ts:273-325`) |
| AC-21…AC-23, AC-123 | others continue; no cross-agent prompt or trace content | OK | test (T-7, T-13) | `run-executor.ts:171,229-267` |
| AC-25, AC-26, AC-31, AC-121 | GET resource / list; 404 scoping | OK | test (T-9, T-15) | new routes |
| AC-27, AC-28 | derived status; `elapsed_ms` | OK | test (T-3, T-15) | `finished_at` (S2, S4) |
| AC-29 | sums; `cost_incomplete` literal | OK | test (T-3) | failed and cancelled runs store cost `null` (`run-executor.ts:371-380`) |
| AC-30 | `intent_cost_usd` (0 reused, null unknown) | OK (planned) | test (T-3, T-9) | persisted on `multi_agent_runs` (A-3); the cost comes from `IntentRun.usage` (`run-executor.ts:407-422`) |
| AC-32, AC-130 | trace name or `null`; "Deleted agent" in the UI | OK | test (T-15, T-27, T-31) | agent id set null on delete (`runs.ts:13`); name from trace `config.agent` (`run-executor.ts:329`) |
| AC-34…AC-36 | estimates on `GET /agents` | OK | test (T-16) | `toAgentDto` at `server/src/modules/agents/helpers.ts:15` |
| AC-37…AC-44, AC-51 | PR picker | GAP → planned | test (T-20, T-21) | kit `Dropdown` closes on every click (`client/src/vendor/ui/kit/Dropdown.tsx:12-15`) |
| AC-50, AC-56 | disabled checkboxes at 8 | GAP → planned | test (T-21, T-24) | `Checkbox` has no `disabled` prop (`client/src/vendor/ui/kit/Checkbox.tsx:5-13`) |
| AC-45, AC-49 | toasts with a link | GAP → planned | test (T-22, T-33) | toasts are text-only (`client/src/lib/toast.tsx:9-14`); the global mutation toast respects `meta.silent` (`client/src/lib/query-client.ts:31-35`) |
| AC-46…AC-48 | run-status area; Configure link; merged warning | OK | test (T-21, T-22) | `RunReviewDropdown.tsx:67-72`, `PrDetailView.tsx:119-120` |
| AC-132…AC-134 | latest-run link, its position, "running" mark | OK (planned) | test (T-37) | header action row at `PrDetailHeader.tsx:76-95` |
| AC-135, AC-136 | mark clears ≤ 4 s; link retargets after a start | OK (planned) | test (T-38) | poll every 3 s while running; `useRunReview` invalidates the list key |
| AC-137 | list read fails → header without the link | OK | test (T-38, T-37) | hidden while no list was loaded; a failed background refetch keeps the last link (A-19, client INSIGHT 2026-10-15). A 5xx would raise the global query toast (`query-client.ts:25-29`), so queries gain `meta.silent` |
| AC-52 | GLOBAL sidebar section | OK | test (T-32) | `client/src/vendor/ui/nav.ts:21-38`; `shell.json` already has `nav.multi-agent` |
| AC-53…AC-65 | Configure run | OK | test (T-23…T-26) | `usePulls` lists every PR (`client/src/lib/hooks/pulls.ts:10-20`) |
| AC-66…AC-72, AC-80…AC-87, AC-90 | results shell + Columns; Recent runs placement (A-12) | OK | test (T-27) | — |
| AC-73…AC-76, AC-126 | poll, stop, banner under row 2 | OK | test (T-28) | client INSIGHT 2026-10-15 |
| AC-77…AC-79 | not found; Configure run through the saved selection; Recent runs | OK | test (T-29) | — |
| AC-88, AC-89, AC-125 | shared RunTraceDrawer, `?trace` guard | GAP → planned | test (T-27, T-30) | the drawer is mounted only by the PR view (`PrDetailView.tsx:22,165-175`) |
| AC-91 | "No trace available yet" | OK | test (T-34) | copy exists in `runs.json:79` |
| AC-92…AC-99 | Tabs + shared FindingCard | OK | test (T-30) | `FindingCard.tsx:29-125` already renders AC-94/95 (`ConfidenceNum` shows "NN% conf") |
| AC-100…AC-116, AC-127 | matcher + disagree block; `end_line` non-null; truncation | OK | test (T-1, T-31) | `findings.end_line` is NOT NULL (`server/src/db/schema/reviews.ts:36`) |
| AC-118, AC-131 | no HTML; only http/https links clickable, app-wide | OK (planned) | test (T-39…T-44) + verify (`grep -rln 'from "react-markdown"' client/src` → only `Markdown.tsx`) | today the shared renderer also allows `mailto:` and relative links (`client/src/vendor/ui/primitives/Markdown.tsx:5-15`) |
| AC-119, AC-122 | redaction in API, columns, SSE, log | GAP → planned | test (T-8, T-17, T-46) | no redaction exists in `server/src`; the trace also exposes `intent.error` (`run-executor.ts`, `intentTrace`) |
| AC-120 | cancel and trace scoped to the workspace | OK | test (T-14) | `routes.ts:124-136` |
| EC-1…EC-29 | edge cases | OK | via ACs | EC-1/18/22 T-3,T-27 · EC-2 T-16,T-23 · EC-3/4 T-10,T-21,T-24 · EC-5…8,21 T-1 · EC-9 T-34 · EC-10 T-10,T-25 · EC-11/13 T-15,T-27 · EC-12 T-27 · EC-14/24 T-13 · EC-15 T-11 · EC-16 T-6 · EC-17/23 T-28 · EC-19 T-21 · EC-20 T-27 · EC-25 T-37 · EC-26 T-36 · EC-27 T-38 · EC-28 T-10 · EC-29 T-45 |
| NFR-1 | p95 < 500 ms | OK | manual (volume fixture; index in S2) | — |
| NFR-2 | first view < 1 s | OK | manual (browser timing) | — |
| NFR-3 | grouping < 50 ms | OK | test (T-2) | — |
| NFR-4 | strings via next-intl | OK (sidebar exception) | manual (review) | sidebar labels are literals in `nav.ts`; the plan follows that convention |
| NFR-5 | keyboard + names (incl. the latest-run link) | OK | test (T-20, T-30, T-31, T-34, T-37) + manual | kit `Drawer` has no Escape handler; kit `Toggle` has no name |
| NFR-6 | start/settle log lines with `multi_run_id` | OK | test (T-5, T-6) | — |
| NFR-7 | `reviewer-core/`, `ci/`, `agent-runner/` untouched | OK | verify (`git diff --stat main -- reviewer-core ci agent-runner` is empty) | — |
| NFR-8 | dated "1 vs 3 agents" report in `docs/` | OK | manual (real key) | owner and steps in "Verification → NFR-8 report" |
| NFR-9 | e2e: PR #482 → link → seeded results | OK | test (T-35) | — |
| NFR-10, NFR-11 | hermetic matcher/status tests; Postgres tests for atomicity, 409 and the cancel race | OK | test (T-1, T-3; T-11, T-12, T-13) | — |
| NFR-12 | held-mock parallelism; seed only in the CLI | OK | test (T-5, T-19) | — |
| NFR-13 | workspace scoping | OK | test (T-10, T-14, T-15) | — |
| NFR-14 | identical contract copies | OK | verify (`diff` per changed contract file) | — |

**Corrections to the spec:** none left; they are in A-14…A-19. **Questions:** none.

## Goal and non-goals (from the spec)
- **Goal:** run 2–8 enabled agents on a PR in parallel as one multi-run. Show the results as Columns or Tabs with live status and trace links, plus "Where agents disagree" grouped by location. Show estimates before the run and real elapsed time and costs after it. Link the newest multi-run from the PR page.
- **Non-goals:**
  - No diff in `ci/`, `agent-runner/` or `reviewer-core/`.
  - No Learn or Reply to author.
  - No grounding-section change.
  - No Cancel all, Retry, Compose or stats.
  - No concurrency cap and no `queued` status.
  - No stale flag and no "latest for the workspace" endpoint.
  - No MCP changes.

## Context consulted
- **INSIGHTS, server:**
  - 2026-12-03 "postgres-js 23505 carries the index name" → `multi_agent_runs_pr_active_uq` becomes `MultiRunActiveError`.
  - 2026-11-06 "delete-then-insert … still races" (lock the parent row) → column completion and stale-settle lock the `multi_agent_runs` row.
  - 2026-10-17 "a run is marked `done` before its trace is written" → AC-91 copy; tests poll the trace.
  - Also applied: 2026-10-12 (explicit `createdAt` in the seed), 2026-10-28 (`structuredBySchema: { Intent }` for intent in tests), 2026-12-03 rate-limit tests need `nodeEnv: 'development'`.
- **INSIGHTS, client:**
  - 2026-10-15 "a polled query's `isError` … don't let it blank a screen" → AC-76 banner and AC-137.
  - 2026-10-11 "popovers … portal to body + stop bubbling" → the picker popover.
  - 2026-10-17 "every mutation error already shows a global toast" → `meta.silent` on run mutations and the latest-run query.
  - Also applied: 2026-11-10 (no runtime value import from the `@devdigest/shared` barrel), 2026-10-17 (`next typegen` after new routes), 2026-10-28 (`fireEvent`, user-event is not installed), 2026-10-09 (FindingCard tests need the `prReview` namespace in every provider).
- **Rules:**
  - `server/AGENTS.md`: route Zod, `AppError`, `pnpm db:generate --name`, naming, never weaken the grounding gate or `INJECTION_GUARD` (redaction covers outbound error and log text only).
  - `onion-architecture` "Legacy": the new dependency of `ReviewService` is an explicit option.
  - `client/AGENTS.md`: `_components/<Name>/`, `styles.ts` objects (wins over the Tailwind rule in `react-best-practices`), i18n, data only through hooks.

## Architecture
- **reviews module (server, legacy) gains:**
  - `domain/multi-run.ts`, `domain/match-groups.ts`, `domain/errors.ts`, `types.ts` (ring 1);
  - `ports.ts` `MultiRunStore` and `application/multi-runs.ts` `MultiRunService` (ring 2);
  - `repository/multi-run.repo.ts` `MultiRunRepository` (ring 3);
  - `wiring.ts` `buildReviewModule(container)` (composition), used by `routes.ts` and `app.ts`.
- **ReviewService** takes `multiRuns` as an explicit option. The executor persists the intent cost through the existing `ReviewRepository`.
- **agents:** a read-only aggregate over `agent_runs` for estimates.
- **platform:** `redact.ts`.
- **client:**
  - two new route segments under `/repos/[repoId]/multi-agent`;
  - `RunTraceDrawer` and `FindingCard` (with its nested `EvalCaseButton`) promoted to `src/components/` on their second consumer;
  - selection logic in `src/lib`;
  - `PrDetailHeader` stays prop-driven: `PrDetailView` owns the latest-run query.
- **Import direction:** routes → wiring → services → ports ← repository; domain imports only shared contracts, `platform/errors` and its own constants and types.

```mermaid
flowchart LR
  subgraph client
    Header[PR header: picker + latest-run link] --> RQ[hooks/reviews + hooks/multi-agent]
    Configure[Configure run] --> RQ
    Results[Results page] --> RQ
    Results --> Drawer[components/run-trace-drawer]
    Results --> Card[components/finding-card]
  end
  RQ -->|POST /pulls/:id/review, GET /multi-agent-runs/:id, GET /pulls/:id/multi-agent-runs| Routes[reviews/routes.ts]
  Routes --> Wiring[reviews/wiring.ts]
  Wiring --> RS[ReviewService]
  Wiring --> MS[MultiRunService]
  RS --> Exec[run-executor: Promise.allSettled]
  RS --> Store[(MultiRunStore port)]
  MS --> Store
  MS --> Domain[domain: status + match groups]
  Store -.implements.- Repo[multi-run.repo.ts]
  Exec --> RunRepo[run.repo.ts: conditional complete + settle + intent cost]
```

## Skill contract
| File (create/modify) | Skills | Rules the step must satisfy |
|---|---|---|
| `{server,client}/src/vendor/shared/contracts/{observability,platform,review-api,knowledge}.ts` (S1) | zod | PascalCase names with no `Schema` suffix; schema and type share a name; `.nullable()` vs `.optional()` deliberate; new `Agent` fields optional; identical blocks in both copies |
| `server/src/db/schema/runs.ts`, `server/src/db/rows.ts`, generated migration (S2) | drizzle-orm-patterns, postgresql-table-design, onion-architecture | `timestamptz`, `double precision`; FK `ON DELETE SET NULL` + index; partial unique `…_uq`; `<table>_<cols>_idx`; only `pnpm db:generate --name add_multi_agent_runs` |
| `server/src/platform/redact.ts`, `platform/sse.ts`, `app.ts` (S3, S8) | onion-architecture, fastify-best-practices | pure redact; error envelope shape kept; no keyword scanning of prompt input |
| `server/src/modules/reviews/repository/{run.repo,review.repo}.ts`, `repository.ts` (S4, S5) | drizzle-orm-patterns, onion-architecture | a transaction stays inside one repository method; conditional `UPDATE … WHERE status='running' RETURNING`; parent locked `.for('update')`; workspace filter on every new read and write |
| `server/src/modules/reviews/run-executor.ts` (S5) | onion-architecture | no new `this.container.x` reads; `reviewer-core` untouched; failures isolated |
| `server/src/modules/reviews/domain/*`, `types.ts`, `constants.ts` (S6) | onion-architecture, zod (types) | domain is pure; shapes shared with ports live in `types.ts`; SCREAMING_SNAKE constants; `AppError` subclasses with snake_case codes |
| `server/src/modules/reviews/{ports.ts, repository/multi-run.repo.ts, helpers.ts}`, `agents/repository.ts` (S7, S9) | onion-architecture, drizzle-orm-patterns | port uses contract or module types, never rows; rows mapped via `helpers.ts`; 23505 read from `constraint_name` or `cause.constraint_name` |
| `server/src/modules/reviews/{service.ts, application/multi-runs.ts, wiring.ts, routes.ts}` (S8) | onion-architecture, fastify-best-practices, zod | one service call per handler; route Zod `params`/`querystring`/`body`/`response`; new services never see the container |
| `server/src/modules/agents/{repository,helpers,service,constants}.ts` (S9) | drizzle-orm-patterns, postgresql-table-design, onion-architecture | window query scoped by workspace and `source='local'`; `toAgentDto` stays pure |
| `server/src/adapters/mocks.ts` (S10) | onion-architecture | optional option; default behaviour unchanged |
| `server/src/db/seed-multi-agent.ts`, `server/src/db/seed.ts` (S11) | drizzle-orm-patterns | idempotent; explicit older `createdAt`; called from the CLI only |
| `client/src/components/{run-trace-drawer,finding-card}/**`, `client/src/lib/{run-log.ts,toast.tsx,routes.ts}`, `client/src/components/toaster/Toaster.tsx`, `client/src/vendor/ui/{nav.ts,kit/Checkbox.tsx,primitives/Toggle.tsx,primitives/Markdown.tsx}` (S12) | frontend-architecture, react-best-practices, next-best-practices | promote on the second consumer; no folder barrels; `next/link` for the toast action; optional kit props; one link policy in the shared renderer |
| `client/src/lib/hooks/{query-keys,multi-agent,reviews}.ts`, `client/src/lib/query-client.ts`, `client/src/lib/agent-selection.ts`, `client/src/lib/use-saved-agent-selection.ts` (S13) | frontend-architecture, react-best-practices, zod (types) | `["multi-agent-run", id]` / `["pr-multi-agent-runs", prId, limit]`; server data never copied into state; pure helpers; SSR-safe `localStorage` |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/{RunReviewDropdown,PrDetailHeader,PrDetailView,LatestMultiRunLink}/**`, `client/messages/en/prReview.json` (S14) | frontend-architecture, react-best-practices | portalled popover; ≤ 200 lines per component; the header stays prop-driven; accessible names; strings in i18n |
| `client/src/app/repos/[repoId]/multi-agent/**`, `client/messages/en/multiAgent.json`, `client/messages/en/runs.json` (S15–S17) | next-best-practices, frontend-architecture, react-best-practices | thin `page.tsx` in `<Suspense>`; URL state through `router.replace`; derive, don't store; early returns for loading, error and empty; stable keys |
| server tests (T-1…T-19, T-36, T-45, T-46) | fastify-best-practices, drizzle-orm-patterns, zod | `app.inject`; `*.it.test.ts` for Postgres; mocks from `adapters/mocks.ts` |
| client tests (T-20…T-34, T-37…T-44) | react-testing-library | role and text queries; `fireEvent`; fetch mocked by URL; every namespace in the test provider |

## Steps

### S1 — Contracts (both vendored copies)
- **Files:** `server/src/vendor/shared/contracts/observability.ts`, `platform.ts`, `review-api.ts`, `knowledge.ts` and the same four under `client/src/vendor/shared/contracts/` (modify).
- **Change, `observability.ts`:** replace lines 22-86 with:
  - `AgentColumnStatus` (`running|done|failed|cancelled`), `MultiAgentRunStatus` (`running|done|partial|failed`), `AgentColumnFindingState` (`pending|accepted|dismissed`);
  - `AgentColumnFinding` {`id, severity, category, title, file, start_line, end_line`(int, **non-null**)`, confidence, rationale, suggestion`(nullable)`, state`};
  - `AgentColumn` {`run_id, agent_id`(nullable)`, agent_name`(nullable)`, provider, model, status, error, verdict, score, summary, duration_ms, cost_usd, tokens_in, tokens_out, findings`};
  - `MatchGroupTakeState` (`flagged|did_not_flag|did_not_run|pending`);
  - `MatchGroupTake` {`agent_id`(nullable)`, agent_name`(nullable)`, state, severity`(nullable)`, note`(nullable)};
  - `MatchGroupFinding` {`finding_id, agent_name`(nullable)`, severity, title, file, start_line, end_line`};
  - `MatchGroup` {`file, start_line, end_line, title, is_conflict, takes, findings`};
  - `MultiAgentRun` {`id, pr_id, pr_number, pr_title, ran_at, status, agent_count, elapsed_ms`(nullable)`, total_cost_usd`(nullable)`, cost_incomplete, intent_cost_usd`(nullable)`, total_tokens_in, total_tokens_out, columns, groups`};
  - `MultiAgentRunSummary` {`id, ran_at, status, agent_count`};
  - fix the header comment.
- **Change, other files:**
  - `RunRequest` + `agentIds: z.array(z.string().uuid()).optional()` (no min/max/refine; AC-128);
  - `ReviewRunResponse` + `multi_run_id: z.string().optional()`;
  - `Agent` + `est_duration_ms`, `est_cost_usd` (`z.number().nullish()`), `has_history: z.boolean().optional()`.
- **Covers:** NFR-14, the contract parts of AC-1, AC-25, AC-31, AC-32, AC-34, AC-101, AC-128.
- **Skills:** zod. **Depends on:** —
- **Done when:** the changed blocks are identical in both copies, and no `Conflict` / `ConflictTake` contract is left.
- **Verify:** `diff server/src/vendor/shared/contracts/observability.ts client/src/vendor/shared/contracts/observability.ts` (and the same for `platform.ts`, `review-api.ts`; for `knowledge.ts`, only pre-existing drift outside `Agent`) · `cd server && pnpm typecheck` · `cd client && pnpm typecheck`

### S2 — DB schema and migration
- **Files:** `server/src/db/schema/runs.ts`, `server/src/db/rows.ts` (modify); migration (generated).
- **Change, `multiAgentRuns`:**
  - add `finishedAt: timestamp('finished_at', { withTimezone: true })` and `intentCostUsd: doublePrecision('intent_cost_usd')` (both nullable);
  - add `uniqueIndex('multi_agent_runs_pr_active_uq').on(t.prId).where(sql\`${t.finishedAt} is null\`)`;
  - add `index('multi_agent_runs_ws_pr_ran_idx').on(t.workspaceId, t.prId, t.ranAt)`.
- **Change, `agentRuns`:**
  - add `multiRunId` (FK → `multi_agent_runs.id`, `set null`) and `multiRunPosition: integer`;
  - add `finishedAt: timestamp('finished_at', { withTimezone: true })` (nullable; A-15);
  - add `agent_runs_multi_run_idx` and `agent_runs_agent_status_ran_idx` (agent_id, status, ran_at).
- **Change, other:** add `MultiAgentRunRow` to `rows.ts`, then run `pnpm db:generate --name add_multi_agent_runs`.
- **Covers:** AC-2, AC-10, AC-11, AC-28, AC-30, AC-33, AC-129, NFR-1.
- **Skills:** drizzle-orm-patterns, postgresql-table-design. **Depends on:** —
- **Done when:** the SQL has only `ADD COLUMN` / `CREATE INDEX` / FK statements.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S3 — Secret redaction
- **Files:** `server/src/platform/redact.ts` (create); `server/src/platform/sse.ts`, `server/src/app.ts` (modify).
- **Change:**
  - `redactSecrets(text)` replaces `Authorization: …`, `Bearer <token>`, `sk-…`, `sk-ant-…`, `sk-or-…`, `ghp_…` and `github_pat_…` values with `***`; the patterns are named constants.
  - `RunBus.publish` stores and emits the redacted `msg`.
  - The error handler redacts `message` for `AppError` and for the generic branch.
- **Covers:** AC-119, AC-122.
- **Skills:** onion-architecture, fastify-best-practices. **Depends on:** —
- **Done when:** every bus event and error envelope goes through `redactSecrets`.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S4 — First terminal status wins, settle, workspace scoping
- **Files:** `server/src/modules/reviews/repository/run.repo.ts`, `repository/review.repo.ts`, `repository.ts`, `service.ts`, `routes.ts` (modify).
- **Change:**
  - `completeAgentRun(...)` returns `Promise<boolean>`, in one transaction: lock the run's multi-run row (`.for('update')`) → `UPDATE agent_runs … , finished_at = clock_timestamp() WHERE id AND status='running' RETURNING` → when updated, settle.
  - **Settle** (one shared helper, always run while holding the multi-run row lock): `UPDATE multi_agent_runs SET finished_at = max(agent_runs.finished_at) WHERE id AND finished_at IS NULL AND NOT EXISTS (running column)`; `now()` when no column has a `finished_at` or no column is left.
  - **Lock order in every path** (complete, cancel, delete): the multi-run row first, then the run row, in one transaction. A run without a multi-run skips the lock and the settle.
  - New `completeRunWithReview(runId, stats, review, findings)` → `{ review; findings } | null`: same lock and conditional update to `done`, then insert the review and findings, then settle, all in one transaction. Nothing is inserted when the run is already terminal. The `review.repo` insert helpers accept the transaction executor.
  - `cancelRunIfRunning(workspaceId, runId)` gets the workspace filter; in one transaction it locks the multi-run row, does the conditional update (also writing `finished_at`), then settles.
  - `deleteAgentRun(workspaceId, runId)`: in one transaction it locks the multi-run row, deletes the review and the run as today, then settles (AC-138).
  - New `getAgentRun(ws, id)`.
  - `getRunTrace(ws, id)` joins `agent_runs` on the workspace.
  - `reapStaleRunningRuns` sets `finished_at = now()` on the reaped runs, then settles the open multi-runs; the error stays `null` ("Interrupted").
  - `ReviewService.cancelRun(ws, runId)` and `getRunTrace(ws, runId)` throw `NotFoundError` outside the workspace; the routes pass `workspaceId`.
- **Covers:** AC-19, AC-20, AC-28, AC-84, AC-120, AC-124, AC-129, AC-138.
- **Skills:** drizzle-orm-patterns, onion-architecture. **Depends on:** S2
- **Done when:** no unconditional status write is left; every terminal path and the delete path write `finished_at` or settle under the multi-run lock.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run reviews.it.test` (check the skipped count)

### S5 — Executor: parallel, multi-run aware, intent cost
- **Files:** `server/src/modules/reviews/run-executor.ts`, `repository/run.repo.ts`, `repository.ts` (modify).
- **Change:**
  - `executeRuns(..., logger, opts?: { multiRunId?: string })`.
  - The `for` loop becomes `await Promise.allSettled(jobs.map(…))`, keeping the per-agent logs.
  - Logging (NFR-6), with the field `multi_run_id` on every line of a multi-run: exactly one start line per multi-run and per agent run, logged before the shared preparation; exactly one settle line per agent run and per multi-run on every path, including `failAll` (diff load failed). The executor is the only place that logs them.
  - `resolveIntent` stores `redactSecrets(error)` in the failed `IntentRun`, so `trace.intent.error` holds no secret (AC-119).
  - After `resolveIntent`, when `multiRunId` is set, call the new `repo.setMultiRunIntentCost(multiRunId, cost)`: reused → 0, regenerated → `usage.costUsd ?? null`, failed → no write (stays null).
  - Success path: build `promptAssembly` first, then `completeRunWithReview`.
    - On `null`: log "model answer discarded — run already cancelled", save `traceFromBuffer` (ignore a failure: the run may have been deleted), complete the bus, and skip `markReviewed`.
  - Failure and `failAll` paths persist `redactSecrets(msg)` through the conditional `completeAgentRun`.
- **Covers:** AC-15…AC-18, AC-21…AC-23, AC-30, AC-119, AC-123, NFR-6, NFR-7.
- **Skills:** onion-architecture, drizzle-orm-patterns. **Depends on:** S3, S4
- **Done when:** no sequential agent loop is left, and `reviewer-core/` is untouched.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run reviews.it.test`

### S6 — Multi-run domain
- **Files:** `server/src/modules/reviews/domain/{multi-run,match-groups,errors}.ts`, `types.ts` (create); `constants.ts` (modify).
- **Change, constants:** `MIN_MULTI_RUN_AGENTS=2`, `MAX_MULTI_RUN_AGENTS=8`, `MATCH_TEXT_MAX_CHARS=120`, `DEFAULT_MULTI_RUN_LIST_LIMIT=10`, `MAX_MULTI_RUN_LIST_LIMIT=20`, `SEVERITY_RANK`.
- **Change, `types.ts`:** `MultiRunSource` {`id, prId, prNumber, prTitle, ranAt, finishedAt, intentCostUsd, columns: AgentColumn[]`}.
- **Change, `errors.ts`:**
  - `MultiRunRequestError(code)` (400) for `invalid_run_request | multi_run_too_few_agents | multi_run_too_many_agents | duplicate_agent_ids`;
  - `AgentDisabledError(ids)` (400 `agent_disabled`, `details.agent_ids`);
  - `MultiRunActiveError(id)` extends `ConflictError` (`multi_run_active`, `details.multi_run_id`).
- **Change, `multi-run.ts`:**
  - `assertMultiRunRequest(body)`: exclusivity, then count, then duplicates;
  - `deriveMultiRunStatus(columns)` (no columns → `failed`, AC-138);
  - `toMultiAgentRun(source)`: elapsed only when not running; known-cost sum, or `null` when none is known; `cost_incomplete` literal; token sums; `intent_cost_usd` from `source`; findings emptied for columns that are not `done`; groups.
- **Change, `match-groups.ts`:**
  - `normaliseFindingPath`;
  - `buildMatchGroups(columns)`: `done` columns only; invalid ranges left out; stable sort (file, start, end, id) feeding a per-file transitive merge of `[start_line, end_line]`;
  - title from the most severe finding (ties: lower start, then lower id); one take per column;
  - `is_conflict` per AC-112; group title and take note truncated with `MATCH_TEXT_MAX_CHARS`; original findings keep full titles.
- **Covers:** AC-3…AC-6, AC-27…AC-30, AC-101…AC-109, AC-112, AC-115, AC-127, NFR-3, NFR-10.
- **Skills:** onion-architecture. **Depends on:** S1
- **Done when:** the domain imports only `@devdigest/shared`, `platform/errors` and its own files.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S7 — Port and repositories (incl. stale-settle)
- **Files:** `server/src/modules/reviews/ports.ts`, `repository/multi-run.repo.ts` (create); `reviews/helpers.ts`, `agents/repository.ts` (modify).
- **Change, `MultiRunStore` port:**
  - `createMultiRun({ workspaceId, prId, agents }) → { multiRunId, runs: ReviewRunTarget[] }`;
  - `getMultiRun(ws, id) → MultiRunSource | undefined`;
  - `listMultiRunsForPull(ws, prId, limit) → { id, ranAt, columnStatuses }[]`.
- **Change, `MultiRunRepository` `createMultiRun`:** one transaction:
  1. stale-settle (AC-129): for this PR's multi-runs with `finished_at IS NULL` and no `running` column, lock the row and run the S4 settle helper (`finished_at` = the latest column `finished_at`);
  2. insert the multi-run, then the `running` agent runs with ids and positions in request order;
  3. on 23505 for `multi_agent_runs_pr_active_uq`, read the active id **after the rollback, outside the failed transaction** (Postgres rejects queries in an aborted one), and throw `MultiRunActiveError`.
- **Change, `MultiRunRepository` `getMultiRun`:**
  - workspace-scoped header joined to `pull_requests`, plus `intent_cost_usd`; `finishedAt` falls back to the latest column `finished_at` when the settle was missed, so `elapsed_ms` is null only while running (AC-28);
  - columns from `agent_runs` left join `agents` left join `reviews` (run_id), ordered by position;
  - findings by review id, mapped by `toAgentColumnFinding` (`helpers.ts`, state from the timestamps);
  - deleted-agent name from `trace->'config'->>'agent'`.
- **Change, agents:** `AgentsRepository.listByIds(ws, ids)`.
- **Covers:** AC-2, AC-7, AC-10, AC-11, AC-13, AC-26, AC-31, AC-32, AC-33, AC-129, NFR-13.
- **Skills:** onion-architecture, drizzle-orm-patterns. **Depends on:** S2, S4, S6
- **Done when:** no row type crosses `ports.ts`, and every query filters on `workspace_id`.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S8 — Services, wiring, routes
- **Files:** `server/src/modules/reviews/service.ts`, `routes.ts`, `server/src/app.ts` (modify); `reviews/application/multi-runs.ts`, `reviews/wiring.ts` (create).
- **Change, `ReviewService`:**
  - takes the `multiRuns: MultiRunStore` option;
  - `startReview(ws, prId, body, logger)`: `agentIds` → `startMultiRun`; otherwise the existing `resolveTargets` + `runReview`, with an unchanged response and no multi-run;
  - `startMultiRun`: `assertMultiRunRequest` → PR (404) → `listByIds` (unknown or foreign → 404 `not_found`) → disabled → `AgentDisabledError` → `createMultiRun` → fire `executeRuns(..., { multiRunId })` (same `void … .catch` as `service.ts:149-151`) → `{ pr_id, multi_run_id, runs, reviews: [] }`.
- **Change, `MultiRunService({ store, pullExists })`:** `get(ws, id)` (404 "Multi-agent run not found"), `listForPull(ws, prId, limit)` (PR 404).
- **Change, wiring:** `buildReviewModule(container): { reviews, multiRuns }`.
- **Change, routes:**
  - POST: one call to `service.startReview`; the rate limit stays;
  - `GET /multi-agent-runs/:id` (response `MultiAgentRun`);
  - `GET /pulls/:id/multi-agent-runs` (querystring `limit: z.coerce.number().int().min(1).max(MAX).default(DEFAULT)`, response `z.array(MultiAgentRunSummary)`);
  - `app.ts` reaper goes through `buildReviewModule`.
- **Covers:** AC-1, AC-7…AC-9, AC-12, AC-14, AC-25, AC-26, AC-31, AC-121, AC-128, NFR-13.
- **Skills:** onion-architecture, fastify-best-practices, zod. **Depends on:** S5, S7
- **Done when:** both GETs are registered inside the existing reviews plugin, and the handlers hold no business `if`s.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S9 — Agent estimates
- **Files:** `server/src/modules/agents/repository.ts`, `helpers.ts`, `service.ts`, `constants.ts` (modify).
- **Change:**
  - `ESTIMATE_RUN_WINDOW=10`.
  - `listRunEstimates(ws)` uses a CTE with `row_number() over (partition by agent_id order by ran_at desc)`. It covers `agent_runs` joined to `agents` where `status='done'`, `source='local'` and provider and model match the agent's current pair, and takes `avg(duration_ms)` and `avg(cost_usd)`.
  - `toAgentDto(row, skillCount?, estimate?)` adds the fields only when `estimate` is passed; `null` gives `has_history:false` and both fields null.
  - `AgentsService.list` loads the estimates in parallel.
- **Covers:** AC-34…AC-36, NFR-1.
- **Skills:** drizzle-orm-patterns, postgresql-table-design, onion-architecture. **Depends on:** S1, S2
- **Done when:** the list carries the fields, and the detail route is unchanged.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S10 — Mock LLM hold option (test infrastructure)
- **File:** `server/src/adapters/mocks.ts` (modify).
- **Change:** `MockLLMOptions.holdBySchema?: Record<string, Promise<unknown>>`, awaited after `inFlight += 1` for a matching `req.schemaName` (`'Review'`, `reviewer-core/src/review/run.ts:189`).
- **Covers:** test needs of T-5, T-11, T-13, T-36.
- **Skills:** onion-architecture. **Depends on:** —
- **Done when:** behaviour is unchanged without the option.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S11 — Seeded demo multi-run
- **Files:** `server/src/db/seed-multi-agent.ts` (create); `server/src/db/seed.ts` (modify, CLI entrypoint only).
- **Change:**
  - `seedMultiAgentDemo(db, workspaceId)` is idempotent: it skips if PR #482 already has a multi-run.
  - It inserts a multi-run (`ran_at` = now − 1 day, `finished_at` = +9 s, `intent_cost_usd = 0`) with three `done` runs for General, Security and Performance, using each agent's current provider and model, with duration, cost, tokens, position and `finished_at` (the latest equals the multi-run's).
  - Each run gets a review with an explicit `createdAt` older than the sample review, so flow 04 still opens the sample.
  - The findings give one severity conflict on `src/config.ts:12` and one "did not flag" group on `src/api/users.ts:45-52`.
  - Each run gets a minimal valid `RunTrace` (`config.agent`).
  - The PR's reviewed state is not touched.
  - The CLI calls it after `seed()`.
- **Covers:** NFR-9, NFR-12.
- **Skills:** drizzle-orm-patterns. **Depends on:** S2
- **Done when:** `pnpm db:seed` twice gives one multi-run.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S12 — Client shared building blocks
- **Moves:**
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/**` → `client/src/components/run-trace-drawer/**`, with its four test files and their fixed `messages` imports. The drawer closes on Escape (document listener, cleaned up).
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` (incl. `_components/EvalCaseButton/**` and both tests) → `client/src/components/finding-card/**`.
- **Imports to update:** `FindingsPanel/FindingsPanel.tsx:10`, `DiffTab/_components/DiffFinding/DiffFinding.tsx:7`, `PrDetailView/PrDetailView.tsx:22`, `RunStatus/RunStatus.tsx:9`.
- **FindingCard prop type:** `f: FindingCardFinding`, defined as a `Pick<FindingRecord, "id"|"severity"|"category"|"title"|"file"|"start_line"|"end_line"|"rationale"|"suggestion"|"confidence">` plus optional `accepted_at` / `dismissed_at` plus optional `state` (`AgentColumnFindingState`). A pure helper `cardState(f)` in `finding-card/helpers.ts` derives accepted / dismissed. `FindingRecord` and `AgentColumnFinding` both fit, so the existing callers and tests are unchanged.
- **Other files (create / modify):** `client/src/lib/run-log.ts` (`eventsToLog`, removed from `pulls/[number]/helpers.ts`), `client/src/lib/toast.tsx`, `client/src/components/toaster/Toaster.tsx`, `client/src/lib/routes.ts`, `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/kit/Checkbox.tsx`, `client/src/vendor/ui/primitives/Toggle.tsx`, `client/src/vendor/ui/primitives/Markdown.tsx`.
- **Change:**
  - Toasts get an optional `action: { label, href }` (rendered with `next/link`).
  - `routes.multiAgent(repoId, search?)` and `routes.multiAgentRun(repoId, id, search?)`.
  - `NAV` gets a GLOBAL group with only `{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users", href: "/repos/:repoId/multi-agent" }`.
  - `Checkbox` gets `disabled?`; `Toggle` gets `label?` → `aria-label`.
  - `Markdown` (app-wide, A-4): only `^https?:` hrefs render as `<a>`; `mailto:`, relative, `#anchor` and every other scheme render as text.
- **Covers:** AC-45/49 infrastructure, AC-50, AC-52, AC-88, AC-91, AC-94, AC-95, AC-118, AC-131, NFR-5.
- **Skills:** frontend-architecture, react-best-practices, next-best-practices. **Depends on:** —
- **Done when:** no old drawer or FindingCard path is imported; `grep -rln 'from "react-markdown"' client/src` → only `Markdown.tsx`; the moved tests compile.
- **Verify:** `cd client && pnpm typecheck && pnpm test` (`Markdown.test.tsx` "keeps … mailto and relative links clickable" is expected to fail until T-39 rewrites it)

### S13 — Client data hooks and selection logic
- **Files:** `client/src/lib/hooks/query-keys.ts`, `client/src/lib/hooks/reviews.ts`, `client/src/lib/query-client.ts` (modify); `client/src/lib/hooks/multi-agent.ts`, `client/src/lib/agent-selection.ts`, `client/src/lib/use-saved-agent-selection.ts` (create).
- **Change, hooks:**
  - keys `multiAgentRun(id)` and `prMultiAgentRuns(prId, limit?)`;
  - `useMultiAgentRun(id)` uses a 3 s `refetchInterval` while `running`;
  - `usePrMultiAgentRuns(prId, limit = 10)`;
  - `usePrLatestMultiRun(prId)` uses `limit=1`, polls 3 s while the newest is `running` (AC-135), sets `meta: { silent: true }`, and returns `null` when no list was loaded (AC-137);
  - `useCancelMultiRunColumn(multiRunId)`;
  - `useRunReview(opts?: { silent?: boolean })` accepts `agentIds` and on success invalidates `["pr-multi-agent-runs", prId]` (AC-136);
  - `useFindingAction` takes an optional `multiRunId` that invalidates `multiAgentRun`;
  - `query-client.ts`: `QueryCache.onError` skips `query.meta?.silent`.
- **Change, `agent-selection.ts`:** client-local constants `MIN/MAX_MULTI_RUN_AGENTS`, `AGENT_SELECTION_STORAGE_KEY`; pure helpers `restoreSelection`, `toggleAgent` (capped), `selectFirst` (also the default when nothing is saved, AC-40), `estimateSelection`.
- **Change, other:** `useSavedAgentSelection` reads and writes `localStorage`.
- **Covers:** AC-40, AC-56, AC-59…AC-62, AC-73, AC-74, AC-96, AC-135…AC-137.
- **Skills:** frontend-architecture, react-best-practices, zod. **Depends on:** S1
- **Done when:** the hooks are exported and keys follow the `query-keys` shape.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S14 — PR page: agent picker + latest-run link (mockup 01)
- **Files:**
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/{RunReviewDropdown.tsx,constants.ts,styles.ts,_components/AgentPickRow/…}`;
  - `…/_components/LatestMultiRunLink/{LatestMultiRunLink.tsx,index.ts,styles.ts}` (create);
  - `…/_components/PrDetailHeader/PrDetailHeader.tsx` (props `repoId: string`, `latestMultiRun?: { id: string; status: MultiAgentRunStatus } | null`);
  - `…/_components/PrDetailView/PrDetailView.tsx` (calls `usePrLatestMultiRun`, passes `repoId` and `latestMultiRun`);
  - `…/_components/PrDetailHeader/PrDetailHeader.test.tsx` (compile fix only);
  - `client/messages/en/prReview.json` (`runReview.*`, `header.latestMultiRun*`).
- **Change, picker:**
  - portalled popover (client INSIGHT 2026-10-11), `useFocusTrap`, closed by an outside `mousedown`;
  - layout per AC-37, enabled agents only, `~Ns` / "—", merged warning;
  - one agent → `{agentId}`; N → `{agentIds}`; `useRunReview({ silent: true })`;
  - success → toast "Multi-agent review started" with an "Open results" link to `routes.multiAgentRun(repoId, multi_run_id)`;
  - 409 → toast with a link to `details.multi_run_id`; other errors → `notify.error`;
  - "Configure agents…" → `routes.multiAgent(repoId, { pr })`.
- **Change, latest-run link:** rendered between "View on GitHub" and "Run Review" only when `latestMultiRun` is set. It is a `next/link` to the results page with the label "Latest multi-agent run" and a "running" mark that is part of the accessible name.
- **Covers:** AC-37…AC-51, AC-132…AC-137, NFR-5.
- **Skills:** frontend-architecture, react-best-practices. **Depends on:** S12, S13
- **Done when:** compared with mockup 01 (the link sits between the two header buttons); each component is ≤ 200 lines.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S15 — Configure run (mockups 02, 03)
- **Files:** `client/src/app/repos/[repoId]/multi-agent/page.tsx`; `multi-agent/_components/ConfigureRunView/{ConfigureRunView.tsx,index.ts,styles.ts}`; `_components/AgentChoiceCard/…`; `client/messages/en/multiAgent.json` (`configure.*`) (create).
- **Change:**
  - `page.tsx` renders the view in `<Suspense>`.
  - Breadcrumb, heading and subtitle; PR select ("#n · title" + merged/closed mark); `?pr=` preselects.
  - Empty state.
  - Cards for enabled agents: description clamped to 2 lines (CSS), estimate via `formatCost` or "— / no history", selected border.
  - "Select all" (first 8); Run label and hint; estimate line with "· +K no history"; selection saved.
  - Start → `router.push(routes.multiAgentRun(...))`.
  - `agent_disabled` → toast "An agent was disabled — selection refreshed" and the agents query is invalidated.
  - 409 → link toast.
  - Then run `pnpm exec next typegen`.
- **Covers:** AC-53…AC-65.
- **Skills:** next-best-practices, frontend-architecture, react-best-practices. **Depends on:** S13
- **Done when:** compared with mockups 02 and 03.
- **Verify:** `cd client && pnpm exec next typegen && pnpm typecheck && pnpm test`

### S16 — Results page, part 1: shell, live status, Columns (mockup 04)
- **Files (create):**
  - `client/src/app/repos/[repoId]/multi-agent/runs/[multiRunId]/page.tsx`;
  - `…/_components/MultiRunResultsView/{MultiRunResultsView.tsx,index.ts,styles.ts,helpers.ts,hooks/useMultiRunUrlState.ts}`;
  - `…/_components/ResultsHeader/…` (with `RecentRunsSelect`), `…/_components/ColumnsView/…`, `…/_components/AgentColumn/…`, `…/_components/ColumnStatus/…`, `…/constants.ts` (`COLUMN_PALETTE`).
- **Files (modify):** `client/messages/en/multiAgent.json` (`results.*`); `client/messages/en/runs.json` (remove the unused scaffold keys `page.*`, `column.*`, `conflicts.*`, `tabs.*`, `viewTrace`, incl. the "via p-queue" copy).
- **Change:**
  - URL state: `view` (default `columns`), `agent`, `trace` via `router.replace`.
  - Skeleton while loading; not found → "Multi-agent run not found" with a link to Configure run.
  - Row 1: Configure run, title, "N selected agents · parallel", then Recent runs left of the segmented control (two `aria-pressed` buttons in a labelled group).
  - Row 2 with "—" for unknown values, "intent $Z" / "intent reused", "· cost incomplete".
  - `isError && data` → `role="status"` banner under row 2.
  - Columns grid: ≤ 4 equal, horizontal scroll when there are more.
  - Column header: palette by position, Cpu icon, "Xs · $Y", `CircularScore`.
  - Column states: running placeholder, failed + error, "Interrupted", cancelled; `agent_name` null → "Deleted agent".
  - Findings as plain text: severity icon, title, `file:line`.
  - Footer: "View trace" + "N findings"; Cancel while running.
  - `RunTraceDrawer` is mounted only when `trace` is one of this multi-run's run ids. It gets `running={column.status === "running"}`, so a running column opens on the Live log tab (AC-88).
  - Configure run saves the column agent ids, then pushes `routes.multiAgent(repoId, { pr })`.
  - `data-testid="multi-run-column"` on each column.
- **Covers:** AC-66…AC-91, AC-126, AC-130.
- **Skills:** next-best-practices, frontend-architecture, react-best-practices. **Depends on:** S12, S13
- **Done when:** compared with mockup 04 (upper half).
- **Verify:** `cd client && pnpm exec next typegen && pnpm typecheck && pnpm test`

### S17 — Results page, part 2: Tabs and disagree block (mockups 05, 04)
- **Files (create, under `…/runs/[multiRunId]/_components/`):** `TabsView/…`, `AgentSummaryCard/…`, `DisagreeBlock/…` (+ `_components/MatchGroupRow/…`). Also `client/messages/en/multiAgent.json` keys.
- **Change:**
  - Tabs: `role="tablist"` / `tab` with `aria-selected`, name + colour-coded score; `?agent=` holds `agent_id ?? run_id` (AC-92).
  - Summary card per AC-93; "View trace" sets `?trace`.
  - Findings rendered with the shared `FindingCard` from `@/components/finding-card` (`f` = column finding, `agentId` = `column.agent_id`, `onAction` → `useFindingAction({ multiRunId })`). Learn / Reply are never offered.
  - `ColumnStatus` stands in for findings in running, failed and cancelled tabs.
  - One `DisagreeBlock` is rendered below the columns and below the tab findings.
    - Header "WHERE AGENTS DISAGREE" + `Toggle label="Show only conflicts"`.
    - Group header: `<> file:line` (code icon + location) and the group title (AC-105).
    - Takes are rendered as plain text, with "Deleted agent" for null names; expanding a group lists the originals with full titles.
    - Empty states per AC-113, AC-114 and AC-116.
- **Covers:** AC-92…AC-100, AC-107…AC-116, AC-118, AC-125, AC-130.
- **Skills:** frontend-architecture, react-best-practices. **Depends on:** S16
- **Done when:** compared with mockups 05 and 04 (lower half); both views render the same `DisagreeBlock` and `FindingCard`.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

## Cross-cutting
- **Contracts:** `observability.ts`, `platform.ts` (`RunRequest`), `review-api.ts` (`ReviewRunResponse`) and `knowledge.ts` (`Agent`) change in both copies (S1). Consumers:
  - `toAgentDto` (`agents/helpers.ts:15`), `reviews/routes.ts:3,21`, `client/src/lib/hooks/reviews.ts:148`;
  - MCP `ApiAgent` and the run response type are plain `z.object`s and strip extra keys (`mcp/src/types.ts:25-31`), so MCP is unchanged;
  - the multi-run stubs have no consumers.
- **DB / migrations:** S2 `add_multi_agent_runs` (generated). Run `pnpm db:migrate` locally; it is not applied on boot.
- **e2e flows:** existing flows wait on no changed text; S11 keeps flow 04's newest review. New flow 11 is T-35.
- **i18n keys:** `prReview.runReview.*`, `prReview.header.latestMultiRun*`, new namespace `multiAgent`; unused `runs.json` scaffold keys removed.
- **Dependencies:** none.

## Tests (test-writer)
| T | Proves | Pattern → shape | Seam | Kind | File | Observable · fakes | Needs |
|---|---|---|---|---|---|---|---|
| T-1 | AC-101…109, 112, 115, 127, EC-5…8, EC-21, NFR-10 | Ubiquitous → invariants; Unwanted (AC-115) → negative | `buildMatchGroups` | unit | `server/test/multi-run-match-groups.test.ts` (create) | transitive overlap, other file, shuffled input deep-equal, sort, title tie-break, one take per column with 4 states incl. null `agent_id`, title and note ≤ 120 while originals stay full, invalid range left out; plain data only | S6 |
| T-2 | NFR-3 | bound | same | unit | same | 500 findings × 8 columns < 50 ms (`performance.now()`) | S6 |
| T-3 | AC-27…30, EC-1, EC-18, EC-22 | Ubiquitous | `deriveMultiRunStatus`, `toMultiAgentRun` | unit | `server/test/multi-run-domain.test.ts` (create) | status table incl. all-cancelled → `failed`; elapsed null while running; cost sum, null when none known, `cost_incomplete` true with any failed or cancelled column; `intent_cost_usd` passed through (0 / number / null); non-done columns have `findings: []` | S6 |
| T-4 | AC-3…6 | Unwanted → negative | `assertMultiRunRequest` | unit | same | 1 / 9 ids, duplicates, mixed forms → each code | S6 |
| T-5 | AC-15, AC-17, AC-30, NFR-12, NFR-6 | Ubiquitous | `ReviewRunExecutor.executeRuns` | unit (hermetic) | `server/test/review-executor-parallel.test.ts` (create) | `holdBySchema: { Review: gate }` → `inFlight === 3` before release; all complete after release; `git.diff` and `intents.ensure` called once; fake repo receives `setMultiRunIntentCost(m, 0)` for a reused intent; logger spy has exactly one start and one settle line per agent run and per multi-run, each with `multi_run_id`. Fakes: `new Container(loadConfig(), {} as Db, { llm, git, tokenizer })`, agents with `repoIntel:false`, object fakes for repo, intents and projectContext | S5, S10 |
| T-6 | AC-16, AC-18, EC-16 | Unwanted → negative | same | unit | same | one provider throws → only that job failed; `git.diff` throws and `getPrFiles` rejects → every job failed with identical text, and one settle line per run and per multi-run is still logged | S5 |
| T-7 | AC-22, AC-23, AC-123 | Ubiquitous | same | unit | same | agent B's recorded prompt has none of A's title or summary; run A's trace log has no event naming agent B | S5 |
| T-8 | AC-119, AC-122 (untrusted: error text) | Unwanted → negative | `redactSecrets`, `RunBus.publish` | unit | `server/test/redact.test.ts` (create) | Bearer / `sk-or-` / `sk-ant-` / `ghp_` → `***`; plain text unchanged; published `msg` redacted | S3 |
| T-9 | AC-1, AC-2, AC-14, AC-25, AC-30, AC-33 | Event-driven | POST /review + GET resource via `app.inject` | it | `server/test/multi-agent-runs.it.test.ts` (create) | 200 shape with `runs` in order; rows linked with positions; GET columns in order; with `structuredBySchema: { Intent }` → `intent_cost_usd` = mock cost, a second multi-run on the unchanged PR → 0; `{agentId}` / `{all}` → no `multi_run_id`, no row | S8 |
| T-10 | AC-3…9, AC-128, EC-3, EC-4, EC-10, EC-28, NFR-13 (untrusted: `agentIds`) | Unwanted → negative | POST /review | it | same | 400 codes; non-uuid id → 422 `validation_error`; well-formed unknown or foreign agent → 404 `not_found`; disabled → 400 + `details.agent_ids`; unknown or foreign PR → 404; multi-run count unchanged after each case | S8 |
| T-11 | AC-10, AC-11, EC-15, NFR-11 | Unwanted → negative | POST /review | it | same | held LLM → 2nd POST 409 + `details.multi_run_id`; `Promise.all` of 2 POSTs → one 200 and one 409, exactly one row | S8, S10 |
| T-12 | AC-13, NFR-11 | Unwanted → negative | `MultiRunRepository.createMultiRun` | it | same | non-existent agent uuid (FK violation) → rejects; counts unchanged | S7 |
| T-13 | AC-19…21, AC-124, EC-14, EC-24, NFR-11 | Unwanted → negative | cancel + GET resource | it | same | held LLM; cancel A; release; A `cancelled`, no `reviews` row for A, `findings: []`; B `done`; status `partial`; `elapsed_ms` is a number | S4, S5, S10 |
| T-14 | AC-120, NFR-13 | Unwanted → negative | cancel + trace | it | same | foreign workspace run → cancel 404 (status still `running`), trace 404 | S4 |
| T-15 | AC-26, 31, 32, 84, 121, EC-11, EC-13 | Event / Unwanted | GET resource and list | it | same | unknown or foreign multi-run 404; newest first, `limit=1`, default ≤ 10, `[]`; PR 404; deleted agent → trace name, or `agent_name: null` without one; `running` rows + a new `buildApp` boot → `failed`, `error: null`, status `failed` | S4, S7, S8 |
| T-16 | AC-34…36, EC-2 | Event / Unwanted | `GET /agents` | it | `server/test/agents-estimates.it.test.ts` (create) | mean of the latest 10 local `done` runs on the current pair; no history → `has_history:false` + nulls; all costs null → `est_cost_usd: null` | S9 |
| T-17 | AC-119, AC-122 (untrusted: error text) | Unwanted → negative | POST + GET resource + GET trace | it | `multi-agent-runs.it.test.ts` | provider throws `401 Authorization: Bearer sk-test-SECRET` → column `error` has `***`, the trace log has no secret | S3, S5 |
| T-18 | AC-12 | Unwanted → negative | POST /review | it | same | `nodeEnv: 'development'` → 11th request in a minute → 429 `rate_limited` | S8 |
| T-19 | NFR-9, NFR-12 | Event-driven | `seedMultiAgentDemo` + GET | it | `server/test/seed-multi-agent.it.test.ts` (create) | twice → one `done` multi-run with 3 columns, ≥ 1 `is_conflict` group, `intent_cost_usd: 0`; seeded agents `has_history:true`; PR #482's newest review is the sample; `seed()` alone creates no multi-run | S11 |
| T-36 | AC-129, EC-26 | Unwanted → negative | POST /review | it | `multi-agent-runs.it.test.ts` | inserted multi-run with all columns terminal and `finished_at` null; column `finished_at` values are later than `ran_at + duration_ms` (shared preparation) → GET gives a non-null `elapsed_ms`; new `agentIds` POST → 200; the old row's `finished_at` = the latest column `finished_at` | S4, S7 |
| T-45 | AC-138, EC-29 | Event-driven | `DELETE /runs/:id` + GET resource | it | same | held LLM, 2 agents: A done, delete running B → one column, status `done`, `elapsed_ms` a number, a new `agentIds` POST → 200; delete every column → status `failed`, `columns: []`; releasing the held call of a deleted run stores no review | S4, S7, S8, S10 |
| T-46 | AC-119 (untrusted: intent error text) | Unwanted → negative | `ReviewRunExecutor.executeRuns` | unit | `server/test/review-executor-parallel.test.ts` | `intents.ensure` rejects with `401 Authorization: Bearer sk-test-SECRET` while the review succeeds → the trace passed to `saveRunTrace` has `***` in `intent.error` and the secret nowhere in its JSON | S3, S5 |
| T-20 | AC-37…42, 51, NFR-5 | State / Event | `RunReviewDropdown` | component | `…/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.test.tsx` (modify) | heading, Clear, enabled rows only, "~8s" / "—", Configure link; restore from `localStorage` (filtered, default all); Clear → run disabled; toggle keeps it open; Escape and outside click close it; no enabled agent → message + `/agents` link; named checkboxes | S13, S14 |
| T-21 | AC-43, 44, 48, 50, EC-19 | State | same | component | same | 1 → "Run review" `{agentId}`; 3 → "Run multi-agent review (3)" `{agentIds}`; 8 of 9 → 9th disabled; merged warning, run still enabled | S14 |
| T-22 | AC-45…47, AC-49 | Event / Unwanted | same + `ToastProvider` | component | same | toast link `/repos/r1/multi-agent/runs/m1` (not pr1); `onRunsStarted` called; Configure → `/repos/r1/multi-agent?pr=482`; 409 → link to `m0`, no generic toast | S12, S14 |
| T-23 | AC-53…55, AC-118 (untrusted: description, PR title) | State | `ConfigureRunView` | component | `…/multi-agent/_components/ConfigureRunView/ConfigureRunView.test.tsx` (create) | empty state + disabled Run; options "#482 · …" with merged mark; cards with estimate or "— / no history"; `<img onerror>` description and title shown as text | S15 |
| T-24 | AC-56…62, EC-4 | State / Event | same | component | same | Select all → first 8; < 2 → hint; label (3); estimate line with "+1 no history"; no extra fetch; `localStorage` written | S13, S15 |
| T-25 | AC-63…65, EC-10 | Event / Unwanted | same | component | same | `?pr=482` preselects; Run → results URL with `m1`; 400 `agent_disabled` → toast + `/agents` refetched | S15 |
| T-26 | AC-40, 50, 56, 59, 60 | Ubiquitous | `agent-selection.ts` | unit | `client/src/lib/agent-selection.test.ts` (create) | restore filter, no saved selection with 9 enabled → first 8, cap at 8, `selectFirst`, max / sum / noHistory with null costs | S13 |
| T-27 | AC-66…72, 80…90, AC-118, AC-130, EC-1, 12, 13, 18, 20 (untrusted: LLM text, `?trace`) | State / Event / Unwanted | `MultiRunResultsView` (Columns) | component | `…/runs/[multiRunId]/_components/MultiRunResultsView/MultiRunResultsView.test.tsx` (create) | fetch by URL; row 1 order (Recent runs before Columns\|Tabs), row 2 strings, "—", "intent reused", "· cost incomplete"; 5 columns scroll; running / failed + error / "Interrupted" / cancelled / "Deleted agent"; View trace → `trace=`; on a running column the drawer opens on Live log (`EventSource` stub), on a done one on Trace; foreign `?trace` → no dialog; Cancel → POST `/runs/<id>/cancel`; switch → `view=tabs`, no POST; `<script>` titles shown as text | S16 |
| T-28 | AC-73…76, AC-126, EC-17, EC-23 | State / Unwanted | same | component | same | fake timers: refetch at 3000 ms; none after all terminal; failed poll → data kept + banner "Live updates paused — retrying" under row 2; polling continues while the drawer's `EventSource` stub errors | S16 |
| T-29 | AC-77…79 | Unwanted / Event | same | component | same | 404 → not-found text + Configure link; Configure run → `localStorage` holds the column agent ids (deleted and disabled agents left out) + push `?pr=482`; Recent runs lists ≤ 10 and navigates | S16 |
| T-30 | AC-92…99, AC-125, NFR-5 | State / Event | `TabsView` + shared `FindingCard` | component | `…/runs/[multiRunId]/_components/TabsView/TabsView.test.tsx` (create) | `role=tab` names and scores; `agent=` param, `run_id` for a deleted agent; collapsed "95% conf", `src/a.ts:3-7`; expand → rationale, "Suggested fix", Accept / Dismiss / Turn into eval case; Accept → POST `/findings/f1/accept` + refetched `state: accepted` shown; eval-case POST; no Learn / Reply; status tab; View trace sets `trace` | S17 |
| T-31 | AC-100, 105, 107…114, 116, AC-130, NFR-5 (untrusted: group notes) | State / Unwanted | `DisagreeBlock` | component | `…/runs/[multiRunId]/_components/DisagreeBlock/DisagreeBlock.test.tsx` (create) | header + switch named "Show only conflicts"; group header shows `file:line` and the title; flagged / "did not flag" / "did not run" / "pending" cells; null name → "Deleted agent"; expand → full original titles; filter on → only conflicts, none → "No conflicts — agents agree on every location"; < 2 done → "Needs at least two finished agents"; no groups → "No findings to compare"; HTML note shown as text | S17 |
| T-32 | AC-52 | Ubiquitous | `Sidebar` | component | `client/src/vendor/ui/shell/Sidebar.test.tsx` (modify) | GLOBAL group holds exactly one link "Multi-Agent Review" → `/repos/<id>/multi-agent` | S12 |
| T-33 | AC-45 (toast link) | Event-driven | `Toaster` | component | `client/src/components/toaster/Toaster.test.tsx` (modify) | an item with `action` renders a link with its label and href | S12 |
| T-34 | AC-91, EC-9, NFR-5 | Unwanted → negative | `RunTraceDrawer` | component | `client/src/components/run-trace-drawer/RunTraceDrawer.test.tsx` (modify after move) | trace GET 404 → "No trace available yet."; Escape → `onClose` called | S12 |
| T-37 | AC-132…134, AC-137, EC-25, NFR-5 | State | `PrDetailHeader` | component | `…/PrDetailHeader/PrDetailHeader.test.tsx` (modify) | `latestMultiRun={id:"m1",status:"done"}` → link "Latest multi-agent run" → `/repos/r1/multi-agent/runs/m1`, placed between "View on GitHub" and "Run Review", no mark; `status:"running"` → accessible name includes "running"; `null` → no link, rest unchanged | S14 |
| T-38 | AC-135…137, EC-27 | State / Event / Unwanted | `usePrLatestMultiRun` + `useRunReview` | hook | `client/src/lib/hooks/multi-agent.test.tsx` (create) | fake timers: newest `running` → refetch at 3000 ms; next response `done` → `status: done` within 4 s; after a successful `useRunReview` with `agentIds` the list refetches and returns the new id; 500 on the first load → `null` and no toast (`notify` spy); 500 on a refetch → the last run is kept | S13 |
| T-39 | AC-118, AC-131 | Ubiquitous / Unwanted | `Markdown` | component | `client/src/vendor/ui/primitives/Markdown.test.tsx` (modify) | http and https stay links; `mailto:`, `./docs/x.md`, `#anchor`, `javascript:`, `data:` render as text (no `link` role); raw HTML not executed | S12 |
| T-40 | AC-131 (PR page findings) | Unwanted → negative | `FindingCard` | component | `client/src/components/finding-card/FindingCard.test.tsx` (modify after move) | rationale with `[x](mailto:a@b.co)` and `[y](./a.md)` → no link; an https link stays a link | S12 |
| T-41 | AC-131 (Project Context preview) | Unwanted → negative | `ContextDocPreview` | component | `client/src/app/repos/[repoId]/context/_components/ContextDocPreview/ContextDocPreview.test.tsx` (modify) | doc content with a relative link → text | S12 |
| T-42 | AC-131 (diff comments) | Unwanted → negative | `CommentCard` | component | `client/src/components/diff-viewer/CommentCard/CommentCard.test.tsx` (create) | comment body with a `mailto:` link → text | S12 |
| T-43 | AC-131 (skill preview) | Unwanted → negative | `PreviewTab` | component | `client/src/app/skills/_components/SkillDetail/_components/PreviewTab/PreviewTab.test.tsx` (create) | relative link in the body → text | S12 |
| T-44 | AC-131 (import form, context picker preview) | Unwanted → negative | `ImportSkillForm`, `ContextPreviewPanel` | component | `client/src/app/skills/_components/AddSkillModal/_components/ImportSkillForm/ImportSkillForm.test.tsx` (create), `client/src/components/context-docs-picker/ContextPreviewPanel.test.tsx` (create) | relative and `mailto:` links in rendered Markdown → text | S12 |
| T-35 | NFR-9, AC-132 | Event-driven | browser flow | e2e | `e2e/specs/11-multi-agent-review.flow.json` (create) | `{BASE}/` → `/pulls` → open PR #482 → wait for "Latest multi-agent run" → click it → url `/multi-agent/runs/` → "Multi-Agent Review" + seeded "General Reviewer", "Security Reviewer", "Performance Reviewer"; never clicks Run | S11, S14, S16 |

### Existing tests affected
| Test file | Why it breaks | Change |
|---|---|---|
| `client/src/vendor/ui/primitives/Markdown.test.tsx` | "keeps http, https, mailto and relative links clickable" now false (A-4) | assertion (test-writer, T-39) |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.test.tsx` | component rewritten | assertion (test-writer, T-20…T-22) |
| `…/PrDetailHeader/PrDetailHeader.test.tsx` | new required `repoId` prop | compile (implementer, S14); T-37 then adds cases |
| `…/FindingCard/FindingCard.test.tsx`, `…/FindingCard/_components/EvalCaseButton/EvalCaseButton.test.tsx` | move to `src/components/finding-card/`; relative `messages` imports | compile (implementer, S12); T-40 then adds a case |
| `…/RunTraceDrawer/RunTraceDrawer.test.tsx`, `…/_components/PromptBlock/PromptBlock.test.tsx`, `…/RunTraceDrawer/helpers.test.ts`, `…/_components/PromptModalBody/helpers.test.ts` | move to `src/components/run-trace-drawer/` | compile (implementer, S12); T-34 then extends the drawer test |
| `client/src/app/repos/[repoId]/context/_components/ContextDocPreview/ContextDocPreview.test.tsx` | no break; case added | assertion addition (test-writer, T-41) |
| `server/test/reviews.it.test.ts` | no break expected (parallel, conditional completion); re-run in S4 and S5 Verify | — |

## Verification (per package)
- **server:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test`. Read the skipped count; also run `pnpm db:migrate`.
- **client:** `cd client && pnpm exec next typegen && pnpm typecheck && pnpm test` · `grep -rln 'from "react-markdown"' client/src` → only `Markdown.tsx`
- **e2e:** `cd e2e && npm run typecheck && npm run e2e:hermetic`
- **contracts:** `diff` of each changed `vendor/shared/contracts/*.ts` pair
- **NFR-7:** `git diff --stat main -- reviewer-core ci agent-runner` is empty
- **manual:**
  - NFR-1 (volume fixture), NFR-2, NFR-5 (real keyboard incl. the latest-run link);
  - compare every UI step with its mockup;
  - NFR-8 report (below).
- **NFR-8 report** — owner: the main session with the user, after the fix loop and before `plan-verifier`. It needs a real model key and spends money, so ask the user before the runs.
  1. On one demo PR, run a single `{agentId}` review, then one multi-run of 3 agents.
  2. Write `docs/<YYYY-MM-DD>-multi-agent-1-vs-3.md`: elapsed time, tokens in / out, agents' cost and intent cost per case, plus notes on caching, the shared preparation and answer length.
  3. Done when the report holds measured numbers for both cases. Without a key, report NFR-8 as open.

## Execution mode: multi-agent
| Workstream | Agent | Steps or T rows | Package | Depends on | Parallel with |
|---|---|---|---|---|---|
| W1 | implementer | S1–S2 (foundation: both contract copies, schema + migration) | server (+ client vendor copy) | — | — |
| W2 | implementer | S3–S11 | server | W1 | W3 |
| W3 | implementer | S12–S17 | client | W1 | W2 |
| W4 | test-writer | T-1…T-19, T-36, T-45, T-46 | server | W2 | W3, W5 |
| W5 | test-writer | T-20…T-35, T-37…T-44 | client (+ e2e flow) | W3 (T-35 also W2's S11) | W2, W4 |

Then the reviewers and the fix loop inside `/run-plan` (`plan-verifier` is run manually afterwards). Parallel workstreams are in different packages with disjoint files. W3 needs only the S1 contracts. T-35 also needs the S11 seed, so it runs after both W2 and W3.

## Handoff to reviewers
- **Architecture:**
  - `reviews/wiring.ts` replaces direct construction in `routes.ts` and `app.ts`;
  - legacy `ReviewService` takes the explicit `multiRuns` option;
  - `agents/repository.ts` reads `agent_runs` (reviews-owned) for a read-only aggregate;
  - lock / settle / stale-settle in `run.repo.ts` and `multi-run.repo.ts`;
  - `RunTraceDrawer` and `FindingCard` promoted to `src/components` (the `FindingCard` prop type is widened structurally);
  - `PrDetailHeader` stays prop-driven;
  - kit prop additions; app-wide `Markdown` link policy.
- **Security:**
  - inputs: `agentIds` (uuid → 422), `:id`, `limit`, `?trace`;
  - workspace scoping of cancel, trace and the new reads (AC-120, AC-121, NFR-13);
  - untrusted LLM, PR and description text on the new pages; app-wide http/https-only Markdown links (AC-118, AC-131);
  - error and log secret redaction (`platform/redact.ts`, `RunBus.publish`, error handler);
  - toast and header hrefs built from server ids.

## Risks
- **Settle timestamp (AC-129):** the moment comes from `agent_runs.finished_at`, so every new write of a terminal status must set it. A column without it falls back to `now()`, which is later than the real moment.
- **Settle under concurrency:** two columns that finish together are serialised by locking the multi-run row. A deadlock risk exists if a future path locks `agent_runs` first, so keep the lock order "multi-run row, then run row" (S4 applies it to complete, cancel and delete).
- **Drizzle transaction type:** `review.repo` insert helpers typed for `Db` may not accept a transaction. Widen the parameter type without leaking rows.
- **No concurrency cap (non-goal):** 8 parallel model calls per request, and `{all:true}` is now parallel too. Provider rate limits may show up as failed columns.
- **App-wide `Markdown` change:** in-document `#anchor` and relative links in Project Context and skill previews stop being clickable. This is intended (A-4) but visible to users.
- **T-5 harness:** the hermetic executor test builds a `Container` with `{} as Db`. Any new `container.db` access in the executor path would break it.
- **NFR-1, NFR-2, NFR-8 are manual.** NFR-8 needs a real key and money. AC-75 and AC-135 rely on the 3 s poll; T-28 and T-38 check the interval, not real latency.
