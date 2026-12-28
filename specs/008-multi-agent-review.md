# Spec: Multi-Agent Review and live statuses
Spec ID: SPEC-008
Status: approved
Supersedes: none
Modules: server, client (+ both vendored `@devdigest/shared` copies)

> Source requirements: [`008-multi-agent-review/requirements.md`](008-multi-agent-review/requirements.md)
> (FR-A…G). **This spec supersedes that file and is self-sufficient.** The planner does not need
> to read requirements.md. Where the two differ, this spec wins; the decisions log at the end
> lists every such decision.
>
> **ID gaps (intentional):** AC-24 was folded into NFR-7, AC-117 into NFR-5 and proposal P-18
> into the multi-run status rule of AC-27. These IDs are not used, so they do not break
> traceability.
>
> **Amendment 2026-12-21:** the implementation-planner review, with the user's decisions, changed
> AC-7, AC-10, AC-18, AC-29, AC-32, AC-67, AC-76, AC-78, AC-101, AC-105, AC-107 and AC-118, and
> added AC-128…AC-137. See "Decisions log → Amendment 2026-12-21" (A-1…A-14).
>
> **Amendment 2026-12-22:** the plan-to-spec check changed AC-2, AC-40, AC-92, AC-129 and AC-137
> and added AC-138. See "Decisions log → Amendment 2026-12-22" (A-15…A-19).

## Sources and reference implementation

These sources are context and evidence only. Nothing in them is a requirement unless this spec
says so.

- **Reference implementation:** `upstream/lesson-7-lab/multiagents-finish`, commit `cf47df3`.
  It holds a spec (`specs/2026-07-08-multi-agent-review.md`), a plan
  (`docs/plans/multi-agent-review.md`) and a retro (about $50, 12 subagents). It is the source
  of the "did not flag" note rule (D5).
- **Other references:**
  - `upstream/emdash/multi-agents-review-v1x` (named by the user; not read in this session);
  - 17 fork specs of the same feature. The most complete are AlenaMushko, inc198107,
    carryMeOhio, EugeneChechel, Brodja, Grenkin1988 and slavate.
- **Out of scope:** `upstream/lesson-7-lab/agent-runner` is the CI runner for a **single** agent
  ("Export to CI"). It has no multi-agent mode, and `agent-runner/` and `ci/` stay untouched.
- **Mockups:** the 5 PNGs listed under "Design references". They are shared by the course and
  were taken from the Ale0078 fork.

## Design references

The mockups are the source of truth for **layout**. The strings and acceptance criteria of this
spec are the source of truth for **text and behaviour**. Where a mockup contradicts the data
rules, the data rules win. Two examples from mockup 04:

- It shows Security as "did not flag" at `ratelimit.ts:52`, although Security's column has a
  finding there.
- It shows an "Architecture" cell for an agent that is not part of the run.

Layout gaps (elements no mockup shows; their placement is set by the AC):

- Mockup 01 does not show the "Latest multi-agent run" link on the PR page (AC-132).
- No mockup shows the "Recent runs" selector (AC-67) or the "Live updates paused — retrying"
  banner (AC-76).

| # | Screen | File |
|---|---|---|
| 01 | PR page, "Run Review" agent picker | [01-pr-page-agent-picker.png](008-multi-agent-review/design/01-pr-page-agent-picker.png) |
| 02 | Configure run, no PR picked | [02-configure-run-empty.png](008-multi-agent-review/design/02-configure-run-empty.png) |
| 03 | Configure run, PR and agents picked | [03-configure-run-filled.png](008-multi-agent-review/design/03-configure-run-filled.png) |
| 04 | Results, Columns view | [04-results-columns.png](008-multi-agent-review/design/04-results-columns.png) |
| 05 | Results, Tabs view | [05-results-tabs.png](008-multi-agent-review/design/05-results-tabs.png) |

## Problem and user

One pull request can carry security risks, performance problems and domain-rule violations at the
same time. Several specialised reviewers give broader coverage, but only if the product removes
duplicates, shows disagreements and does not hide the cost.

Today a DevDigest reviewer is limited in three ways:

- **No subset.** The reviewer can run one agent or "all enabled agents"
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx:42-80`).
  The request contract has no field for a chosen subset
  (`server/src/vendor/shared/contracts/platform.ts:271-274`).
- **Sequential execution.** The agents of one request run one after another
  (`server/src/modules/reviews/run-executor.ts:126-153`), so the wall-clock time grows with every
  agent.
- **No grouping.** Runs started together are not grouped: `multi_agent_runs` is a stub with no
  link from `agent_runs` (`server/src/db/schema/runs.ts:43-52`). The reviewer cannot see
  duplicates across agents, disagreements, or the combined cost.

There is also a cancel race. A late model answer overwrites a `cancelled` run with `done`:
`completeAgentRun` writes the status without a condition
(`server/src/modules/reviews/repository/run.repo.ts:162-176`), while cancel is conditional (`:94-101`).

## Current state and reuse

Each row is current behaviour, read in this session. It shows what the feature builds on, not
where to change code.

| Capability | Current state (provenance) | Role in this feature |
|---|---|---|
| `multi_agent_runs` table (`id`, `workspace_id`, `pr_id`, `ran_at`) | A stub: no link from `agent_runs`, no reads, no writes (`server/src/db/schema/runs.ts:43-52`). | It becomes the multi-run record (see the logical DB schema). |
| `MultiAgentRun` / `AgentColumn` / `Conflict` / `ConflictTake` contracts | Present in both vendored copies (`server/src/vendor/shared/contracts/observability.ts:23-86`; `client/src/vendor/shared/contracts/observability.ts:23-86`). The comments name a non-existent `POST /pulls/:id/multi-agent-run`. The column status has no `cancelled`, and takes only know `ignored`. | Replaced by the shape in "Workflows and contracts". |
| `POST /pulls/:id/review` with `{agentId}` or `{all:true}` | Works and is rate-limited to 10 per minute (`server/src/modules/reviews/routes.ts:34-54`; `service.ts:62-73`). There is no subset form. MCP calls it with `{agentId}` (`mcp/src/adapters/http-api.ts:75-80`). | It gains `agentIds` (D1). The other two forms keep their shape (AC-14). |
| Review run executor | Loads the diff and intent **once** per request (`run-executor.ts:111-124`), then runs agents **sequentially** (`:126-153`). A diff failure fails every queued run (`:88-120`). | Reused for execution. Agents must run in parallel (AC-15). |
| Run lifecycle | Cancel: `POST /runs/:id/cancel` (`routes.ts:124-128`). Boot reaper: `service.ts:108-111`; it marks runs `failed` with no error text (`run.repo.ts:105-111`). Active runs: `GET /pulls/:id/runs/active` (`routes.ts:105-108`). Live events over SSE: `GET /runs/:id/events` (`routes.ts:58-102`). Cancel and trace do not check the workspace (`routes.ts:124-136`). | Reused. Cancel gains workspace scoping (AC-120), and reaped runs show "Interrupted" (AC-84). |
| Cancel race | `completeAgentRun` writes the status unconditionally (`run.repo.ts:162-176`), so a late model answer turns `cancelled` into `done`. | Fixed by AC-19, AC-20 and AC-124. |
| `RunTraceDrawer` (Trace + Live log tabs, `?trace=<runId>`) | Colocated under the PR route and mounted only by the PR detail view (`client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailView/PrDetailView.tsx:22,166`). Its Live log tab uses `LiveLogStream` (`client/src/vendor/ui/LiveLogStream.tsx`; `RunTraceDrawer.tsx:101`). | The results page reuses the same drawer (AC-88, AC-125), so it must be reachable from outside the PR route. |
| `RunReviewDropdown` | Offers one agent or "Run all". It lists **every** agent, including disabled ones (`RunReviewDropdown.tsx:52-61`), and dims merged or closed PRs with a warning (`:67-72`). | Replaced by the agent picker (AC-37…51). |
| Finding actions | Accept and Dismiss: `POST /findings/:id/(accept|dismiss)` (`routes.ts:152-159`). Turn into eval case: `POST /findings/:id/eval-case` (L06; `server/src/modules/evals/routes.ts:58`) with `EvalCaseButton` in `FindingCard` (`FindingCard.tsx:119`). | Reused as they are (AC-95…97). |
| Agent fields | `agents.description` (`server/src/db/schema/agents.ts:14`) and `agents.enabled` (`:32`). | Used for the card teaser (D6) and for picker filtering (D11). |
| Merged / closed PRs | Only the client warns (`RunReviewDropdown.tsx:27,67-72`). The server has no precondition on PR state (`service.ts:119-154`). | Unchanged (AC-48). |
| Grounding in the trace | The trace shows a "N/M passed" badge (`TraceBody.tsx:58-65`). Each dropped finding appears as a Live-log line `grounding dropped "<title>": <reason>` (`reviewer-core/src/review/run.ts:211-214`). | Unchanged (D9). |
| Demo seed | Seeds `acme/payments-api` PR #482 but no `agent_runs` (no `agentRuns` reference in `server/src/db/seed*.ts`). | Estimates are empty unless runs are seeded (NFR-12). |
| Markdown rendering | The shared Markdown renderer makes `http:`, `https:`, `mailto:` and relative links clickable (`client/src/vendor/ui/primitives/Markdown.tsx:5-15`). It renders finding rationale and suggestion (`FindingCard.tsx:87,93`), diff comments (`CommentCard.tsx:27`), Project Context previews (`ContextDocPreview.tsx:40`, `ContextPreviewPanel.tsx:48`) and skill previews (`PreviewTab.tsx:28`, `ImportSkillForm.tsx:147`). | Narrowed to `http:` / `https:` app-wide (AC-118, AC-131). |
| Diff loading | Tries `git diff base...head`; on an error or an empty diff it falls back to the stored `pr_files` patches (`server/src/modules/reviews/diff-loader.ts:19-29`). | Only a failed `pr_files` read reaches AC-18. |
| Request validation | A body that fails the route's request schema gets 422 `validation_error` (`server/src/app.ts:120-130`). | AC-128 and the note under the `POST /pulls/:id/review` errors table. |
| PR page header actions | "View on GitHub", then "Run Review" (`client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx:76-89`). | Placement of the "Latest multi-agent run" link (AC-132). |
| Finding card on the PR page | Collapsed: severity, title, category, `file:start[-end]`, "NN% conf"; expanded: rationale, "Suggested fix", Accept, Dismiss, Turn into eval case (`FindingCard.tsx:58-120`; `client/src/components/findings-severity/helpers.ts:31-33`; `client/src/vendor/ui/primitives/ConfidenceNum.tsx:19`). | Reused by the Tabs view (A-2); AC-94 and AC-95 hold as written. |
| `findings.end_line` | NOT NULL in the DB (`server/src/db/schema/reviews.ts:36`). | `end_line` is non-null in the contract (AC-101). |

## Goals / Non-goals

- Goal: a reviewer runs a chosen set of 2–8 enabled agents on one PR in parallel. The set is saved
  as one multi-agent run ("multi-run").
- Goal: the results show as Columns or Tabs. Each agent has a live status and a link to its trace.
- Goal: similar findings are grouped by code location in "Where agents disagree". The author
  agent and the original text of every finding stay visible.
- Goal: before a run, the reviewer sees time and cost estimates. After the run, the page shows the
  real elapsed time, the agents' cost and the shared intent cost.
- Non-goal: changes to `ci/`, `agent-runner/` or `reviewer-core/` (their diff stays empty). The
  grounding gate, `wrapUntrusted` and `INJECTION_GUARD` stay unchanged.
- Non-goal: **Learn** and **Reply to author** actions. Neither is shown, not even as a disabled
  placeholder (decision D4).
- Non-goal: a structured grounding section or a changed grounding badge in the trace. The existing
  trace stays as it is (decision D9).
- Non-goal: Cancel all, Retry failed, Compose review, Per-Agent Stats / Agent Performance.
- Non-goal: a concurrency cap or a `queued` status.
- Non-goal: a "stale" flag for a PR that was pushed again after the run (P-16, rejected).
- Non-goal: a "latest multi-run for the workspace" endpoint (P-17, rejected; nothing would use it).
- Non-goal: MCP changes. The `{agentId}` and `{all}` request forms keep their shape.

## User stories

- US-1: As a reviewer, I want to pick several agents on the PR page and start them with one click,
  so that I get broader coverage without extra steps. (→ AC-1…14, AC-37…51, AC-128, AC-129,
  AC-132…137)
- US-2: As a reviewer, I want to see estimated time and cost before I start, so that the price is
  not hidden. (→ AC-34…36, AC-55, AC-59, AC-60)
- US-3: As a reviewer, I want to see every agent's live status, and I want one failure not to
  cancel the others. (→ AC-15…23, AC-73…91)
- US-4: As a reviewer, I want to see where agents agree and where they disagree on the same code,
  without losing who said what. (→ AC-100…116)
- US-5: As a reviewer, I want to act on a finding from the results page (Accept, Dismiss, Turn
  into eval case). (→ AC-92…99)
- US-6: As the course author, I want the trace to explain tokens, cost and grounding decisions,
  and I want the "1 vs 3 agents" numbers recorded. (→ AC-28…30, AC-88, NFR-8)

## Acceptance criteria (EARS)

### A. Starting a multi-run (API)

- AC-1 (Event-driven): When the API receives `POST /pulls/:id/review` with `agentIds` (2–8
  distinct ids of enabled agents of the workspace), the API shall respond 200 with
  `multi_run_id`, `pr_id` and `runs[]`, one entry per id.
- AC-2 (Ubiquitous): A multi-run shall contain exactly the agent runs created for its `agentIds`,
  and each of those agent runs shall reference that `multi_run_id`. An agent run deleted later
  leaves the multi-run (AC-138).
- AC-3 (Unwanted behaviour): If `agentIds` has fewer than 2 entries, then the API shall respond
  400 with `multi_run_too_few_agents`.
- AC-4 (Unwanted behaviour): If `agentIds` has more than 8 entries, then the API shall respond 400
  with `multi_run_too_many_agents`.
- AC-5 (Unwanted behaviour): If `agentIds` contains duplicates, then the API shall respond 400 with
  `duplicate_agent_ids`.
- AC-6 (Unwanted behaviour): If `agentIds` is sent together with `agentId` or `all`, then the API
  shall respond 400 with `invalid_run_request`.
- AC-7 (Unwanted behaviour): If an id in `agentIds` is a well-formed uuid but no such agent
  exists or it belongs to another workspace, then the API shall respond 404 `not_found` and create
  no multi-run.
- AC-8 (Unwanted behaviour): If an agent in `agentIds` is disabled, then the API shall respond 400
  with `agent_disabled`, list the disabled ids in `details.agent_ids` and create no multi-run.
- AC-9 (Unwanted behaviour): If the PR does not exist or belongs to another workspace, then the API
  shall respond 404.
- AC-10 (Unwanted behaviour): If the PR already has a multi-run with status `running` (derived
  from its columns, AC-27), then the API shall respond 409 with `multi_run_active` and the active
  run's id in `details.multi_run_id`. A multi-run with no `running` column is never treated as
  active (AC-129).
- AC-11 (Unwanted behaviour): If two `agentIds` requests for the same PR arrive at the same time,
  then the API shall create exactly one multi-run and answer the other request with 409
  `multi_run_active`.
- AC-12 (Unwanted behaviour): If more than 10 requests to `POST /pulls/:id/review` arrive within
  one minute, then the API shall respond 429. This is the existing limit,
  `server/src/modules/reviews/routes.ts:38`.
- AC-13 (Unwanted behaviour): If creating the multi-run or any of its agent runs fails, then the
  API shall respond 5xx and leave neither the multi-run nor any of its agent runs stored.
- AC-14 (Ubiquitous): `POST /pulls/:id/review` with `{agentId}` or `{all:true}` shall keep its
  current request and response shape and create no multi-run.
- AC-128 (Unwanted behaviour): If any id in `agentIds` is not a well-formed uuid, then the API
  shall respond 422 `validation_error` and create no multi-run. This request-schema check comes
  before the checks of AC-3…AC-8.
- AC-129 (Unwanted behaviour): If the PR has an earlier multi-run whose columns are all terminal
  but whose `finished_at` is still null (a missed settle), then the API shall, before the AC-10
  check, set that multi-run's `finished_at` to the moment its last column became terminal (the
  latest `agent_runs.finished_at` of its columns), so the new request is not answered 409 because
  of it.

### B. Execution

- AC-15 (Ubiquitous): For a `POST /pulls/:id/review` request with `agentIds` or `{all:true}`,
  every agent shall start its model call before the model call of any other agent of the same
  request completes.
- AC-16 (Unwanted behaviour): If one agent run of a request ends `failed`, then the other agent
  runs of that request shall still reach a terminal status with their own findings.
- AC-17 (Ubiquitous): A request shall load the PR diff and the PR intent once, not once per agent.
- AC-18 (Unwanted behaviour): If reading the PR's stored files (`pr_files`) fails while the diff
  is loaded, then every column of the multi-run shall end `failed` with the same error text. A
  failed or empty `git diff` alone does not reach this path: the diff is rebuilt from `pr_files`
  (`server/src/modules/reviews/diff-loader.ts:19-29`).
- AC-19 (Unwanted behaviour): If the model answer arrives after a successful `POST /runs/:id/cancel`,
  then the agent run shall keep status `cancelled`.
- AC-20 (Unwanted behaviour): If the model answer arrives after a successful cancel, then the
  findings of that agent run shall not appear in the multi-run.
- AC-21 (Event-driven): When one agent run of a multi-run is cancelled, the other agent runs of
  that multi-run shall continue to run.
- AC-22 (Ubiquitous): The prompt of every agent shall contain no finding produced by another agent
  of the same multi-run.
- AC-23 (Ubiquitous): The trace of agent A shall contain no event emitted for agent B. The shared
  preparation events (diff load, intent) may appear in every trace.

### C. Multi-run resource (API)

- AC-25 (Event-driven): When the API receives `GET /multi-agent-runs/:id` for a multi-run of the
  caller's workspace, the API shall respond 200 with a `MultiAgentRun`.
- AC-26 (Unwanted behaviour): If the multi-run does not exist or belongs to another workspace,
  then the API shall respond 404.
- AC-27 (Ubiquitous): The multi-run `status` shall be derived from its columns:

  | Columns | `status` |
  |---|---|
  | at least one column is `running` | `running` |
  | every column is `done` | `done` |
  | at least one `done` and at least one `failed` or `cancelled` | `partial` |
  | no column is `done` (including all cancelled) | `failed` |

- AC-28 (Ubiquitous): `elapsed_ms` shall equal the time from the multi-run's creation to the moment
  its last column reached a terminal status, including the shared preparation. It is `null` while
  the multi-run is `running`.
- AC-29 (Ubiquitous): `total_cost_usd` shall equal the sum of the known `cost_usd` values of the
  columns. `cost_incomplete` is `true` when any terminal column has `cost_usd` `null`. `failed`
  and `cancelled` columns always have `cost_usd` `null`, so any such column makes
  `cost_incomplete` `true`.
- AC-30 (Ubiquitous): `intent_cost_usd` shall equal the cost of the intent model call made for this
  multi-run. It is `0` when a stored intent was reused without a model call, and `null` when the
  cost is unknown.
- AC-31 (Event-driven): When the API receives `GET /pulls/:id/multi-agent-runs?limit=<n>` (n from
  1 to 20, default 10), the API shall return the PR's multi-runs newest first, or `[]` when there
  are none.
- AC-32 (Unwanted behaviour): If the agent of a column has been deleted, then the API shall return
  in `agent_name` the agent name from the run's trace snapshot, or `null` when the trace has no
  name.
- AC-138 (Event-driven): When an agent run of a multi-run is deleted through `DELETE /runs/:id`, the
  API shall drop its column and, if no remaining column is `running`, settle the multi-run, so that
  `elapsed_ms` is not `null` and a new multi-run can start. A multi-run left with no columns has
  status `failed` (AC-27).
- AC-33 (Ubiquitous): The columns of a multi-run shall be returned in the order of `agentIds` in
  the start request.
- AC-130 (Unwanted behaviour): If the `agent_name` of a column, a take or an original finding of a
  group is `null`, then the results page shall show "Deleted agent" in place of the name.

### D. Estimates (API)

- AC-34 (Event-driven): When the API receives `GET /agents`, each agent in the response shall carry
  `est_duration_ms` and `est_cost_usd`. Both are means over the agent's last 10 local `done` runs
  on its current provider + model pair.
- AC-35 (Unwanted behaviour): If an agent has no such run, then the API shall return
  `has_history: false` and `null` in both estimate fields.
- AC-36 (Unwanted behaviour): If none of those runs has a known cost, then `est_cost_usd` shall be
  `null`.

### E. PR page: agent picker (mockup 01)

- AC-37 (Event-driven): When the user clicks "Run Review", the PR page shall open a popover below
  the button with this layout:
  - the heading "Pick agents to run", with a "Clear" link on the right;
  - one row per agent: checkbox, icon, agent name, and the estimate "~Ns" (or "—") on the right;
  - a full-width run button;
  - a "Configure agents…" link at the bottom.
- AC-38 (Ubiquitous): The picker shall list only enabled agents.
- AC-39 (Unwanted behaviour): If no agent is enabled, then the picker shall show "Enable agents to
  run reviews" with a link to the Agents page.
- AC-40 (Event-driven): When the picker opens, it shall restore the selection saved in
  `localStorage`, filtered to enabled agents. With no saved selection, all enabled agents are
  selected, or the first 8 in list order when more than 8 are enabled (AC-50, AC-56).
- AC-41 (Event-driven): When the user clicks "Clear", the picker shall uncheck every agent.
- AC-42 (State-driven): While no agent is selected, the picker's run button shall be disabled.
- AC-43 (State-driven): While exactly one agent is selected, the run button shall read "Run review"
  and start a single review with `{agentId}`.
- AC-44 (State-driven): While N ≥ 2 agents are selected, the run button shall read "Run multi-agent
  review (N)" and start a multi-run with `agentIds`.
- AC-45 (Event-driven): When a multi-run starts from the PR page, the PR page shall stay open and
  show the toast "Multi-agent review started" with an "Open results" link to the results page of
  that `multi_run_id`.
- AC-46 (Event-driven): When a multi-run starts from the PR page, the PR page shall show its agent
  runs in the existing run-status area.
- AC-47 (Event-driven): When the user clicks "Configure agents…", the client shall open Configure
  run with this PR preselected.
- AC-48 (State-driven): While the PR is merged or closed, the picker shall show the existing muted
  warning and still allow the run. This is the current behaviour,
  `RunReviewDropdown.tsx:67-72`.
- AC-49 (Unwanted behaviour): If the API answers 409 `multi_run_active`, then the PR page shall
  show a toast with a link to the active multi-run.
- AC-50 (State-driven): While 8 agents are selected, the checkboxes of the unselected agents shall
  be disabled.
- AC-51 (Event-driven): When the user toggles a checkbox, the popover shall stay open. It closes on
  Escape or on a click outside it.

### E2. PR page: latest multi-run link (not shown in mockup 01)

The data comes from `GET /pulls/:id/multi-agent-runs?limit=1` (AC-31, newest first).

- AC-132 (State-driven): While the PR has at least one multi-run, the PR page shall show the link
  "Latest multi-agent run" in the header action row, between "View on GitHub" and "Run Review",
  leading to `/repos/:repoId/multi-agent/runs/:multiRunId` of the PR's newest multi-run.
- AC-133 (State-driven): While the PR has no multi-run, the PR page shall show the header action
  row without the "Latest multi-agent run" link.
- AC-134 (State-driven): While the newest multi-run has status `running`, the link shall show a
  "running" mark next to its label. Terminal statuses show no mark.
- AC-135 (Event-driven): When the newest multi-run reaches a terminal status, the PR page shall
  remove the "running" mark within 4 s, without a page reload.
- AC-136 (Event-driven): When a multi-run starts from the PR page, the PR page shall point the
  link to the new `multi_run_id` without a page reload.
- AC-137 (Unwanted behaviour): If reading the PR's multi-run list fails and no list was loaded
  before, then the PR page shall show the header without the link. If a later refetch fails, the
  page keeps the last loaded link. In both cases the rest of the PR page stays unchanged.

### F. Configure run (mockups 02 and 03)

- AC-52 (Ubiquitous): The sidebar shall have a "GLOBAL" section containing only "Multi-Agent
  Review", which opens Configure run at `/repos/:repoId/multi-agent`.
- AC-53 (State-driven): While no PR is selected, Configure run shall show:
  - in step 2, the empty state "Pick a pull request first" with the text "Choose which PR to review
    above, then select the agents to run on it.";
  - the Run button disabled.
- AC-54 (Ubiquitous): Configure run shall have this layout:
  - the breadcrumb "Multi-Agent Review › Configure run";
  - the heading "Run a Multi-Agent Review" and the subtitle "Pick a pull request and choose which
    agents to fan out — they run in parallel and you compare their findings side by side.";
  - step "1 Pull request" with the dropdown "Select a pull request…", which lists every PR of the
    active repository as "`#<number> · <title>`" and marks merged or closed PRs;
  - step "2 Agents to run", with a "Select all" link on the right.
- AC-55 (State-driven): While a PR is selected, Configure run shall show one card per enabled
  agent:
  - checkbox, icon and agent name;
  - the agent `description`, clamped to 2 lines;
  - on the right, the estimate "8.2s · $0.06", or "— / no history" for an agent without history;
  - a coloured border when the card is selected.
- AC-56 (Event-driven): When the user clicks "Select all", Configure run shall select the first 8
  enabled agents in list order and disable the remaining checkboxes.
- AC-57 (State-driven): While fewer than 2 agents are selected, the Run button shall be disabled
  and show the hint "Select at least 2 agents".
- AC-58 (State-driven): While N ≥ 2 agents are selected, the Run button shall read "Run multi-agent
  review (N)".
- AC-59 (Ubiquitous): Configure run shall show "≈ Xs · $Y · parallel fan-out" next to the Run
  button. X is the largest time estimate of the selected agents with history; Y is the sum of
  their cost estimates.
- AC-60 (State-driven): While K selected agents have no history, the estimate shall end with
  "· +K no history".
- AC-61 (Event-driven): When the selection changes, Configure run shall recompute the estimate
  without a network request.
- AC-62 (Event-driven): When the selection changes, the client shall save it in `localStorage`.
  Configure run and the PR-page picker share this saved selection.
- AC-63 (Event-driven): When a multi-run starts from Configure run, the client shall navigate to the
  results page of the new `multi_run_id`.
- AC-64 (Event-driven): When Configure run opens with `?pr=<number>`, that PR shall be preselected.
- AC-65 (Unwanted behaviour): If the API answers 400 `agent_disabled`, then Configure run shall show
  the toast "An agent was disabled — selection refreshed" and reload the agent list.

### G. Results page: shared parts (mockups 04 and 05)

- AC-66 (Event-driven): When the results page is opened or reloaded at
  `/repos/:repoId/multi-agent/runs/:multiRunId`, it shall show that multi-run.
- AC-67 (Ubiquitous): Row 1 of the results page shall show a "Configure run" button, the title
  "Multi-Agent Review", the text "N selected agents · parallel", and on the right the "Recent
  runs" selector (AC-79) followed by the segmented control "Columns | Tabs".
- AC-68 (Ubiquitous): Row 2 shall show "`#<number> <PR title>`" on the left and "N agents · parallel
  fan-out · Xs total · $Y" on the right. X comes from `elapsed_ms` and shows "—" while it is
  `null`.
- AC-69 (Ubiquitous): The results page shall show "intent $Z" next to the totals, or "intent
  reused" when `intent_cost_usd` is `0`.
- AC-70 (State-driven): While `cost_incomplete` is `true`, the cost total shall end with "· cost
  incomplete".
- AC-71 (Ubiquitous): The results page shall show every unknown cost as "—", never as "$0".
- AC-72 (Event-driven): When the user switches between Columns and Tabs, the results page shall
  update the `view` query parameter without sending a run request.
- AC-73 (State-driven): While any column is `running`, the results page shall poll
  `GET /multi-agent-runs/:id` every 3 s.
- AC-74 (Event-driven): When every column is terminal, the results page shall stop polling.
- AC-75 (Ubiquitous): A column status change shall appear on the results page within 4 s.
- AC-76 (Unwanted behaviour): If a poll fails, then the results page shall keep the last data and
  show the banner "Live updates paused — retrying" under row 2.
- AC-77 (Unwanted behaviour): If the multi-run is not found, then the results page shall show
  "Multi-agent run not found" with a link to Configure run.
- AC-78 (Event-driven): When the user clicks "Configure run", the client shall open Configure run
  with `?pr=<number>` of this PR and with this multi-run's agents selected through the shared
  saved selection (AC-62); there is no URL parameter for agents. Deleted and disabled agents are
  left out, as in AC-40 and AC-55.
- AC-79 (Event-driven): When the user opens the "Recent runs" selector, the results page shall
  list up to 10 multi-runs of this PR with date, agent count and status.

### Columns view (mockup 04)

- AC-80 (Ubiquitous): The Columns view shall show one column per agent. Up to 4 columns share the
  width equally; with more than 4, the columns scroll horizontally.
- AC-81 (Ubiquitous): A column header shall show:
  - a coloured top bar, taken from a fixed palette by column position;
  - the Cpu icon and the agent name;
  - "Xs · $Y";
  - a score ring on the right.
- AC-82 (State-driven): While a column is `running`, it shall show the status "running" in place of
  the score and a placeholder in place of the findings.
- AC-83 (Unwanted behaviour): If a column is `failed`, then it shall show "failed" and the error
  text, and the neighbouring columns stay unchanged.
- AC-84 (Unwanted behaviour): If a column is `failed` with no error text (a run reaped after a
  server restart), then it shall show "Interrupted".
- AC-85 (State-driven): While a column is `cancelled`, it shall show "cancelled".
- AC-86 (Ubiquitous): Each finding in a column shall show its severity icon, title and `file:line`.
- AC-87 (Ubiquitous): A column footer shall show "View trace" and "N findings".
- AC-88 (Event-driven): When the user clicks "View trace", the results page shall open
  RunTraceDrawer for that agent run and set `?trace=<runId>`. For a `running` column, the drawer
  opens on its Live log tab.
- AC-89 (Unwanted behaviour): If `?trace=` names a run outside this multi-run, then the results
  page shall not open the drawer.
- AC-90 (State-driven): While a column is `running`, it shall show a "Cancel" button that calls
  `POST /runs/:id/cancel` for that agent run.
- AC-91 (Unwanted behaviour): If a column is `done` but its trace is not stored yet, then the drawer
  shall show "No trace available yet".

### Tabs view (mockup 05)

- AC-92 (Ubiquitous): The Tabs view shall show one tab per agent with the agent name and a
  colour-coded score. The selected tab is kept in the `agent` query parameter: the column's
  `agent_id`, or its `run_id` when the agent was deleted (`agent_id` is `null`).
- AC-93 (Ubiquitous): The summary card of a tab shall show a score ring, the agent name and the
  summary, with "View trace" and "Xs · $Y" on the right.
- AC-94 (Ubiquitous): A collapsed finding shall show its severity icon, title, category,
  `file:start[-end]` and "NN% conf".
- AC-95 (Event-driven): When the user expands a finding, the Tabs view shall show:
  - the rationale;
  - the "Suggested fix" block, when the finding has one;
  - the actions Accept, Dismiss and Turn into eval case.
- AC-96 (Event-driven): When the user clicks Accept or Dismiss, the finding state shall be stored
  and still show after a reload.
- AC-97 (Event-driven): When the user clicks "Turn into eval case", the client shall behave as on
  the PR page (`POST /findings/:id/eval-case`).
- AC-98 (Ubiquitous): An expanded finding shall offer no Learn action and no Reply to author action.
- AC-99 (State-driven): While a tab's agent is `running`, `failed` or `cancelled`, the tab shall
  show that status in place of findings.

### "Where agents disagree" (match groups)

- AC-100 (Ubiquitous): The "WHERE AGENTS DISAGREE" block, with its "Show only conflicts" toggle on
  the right, shall appear below the columns in Columns view and below the findings in Tabs view,
  with the same content in both.
- AC-101 (Ubiquitous): A group shall join the findings of `done` columns that have the same
  normalised file path and overlapping inclusive line ranges `[start_line, end_line]`.
  Joining is transitive.
- AC-102 (Ubiquitous): Findings in different files, or with ranges that do not overlap, shall fall
  into different groups.
- AC-103 (Ubiquitous): The same set of findings in any input order shall produce the same groups in
  the same order.
- AC-104 (Ubiquitous): Groups shall be sorted by file path, then by first line.
- AC-105 (Ubiquitous): A group header shall show "`<> file:line`" and the group `title`: the title
  of the most severe finding in the group (ties go to the lower start line, then to the lower
  finding id), truncated by the API to 120 characters.
- AC-106 (Ubiquitous): A group shall have exactly one cell per agent of the multi-run and no cell
  for an agent outside it.
- AC-107 (Ubiquitous): The cell of an agent that flagged the location shall show:
  - the agent name;
  - the severity label;
  - a note: the title of that agent's most severe finding in the group, truncated by the API to
    120 characters. The original findings of AC-110 show their full titles.
- AC-108 (Ubiquitous): The cell of a `done` agent with no finding in the group shall show "did not
  flag" with no note.
- AC-109 (Ubiquitous): The cell of a `failed` or `cancelled` agent shall show "did not run", and the
  cell of a `running` agent shall show "pending". Neither counts as "did not flag".
- AC-110 (Event-driven): When the user expands a group, the block shall list every original
  finding in the group with its agent name, severity, title and `file:line`.
- AC-111 (State-driven): While "Show only conflicts" is off (the default), the block shall show
  every group.
- AC-112 (State-driven): While "Show only conflicts" is on, the block shall show only the groups in
  which the `done` agents' severities differ or at least one `done` agent did not flag.
- AC-113 (Unwanted behaviour): If "Show only conflicts" is on and no group is a conflict, then the
  block shall show "No conflicts — agents agree on every location".
- AC-114 (Unwanted behaviour): If fewer than two agents are `done`, then the block shall show
  "Needs at least two finished agents".
- AC-115 (Unwanted behaviour): If a finding's range is invalid (`start_line` < 1 or `end_line` <
  `start_line`), then the block shall leave it out of every group, and it stays in its column.
- AC-116 (Unwanted behaviour): If at least two agents are `done` and none of them has a finding,
  then the block shall show "No findings to compare".

### H. Security

- AC-118 (Ubiquitous): The client shall render model text (summary, title, rationale, suggested
  fix, group notes), agent `description` and PR title without executing HTML. Only links with
  `http:` or `https:` are clickable; every other link, including `mailto:` and relative links,
  renders as plain text. This link policy applies app-wide (AC-131); today the shared Markdown
  renderer also allows `mailto:` and relative links
  (`client/src/vendor/ui/primitives/Markdown.tsx:5-15`).
- AC-119 (Ubiquitous): Error text shown in API responses, toasts and columns shall have
  Authorization / Bearer values and API keys replaced with `***`.
- AC-120 (Unwanted behaviour): If `POST /runs/:id/cancel` or `GET /runs/:id/trace` targets an agent
  run of another workspace, then the API shall respond 404. Today neither route checks the
  workspace: `server/src/modules/reviews/routes.ts:124-136`.
- AC-121 (Unwanted behaviour): If the PR of `GET /pulls/:id/multi-agent-runs` does not exist or
  belongs to another workspace, then the API shall respond 404.
- AC-122 (Ubiquitous): Error text in SSE run events and in the persisted Live log shall have
  Authorization / Bearer values and API keys replaced with `***`.
- AC-123 (Ubiquitous): No agent prompt shall include a column summary, a group note or a group
  title of any multi-run. Model output is rendered as data and is never fed back into a prompt.
- AC-131 (Ubiquitous): Every client screen that renders Markdown shall render `mailto:` and
  relative links as plain text. This covers the PR page findings (`FindingCard.tsx:87,93`), diff
  comments (`CommentCard.tsx:27`), Project Context previews (`ContextDocPreview.tsx:40`,
  `ContextPreviewPanel.tsx:48`), skill previews (`PreviewTab.tsx:28`, `ImportSkillForm.tsx:147`)
  and the results page.

### I. Additions from the source requirements

- AC-124 (Ubiquitous): Once an agent run has a terminal status (`done`, `failed` or `cancelled`),
  the API shall keep that status: the first terminal status wins.
- AC-125 (Event-driven): When the user clicks "View trace" on a Tabs summary card, the results
  page shall open the same RunTraceDrawer as AC-88 for that agent run and set `?trace=<runId>`.
- AC-126 (Unwanted behaviour): If the drawer's live-log stream is lost or the server restarts,
  then the results page shall keep updating column statuses through polling (AC-73).
- AC-127 (Ubiquitous): The API shall build match groups from file paths and line ranges only, with
  no model or embedding call.

## Workflows and contracts

### Start and live update

```mermaid
sequenceDiagram
  participant UI as Client (PR page / Configure run)
  participant API
  participant RUN as Review run (background)
  participant LLM
  UI->>API: POST /pulls/:id/review {agentIds:[a,b,c]}
  API->>API: validate (schema → 422, 2–8 / duplicates / forms / enabled → 400, settle stale multi-run, active multi-run → 409)
  API-->>UI: 200 {multi_run_id, pr_id, runs[]}
  API->>RUN: start after the records are stored
  RUN->>RUN: load diff + intent once
  par one call per agent
    RUN->>LLM: review (agent a / b / c)
  end
  loop every 3 s while any column is running
    UI->>API: GET /multi-agent-runs/:id
    API-->>UI: MultiAgentRun (status, columns, groups)
  end
```

### Multi-run status

```mermaid
stateDiagram-v2
  [*] --> running
  running --> done: every column done
  running --> partial: ≥1 done and ≥1 failed/cancelled
  running --> failed: no column done
  note right of running
    Before the AC-10 check, a multi-run whose columns are all
    terminal but whose finished_at is null is settled (AC-129)
  end note
```

### `POST /pulls/:id/review` (extended)

Body: one of `{agentId}`, `{all: true}` or `{agentIds: string[]}`. The three forms are mutually
exclusive, and `agentIds` holds 2–8 ids. The `{agentId}` and `{all}` forms keep their current
response.

Response for `agentIds`:

```
{ pr_id, multi_run_id, runs: [{ run_id, agent_id, agent_name }], reviews: [] }
```

Errors:

| Status | Code | When |
|---|---|---|
| 400 | `multi_run_too_few_agents` | fewer than 2 ids |
| 400 | `multi_run_too_many_agents` | more than 8 ids |
| 400 | `duplicate_agent_ids` | an id appears twice |
| 400 | `invalid_run_request` | `agentIds` sent with `agentId` or `all` |
| 400 | `agent_disabled` | a listed agent is disabled; `details.agent_ids` lists them |
| 404 | `not_found` | an agent with a well-formed uuid, or the PR, is unknown or foreign |
| 409 | `multi_run_active` | the PR has a `running` multi-run; `details.multi_run_id` |
| 422 | `validation_error` | the body fails the request schema, including an id in `agentIds` that is not a well-formed uuid (AC-128) |
| 429 | (rate limit) | more than 10 requests per minute |

The 400 codes of AC-3…AC-6 and AC-8 are returned for a body that passes the request schema: a
well-typed body with 1 or 9 ids, with duplicates or with mixed forms gets 400 with the listed
code, not 422. A body that fails the request schema gets 422 `validation_error`
(`server/src/app.ts:120-130`), and that check comes first.

### `GET /multi-agent-runs/:id` → `MultiAgentRun`

| Field | Meaning |
|---|---|
| `id`, `pr_id`, `pr_number`, `pr_title`, `ran_at` | identity and PR context |
| `status` | `running` \| `done` \| `partial` \| `failed` (AC-27) |
| `agent_count` | number of columns |
| `elapsed_ms` | real elapsed time, `null` while running (AC-28) |
| `total_cost_usd`, `cost_incomplete` | sum of known column costs; true if any is unknown (AC-29) |
| `intent_cost_usd` | shared intent cost (AC-30) |
| `total_tokens_in`, `total_tokens_out` | sums over the columns |
| `columns[]` | one per agent, in request order |
| `groups[]` | match groups, computed on read, not stored |

`columns[]` item:

| Field | Meaning |
|---|---|
| `run_id`, `agent_id` (nullable), `agent_name` (nullable) | identity (name from the trace snapshot when the agent is deleted; `null` when the trace has no name, AC-32) |
| `provider`, `model` | the agent's provider and model |
| `status`, `error` | `running` \| `done` \| `failed` \| `cancelled`; error text (redacted) or `null` |
| `verdict`, `score`, `summary` | the agent's review result |
| `duration_ms`, `cost_usd`, `tokens_in`, `tokens_out` | per-agent stats; `cost_usd` is nullable |
| `findings[]` | see below |

`findings[]` item: `id`, `severity`, `category`, `title`, `file`, `start_line`, `end_line`
(non-null; NOT NULL in the DB, `server/src/db/schema/reviews.ts:36`), `confidence`, `rationale`,
`suggestion` (nullable), `state` (`pending` \| `accepted` \| `dismissed`).

`groups[]` item:

| Field | Meaning |
|---|---|
| `file`, `start_line`, `end_line` | location of the group (union of its ranges) |
| `title` | title of the most severe finding, truncated to 120 characters (AC-105) |
| `is_conflict` | true when the group passes the AC-112 filter |
| `takes[]` | `agent_id` (nullable), `agent_name` (nullable, AC-130), `state` (`flagged` \| `did_not_flag` \| `did_not_run` \| `pending`), `severity` (nullable), `note` (nullable; truncated to 120 characters, AC-107) |
| `findings[]` | `finding_id`, `agent_name` (nullable, AC-130), `severity`, `title` (full), `file`, `start_line`, `end_line` (non-null) |

This shape replaces the existing stubs `MultiAgentRun`, `AgentColumn`, `Conflict` and
`ConflictTake` (`server/src/vendor/shared/contracts/observability.ts:23-86`). The stubs lack
`cancelled`, as well as `did_not_run` and `pending`. Both vendored copies must carry the same
shape.

### Other contracts

- `GET /pulls/:id/multi-agent-runs?limit=<1..20>` (default 10) returns `MultiAgentRunSummary[]`
  newest first. Each item has `id`, `ran_at`, `status` and `agent_count`.
- `GET /agents` adds three fields to each agent: `est_duration_ms` (nullable), `est_cost_usd`
  (nullable) and `has_history` (AC-34…36).

### Logical DB schema

```mermaid
erDiagram
  multi_agent_runs ||--o{ agent_runs : groups
  multi_agent_runs {
    uuid id PK
    uuid workspace_id FK "NOT NULL, cascade"
    uuid pr_id FK "NOT NULL, cascade"
    timestamptz ran_at "NOT NULL"
    timestamptz finished_at "NULL — set when the last column is terminal"
    float8 intent_cost_usd "NULL — set once the intent resolves; 0 when reused; null while unknown (AC-30)"
  }
  agent_runs {
    uuid id PK
    uuid multi_run_id FK "NULL, ON DELETE SET NULL"
    int multi_run_position "NULL — column order (AC-33)"
    timestamptz finished_at "NULL — set by every write of a terminal status (AC-28, AC-129)"
  }
```

### Client routes

- Configure run: `/repos/:repoId/multi-agent?pr=<number>`
- Results: `/repos/:repoId/multi-agent/runs/:multiRunId?view=columns|tabs&agent=<agentId>&trace=<runId>`
  (`agent` holds the `run_id` for a deleted agent, AC-92)

## Edge cases

- EC-1: every agent fails → the page renders, every column is `failed`, and the status is
  `failed` (AC-27, AC-83).
- EC-2: an agent has no run history (AC-35, AC-55, AC-60).
- EC-3: 0 or 1 agent selected (AC-3, AC-42, AC-43, AC-57).
- EC-4: more than 8 agents enabled (AC-4, AC-50, AC-56).
- EC-5: an agent has zero findings → it shows "did not flag" in every group (AC-108).
- EC-6: every agent reports the same finding → one group, hidden by the conflicts filter (AC-112).
- EC-7: two different findings on the same lines merge into one group. This is the accepted
  trade-off of the location-only rule; expanding the group shows both originals (AC-101, AC-110).
- EC-8: a finding has an invalid line range (AC-115).
- EC-9: a run is `done` but its trace is not stored yet (AC-91).
- EC-10: an agent is disabled between selection and start (AC-8, AC-65).
- EC-11: an agent is deleted after the run (AC-32, AC-130).
- EC-12: the client unmounts or reloads mid-run → the state comes back from the resource (AC-66,
  AC-73).
- EC-13: the server restarts mid-run → the column shows "Interrupted" (AC-84).
- EC-14: the model answers after a cancel (AC-19, AC-20).
- EC-15: the user double-clicks Run (AC-11).
- EC-16: reading the PR's stored `pr_files` fails; a `git diff` failure alone falls back to them
  (AC-18).
- EC-17: a poll fails (AC-76).
- EC-18: a cost is unknown (AC-29, AC-70, AC-71).
- EC-19: the PR is merged or closed (AC-48).
- EC-20: `?trace=` names a run from outside the multi-run (AC-89).
- EC-21: a title or note is very long → the API truncates the group title and the take note to
  120 characters; the originals in an expanded group stay full (AC-105, AC-107, AC-110).
- EC-22: every column is cancelled → status `failed` (AC-27).
- EC-23: the drawer's live-log stream drops, or the server restarts while the results page is open
  → column statuses keep updating through polling (AC-126, AC-84).
- EC-24: a late model answer, or any later write, arrives after a terminal status → the first
  terminal status stays (AC-124).
- EC-25: the PR has no multi-run → the PR page shows no "Latest multi-agent run" link (AC-133).
- EC-26: a multi-run's settle was missed (every column terminal, `finished_at` null) → the PR is
  not blocked until the next server start (AC-129).
- EC-27: the PR page cannot read the PR's multi-run list, on the first load or on a refetch
  (AC-137).
- EC-28: an id in `agentIds` is not a well-formed uuid (AC-128).
- EC-29: an agent run is deleted while its multi-run is running, or it was the last column
  (AC-138).

## Non-functional requirements

- NFR-1: `GET /agents` with estimates answers in p95 < 500 ms on 50 agents and 10 000 agent runs,
  with no LLM call.
- NFR-2: the results page renders its first view within 1 s of the API response (model time is
  excluded).
- NFR-3: grouping 500 findings from 8 agents takes < 50 ms on the server.
- NFR-4: every new UI string goes through `next-intl` (`client/messages/en/*.json`); no literal
  strings in JSX.
- NFR-5: WCAG 2.1 AA. The checkboxes, the Columns/Tabs segmented control, the tabs, the "Show
  only conflicts" toggle, the picker popover and the "Latest multi-agent run" link work from the
  keyboard and have an accessible name.
- NFR-6: the server logs one start line and one settle line per agent run and per multi-run, each
  with the `multi_run_id`.
- NFR-7: the diff in `reviewer-core/`, `ci/` and `agent-runner/` is empty. Every column's findings
  pass the same grounding gate, `wrapUntrusted` and `INJECTION_GUARD` as a single review.
- NFR-8: **Verification deliverable.** The plan's verification produces a dated report in `docs/`
  with the measured numbers for the same demo PR:
  - **Cases:** "1 agent" (a single `{agentId}` review) and "3 agents" (one multi-run).
  - **Numbers per case:** elapsed time, tokens in / out, agents' cost and intent cost.
  - **Notes:** caching, the shared diff and intent preparation, and differences in answer length.

  The spec sets no expected ratio.
- NFR-9: a deterministic e2e flow on the seeded multi-run of demo PR #482 makes no model call. It
  opens PR #482, follows the "Latest multi-agent run" link (AC-132) and asserts the seeded
  results page (the title "Multi-Agent Review" and the seeded agents' names). The flow reaches the
  results page only through that link: flows can address only `{BASE}`
  (`e2e/lib/assert.ts:36-39`), and the results URL holds random repo and multi-run ids.
- NFR-10: **Hermetic unit tests** (no Docker, no network):
  - the matcher, covering AC-101…109, AC-115 and order independence (AC-103: the same findings in
    shuffled orders give the same groups);
  - the status derivation (AC-27), including the all-cancelled case.
- NFR-11: **Integration tests** (`*.it.test.ts`, Postgres):
  - the atomic insert of a multi-run with its agent runs (AC-2, AC-13);
  - the 409 response and the double-click race (AC-10, AC-11);
  - the cancel race (AC-19, AC-20, AC-124).
- NFR-12: **Parallelism and seed.**
  - A hermetic test checks parallelism with a mock model that holds every call until the test
    releases it. All agents must have started before any call is released (AC-15), so the
    wall-clock time is close to the longest agent, not the sum.
  - The e2e and manual checks use a seeded multi-run for PR #482 with `done` agent runs. The
    current seed has no `agent_runs`, so estimates (AC-34) show as "no history" unless such runs
    are seeded.
  - The demo multi-run is seeded only by the `pnpm db:seed` command. The seed routine that the
    integration tests reuse stays without it, because about 20 integration tests assert on the
    data of PR #482.
- NFR-13: **Every new read and write is scoped to the caller's workspace** (AC-7, AC-9, AC-26,
  AC-120, AC-121).
- NFR-14: **Every contract change appears identically in both vendored copies:**
  `server/src/vendor/shared` and `client/src/vendor/shared`.

## Notes for the planner

Lessons from the upstream retro and the forks (requirements.md §8), checked against this
repository where possible. They are guidance for the plan, not acceptance criteria.

- **Contract cascade.** A new required field on `Agent` (for example the estimates of AC-34)
  breaks `toAgentDto` (`server/src/modules/agents/helpers.ts:15`) and the client test fixtures.
  The plan must list every consumer of each changed contract (`Agent`, `RunRequest`,
  `MultiAgentRun` and related types) in both vendored copies, plus MCP's response types.
- **Id confusion.** The start response carries both `multi_run_id` and `pr_id`. Upstream's picker
  navigated with the wrong one. The results route and the toast link (AC-45, AC-63) are keyed by
  `multi_run_id`.
- **Order of work.** Contracts, DB schema and migration land first in one commit; parallel tracks
  do not touch them afterwards. The heaviest track, the results page, is split in two (for
  example columns and live status, then tabs, finding detail and the disagree block).
- **One rendering per piece.** Columns and Tabs render the same finding card, the same agent
  summary and the same disagree block (one instance each, used by both views). The finding card is
  the PR page's existing one, made shared (A-2); AC-94 and AC-95 hold as written. View, agent tab
  and trace live in the URL (AC-72, AC-88, AC-92).
- **Matcher constants.** The matching rule lives in one pure function with named constants, so
  a later threshold change touches one place. A fork had to lower a threshold from 0.3 to 0.15
  after its demo.
- **Seed.** Seed a multi-run (with `done` agent runs, findings and traces) for e2e and manual
  checks without model calls (NFR-9, NFR-12).
- **Kit `Dropdown` closes on every item click** (`client/src/vendor/ui/kit/Dropdown.tsx:12-15`).
  A checkbox picker that stays open (AC-51) therefore needs its own popover.
- **Kit `Drawer` does not close on Escape.** `client/src/vendor/ui/kit/Drawer.tsx` has no key
  handler, so keyboard closing (NFR-5) needs extra work.
- **RunTraceDrawer reuse.** It is mounted only from the PR detail view today, so the results page
  needs it at a location both routes can use (see "Current state and reuse").
- **Mockups are the layout source of truth.** One fork had to move a sidebar item back after
  implementation. Every UI step cites its mockup (Design references), and its "Done when"
  includes "compared with the mockup".
- **Cost of the reference run.** Upstream spent about $50 across 12 subagents. Keep the plan's
  tracks narrow.

## Inputs and provenance

| Source | Type | What it gave | Used in |
|---|---|---|---|
| Course requirements ("Multi-Agent Review і живі статуси", pasted by the user) | user text | picker, Configure run, `/review` + executor, `multi_agent_runs`, match groups, disagree block, Columns / Tabs, LiveLogStream / RunTraceDrawer reuse, the "1 vs 3" check | Goals, AC-1…116, NFR-8 |
| `specs/008-multi-agent-review/requirements.md` | user text | FR-A…G, NFRs, invariants, edge cases | AC, EC, NFR |
| Mockups 01–05 (`specs/008-multi-agent-review/design/`) | screenshot | layout and copy | AC-37, AC-52…58, AC-67…70, AC-80…116 |
| Answers to questions 1–16, follow-ups, Q-1…Q-4, proposal decisions | user answer | decisions log | everywhere |
| Coordinator's review of upstream `cf47df3` and forks for "did not flag" | researcher | note rule, expandable group | AC-107…110 |
| `server/src/modules/reviews/run-executor.ts:126-153`, `:268`, `:438-450` | code | sequential loop, grounding kept as a string, intent cost in the trace | AC-15, AC-30 |
| `server/src/modules/reviews/repository/run.repo.ts:94-111`, `:162-176` | code | cancel race, reaper with no error text | AC-19, AC-84 |
| `server/src/modules/reviews/routes.ts:34-54`, `:124-136`; `service.ts:62-73` | code | `/review` forms and rate limit; cancel and trace not workspace-scoped | AC-12, AC-14, AC-120 |
| `server/src/vendor/shared/contracts/observability.ts:23-86`; `server/src/db/schema/runs.ts:43-52` | code | contract and table stubs | Contracts |
| `RunReviewDropdown.tsx:52-82`; `client/src/vendor/ui/nav.ts:21-38`; `client/messages/en/runs.json:125` | code | current dropdown (lists disabled agents), nav groups, stale "via p-queue" copy | AC-38, AC-48, AC-52, AC-68 |
| `RunTraceDrawer/_components/TraceBody/TraceBody.tsx:58-73`; `reviewer-core/src/review/run.ts:211-214` | code | grounding badge; per-drop Live-log lines | D9 |
| `server/src/modules/pulls/routes.ts:373-389`; no memory module in `server/src/modules` | code | Reply and Learn feasibility (both rejected) | AC-98 |
| client INSIGHTS 2026-10-15, 2026-10-28; server INSIGHTS 2026-10-17 | code | polled `isError`; poll over SSE; `done` before the trace is stored | AC-76, AC-91 |
| requirements.md §0, §1, §4, §5, §6, §8 | user text | sources, current-state table, test strategy, invariants, edge cases, planner lessons | Sources, Current state and reuse, AC-121…127, EC-23…24, NFR-10…14, Notes for the planner |
| `server/src/modules/agents/helpers.ts:15`; `client/src/vendor/ui/kit/Dropdown.tsx:12-15`; `client/src/vendor/ui/kit/Drawer.tsx`; `server/src/db/seed*.ts`; `PrDetailView.tsx:22,166`; `server/src/modules/evals/routes.ts:58`; `mcp/src/adapters/http-api.ts:75-80` | code | `toAgentDto`; Dropdown closes on click; Drawer has no Escape handler; seed has no `agent_runs`; drawer mounted only on the PR page; eval-case route; MCP's use of `/review` | Current state and reuse, Notes for the planner |
| implementation-planner review of SPEC-008 with the user's decisions (2026-12-21) | user answer | recommendations 1–5, answers to Q1–Q9, code corrections | AC-7, AC-10, AC-18, AC-29, AC-32, AC-67, AC-76, AC-78, AC-101, AC-105, AC-107, AC-118, AC-128…137, NFR-5, NFR-9, NFR-12, DB schema, decisions log A-1…A-14 |
| Draft proposals P-20…P-23 (link placement and copy, "running" mark, link update after start, failure handling) | user answer | accepted | AC-132…137 |
| `e2e/lib/assert.ts:36-39` | code | flows can address only `{BASE}` | NFR-9 |
| `client/src/vendor/ui/primitives/Markdown.tsx:5-15`; `FindingCard.tsx:87,93`; `CommentCard.tsx:27`; `ContextDocPreview.tsx:40`; `ContextPreviewPanel.tsx:48`; `PreviewTab.tsx:28`; `ImportSkillForm.tsx:147` | code | current link policy and the screens that render Markdown | AC-118, AC-131 |
| `server/src/app.ts:120-130` | code | a request-schema failure is 422 `validation_error` | AC-128, errors table note |
| `server/src/modules/reviews/diff-loader.ts:19-29` | code | `git diff` falls back to `pr_files` | AC-18, EC-16 |
| `server/src/db/schema/reviews.ts:36` | code | `findings.end_line` is NOT NULL | AC-101, contracts |
| `PrDetailHeader.tsx:76-89`; mockup 01 | code, screenshot | header action row; the mockup shows no link to results | AC-132, Design references |
| `FindingCard.tsx:58-120`; `findings-severity/helpers.ts:31-33`; `ConfidenceNum.tsx:19` | code | the existing card already meets AC-94 and AC-95 | A-2 |

## Untrusted inputs

| Input | Comes from | Where it goes | Required handling |
|---|---|---|---|
| summary, finding title, rationale, suggestion, group notes | LLM output | UI, API | AC-118, AC-131; never fed into another agent's prompt (AC-22) |
| PR diff, PR body, PR title | GitHub | prompt (existing wrapping), UI | NFR-7, AC-118 |
| agent `description` | user | Configure run card | AC-118; not sent to other agents |
| error text (LLM, GitHub, key errors) | adapters | API, columns, toasts, SSE events, persisted Live log | AC-119, AC-122 |
| column summaries, group titles and notes | LLM output (derived) | UI, API | AC-118, AC-123 |
| `agentIds`, `:id`, `?trace=`, query parameters | client | API, UI | AC-3…9, AC-26, AC-89, AC-120, AC-128 |

## Decisions log

| ID | Decision (user) |
|---|---|
| D1 / Q2 | Extend `POST /pulls/:id/review` with `agentIds[]`; no new trigger route. No concurrency cap; MAX 8 agents. The `{all}` form also runs in parallel. |
| D2 / Q1 | Location-only matching: normalised path + overlapping inclusive ranges, transitive. Deterministic, no LLM. |
| D3 | The "Where agents disagree" block with "Show only conflicts" off **is** the match-groups view. |
| D4 | Learn **and** Reply to author are not shown. This deviates from the course list (Learn) and from mockup 05; it is the user's decision. |
| D5 | "did not flag" has no reason text and needs no LLM call. A flagged take's note is the title of the agent's most severe finding. Groups expand to the original findings. |
| D6 | The card teaser is `agents.description`. |
| D7 | The header copy reads "parallel fan-out"; "via worktrees" and "via p-queue" are dropped. |
| D8 | Total time = real elapsed time; intent cost is shown on its own; the "1 vs 3" numbers go to a dated report in `docs/` (NFR-8). |
| D9 | The grounding gate in the trace stays as it is: the "N/M passed" badge plus the Live-log lines `grounding dropped "<title>": <reason>`. This is the user's decision against adding a structured section. |
| D10 | Add a GLOBAL sidebar section with only "Multi-Agent Review". |
| D11 | Pickers list only enabled agents; the server rejects a disabled one. |
| D12 | Data rules decide content; the mockups decide layout. |
| Q3 | A multi-run needs at least 2 agents (server and UI). On the PR page, 1 selected agent runs a normal single review. |
| Q4 | After starting from the PR page, the user stays on the PR page and gets a toast with a link. Configure run navigates to the results. |
| Q5 | Estimates are fields of the agents list: the mean of the last 10 `done` runs on the current provider + model. |
| Q6 | The results page polls every 3 s; the live log lives only in RunTraceDrawer. |
| Q7 | Only per-agent cancel; Cancel all and Retry failed are non-goals. |
| Q8 | The selection is saved in `localStorage`; the default is all enabled agents. |
| Q-1 | Client routes as listed in "Client routes". |
| Q-2 | When every column is cancelled, the multi-run status is `failed`. |
| Q-3 | Column colour comes from a fixed palette by position; every agent uses the Cpu icon; no schema change. |
| Q-4 | "Select all" with more than 8 enabled agents selects the first 8 in list order. |
| P-1…P-15, P-19 | Accepted, including P-13 (workspace scoping of cancel and trace, AC-120). |
| P-16, P-17 | Rejected and listed as non-goals. |

### Not carried over from requirements.md (overridden)

| requirements.md item | Replaced by |
|---|---|
| Route `POST /pulls/:id/multi-agent-runs` (§3 "Routes") | `POST /pulls/:id/review` with `agentIds` (D1, AC-1) |
| FR-A4 "empty list → 400" | fewer than 2 agents → 400 `multi_run_too_few_agents` (Q3, AC-3) |
| FR-A4 "duplicates → 400 or dedupe" | always 400 `duplicate_agent_ids` (AC-5) |
| FR-C3 `total_duration` = max of column durations | `elapsed_ms` = real elapsed time (D8, AC-28) |
| FR-C4 "latest multi-run for the workspace" | non-goal (P-17) |
| FR-F4 Learn as a disabled placeholder | not shown (D4, AC-98) |
| §2 / FR-F4 Reply to author not shown | unchanged, now also recorded as D4 |
| FR-G3 "Architecture" row | dropped as a mockup artefact (D12, AC-106) |
| §6 optional `stale` flag | non-goal (P-16) |
| Q1–Q8 "[R] / відкрито" | answered; see the decisions log |

### Amendment 2026-12-21 (source: implementation-planner review + user decision)

| ID | Decision | Changed |
|---|---|---|
| A-1 | Recommendation 5: the PR page shows a "Latest multi-agent run" link to the newest multi-run of the PR (proposals P-20…P-23 accepted). The e2e flow reaches the results page through it. | AC-132…137, NFR-5, NFR-9, EC-25, EC-27 |
| A-2 | Recommendation 1: the Tabs view reuses the PR page's existing finding card, made shared, not a new results-only card. AC-94 and AC-95 hold as written. | Notes for the planner, Current state and reuse |
| A-3 | Recommendation 2: `intent_cost_usd` is stored on `multi_agent_runs` as soon as the intent resolves, not read from the trace. The AC-30 semantics (0 when reused, null when unknown) stay. | Logical DB schema |
| A-4 | Recommendation 3: the AC-118 link policy applies app-wide through the shared Markdown renderer. `mailto:` and relative links become plain text on the PR page and every other Markdown screen. | AC-118, AC-131 |
| A-5 | Recommendation 4: before the AC-10 check, a multi-run with every column terminal and `finished_at` null is settled, so a missed settle never blocks a PR until the next boot. | AC-10, AC-129, status diagram, EC-26 |
| A-6 | Q1: a non-uuid id in `agentIds` → 422 `validation_error`; a well-formed unknown or foreign id → 404. | AC-7, AC-128, errors table, EC-28 |
| A-7 | Q2: a deleted agent with no name in its trace → API `agent_name: null`; the client shows "Deleted agent". | AC-32, AC-130, contracts, EC-11 |
| A-8 | Q4: the agents of AC-78 are preselected through the shared saved selection (AC-62), not a new URL parameter. | AC-78 |
| A-9 | Q6: the server truncates both the take note and the group title to 120 characters. | AC-105, AC-107, contracts, EC-21 |
| A-10 | Q7: the demo multi-run is seeded only by the `pnpm db:seed` command, not by the seed routine that the integration tests reuse. | NFR-12 |
| A-11 | Q8: `cost_incomplete` is `true` whenever any column is `failed` or `cancelled`, because their cost is always null (literal reading). | AC-29 |
| A-12 | Q9: "Recent runs" sits in results row 1, left of the Columns \| Tabs switch; the "Live updates paused — retrying" banner sits under row 2. Neither is in the mockups. | AC-67, AC-76, Design references |
| A-13 | Q3 is superseded by A-4; Q5 is superseded by A-1. | — |
| A-14 | Planner corrections from code: a diff-load failure is reachable only when the `pr_files` read fails; the 400 codes of AC-3…AC-6 come from domain checks, while a request-schema failure is 422; `findings.end_line` is NOT NULL. | AC-18, EC-16, errors table note, AC-101, contracts |

### Amendment 2026-12-22 (source: plan-to-spec check + user decision)

| ID | Decision | Changed |
|---|---|---|
| A-15 | `agent_runs.finished_at` stores the moment each run became terminal. `ran_at + duration_ms` is not that moment: `duration_ms` starts only after the shared diff and intent preparation. | AC-129, Logical DB schema |
| A-16 | Deleting an agent run removes its column and settles the multi-run when nothing is running. | AC-2, AC-138, EC-29 |
| A-17 | With more than 8 enabled agents and no saved selection, the picker preselects the first 8. | AC-40 |
| A-18 | The tab of a deleted agent is addressed by `run_id`. | AC-92, Client routes |
| A-19 | A failed refetch keeps the last "Latest multi-agent run" link; only a list that never loaded hides it. | AC-137, EC-27 |

## Open questions

- none
