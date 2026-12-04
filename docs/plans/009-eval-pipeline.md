# Development Plan: SPEC-007 Eval Pipeline (regression harness for reviewer agents)
Status: READY · Packages: server, client (+ one file in reviewer-core, see CONFLICT AC-51/AC-60) · Spec: `specs/007-eval-pipeline.md`
Execution mode: multi-agent

## Design references
The plan file sits in `docs/plans/`, so the links are relative to it. Mockups set the layout. Spec ACs and strings set the text and the behaviour.
1. [Finding card: Turn into eval case](../../specs/007-eval-pipeline/design/1-finding-card-turn-into-eval-case.png) → AC-1…AC-14 (S12)
2. [Eval Dashboard](../../specs/007-eval-pipeline/design/2-eval-dashboard.png) → AC-91…AC-104 (S11, S15)
3. [Per-agent eval page](../../specs/007-eval-pipeline/design/3-agent-eval-detail.png) → AC-105…AC-116 (S16)
4. [Compare runs modal](../../specs/007-eval-pipeline/design/4-compare-runs-modal.png) → AC-117…AC-127 (S16)
5. [AgentEditor → Evals tab](../../specs/007-eval-pipeline/design/5-agent-editor-evals-tab.png) → AC-15…AC-33 (S13)
6. [New eval case modal](../../specs/007-eval-pipeline/design/6-new-eval-case-modal.png) → AC-34…AC-52 (S14)

**Out of scope even though the mockups show them:** the Stats and CI tabs (mockup 5), "Promote vN" (mockup 4: its footer has only Close), Learn and Reply to author (mockup 1), and the "Run Review" dropdown in the editor header (mockup 5; the existing "Run on PR" button stays).
**Text deviations from the mockups (the spec wins):** deltas are shown as signed points with an arrow glyph ("↑ +4 pts"), not "↑ 0.04" (mockup 3). The callout follows the AC-110 template.

## Owner decisions on the spec's open questions
- **Q-1 (URLs):**
  - Eval Dashboard: `/eval`.
  - Per-agent eval page: `/eval/[agentId]?range=7|30|90|all` (default `30`).
  - Evals tab: `/agents/:id?tab=evals`.
  - The Compare modal is local page state and has no URL.
  - Reason: `client/src/components/app-shell/helpers.ts:27` already maps `/eval*` → `eval`, and `client/messages/en/shell.json:24` already has `nav.eval: "Eval Dashboard"`.
- **Q-2 (seed agent):** Security Reviewer. It is seeded at `server/src/db/seed.ts:234`.

## Requirements check
| ID | Requirement (short) | Status | Proof | Evidence / note |
|---|---|---|---|---|
| AC-1, AC-2 | button after Dismiss; disabled + tooltip | OK | test (T-23) | `FindingCard.tsx:94-115`; kit `Button` forwards `...rest` (`Button.tsx:21,70`) |
| AC-3, AC-4 | case from accepted / dismissed finding | OK | test (T-5) | patch from `pr_files.patch` (`pulls.ts:44`); agent from `reviews.agent_id` (`reviews.ts:18`, nullable, no FK) |
| AC-5 | type from the later decision | OK | test (T-4, T-5) | `reviews.ts:45-46` |
| AC-6, AC-7 | 200 when an active case exists; archived case → new 201 | OK | test (T-5) | partial unique index (S2) |
| AC-8 | "In eval set ✓" links to the Evals tab | GAP | test (T-23) | `FindingRecord` has only `review_id` (`review-api.ts:15-19`) and the card has no agent id. The plan passes `agentId` from `ReviewRecord.agent_id` and reads `GET /agents/:id/eval-cases` (`source_finding_id`). |
| AC-9…AC-13 | 422 codes | OK | test (T-6) | — |
| AC-14 | toast + button stays enabled | OK | test (T-23) | the global mutation toast already exists (`query-client.ts:31-36`) |
| AC-15 | tabs Config · Skills · Context · Evals | OK | test (T-24) | tabs live in `AgentEditor/constants.ts:11-15` + `AgentEditorView/constants.ts:2` |
| AC-16…AC-25, AC-33 | Evals tab layout, states, buttons | OK | test (T-25) | — |
| AC-26, AC-27, AC-28 | archive 204; archived excluded; archived → 404 | OK | test (T-7, T-25) | — |
| AC-29 | runs keep archived cases' results | OK | test (T-8) | — |
| AC-30, AC-31, AC-32 | single-case run 202 + spinner; excluded from history; latest result of any kind | OK | test (T-13, T-25) | — |
| AC-34…AC-39, AC-45…AC-50 | case modal | OK | test (T-26; AC-38 API part T-7) | — |
| AC-40…AC-44 | 409 / 400 / 422 validation | OK | test (T-7, T-4) | Codes come from the service (`AppError`). Body-schema failures stay 422 `validation_error` (`app.ts:122-130`). |
| AC-51, AC-59, AC-60 | cancel the model call at 120 s | CONFLICT | test (T-11, T-14, T-22) | `StructuredRequest` has no signal (`adapters.ts:55-70`). `withTimeout` is `Promise.race` and does not cancel (`resilience.ts:13-24`). Seeded agents use OpenRouter (`seed.ts:16`), whose provider lives in reviewer-core (`reviewer-core/src/llm/openrouter.ts:69`). Real cancellation needs one additive change there; "reviewer-core used as-is" forbids it. Plan default: S3 makes the change. |
| AC-52 | 409 for a second concurrent dry run | OK | test (T-14) | — |
| AC-53, AC-54, AC-63, AC-75 | start run; fixed case set; completed; GET shape | OK | test (T-8) | — |
| AC-55 | snapshot includes linked skills with bodies | AMBIGUOUS | test (T-8) | Plan reading: linked **and enabled** skills, i.e. what a normal run injects (`agents/repository.ts:203-206`). The snapshot also keeps description and version so the skill blocks render the same as in a normal run. |
| AC-56, AC-57 | only diff + PR meta + snapshot; same task text | AMBIGUOUS | test (T-9) | `taskLine` needs number, title and author (`reviews/helpers.ts:83-93`). Manual cases have no number or author, so those parts are left out. Output for normal runs does not change. |
| AC-58 | ≤ 2 cases in parallel | OK | test (T-11) | — |
| AC-61, AC-62 | errored cases excluded; all errored → failed | OK | test (T-12) | — |
| AC-64…AC-67 | 409 / 422 / 422 / 404 | OK | test (T-10) | — |
| AC-68…AC-71, AC-77 | per-route limits; polled GETs never 429 | OK | test (T-21) | Per-route limits follow the precedent at `blast/routes.ts:20`. `rateLimit: false` follows `reviews/routes.ts:60`. 429 → `rate_limited` at `app.ts:164-170`. The plugin is off under test (`app.ts:99`). "30 min" is proven by a burst of more than 120/min. |
| AC-72 | 409 for a second single-case run | OK | test (T-13) | partial unique index |
| AC-73, AC-74 | boot reaping (`server_restart`), `stale_run` | AMBIGUOUS | test (T-16) | Case-result statuses have no "failed by interruption". Plan: suite runs → `failed`; case-result rows (single-case and in-suite) → `errored` with the same error code. |
| AC-76 | poll every 2 s, stop when done | OK | test (T-32) | — |
| AC-78…AC-87, AC-89, AC-90 | scoring and metrics | OK | test (T-1, T-2) | grounding uses the same intersect rule (`grounding.ts:41-46`) |
| AC-88 | zero denominator → null / "n/a" | OK | test (T-2, T-25, T-29) | — |
| AC-91 | sidebar item after Conventions | OK | test (T-27) | nav lives in `client/src/vendor/ui/nav.ts:29-36` |
| AC-92…AC-100, AC-104 | dashboard UI | OK | test (T-28; API T-18) | — |
| AC-101…AC-103 | run-all queue, serial order, 422 + toast | OK | test (T-15, T-28) | — |
| AC-105…AC-109, AC-112…AC-116 | per-agent page | OK | test (T-29; API T-18) | — |
| AC-110 | callout "reason from the counts" | AMBIGUOUS | test (T-30) | No per-run counts are stored. The plan adds totals columns (S2) and uses these reasons: precision → "N new false positive(s)"; recall → "N expected finding(s) missed"; citation → "N more finding(s) dropped by grounding". |
| AC-111, AC-125 | same config → noise text | OK | test (T-30, T-17, T-31) | — |
| AC-117…AC-124, AC-127 | Compare modal | OK | test (T-3, T-17, T-31) | The kit `Modal` has no Esc handling or focus return (client INSIGHTS 2026-11-03). |
| AC-126 | 400 `compare_agent_mismatch` | OK | test (T-17) | — |
| AC-128 | idempotent seed | OK | test (T-20) | seed inserts agents directly (`seed.ts:279-285`) |
| AC-129 | agent delete hard-deletes eval data | GAP | test (T-19) | `eval_cases.owner_id` has no FK (`eval.ts:12-13`). Agent delete: `agents/repository.ts:76-82`. |
| AC-130…AC-134 | experiment with a mocked model | OK | test (T-17, T-3) | — |
| EC-1…EC-24 | edge cases | OK | test | EC-1 T-23/T-6 · EC-2, EC-3, EC-4 T-5 (EC-4 UI T-25) · EC-5, EC-6, EC-8 T-3 · EC-7, EC-22 T-8 · EC-9, EC-12 T-11/T-22 · EC-10, EC-11 T-16 · EC-13 T-2 · EC-14, EC-17 T-12 · EC-15 T-15 · EC-16 T-10 · EC-18 T-25 · EC-19 T-29 · EC-20 T-19 · EC-21 T-21 · EC-23, EC-24 T-7 |
| NFR-1, NFR-2, NFR-3, NFR-4, NFR-5 | — | OK | test (T-2; T-4/T-6/T-7; T-11/T-22/T-32; T-21; T-8) | — |
| NFR-6 | arrow + sign; keyboard; focus trap | GAP | test (T-29, T-31) | The kit `Modal` has no focus trap (`Modal.tsx:19-68`) and `MetricCard` shows an unsigned delta (`MetricCard.tsx:65`). New hook and tile in S11. |
| NFR-7 | strings in `messages/en/*.json` | OK | manual (reviewer checks the diff for inline UI strings) | `messages/en/eval.json` is an unused draft and gets rewritten |
| NFR-8 | interpret deltas after ≥ 2 runs | OK | manual (demo checklist) | — |
| R-1 | contract change in both copies | OK | verify (`diff` of the Eval sections, S1) | — |
| R-2 | additive schema only | OK | verify (no `DROP`/`RENAME` in `0017_eval_pipeline.sql`) | — |
| R-3 | non-goals stay out | OK | manual (review) | — |

**Corrections to the spec (all verified):**
- Editor tabs are defined in `AgentEditor/constants.ts:11-15` and `AgentEditorView/constants.ts:2`. `AgentEditor.tsx:23-26` only renders them.
- Sidebar items live in `client/src/vendor/ui/nav.ts:29-36`. `helpers.ts:27` already routes `/eval*` and `shell.json` already has the label.
- `client/messages/en/eval.json` exists as an unused draft.
- Seeded agents use OpenRouter (`seed.ts:16`), which sends `temperature: 0` (`openrouter.ts:72`). Noise is still expected.
- The names `EvalCase` and `EvalRun` are already taken in `knowledge.ts:58-84` (`EvalRun` is used by `server/test/contracts.test.ts:198`). The new contracts use other names (S1).

**User decisions (2026-12-03):**
1. AC-51/AC-60: the additive change in `reviewer-core/src/llm/openrouter.ts` that forwards `req.signal` is **approved** (S3). The reviewer-core public API stays unchanged.
2. Interrupted case-result rows (`server_restart`, `stale_run`): status `errored`.
3. Snapshot skills: linked **and enabled** skills (what a normal run injects).
4. Compare Cost tile: cost over the common case set.

## Recommendations (not accepted by the user on 2026-12-03; out of this plan)
1. **Lighter case list.**
   - Change: `GET /agents/:id/eval-cases` returns cases without `input_diff`, and a new `GET /eval-cases/:id` loads one case for the modal.
   - Touches: AC-30, AC-32.
   - Benefit: polling 20 cases × 200 KB every 2 s is about 4 MB per poll today.
   - Cost: one endpoint and hook that are not in the spec's API table.
2. **E2e flow.**
   - Change: add `e2e/specs/11-eval-dashboard.flow.json`. Sidebar → Eval Dashboard → Security Reviewer row → page shows "No eval runs yet" and the seeded cases in the Evals tab.
   - Touches: AC-91, AC-95, AC-128.
   - Benefit: a real-browser check of the new routes with no model call.
   - Cost: work in a third package (npm).
3. **Signal on the engine API.**
   - Change: add `signal?: AbortSignal` to reviewer-core `ReviewInput`, forwarded to `completeStructured`, instead of the server-side `withAbortSignal` decorator.
   - Touches: AC-60.
   - Benefit: CI runner callers can cancel too.
   - Cost: a public API change in reviewer-core.
4. **Diff parser access.**
   - Change: move `parseUnifiedDiff` into a pure shared place, the reviewer-core public API.
   - Touches: S4.
   - Benefit: removes the container getter and the known depcruise edge in `diff-loader.ts` (onion `enforcement.md:313`).
   - Cost: refactor of `mocks.ts` and `diff-loader.ts` imports.

## Goal & non-goals (from the spec)
- **Goal:**
  - One-click cases from findings, plus hand-authored cases.
  - Single, dry and suite runs with frozen inputs and a config snapshot that includes skill bodies.
  - Metrics computed by code.
  - Dashboard, per-agent page, Compare.
  - The noise-vs-regression experiment.
- **Non-goals:** Stats/CI tabs, Promote, Learn/Reply, skill cases, MCP tools, CI gate, LLM judge. This plan also adds no e2e flow and does not touch the client vendor `MetricCard`.

## Context consulted
- **INSIGHTS, server:**
  - 2026-11-06, `@fastify/rate-limit` 429 → `rate_limited`. The plugin is off under test, so T-21 builds the app with `nodeEnv: 'development'`.
  - 2026-10-18 + 2026-10-28, onion module shape. Ports use contract or module types, shared shapes go in `types.ts`, and repositories map rows → DTOs through `helpers.ts`.
  - 2026-10-14, `buildApp()` reaps on boot and touches the DB. The eval reaper runs in plugin init, wrapped in try/catch so it is non-fatal (keeps `routes-smoke.test.ts` green).
- **INSIGHTS, client:**
  - 2026-10-17, every mutation already toasts. No per-mutation `onError`. Use `meta.silent` for dry run (inline banner) and run-all (a custom toast with reasons).
  - 2026-11-03, the kit `Modal` has no Esc handling. The caller handles Esc and returns focus.
  - 2026-10-17, new `page.tsx` files need `pnpm exec next typegen` before typecheck. Also: `user-event` is not installed, so tests use `fireEvent`.
- **INSIGHTS, reviewer-core:**
  - 2026-10-27, the reviewer-core test typecheck compiles `server/src/adapters/mocks.ts`. Run it after S3.
  - 2026-10-18, `INJECTION_GUARD` is applied only through `assemblePrompt`. Eval prompts go through `reviewPullRequest`, never through a custom prompt.
  - 2026-11-11, OpenRouter 402 when no `max_tokens` is sent. Not fixed here; listed under Risks for the live demo.
- **Rules:**
  - `server/AGENTS.md`: route Zod schemas, `AppError`, `*.it.test.ts`, `db:generate --name`, and "Contract change → mirror".
  - `client/AGENTS.md`: hooks → `api.ts`, `_components/<Name>/` with a test, i18n, naming.
  - `reviewer-core/AGENTS.md`: stays pure; `cd ../server && pnpm typecheck` after any change.

## Architecture
- **New server module `server/src/modules/evals/`** (named `evals`, not `eval`, to avoid the identifier):
  - `routes.ts` (presentation) → `service.ts` + `application/executor.ts` (application) → `ports.ts` ← `repository/{case,run,source}.repo.ts` (infrastructure).
  - Domain: `types.ts`, `constants.ts`, `domain/{errors,case-rules,scoring,compare}.ts`.
  - Composition: `wiring.ts`, plus one entry in `modules/index.ts`.
  - The executor calls `reviewPullRequest` from `@devdigest/reviewer-core` (like `run-executor.ts:229`). It passes only the case diff, `prDescription`, `task`, the snapshot skills and `strategy`.
  - One module instance per app, built in plugin init. It holds the run-all promise chain and the per-agent dry-run single-flight set.
- **Shared server plumbing:**
  - `platform/review-task.ts`: `taskLine` and `renderSkillBlock` move here from `reviews/helpers.ts`, which re-exports them. Reason: `no-cross-module-internals`.
  - `container.parseDiff`: a getter, because the diff parser is an adapter.
  - `AppConfig.evalCaseTimeoutMs?`: optional, so tests can shorten the 120 s timeout.
- **Agents:** `repository.ts` deletes the agent's eval cases inside the agent-delete transaction.
- **Client:**
  - `src/lib/hooks/eval.ts` → `api.ts`.
  - Routes `app/eval/page.tsx` and `app/eval/[agentId]/page.tsx`.
  - Evals tab under `AgentEditor/_components/EvalsTab`.
  - Finding button `FindingCard/_components/EvalCaseButton`.
  - Shared `src/components/eval-metric-tile/` (2 consumers) and `src/lib/use-focus-trap.ts` (2 modals).
- **Import direction:** client → hooks → api → server HTTP; server routes → wiring → service/executor → ports ← repositories; evals → `platform/review-task`, `@devdigest/reviewer-core`, `@devdigest/shared` (all inward).

```mermaid
flowchart LR
  subgraph client
    UI[Eval pages / Evals tab / FindingCard] --> H[lib/hooks/eval.ts] --> A[lib/api.ts]
  end
  A -->|HTTP| R[evals/routes.ts]
  subgraph server
    R --> W[evals/wiring.ts]
    W --> S[EvalService]
    W --> X[EvalExecutor]
    S --> P[ports.ts]
    X --> P
    P -.implemented by.-> Repo[repository/*.repo.ts] --> DB[(eval_cases / eval_suite_runs / eval_runs)]
    X --> RT[platform/review-task.ts]
  end
  X --> RC[reviewer-core reviewPullRequest] --> LLM[LLMProvider + AbortSignal]
```

## Skill contract
| File (create/modify) | Skills | Rules the step must satisfy |
|---|---|---|
| `server/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/eval-ci.ts` (modify) | zod | PascalCase; schema and type share one name; no `Schema` suffix; `z.infer`; `.nullable()` for metrics (not optional); `z.enum` for statuses; Eval section byte-identical in both copies |
| `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/adapters.ts` (modify) | zod, onion-architecture | additive optional `signal?: AbortSignal` on `StructuredRequest`; no other change |
| `server/src/db/schema/eval.ts`, `server/src/db/rows.ts`, generated `0017_eval_pipeline.sql` | drizzle-orm-patterns, postgresql-table-design | `timestamptz`; text + `check()` for enum-like columns; FK columns indexed; partial unique indexes; new NOT NULL columns get defaults (additive); FKs via arrow functions; never hand-edit migrations |
| `reviewer-core/src/llm/openrouter.ts` | onion-architecture | engine stays pure; only forward `req.signal` as SDK request options; no new imports |
| `server/src/adapters/llm/{anthropic,openai}.ts`, `server/src/adapters/mocks.ts` | onion-architecture | adapters translate shapes; signal passed as SDK request options; the mock implements every new option |
| `server/src/platform/review-task.ts` (create), `reviews/helpers.ts`, `platform/container.ts`, `platform/config.ts` | onion-architecture | `review-task.ts` is pure (no infra imports); the container getter is composition only |
| `modules/evals/{types,constants}.ts`, `modules/evals/domain/*.ts` | onion-architecture | ring 1: imports only own domain files, `platform/errors.ts`, `@devdigest/shared`; errors are `AppError` subclasses with snake_case codes |
| `modules/evals/ports.ts`, `helpers.ts` | onion-architecture, zod | ports in contract/module types (no rows); helpers pure; rows enter only as `import type` from `db/rows.ts` |
| `modules/evals/repository/*.repo.ts` | drizzle-orm-patterns, onion-architecture | implement ports; map via helpers; a multi-row write is one transaction inside one method; 23505 mapped to domain errors; `.limit()` on lists |
| `modules/evals/service.ts`, `application/{executor,llm-abort,pool}.ts` | onion-architecture | explicit deps object; no container, Fastify, Drizzle or `process.env`; no p-queue (NPM_INFRA) |
| `modules/evals/wiring.ts`, `routes.ts`, `modules/index.ts` | fastify-best-practices, zod, onion-architecture | route-level `params`/`querystring`/`body`/`response` Zod schemas; one service call per handler; `reply.status(201/202/204)`; per-route `config.rateLimit`; `rateLimit: false` on polled GETs; no body schema on body-less POSTs (server INSIGHTS 2026-10-07) |
| `modules/agents/repository.ts` | drizzle-orm-patterns | delete eval cases and the agent in one transaction |
| `server/src/db/seed.ts`, `seed-evals.ts` (create) | drizzle-orm-patterns | idempotent: insert only when no active case with that name exists |
| `client/src/lib/hooks/{eval,query-keys}.ts`, `src/lib/routes.ts`, `src/lib/eval-format.ts`, `src/lib/use-focus-trap.ts` | frontend-architecture, react-best-practices | data only through hooks → `api.ts`; keys `["kebab", id]`; `refetchInterval` polling; no server data in `useState`; pure helpers outside components |
| `client/src/vendor/ui/nav.ts`, `client/messages/en/{eval,prReview,agents}.json` | frontend-architecture | every UI string in messages; nested camelCase keys |
| `client/src/components/eval-metric-tile/*` | frontend-architecture, react-best-practices | promoted shared component (2 consumers); ≤ 7 props; composition (`children`) for the extra line |
| `FindingCard/**`, `FindingsPanel.tsx`, `ReviewRunAccordion.tsx`, `DiffTab/{helpers.ts,hooks/*,_components/DiffFinding/*}` | frontend-architecture, react-best-practices | `_components/<Name>/` + `index.ts` redirect; `on<Event>` props; no `{count && …}` |
| `AgentEditor/{constants.ts,AgentEditor.tsx}`, `AgentEditorView/constants.ts`, `AgentEditor/_components/EvalsTab/**` | frontend-architecture, react-best-practices | logic in hooks/helpers; early returns for loading/error/empty; stable keys (ids) |
| `client/src/app/eval/page.tsx`, `client/src/app/eval/[agentId]/page.tsx` | next-best-practices | thin page; `metadata`; `<Suspense>` around views that read `useSearchParams` |
| `client/src/app/eval/**/_components/**` | frontend-architecture, react-best-practices, next-best-practices | the range lives in the URL; modals: Esc, focus trap, focus return; icon buttons have `aria-label` |
| server test files (`server/test/evals-*.test.ts`, `llm-abort.test.ts`) | fastify-best-practices, drizzle-orm-patterns, zod | `app.inject`; Postgres tests are `*.it.test.ts`; `createdAt` set explicitly for ordering |
| client test files (`*.test.tsx`, `helpers.test.ts`, `hooks/eval.test.tsx`) | react-testing-library | role/text queries; `fireEvent` (the client has no user-event, client INSIGHTS 2026-10-28, which wins over the skill); fetch mock routed by URL; `vi` from vitest |

## Steps
### S1 — Contracts in both vendored copies
- **Files:** `server/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/eval-ci.ts`, `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/adapters.ts` (all modify).
- **Change, existing contracts:**
  - `EvalTrendPoint`: `recall`, `precision`, `citation_accuracy`, `pass_rate` become `.nullable()`; add `strict_precision` (nullable) and `unexpected_findings` (int).
  - `EvalDashboard.current`: same metric changes plus the two new fields.
- **Change, new contracts in the Eval section (field sketch, names final):**
  - `EvalCaseKind` (`must_find`|`must_not_flag`), `EvalCaseSource` (`finding`|`manual`).
  - `EvalExpectation` {`file`, `start_line`, `end_line` int ≥ 1, `severity`?, `category`?, `title`?}, with a refine `end_line ≥ start_line`.
  - `EvalCasePrMeta` {`title` ≤ 200, `body` ≤ 4000, `pr_number` nullish, `author` nullish}.
  - `EvalCaseRecord` {`id`, `agent_id`, `name`, `case_kind`, `source`, `source_finding_id`, `input_diff`, `input_meta`, `expected_output`: `EvalExpectation[]`, `created_at`, `updated_at`}.
  - `EvalCaseUpsertInput`, `EvalCaseDryRunInput`.
  - `EvalCaseResultStatus` (`passed`|`failed`|`errored`|`running`).
  - `EvalCaseResult`: fields per the spec, plus `id`, `source` (`suite`|`single`), `agent_version`, `suite_run_id`, `ran_at`.
  - `EvalCaseListItem` (case + `latest_result` nullable).
  - `EvalSuiteRunStatus`, `EvalSuiteRunTrigger`.
  - `EvalSuiteRun`: the spec's "Eval run" fields, plus `agent_name`, `cases_passed`, `cases_errored`, `expected_total`, `matched_total`, `kept_total`, `dropped_total`, `config_hash`.
  - `EvalSuiteRunDetail` (run + `case_results`), `EvalSuiteRunStarted`, `EvalCaseRunStarted` {`result_id`}.
  - `EvalRunAllSkipReason`, `EvalRunAllResult`.
  - `EvalAgentRunsView` {`agent_id`, `active_cases`, `runs`, `trend`: `EvalTrendPoint[]`, `latest_completed`, `previous_completed`}.
  - `EvalDashboardAgent`, `EvalDashboardView`.
  - `EvalCompareMetrics`, `EvalPromptDiffLine` {`kind`: `same`|`added`|`removed`, `text`}, `EvalCompareResult`.
- **Change, client import line:** add `Severity`, `FindingCategory`, `Provider`, `ReviewStrategy` as needed.
- **Change, `adapters.ts`:** `StructuredRequest.signal?: AbortSignal` in both copies.
- **Covers:** R-1, AC-3…AC-134 (shapes), NFR-5.
- **Skills:** zod.
- **Depends on:** —
- **Done when:** both Eval sections are identical, and all three packages typecheck.
- **Verify:** `diff <(sed -n '/^\/\/ Eval —/,/^\/\/ Compose Review/p' server/src/vendor/shared/contracts/eval-ci.ts) <(sed -n '/^\/\/ Eval —/,/^\/\/ Compose Review/p' client/src/vendor/shared/contracts/eval-ci.ts)` · `cd server && pnpm typecheck` · `cd client && pnpm typecheck` · `cd reviewer-core && npm run typecheck`

### S2 — Additive DB schema + migration
- **Files:** `server/src/db/schema/eval.ts` (modify), `server/src/db/rows.ts` (modify), `server/src/db/migrations/0017_eval_pipeline.sql` + meta (generated).
- **Change, `eval_cases`:**
  - New columns: `case_kind` text NOT NULL default `'must_find'` + CHECK; `source` text NOT NULL default `'manual'` + CHECK; `source_finding_id` uuid FK → `findings` ON DELETE SET NULL; `archived_at`; `created_at`/`updated_at` NOT NULL default now.
  - Indexes: `eval_cases_ws_owner_idx` (workspace_id, owner_kind, owner_id); `eval_cases_source_finding_idx`.
  - Partial unique indexes: `eval_cases_owner_name_active_uq` (owner_kind, owner_id, name) WHERE archived_at IS NULL; `eval_cases_finding_owner_active_uq` (source_finding_id, owner_kind, owner_id) WHERE archived_at IS NULL.
- **Change, new table `eval_suite_runs`** (export `evalSuiteRuns`):
  - Columns: id uuid PK; workspace_id FK cascade; agent_id FK → agents cascade; agent_version; config_snapshot jsonb NOT NULL; status and trigger text + CHECK; cases_total/done/passed/errored; recall, precision, strict_precision, citation_accuracy (double, nullable); false_positives, unexpected_findings, expected_total, matched_total, kept_total, dropped_total (int NOT NULL default 0); cost_usd; duration_ms; created_at, started_at, finished_at, last_progress_at; error.
  - Indexes: `eval_suite_runs_agent_created_idx`, `eval_suite_runs_ws_created_idx`.
  - Partial unique `eval_suite_runs_agent_in_progress_uq` (agent_id) WHERE status IN ('queued','running').
- **Change, `eval_runs`:**
  - New columns: suite_run_id FK cascade (nullable); status text NOT NULL default `'running'` + CHECK; error; case_content_hash NOT NULL default ''; agent_version; last_progress_at; expected_count, matched, true_positives, false_positives, unexpected, kept_count, dropped_count (int, nullable).
  - Indexes: `eval_runs_suite_run_idx`, `eval_runs_case_ran_at_idx`.
  - Partial unique `eval_runs_case_single_running_uq` (case_id) WHERE status='running' AND suite_run_id IS NULL.
- **Change, `rows.ts`:** `EvalCaseRow`, `EvalSuiteRunRow`, `EvalRunRow`.
- **Covers:** R-2, AC-6, AC-7, AC-27, AC-29, AC-64, AC-72, AC-110, AC-129, EC-4.
- **Skills:** drizzle-orm-patterns, postgresql-table-design.
- **Depends on:** —
- **Done when:** the generated SQL has only CREATE TABLE / ADD COLUMN / CREATE (UNIQUE) INDEX … WHERE / ADD CONSTRAINT (no DROP, no RENAME); the migration is not hand-edited.
- **Verify:** `cd server && pnpm db:generate --name eval_pipeline && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S3 — Cancellable model calls + mock options
- **Files:** `reviewer-core/src/llm/openrouter.ts`, `server/src/adapters/llm/anthropic.ts`, `server/src/adapters/llm/openai.ts`, `server/src/adapters/mocks.ts` (all modify).
- **Change, adapters:**
  - Pass `{ signal: req.signal }` as the SDK request-options argument of `chat.completions.create` / `messages.create`.
  - Before each reprompt attempt, stop when `req.signal?.aborted`.
  - Abort errors are not retried (they carry no status, `resilience.ts:35-44`).
- **Change, mock:** `MockLLMOptions` gains:
  - `structuredFn?: (req) => unknown`. It wins over `structured`, and it may throw.
  - `delayMs?: number`. The mock waits, rejects on `req.signal` abort and records `{ method: 'aborted' }`.
  - Public `inFlight` / `maxInFlight` counters.
- **Covers:** AC-51, AC-58, AC-60, EC-12, NFR-3.
- **Skills:** onion-architecture.
- **Depends on:** S1.
- **Done when:** the signal is forwarded in all three providers; the mock options exist; the reviewer-core public API is unchanged.
- **Verify:** `cd reviewer-core && npm run typecheck && npm test` · `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S4 — Shared server plumbing
- **Files:** `server/src/platform/review-task.ts` (create), `server/src/modules/reviews/helpers.ts`, `server/src/platform/container.ts`, `server/src/platform/config.ts` (modify).
- **Change:**
  - `taskLine(pr: { number: number | null; title: string; author: string | null })`: identical text when both number and author are present; drops `#N` / `by X` when they are null.
  - `renderSkillBlock(skill: { name; description; version; body })`: moved unchanged.
  - `reviews/helpers.ts` re-exports both.
  - `Container.parseDiff: (raw: string) => UnifiedDiff`.
  - `AppConfig.evalCaseTimeoutMs?: number` (optional; not read from env).
- **Covers:** AC-57, AC-43, AC-51, AC-59.
- **Skills:** onion-architecture.
- **Depends on:** —
- **Done when:** `server/test/reviews-helpers.test.ts` passes unchanged.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S5 — Evals domain (pure)
- **Files (all create):** `modules/evals/types.ts`, `constants.ts`, `domain/errors.ts`, `domain/case-rules.ts`, `domain/scoring.ts`, `domain/compare.ts`.
- **Change, constants:**
  - `EVAL_CASE_TIMEOUT_MS = 120_000`, `MAX_CONCURRENT_CASES = 2`, `STALE_RUN_MS = 900_000`, `MAX_CASE_DIFF_BYTES = 204_800`, `MAX_PR_TITLE_CHARS = 200`, `MAX_PR_BODY_CHARS = 4000`, `RECENT_EVAL_RUNS_LIMIT = 20`, `RECALL_TREND_POINTS = 10`.
  - Rate limits: `EVAL_RUN_RATE_LIMIT {max:5}`, `RUN_ALL_RATE_LIMIT {2}`, `CASE_RUN_RATE_LIMIT {20}`, `DRY_RUN_RATE_LIMIT {20}`, all per `'1 minute'`.
- **Change, errors** (spec codes and statuses): `FindingUndecidedError`, `FindingOutsideDiffError`, `DiffUnavailableError`, `DiffTooLargeError`, `FindingHasNoAgentError`, `InvalidDiffError` (400), `ExpectedRequiredError` (400), `ExpectedOutsideDiffError`, `EvalCaseNameTakenError` (409), `EvalRunInProgressError`, `EvalCaseRunInProgressError`, `EvalDryRunInProgressError`, `NoEvalCasesError`, `ProviderKeyMissingError` (422), `NoEligibleAgentsError` (422, `details.skipped`), `EvalCaseTimeoutError` (504), `CompareAgentMismatchError` (400).
- **Change, `case-rules.ts`:**
  - `caseKindFromDecision`.
  - `isRangeInDiff`: same rule as grounding — the file is in the diff and the inclusive range intersects new-side hunk lines.
  - `frozenFileDiff(path, patch)`: same format as `diffFromPrFiles`.
  - `assertCaseInput`.
  - `isStale`.
- **Change, `scoring.ts`:** `findingMatches`, `scoreCase`, `aggregateRun`.
- **Change, `compare.ts`:** `diffLines` (LCS) and `compareRuns`.
- **Covers:** AC-5, AC-9…AC-13, AC-40…AC-44, AC-62, AC-63, AC-78…AC-90, AC-118…AC-125, AC-130…AC-134, NFR-1, NFR-2.
- **Skills:** onion-architecture.
- **Depends on:** S1.
- **Done when:** the functions are exported and import nothing outside ring 1.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S6 — Ports, helpers, repositories
- **Files (all create):** `modules/evals/ports.ts`, `helpers.ts`, `repository/case.repo.ts`, `repository/run.repo.ts`, `repository/source.repo.ts`.
- **Change, ports:**
  - `EvalCaseStore`: get, list active, find active by (finding, agent), insert, update, archive, latest results per case.
  - `EvalRunStore`: create suite run with all case rows in one transaction; mark running; start/finish case results with a `WHERE status='running'` guard; finish suite run with a `WHERE status IN (queued, running)` guard; touch progress; get; list for agent by days; list recent; `failInProgressOnBoot`; `failStaleRuns(cutoff)`; `queueAhead`.
  - `EvalSourceReader`: finding + decision + agent + PR meta + file patch; agent; agents; enabled skills.
- **Change, helpers:**
  - DTO mappers.
  - `caseContentHash` and `configHash` (sha256 over canonical JSON, `node:crypto`).
  - `buildConfigSnapshot` with only the listed fields (no keys).
- **Change, repositories:** 23505 is mapped by constraint name to the S5 errors.
- **Covers:** AC-6, AC-7, AC-27, AC-29, AC-54, AC-55, AC-64, AC-72, AC-73, AC-74, NFR-5.
- **Skills:** onion-architecture, drizzle-orm-patterns, zod.
- **Depends on:** S2, S5.
- **Done when:** the repositories implement the ports and return DTOs, not rows.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S7 — EvalService + EvalExecutor
- **Files (all create):** `modules/evals/service.ts`, `application/executor.ts`, `application/llm-abort.ts`, `application/pool.ts`.
- **Change, `EvalService`:** `createFromFinding`, `createCase`, `updateCase`, `archiveCase`, `listCases`, `getAgentRuns(days)`, `getDashboard`, `getRun`, `compare`. Reads run `failStaleRuns` first.
  - `updateCase`: input fields are ignored for finding-born cases (AC-47).
- **Change, `EvalExecutor`:**
  - `startRun` checks in this order: 404 → 409 → 422 no cases → 422 key (via `resolveLlm`, catching `ConfigError`). Then: snapshot, create `running`, fire-and-forget execute.
  - `runAll`: eligible agents → `queued` runs with the snapshot taken at the click → serial in-memory promise chain.
  - `runCase` and `dryRun`: the dry run is synchronous and single-flight per agent.
  - `reapOnBoot`.
  - Per case: `AbortController` + timer of `caseTimeoutMs`, `Promise.race` with the abort; `withAbortSignal(llm, signal)`; `checkCancelled: () => signal.throwIfAborted()`.
  - Engine call: `reviewPullRequest({ systemPrompt, model, diff: parseDiff(case.input_diff), llm, strategy, skills: snapshot.skills.map(renderSkillBlock), prDescription, task: taskLine(meta), sessionId })`. No `repoMap`, `callers`, `specs`, `intent` or `memory`.
  - Scoring uses `outcome.review.findings` (kept) and `outcome.dropped.length`.
  - At most 2 cases at a time via `mapWithConcurrency`.
  - Progress writes update `last_progress_at`.
  - On timeout: errored with error `timeout`, cost null.
- **Covers:** AC-3…AC-13, AC-26…AC-32, AC-38, AC-40…AC-44, AC-47, AC-48, AC-51…AC-67, AC-72…AC-75, AC-101…AC-103, AC-118…AC-126.
- **Skills:** onion-architecture.
- **Depends on:** S3, S4, S6.
- **Done when:** the services compile with explicit deps only.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S8 — Routes, wiring, registry
- **Files:** `modules/evals/wiring.ts` (create), `modules/evals/routes.ts` (create), `server/src/modules/index.ts` (modify).
- **Change:**
  - `buildEvalModule(container)` builds deps from `container.db`, `container.llm`, `container.parseDiff` and `container.config.evalCaseTimeoutMs ?? EVAL_CASE_TIMEOUT_MS`.
  - The 13 endpoints from the spec table, with their statuses.
  - `rateLimit: false` on `GET /eval-runs/:id` and `GET /agents/:id/eval-cases`; the limits from constants on the four run routes.
  - `GET /eval-runs/compare` is static, so it takes precedence over `/:id`.
  - Plugin init: `try { await executor.reapOnBoot() } catch { warn }`.
- **Covers:** AC-53, AC-68…AC-71, AC-73, AC-75, AC-77, NFR-4.
- **Skills:** fastify-best-practices, zod, onion-architecture.
- **Depends on:** S7.
- **Done when:** the module is registered and `routes-smoke.test.ts` passes without a DB.
- **Verify:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`

### S9 — Agent delete cascades eval data
- **Files:** `server/src/modules/agents/repository.ts` (modify).
- **Change:** `deleteById` runs in one transaction: delete `eval_cases` WHERE owner_kind='agent' AND owner_id=id AND workspace_id, then delete the agent. Suite runs cascade via FK; `eval_runs` cascade via case_id / suite_run_id.
- **Covers:** AC-129, EC-20.
- **Skills:** drizzle-orm-patterns.
- **Depends on:** S2.
- **Done when:** the delete is transactional.
- **Verify:** `cd server && pnpm typecheck`

### S10 — Seed demo cases (Security Reviewer)
- **Files:** `server/src/db/seed-evals.ts` (create), `server/src/db/seed.ts` (modify).
- **Change:** 7 manual cases with small handcrafted diffs: 3 `must_find`, 3 `must_not_flag` with ranges, 1 `[]`. Each is inserted only when no active case with that name exists for the agent.
- **Covers:** AC-128.
- **Skills:** drizzle-orm-patterns.
- **Depends on:** S2.
- **Done when:** running `pnpm db:seed` twice is idempotent.
- **Verify:** `cd server && pnpm typecheck && pnpm db:seed && pnpm db:seed`

### S11 — Client data layer, shell, strings, shared tile
- **Files:**
  - Create: `src/lib/hooks/eval.ts`, `src/lib/eval-format.ts`, `src/lib/use-focus-trap.ts`, `src/components/eval-metric-tile/{EvalMetricTile.tsx,index.ts,styles.ts}`.
  - Modify: `src/lib/hooks/query-keys.ts`, `src/lib/routes.ts`, `src/vendor/ui/nav.ts`, `messages/en/eval.json` (rewrite), `messages/en/prReview.json`, `messages/en/agents.json`.
- **Change, hooks:**
  - Queries: `useEvalDashboard`, `useAgentEvalRuns(agentId, days)`, `useEvalRun(id)` (`refetchInterval` 2000 while queued/running, else false), `useAgentEvalCases(agentId)` (polls 2 s while any `latest_result.status === 'running'`), `useEvalCompare(base, head)`.
  - Mutations: `useCreateEvalCaseFromFinding`, `useCreateEvalCase`, `useUpdateEvalCase`, `useDeleteEvalCase`, `useRunEvalCase`, `useDryRunEvalCase` (`meta.silent`), `useStartEvalRun`, `useRunAllEvals` (`meta.silent`).
  - Query keys: `["eval-dashboard"]`, `["agent-eval-runs", id, days]`, `["agent-eval-cases", id]`, `["eval-run", id]`, `["eval-compare", base, head]`.
- **Change, routes:** `routes.evalDashboard()`, `routes.agentEval(id, search)`.
- **Change, nav:** `{ key: "eval", label: "Eval Dashboard", icon: "Gauge", href: "/eval" }` directly after `conventions`.
- **Change, `EvalMetricTile`:** label, value or "n/a", signed delta in pts with an ↑/↓ glyph plus colour, optional `Sparkline`, `children`.
- **Change, strings:** every spec string goes into messages.
- **Covers:** AC-76, AC-88, AC-91, NFR-6, NFR-7.
- **Skills:** frontend-architecture, react-best-practices.
- **Depends on:** S1.
- **Done when:** the hooks are exported and the nav item renders. Compare the sidebar with mockup `specs/007-eval-pipeline/design/2-eval-dashboard.png`.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S12 — "Turn into eval case" on the finding card (mockup 1)
- **Files:**
  - Create: `FindingCard/_components/EvalCaseButton/{EvalCaseButton.tsx,index.ts}`.
  - Modify: `FindingCard/FindingCard.tsx` (new prop `agentId?: string | null`), `FindingsPanel/FindingsPanel.tsx` (`agentId` prop), `ReviewRunAccordion/ReviewRunAccordion.tsx` (passes `review.agent_id`), `DiffTab/helpers.ts` (`agentByReviewId(reviews)`), `DiffTab/hooks/{useDiffFindings,useDiffAnnotations}.ts(x)`, `DiffTab/_components/DiffFinding/DiffFinding.tsx`.
- **Change:**
  - Flask icon button right after Dismiss.
  - Undecided: disabled, with the tooltip through a wrapper `title` + `aria-describedby`.
  - Active case found in `useAgentEvalCases(agentId)` by `source_finding_id`: renders as a link "In eval set ✓" to `routes.agent(agentId, { tab: "evals" })`.
  - Errors rely on the global toast; the button stays enabled.
- **Covers:** AC-1, AC-2, AC-8, AC-14, EC-1.
- **Skills:** frontend-architecture, react-best-practices.
- **Depends on:** S11.
- **Done when:** the button is placed and wired, and Learn / Reply to author are absent. Compare with mockup `specs/007-eval-pipeline/design/1-finding-card-turn-into-eval-case.png`.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S13 — AgentEditor Evals tab (mockup 5)
- **Files:**
  - Modify: `AgentEditor/constants.ts` (add `{ key: "evals", labelKey: "editor.tabs.evals", icon: "FlaskConical" }`), `AgentEditor/AgentEditor.tsx`, `AgentEditorView/constants.ts` (`VALID_TABS` + `"evals"`).
  - Create: `AgentEditor/_components/EvalsTab/{EvalsTab.tsx,index.ts,styles.ts,helpers.ts}`, `EvalsTab/_components/EvalCaseRow/{EvalCaseRow.tsx,index.ts,styles.ts}`.
- **Change, metrics section:**
  - "EVAL METRICS" heading, with "View full dashboard →" linking to `routes.agentEval(id)`.
  - Four `EvalMetricTile`s from `latest_completed` / `previous_completed`; "—" and "No eval runs yet" when there are none.
- **Change, cases section:**
  - "Eval cases" row with the "X / Y passing" badge, then Run all evals and + New eval case.
  - Rows show: status icon + source label; the name in monospace, truncated, with a `title`; "expected N finding(s), got M" or "never run"; the chip; tag "from PR #N" / "manual"; run, edit and delete icon buttons with `aria-label`s.
  - Delete uses `ConfirmDialog` with the AC-25 text.
  - Empty state per AC-22.
- **Change, run state:** while a run is in progress (found in the runs list), poll `useEvalRun`; button labels become "Running k/N" / "Queued · N ahead". Single-case rows show a spinner while `running`.
- **Covers:** AC-15…AC-33, AC-88, EC-4, EC-18.
- **Skills:** frontend-architecture, react-best-practices.
- **Depends on:** S11, S14 (the modal mounts here).
- **Done when:** the tab renders every state, and the Stats and CI tabs are absent. Compare with mockup `specs/007-eval-pipeline/design/5-agent-editor-evals-tab.png`.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S14 — New / Edit eval case modal (mockup 6)
- **Files (create):** `EvalsTab/_components/EvalCaseModal/{EvalCaseModal.tsx,index.ts,styles.ts,helpers.ts}`, `EvalCaseModal/hooks/useEvalCaseForm.ts`.
- **Change, layout:** kit `Modal` with title "New eval case" / "Edit eval case" and ×. Left column, right column and footer per AC-34.
- **Change, behaviour:**
  - Clicking the case-type banner toggles Positive (neutral) / Negative (amber); new cases default to Positive.
  - Expected output is parsed with the `EvalExpectation` array schema. On failure it shows "invalid JSON" in red and disables Save and Run case.
  - "+ Finding skeleton" adds an element using the first file of the diff (`helpers.diffFiles`).
  - The Files tab lists each file with +/− counts.
  - PR meta fields have `maxLength` 200 / 4000.
  - Finding-born cases: Diff and PR meta are read-only, with the line "From finding: `title` · PR #N".
  - Run case calls the dry run and shows the kept findings as JSON text in Actual output.
  - Result banner per AC-49; on 504 it shows "Case timed out after 120 s".
  - Run on save is off by default.
  - Esc closes, focus is trapped (`useFocusTrap`), and focus returns to the opener.
- **Covers:** AC-34…AC-52, untrusted-input rows (text only).
- **Skills:** frontend-architecture, react-best-practices.
- **Depends on:** S11.
- **Done when:** every modal state renders. Compare with mockup `specs/007-eval-pipeline/design/6-new-eval-case-modal.png`.
- **Verify:** `cd client && pnpm typecheck && pnpm test`

### S15 — Eval Dashboard page (mockup 2)
- **Files (create):** `client/src/app/eval/page.tsx`, `app/eval/_components/EvalDashboardView/{EvalDashboardView.tsx,index.ts,styles.ts,helpers.ts}`, `_components/AgentEvalRow/*`, `_components/RecentEvalRunRow/*`.
- **Change, layout:** `AppShell` with crumb "Skills Lab › Eval Dashboard"; title and subtitle; "Run all agents"; the AGENTS rows (AC-93, AC-95); the RECENT EVAL RUNS table (AC-97…AC-100).
- **Change, behaviour:**
  - Rows that are running or queued poll `useEvalRun`.
  - Agent rows link to `/eval/[agentId]`.
  - run-all 422 → `notify.error` built from `details.skipped` plus i18n reason labels.
  - Empty state per AC-104.
- **Covers:** AC-92…AC-104.
- **Skills:** next-best-practices, frontend-architecture, react-best-practices.
- **Depends on:** S11.
- **Done when:** the page renders. Compare with mockup `specs/007-eval-pipeline/design/2-eval-dashboard.png`.
- **Verify:** `cd client && pnpm exec next typegen && pnpm typecheck && pnpm test`

### S16 — Per-agent eval page + Compare modal (mockups 3, 4)
- **Files (create):** `client/src/app/eval/[agentId]/page.tsx`, `[agentId]/_components/AgentEvalView/{AgentEvalView.tsx,index.ts,styles.ts,helpers.ts}`, `_components/RegressionCallout/*`, `_components/MetricTrendCard/*`, `_components/EvalRunsTable/*`, `_components/CompareRunsModal/{CompareRunsModal.tsx,index.ts,styles.ts,helpers.ts}`.
- **Change, page layout (AC-105):**
  - Breadcrumb, "← All agents", the header row (name, model chip, subtitle).
  - Agent `Dropdown` that keeps `?range`; range `Dropdown` with 7 / 30 / 90 / All (default 30, kept in the URL); "Run eval".
- **Change, page content:**
  - Callout from `buildRegressionCallout(latest, previous)` (helpers; numbers and templates only).
  - Three tiles plus "strict X% · N unexpected".
  - Kit `LineChart` with null points filtered out; "Run at least twice to see a trend" when fewer than 2 runs.
  - Runs table with keyboard-operable checkboxes. Exactly 2 selected → Compare enabled and the other boxes disabled. Non-completed runs have disabled boxes. "No runs in this range" when empty.
- **Change, `CompareRunsModal`:**
  - Content per AC-117…AC-125; footer has only Close.
  - The prompt diff is rendered as text lines.
  - Esc, ×, Close → close and focus the Compare button; focus is trapped.
- **Covers:** AC-24 (Run eval), AC-105…AC-127, EC-19, NFR-6.
- **Skills:** next-best-practices, frontend-architecture, react-best-practices.
- **Depends on:** S11.
- **Done when:** the page and the modal render, and there is no Promote button. Compare with mockups `specs/007-eval-pipeline/design/3-agent-eval-detail.png` and `specs/007-eval-pipeline/design/4-compare-runs-modal.png`.
- **Verify:** `cd client && pnpm exec next typegen && pnpm typecheck && pnpm test`

## Cross-cutting
- **Contracts:** `contracts/eval-ci.ts` Eval section and `adapters.ts` `StructuredRequest.signal`, in both vendored copies (S1). The client imports only types from `@devdigest/shared` (client INSIGHTS 2026-11-10).
- **DB / migrations:** `0017_eval_pipeline` via `pnpm db:generate --name eval_pipeline`. It is additive and not applied on boot (`pnpm db:migrate`).
- **e2e flows:** none affected (no awaited text or URL changes). A new flow is Recommendation 2.
- **i18n keys:**
  - `eval.json` is rewritten: `dashboard.*`, `agentPage.*`, `evalsTab.*`, `caseModal.*`, `compare.*`, `metrics.*`, `status.*`, `skipReason.*`, `callout.*`.
  - `prReview.finding.evalCase.*`.
  - `agents.editor.tabs.evals`.
- **Dependencies:** none.

## Tests (test-writer)
| T | Proves | Pattern → shape | Seam | Kind | File | Observable · fakes | Needs |
|---|---|---|---|---|---|---|---|
| T-1 | AC-78, AC-80, AC-81, AC-82 | Ubiquitous → representative inputs | `scoreCase`, `findingMatches` | unit | `server/test/evals-scoring.test.ts` (create) | passed/failed + fp/unexpected for: must_find hit/miss, ranges hit/miss, `[]` with 0 and 2 kept | S5 |
| T-2 | AC-79, AC-83…AC-88, AC-89, AC-90, EC-13, NFR-1 | Ubiquitous; Unwanted (0 denominators) | `aggregateRun` | unit | same | metric values; null on 0 denominators; errored excluded; cost null when no cost is known; same output twice | S5 |
| T-3 | AC-118, AC-119, AC-121…AC-125, AC-130…AC-134, EC-5, EC-6, EC-8 | State → fixed run pairs | `compareRuns`, `diffLines` | unit | `server/test/evals-compare.test.ts` (create) | common / only / changed counts, newly_failing names, skills added / removed / body_changed, model_change, same_config, diff line kinds | S5 |
| T-4 | AC-5, AC-10, AC-12, AC-42…AC-44, NFR-2 | Event / Unwanted → each rule | case-rules | unit | `server/test/evals-case-rules.test.ts` (create) | kind from the later timestamp; `error.code` per rule; a 204_801-byte diff → `diff_too_large` | S5 |
| T-5 | AC-3…AC-7, EC-2, EC-3, EC-4 | Event | `POST /findings/:id/eval-case` via `app.inject` | it | `server/test/evals-cases.it.test.ts` (create) | 201 + `case_kind`; frozen diff contains the file patch; body ≤ 4000; 1 expectation; repeat → 200 with the same id; after DELETE → 201 with a new id; deleting the review → `source_finding_id: null` · `seed()`, decisions set in the DB | S8 |
| T-6 | AC-9…AC-13 | Unwanted → negative each | same | it | same | 422 + `error.code` for each of the 5 conditions | S8 |
| T-7 | AC-26…AC-28, AC-38, AC-40…AC-44, EC-23, EC-24 | Event + Unwanted | case routes | it | same | 201 / 200 / 204; 409 / 400 / 422 codes; reusing an archived name → 201; archived case → PATCH / DELETE / run 404 `not_found`; list excludes archived | S8 |
| T-8 | AC-29, AC-53…AC-55, AC-63, AC-75, EC-7, EC-22, NFR-5 | Event | `POST /agents/:id/eval-runs`, `GET /eval-runs/:id` | it | `server/test/evals-runs.it.test.ts` (create) | 202 {id, status:'running', cases_total}; a case archived mid-run is still scored; snapshot has `skills[].body` and no secret string from `MockSecretsProvider`; agent PUT mid-run does not change the snapshot; completed + metrics · `MockLLMProvider` `delayMs` | S3, S8 |
| T-9 | AC-56, AC-57 | Ubiquitous | executor → `MockLLMProvider.calls` | it | same | the call's `messages` equal `assemblePrompt({system, skills, prDescription, task, diff}).messages`; manual case task has no `#N` | S3, S4 |
| T-10 | AC-64…AC-67, EC-16 | Unwanted | `POST /agents/:id/eval-runs` | it | same | 409 `eval_run_in_progress` (running and queued); 422 `no_eval_cases`; 422 `provider_key_missing` with 0 `eval_suite_runs` rows; 404 | S8 |
| T-11 | AC-58…AC-60, EC-9, EC-12, NFR-3 | Unwanted → stub a hang | executor | it | same | `evalCaseTimeoutMs: 200`, `delayMs: 60000` → errored `timeout`, `cost_usd` null, mock recorded `aborted`, run finishes in < 5 s; `maxInFlight` ≤ 2 with 4 cases; map-reduce agent with a 2-file diff → one timeout | S3, S4 |
| T-12 | AC-61, AC-62, EC-14, EC-17 | Unwanted | executor | it | same | `structuredFn` throws for one case → errored with the text, excluded from metrics; all throw → `failed`, metrics null | S3 |
| T-13 | AC-30…AC-32, AC-72 | Event + Unwanted | `POST /eval-cases/:id/runs`, lists | it | same | 202 {result_id}; second call while running → 409; `latest_result.source` is `single`; history, dashboard and compare unchanged | S3 |
| T-14 | AC-48, AC-51, AC-52 | Event + Unwanted | `POST /agents/:id/eval-cases/dry-run` | it | same | 200 with `kept`; row counts unchanged; timeout → 504 `eval_case_timeout` + abort recorded; concurrent call → 409 | S3, S4 |
| T-15 | AC-99 (`queue_ahead`), AC-101…AC-103, EC-15 | Event + Unwanted | `POST /eval-runs/run-all` | it | same | started / skipped with the 4 reasons (anthropic agent without key); 2nd run `started_at` ≥ 1st run `finished_at`; `queue_ahead` 1; nothing eligible → 422 `no_eligible_agents` + `details.skipped` | S3 |
| T-16 | AC-73, AC-74, EC-10, EC-11 | Event (boot) / Unwanted (stale) | `buildApp` + GET | it | `server/test/evals-lifecycle.it.test.ts` (create) | queued / running → `failed` `server_restart`; running with progress 16 min ago → `failed` `stale_run`; queued stays queued; recent progress stays running | S8 |
| T-17 | AC-111, AC-118, AC-125, AC-126, AC-130…AC-134 | Event → two runs with fixed outputs | `GET /eval-runs/compare` | it | `server/test/evals-runs.it.test.ts` | head precision and strict lower, case in `newly_failing`; scenario 2: unexpected +1, precision equal, strict lower; other agent → 400 `compare_agent_mismatch`; same config → `same_config: true` · `structuredFn` reads a mutable fixture | S3 |
| T-18 | AC-93, AC-95…AC-97, AC-107, AC-109 | Ubiquitous | `GET /eval-dashboard`, `GET /agents/:id/eval-runs?days=` | it | same | ordering; ≤ 20 recent runs; `recall_trend` ≤ 10 in chronological order; `days=7` excludes older runs (`createdAt` set explicitly) | S8 |
| T-19 | AC-129, EC-20 | Event | `DELETE /agents/:id` | it | `server/test/evals-cases.it.test.ts` | 0 rows in eval_cases (active + archived), eval_suite_runs and eval_runs | S9 |
| T-20 | AC-128 | Event | `seed()` twice | it | `server/test/evals-seed.it.test.ts` (create) | Security Reviewer: ≥ 7 cases, ≥ 3 / ≥ 3, ≥ 1 `[]`; same counts after the second run | S10 |
| T-21 | AC-68…AC-71, AC-77, EC-21, NFR-4 | Unwanted → exceed the limit | routes, `nodeEnv: 'development'` | it | `server/test/evals-rate-limit.it.test.ts` (create) | 6th / 3rd / 21st / 21st request → 429 `rate_limited`; 150 GETs on each polled route → no 429 | S8 |
| T-22 | AC-60, EC-12 | Unwanted → abort | `AnthropicProvider` (stub fetch), `OpenRouterProvider` (loopback `node:http` server) | unit | `server/test/llm-abort.test.ts` (create) | rejects within 1 s of abort; fetch saw an aborted signal; no retry | S3 |
| T-23 | AC-1, AC-2, AC-8, AC-14, EC-1 | State / Event / Unwanted | `EvalCaseButton` in `FindingCard` | component | `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/_components/EvalCaseButton/EvalCaseButton.test.tsx` (create) | button after Dismiss; disabled with description "Accept or dismiss the finding first"; "In eval set ✓" link to `/agents/a1?tab=evals`; after POST 422 the button is still enabled · fetch routed by URL | S12 |
| T-24 | AC-15 | Ubiquitous | `AgentEditor` | component | `.../AgentEditor/AgentEditor.test.tsx` (modify) | tabs in the order Config, Skills, Context, Evals | S13 |
| T-25 | AC-16…AC-25, AC-30, AC-32, AC-33, AC-88, EC-4, EC-18, untrusted (name / title as text) | State / Event | `EvalsTab` | component | `.../EvalsTab/EvalsTab.test.tsx` (create) | tiles and "No eval runs yet"; "3 / 5 passing"; row texts and chips; tags; empty state + disabled button; confirm text, DELETE only after confirm; "Running 2/5", "Queued · 1 ahead"; spinner; "single run" / "run v3"; "n/a"; `<b>x</b>` name shown literally | S13 |
| T-26 | AC-34…AC-39, AC-45…AC-51, untrusted (diff / actual output as text) | State / Event / Unwanted / Optional (Run on save on and off) | `EvalCaseModal` | component | `.../EvalCaseModal/EvalCaseModal.test.tsx` (create) | labels; banners; "invalid JSON" disables buttons; skeleton uses the first diff file; Save → POST and close; Files counts; read-only finding-born case + source line; Actual output JSON; banner texts incl. "Case timed out after 120 s"; Run on save → POST runs only when on | S14 |
| T-27 | AC-91 | Ubiquitous | `Sidebar`, `activeKeyFor` | component | `client/src/vendor/ui/shell/Sidebar.test.tsx` (modify: add a test) | "Eval Dashboard" link `/eval` right after Conventions in SKILLS LAB; `activeKeyFor("/eval/x") === "eval"` | S11 |
| T-28 | AC-92…AC-101, AC-103, AC-104 | State / Event | `EvalDashboardView` | component | `client/src/app/eval/_components/EvalDashboardView/EvalDashboardView.test.tsx` (create) | breadcrumb / title / sections; row texts; "No eval runs yet" with no sparkline; "running 2/5", "queued · 1 ahead", "failed" + tooltip; POST run-all; 422 toast lists the reasons; empty text | S15 |
| T-29 | AC-24, AC-105…AC-109, AC-112…AC-116, EC-19, NFR-6 | State / Event / Optional (range) | `AgentEvalView` | component | `client/src/app/eval/[agentId]/_components/AgentEvalView/AgentEvalView.test.tsx` (create) | header row; dropdown keeps `range`; default 30 → `days=30`; "↑ +4 pts" glyph + sign; strict line; trend text when fewer than 2 runs; Compare enable rules; disabled non-completed boxes; Run eval → running row; "No runs in this range" | S16 |
| T-30 | AC-110, AC-111, untrusted (callout numbers only) | State | `buildRegressionCallout` | unit | `.../AgentEvalView/helpers.test.ts` (create) | "Precision dipped 2 pts on v7 — 1 new false positive. Recall and citation both up."; "Same config — likely model noise" appended; no callout for a drop under 1 pt | S16 |
| T-31 | AC-117, AC-119…AC-125, AC-127, NFR-6, untrusted (prompt text) | State / Event | `CompareRunsModal` | component | `.../CompareRunsModal/CompareRunsModal.test.tsx` (create) | title "Compare runs · v6 → v7"; tiles "old → new"; case-sets text; strict / unexpected row; lists; "Skills unchanged" / "Model unchanged" / "System prompt unchanged" / same-config text; Escape → focus on Compare; Tab stays inside the modal; `<img onerror>` shown as text | S16 |
| T-32 | AC-76 | State → poll then stop | `useEvalRun` | hook | `client/src/lib/hooks/eval.test.tsx` (create) | with fake timers: a GET every 2 s while running, none after `completed` | S11 |
| T-33 | — (keeps existing suites green) | — | — | component | `FindingCard.test.tsx`, `FindingsPanel.test.tsx`, `FindingsTab.test.tsx`, `ReviewRunAccordion.test.tsx` (modify) | add `vi.mock("@/lib/hooks/eval")` or a `QueryClientProvider` | S12 |

### Existing tests affected
| Test file | Why it breaks | Change |
|---|---|---|
| `client/.../AgentEditor/AgentEditor.test.tsx` | AC-15 adds a fourth tab (the current filter still passes but asserts the old set) | assertion (test-writer, T-24) |
| `client/.../FindingCard/FindingCard.test.tsx`, `FindingsPanel/FindingsPanel.test.tsx`, `FindingsTab/FindingsTab.test.tsx`, `ReviewRunAccordion/ReviewRunAccordion.test.tsx` | `EvalCaseButton` uses TanStack hooks without a `QueryClient` | assertion / setup (test-writer, T-33) |
| `client/src/vendor/ui/shell/Sidebar.test.tsx` | not broken; a new test is added | assertion (T-27) |
| `server/test/reviews-helpers.test.ts` | not broken (re-export keeps the same text) | none |

## Verification (per package)
- **server:** `pnpm typecheck` · `pnpm exec vitest run --exclude '**/*.it.test.ts'` · `pnpm exec vitest run .it.test` · `pnpm db:generate --name eval_pipeline` (S2 only) · `pnpm db:seed` ×2.
- **client:** `pnpm exec next typegen && pnpm typecheck && pnpm test`.
- **reviewer-core:** `npm run typecheck && npm test`, then `cd ../server && pnpm typecheck`.
- **contracts:** the S1 `diff` command prints nothing.

## Execution mode — choose one
- **single-agent:**
  - The implementer runs S1…S16, then test-writer writes T-1…T-33 in parallel with the reviewers, then the fix loop (all inside `/run-plan`).
  - Fits only as one long chain of 16 steps in 2 packages.
- **multi-agent:**

  | Workstream | Agent | Steps or T rows | Package | Depends on | Parallel with |
  |---|---|---|---|---|---|
  | W1 | implementer | S1–S2 (foundation: both contract copies, schema + migration) | server (+ `client/src/vendor/shared`) | — | — |
  | W2 | implementer | S3–S10 (incl. `reviewer-core/src/llm/openrouter.ts`) | server | W1 | W3 |
  | W3 | implementer | S11–S16 | client | W1 | W2 |
  | W4 | test-writer | T-1…T-22 | server | W2 | W3, W5 |
  | W5 | test-writer | T-23…T-33 | client | W3 | W2, W4 |

  The reviewers and the fix loop then run inside `/run-plan`. Parallel workstreams are in different packages with disjoint files.
- **Chosen by the user (2026-12-03): multi-agent.** After the shared foundation, server and client are two independent chains of 8 and 6 steps.

## Handoff to reviewers
- **Architecture:**
  - The new `evals` module's rings: the `application/` folder and repositories that return DTOs.
  - The `platform/review-task.ts` move and the `container.parseDiff` getter (both new edges to check with depcruise).
  - The in-memory run-all queue on a single module instance.
  - `WHERE status` guards against late writes after stale reaping or agent delete.
- **Security:** untrusted diff and PR title/body go into the model prompt only through `reviewPullRequest`/`assemblePrompt` (INJECTION_GUARD, grounding unchanged). Case names, expectations and actual output are rendered as text only. The config snapshot must not contain secrets (NFR-5). There are new rate-limited model-spending endpoints, and two polled GETs are exempt from the limit. `AbortSignal` plumbing is added to the LLM adapters and the reviewer-core OpenRouter provider.

## Risks & open questions
- **reviewer-core:** the change in S3 departs from the spec's "used as-is"; the user approved it on 2026-12-03.
- **Partial unique indexes:** drizzle 0.38's `uniqueIndex().where(sql…)` is not verified. Check that the generated SQL contains `WHERE`. If it does not, stop and ask: migrations may not be hand-edited.
- **Rate-limit semantics:** this plan assumes a per-route `config.rateLimit` replaces the global 120/min for that route, as with `blast`. T-21 confirms it.
- **Restart behaviour:** in-flight and queued runs live in memory, so a restart fails them (AC-73, by design). The plan assumes a single API instance (`app.ts:78`).
- **Polling payload:** the list endpoint includes diffs (Recommendation 1).
- **Live demo:** it may hit the OpenRouter 402 "can only afford" error (reviewer-core INSIGHTS 2026-11-11); not addressed here.
- **Unit-lane test:** `buildApp` in the unit lane now also runs the eval reaper against the local dev DB (server INSIGHTS 2026-10-14). It fails queued/running eval runs there.