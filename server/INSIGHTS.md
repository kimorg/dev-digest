# server — insights

Append-only log of **non-obvious** things learned while working here — what you couldn't
guess from the code. Entries are added by the
[`engineering-insights`](../.claude/skills/engineering-insights/SKILL.md) skill (or by hand in
the same format).

- **Add, never rewrite.** Existing lines are never edited, reordered or deleted. A correction is
  a new dated entry whose Insight starts with `Supersedes: "<old title>"`.
- **No duplicates.** Check this file and [AGENTS.md](AGENTS.md) first; titles are unique.
- New entries go at the **end** of their section. A human may promote a stable insight to
  `AGENTS.md` → Gotchas.

Entry format:

```md
### YYYY-MM-DD — short specific title
**Context:** what you were doing · **Insight:** what turned out to be true ·
**Evidence:** `path/to/file.ts:42` · **Apply when:** trigger for reusing it
```

---

## What Works

_Approaches and solutions that worked and are worth repeating._

### 2026-10-18 — a synchronous model call of ~70 s is fine end to end: no client or server request timeout
**Context:** the conventions scan runs as one `POST /repos/:id/conventions/extract` request. ·
**Insight:** a real scan (OpenRouter `qwen/qwen3.7-flash`, 12 samples) took about 73 s and returned 200.
`apiFetch` sets no `AbortController` timeout and Fastify has no request timeout configured, so a
synchronous route is viable for a single model call. Each call bounds itself with `timeoutMs` on
`completeStructured`. Use a job only if the work must outlive the request or needs retries. ·
**Evidence:** `client/src/lib/api.ts`, `server/src/modules/conventions/constants.ts`
(`EXTRACTION_TIMEOUT_MS`) · **Apply when:** choosing between a sync route and a JobRunner job for one LLM call.

### 2026-12-03 — eval it-tests: wipe `eval_suite_runs` + `eval_cases` in `beforeEach`; per-route rate limits need `nodeEnv: 'development'`
**Context:** plan 009, T-10…T-21 (`evals-*.it.test.ts`). · **Insight:** the partial unique index "one run in progress
per agent" and the in-memory run-all queue are workspace-global, so a run left over from one test makes the next one
answer 409 / queue behind it — every eval suite clears both tables first. To test run-all / in-progress paths, map each
provider to its own `MockLLMProvider` (slow one with `delayMs`, fast one, and no key for a third). Per-route
`config.rateLimit` only exists once `@fastify/rate-limit` is registered, which `buildApp` skips under `NODE_ENV=test`:
boot a fresh app per test with `nodeEnv: 'development'`; requests to a missing id (404) still count toward the limit. ·
**Evidence:** `server/test/evals-runs.it.test.ts:81-83`, `server/test/helpers/evals.ts:85`,
`server/test/evals-rate-limit.it.test.ts:21,40` · **Apply when:** writing integration tests for eval runs or any
per-route rate limit.

### 2026-12-22 — it-tests with running or stale rows: insert them after `buildApp()`, and release held model calls before the next boot
**Context:** multi-agent run integration tests (SPEC-008) with several app instances on one DB. · **Insight:** every
`buildApp()` reaps all `running` runs and settles their multi-runs, so a fixture inserted before a boot, or a run still
held open by the mock LLM from an earlier test, changes state under the test. · **Evidence:** `server/src/app.ts:82`,
`server/test/multi-agent-runs.it.test.ts:129` · **Apply when:** a test needs a `running` or stale run, or boots a second app.

### 2026-12-22 — a test that runs seeded agents must override every LLM provider plus `github` and `secrets`
**Context:** starting several seeded agents in one integration test. · **Insight:** seeded agents use different
providers (some `openrouter`), so overriding only `openai` leaves the others on the real container, which reads keys
from `~/.devdigest/secrets.json`. Override all three providers, `github`, and `secrets: new MockSecretsProvider({})`. ·
**Evidence:** `server/test/multi-agent-runs.it.test.ts:118` · **Apply when:** a test starts reviews with seeded agents.

## What Doesn't Work

_Dead ends and anti-patterns — what was tried and why it failed. The most skipped section, and the most valuable._

### 2026-10-12 — "latest review" tests: rows from one multi-row insert share `created_at`
**Context:** making PR-list FINDINGS count only the latest review. · **Insight:** "latest review"
means `ORDER BY reviews.created_at DESC` with no tie-breaker: both the list's SCORE/FINDINGS and
`reviewsForPull` (the popover's source) work this way. `created_at` defaults to `now()`, which is
fixed for the whole transaction, so `insert(t.reviews).values([a, b])` gives both rows the same
timestamp, and which one is "latest" is undefined. Set `createdAt` explicitly in such fixtures. ·
**Evidence:** `server/test/reviews.it.test.ts:247`, `server/src/modules/pulls/routes.ts:130`,
`server/src/modules/reviews/repository/review.repo.ts:66` · **Apply when:** writing a test or
seed that relies on review/run ordering.

### 2026-10-14 — the "hermetic" unit lane still writes to the dev DB: `buildApp()` reaps runs on boot
**Context:** eval runs of the onion-architecture skill ran `routes-smoke.test.ts` in scratch copies. ·
**Insight:** `buildApp()` always awaits `ReviewService.reapStaleRuns()`, with no `NODE_ENV=test`
guard. That is an `UPDATE agent_runs SET status='failed' WHERE status='running'`. `loadConfig`
reads `.env` (`import 'dotenv/config'`), and `DATABASE_URL` defaults to the local dev DB. So any
unit test that builds the app (`routes-smoke.test.ts`, "No-DB route smoke tests") connects to a
running dev Postgres and fails every in-flight review run there. Without a DB it only logs
"stale-run reaping failed (non-fatal)". Don't run the unit lane while a review is running locally.
Don't rely on "unit = no DB" for anything that calls `buildApp()`; a guard or an injected DB would
fix it. · **Evidence:** `server/src/app.ts:79`, `server/src/platform/config.ts:1`,
`server/src/modules/reviews/repository/run.repo.ts:105`, `server/test/routes-smoke.test.ts:11` ·
**Apply when:** writing or running a test that calls `buildApp()`, or when local runs turn `failed` unexpectedly.

### 2026-10-17 — a run is marked `done` before its trace is written: polling status then GET `/runs/:id/trace` can 404
**Context:** a new L02 test passed alone but failed in the full `.it.test` lane. · **Insight:**
`runOneAgent` calls `completeAgentRun(status 'done')` and only then builds and saves the
`run_traces` row. So `waitForPrRuns` (and a client polling the run status) can return before the trace
exists, and `GET /runs/:id/trace` answers 404. Any slow work between the two calls widens the gap.
The first `container.tokenizer.count()` loads the tiktoken BPE ranks and made it fail under
parallel load. Do slow work before `completeAgentRun`, and in tests poll the trace itself until it
returns 200. · **Evidence:** `server/src/modules/reviews/run-executor.ts:258`,
`server/src/modules/reviews/run-executor.ts:270`, `server/src/modules/reviews/run-executor.ts:315`,
`server/test/reviews.it.test.ts` (`runAndTrace`) · **Apply when:** adding work to the success path
of a run, or writing a test or UI that reads a trace right after the run finishes.

### 2026-10-28 — PR file lists stop at 100: `getPullRequest` calls `pulls.listFiles` once with `per_page: 100`
**Context:** checking Smart Diff on this repo's PR #7 (105 files) in a real browser. · **Insight:** the
Files changed tab said "100 files" and `+8959 −86` while the header said 105 files and `+9062 −101`. The
GitHub adapter fetches one page of files with no pagination, `GET /pulls/:id` stores exactly that page in
`pr_files`, and everything built on `pr_files` (Smart Diff groups, intent, review prompts) silently misses
files 101+. Not fixed (pre-existing). · **Evidence:** `server/src/adapters/github/octokit.ts:79`,
`server/src/modules/pulls/routes.ts:228` · **Apply when:** a feature needs every changed file of a large
PR, or file/line totals disagree with `pull_requests.files_count`.

### 2026-11-03 — the seeded PR #482 can never show a real blast radius: the seed repo has no clone
**Context:** plan 005 Blast Radius, choosing a PR for the "≥ 2 callers + ≥ 1 endpoint" acceptance check. ·
**Insight:** `db:seed` inserts `acme/payments-api` with `clonePath: null`, so repo-intel has nothing to index and
`GET /pulls/:id/blast` for PR #482 always returns empty arrays with `degraded: true`. A resync job for that repo
fails too. Use a real imported (cloned and indexed, `GET /repos/:id/index-state` → `full`) repo for any repo-intel
demo or manual acceptance; the seed is only good for checking the degraded state. · **Evidence:**
`server/src/db/seed.ts:93` · **Apply when:** verifying any repo-intel-backed feature (blast radius, context) by hand
or in e2e.

### 2026-11-05 — `constants.ts` importing a type from `helpers.ts` is a new `domain-is-pure` violation, even with `import type`
**Context:** two `/run-plan` runs of one plan (enabled skill count on agent cards, throwaway worktrees) typed
`NO_SKILL_COUNTS` in `modules/agents/constants.ts` with a shape declared in `modules/agents/helpers.ts`. ·
**Insight:** dependency-cruiser puts `constants.ts` in the domain ring and `helpers.ts` outside it; a type-only import
still creates the edge, so both runs got the same CRITICAL from the deterministic checks (`run-plan.mjs checks` →
pr-self-review's `runDepcruise`). Typing the constant inline passes but duplicates the shape; the clean fix is the
shape in the module's `types.ts`, imported by constants, helpers and repository. · **Evidence:**
`.claude/skills/onion-architecture/SKILL.md:56` (ring 1 = `domain.ts`, `constants.ts`, `types.ts`),
`.claude/skills/pr-self-review/scripts/checks.mjs:57` · **Apply when:** a plan puts a shape in `helpers.ts` that a
constant in `constants.ts` needs.

### 2026-11-06 — delete-then-insert of a child list in a transaction still races: concurrent PUTs fail with 23505 → 500
**Context:** self-review finding on `PUT /agents/:id/context`. · **Insight:** under READ COMMITTED two
transactions both `DELETE` the old rows, and the second `INSERT` then collides on the `(agent_id, path)`
primary key. Six parallel `app.inject` PUTs gave three 500s. Fix: inside the transaction, first
`select … from agents where id and workspace_id … .for('no key update')` (enough to serialise writers per parent, and unlike FOR UPDATE it does not block FK checks of inserts into the parent's other child tables). It
moves the workspace check into the same transaction. · **Evidence:**
`server/src/modules/project-context/repository.ts` (`setAgentPaths`, `setSkillPaths`),
`server/test/project-context.it.test.ts` ("concurrent PUTs of one list …") · **Apply when:** a repository
replaces a whole child list (agent skills, context docs, any join table) by delete + insert.

### 2026-12-18 — `pnpm start` (`node dist/server.js`) cannot boot the API: run it with tsx (`pnpm run serve`)
**Context:** checking whether package scripts can replace the direct launches in `scripts/*.sh` (prod deploy prep). ·
**Insight:** `pnpm build` (tsc) succeeds, but (1) the `../reviewer-core` path alias widens the common root, so
the entry lands in `dist/server/src/server.js` — `dist/server.js` does not exist; (2) run from there, Node ESM stops
at `ERR_MODULE_NOT_FOUND … dist/server/src/db/schema/core`, because `src/db/schema*` imports are extensionless on
purpose (drizzle-kit); (3) tsc does not rewrite the `@devdigest/*` aliases either. CI and `scripts/e2e.sh` therefore
use `pnpm run serve` (`tsx src/server.ts`). A real production start needs a bundler (tsup/esbuild) or tsx in prod. ·
**Evidence:** `server/package.json` (`build`, `start`, `serve`), `server/tsconfig.json:21-26`, built to a scratch
`--outDir` and run with `node` · **Apply when:** deploying the API, or touching `build` / `start`.

## Codebase Patterns

_Conventions and architectural decisions (with the reason) that the code doesn't explain._

### 2026-10-07 — `server/package.json` is not actually skip-worktree
**Context:** reading TESTING.md while writing AGENTS.md. · **Insight:** TESTING.md says the file is
`skip-worktree`, but `git ls-files -v server/package.json` reports `H` (normal tracking). Edits
to it are committed like any other file. · **Apply when:** changing server scripts or deps.

### 2026-10-07 — the two `@devdigest/shared` copies have drifted
**Context:** comparing `server/src/vendor/shared` with `client/src/vendor/shared`. · **Insight:**
`adapters.ts` and `contracts/{eval-ci,knowledge,productionize,trace}.ts` differ (mostly doc
comments, not verified for type changes). · **Apply when:** touching any contract — diff both copies first.

### 2026-10-09 — reviews never use the working copy's git remote; clones are HTTPS + PAT
**Context:** checking whether switching this repo's `origin` to SSH breaks PR analysis. ·
**Insight:** PR data comes from Octokit (`GITHUB_TOKEN`); Repo Intel clones into its own
`cloneDir` with the token embedded in an https URL, and refresh always rebuilds
`https://github.com/<full_name>.git` — so an SSH URL entered in the UI only affects the first
clone (`withGitHubToken` leaves `git@…` untouched). · **Evidence:**
`server/src/modules/repos/service.ts:53`, `server/src/modules/repos/service.ts:121` ·
**Apply when:** changing git remotes/SSH setup, or debugging a private-repo clone that fails only on refresh.

### 2026-10-09 — persisted run traces are never re-parsed, so new `RunTrace` fields must be optional
**Context:** re-adding `cost_usd` to `RunStats` for the Run Cost Badge. · **Insight:**
`getRunTrace` returns the `run_traces.trace` JSONB cast `as RunTrace` (no Zod parse), so traces
written before a field existed reach the client without the key. Declare new trace fields
`.nullish()` (not `.nullable()`), and the UI must treat `undefined` as "no data". Run cost itself
is already computed by reviewer-core (`ReviewOutcome.costUsd`: OpenRouter `usage.cost`, else
`PriceBook`). The server only persists it, so no extra model call is needed. · **Evidence:**
`server/src/modules/reviews/repository/run.repo.ts:183`, `reviewer-core/src/review/run.ts:184` ·
**Apply when:** adding any field to `RunTrace`/`RunStats`, or surfacing run tokens/cost.

### 2026-10-17 — "latest run per agent" = latest `reviews` row per `(pr_id, agent_id)`; the rule is duplicated in the client
**Context:** making the PR-list FINDINGS column sum each agent's latest run. · **Insight:** only
a successful run writes a `reviews` row (`insertReview` on the success path). A failed or cancelled
run updates `agent_runs` only. So grouping `reviews` by agent gives the latest *successful* run
(the user chose this: a failed re-run keeps the agent's previous findings). Grouping `agent_runs`
would give a run with no findings. `reviews.agent_id` is nullable with no FK; legacy/seed rows with
null form one group. The same rule is re-implemented client-side for the hover popover
(`latestReviewPerAgent`). Change both, or the counts and the popover list stop matching. ·
**Evidence:** `server/src/modules/reviews/run-executor.ts:218`, `server/src/modules/reviews/run-executor.ts:296`,
`server/src/modules/pulls/routes.ts:143`, `client/src/components/findings-severity/helpers.ts:32` ·
**Apply when:** changing which reviews/runs the PR list's FINDINGS (or any per-agent aggregate) uses.

### 2026-10-17 — skills scaffolding is half-wired: links persist, but no run ever loads them
**Context:** writing the L02 Skills spec. · **Insight:** `GET|POST /agents/:id/skills` and the
`agent_skills` table work, but `runOneAgent` calls `reviewPullRequest` without `skills`, so linked
skills have no effect on a review. The link repository is not safe to build on as it is:
`setSkills` deletes then inserts without a transaction, `setSkills` and `linkSkill` never check that
the skill belongs to the agent's workspace (only the agent is checked), and `linkedSkills` does not
filter `skills.enabled`. Changing links neither bumps the agent version nor snapshots it. ·
**Evidence:** `server/src/modules/reviews/run-executor.ts:190`,
`server/src/modules/agents/repository.ts:192`, `server/src/modules/agents/repository.ts:229` ·
**Apply when:** implementing skills (spec `server/specs/003-skills.md`) or anything that reads agent↔skill links.

### 2026-10-17 — a seeded agent joins every "Run all" review and gets no `agent_versions` v1
**Context:** seeding Test Quality Reviewer. · **Insight:** `seed.ts` inserts `agents` rows
directly (not through `AgentsRepository.insert`), so seeded agents have no `agent_versions` v1
snapshot. A seeded `enabled: true` agent is picked by "Run all" (`listEnabled`), so every new
seeded agent adds one LLM call (time and cost) to every full review. Seeded skills get their v1
`skill_versions` row written by hand in the seed for the same reason. · **Evidence:**
`server/src/db/seed.ts:221`, `server/src/modules/reviews/service.ts:50` · **Apply when:** adding a
seeded agent or skill, or reading an agent's version history.

### 2026-10-17 — skills are now wired into runs; the link guards are in place
**Context:** implementing `server/specs/003-skills.md`. · **Insight:** Supersedes: "skills
scaffolding is half-wired: links persist, but no run ever loads them". `runOneAgent` now injects
`listEnabledSkillsForAgent` (linked AND `skills.enabled`, in `agent_skills.order`) as
`<skill name=… version=…>` blocks under `## Skills / rules`. `setSkills` is transactional, and both
link routes 404 on another workspace's skill. Links still do not bump the agent version. The trace's
`prompt_assembly.skill_refs` is the record of which skill versions a run used. · **Evidence:**
`server/src/modules/reviews/run-executor.ts:258`, `server/src/modules/agents/service.ts`
(`assertSkillsInWorkspace`) · **Apply when:** reasoning about what a run's prompt contained, or changing skill links.

### 2026-10-18 — a new module only passes the onion rules if its repository returns contract DTOs
**Context:** the PR self-review blocked `modules/skills`. Its `SkillService(container)` built its own
`SkillRepository`, the same legacy pattern `modules/agents` still uses (that one is in the depcruise
baseline, so it isn't reported). · **Insight:** the rules leave no place for row types in the port.
`ports.ts` may not import `db/rows`. A service may not import anything from `repository.ts`, not even
a type. A repository may import only `ports.ts`, `helpers.ts` and domain files from its module. So the
port has to be written in contract types. The repository maps rows to DTOs itself, through
`helpers.ts`, and implements the port. Input types (`NewSkill`, `SkillPatch`) live in `ports.ts`.
`wiring.ts` builds the service from `container.db`, and routes call the wiring function. A pure helper
that needs an adapter takes a plain function (`countPromptTokens(assembly, count)`), not the adapter's
type. · **Evidence:** `server/src/modules/skills/ports.ts`, `server/src/modules/skills/wiring.ts`,
`server/src/modules/reviews/helpers.ts:115` · **Apply when:** adding a module or a new service, or
when depcruise reports `application-no-repository` / `application-no-container`.

### 2026-10-18 — a module that needs another module's function gets it through a `types.ts` facade on the container
**Context:** the conventions module needed the Settings → Models choice (`resolveFeatureModel`). ·
**Insight:** importing `modules/settings/feature-models.ts` from `modules/conventions/wiring.ts` breaks
`no-cross-module-internals`, even from wiring. Only another module's `types.ts` may be imported. The fix
is a facade interface `FeatureModels` in `modules/settings/types.ts`. `container.featureModels` builds it,
because the container is composition and may import module code. Wiring then calls
`container.featureModels.resolve(ws, 'conventions')`. This is the same shape as `container.repoIntel`.
`depcruise` reported no new violations. · **Evidence:** `server/src/modules/settings/types.ts`,
`server/src/platform/container.ts:130`, `server/src/modules/conventions/wiring.ts` · **Apply when:** a new
module needs a capability that lives in another module's non-`types.ts` file.

### 2026-10-18 — `getConventionSamples` filters configs out; tests' `MockGitClient` returns `''`, not ENOENT
**Context:** building the conventions sampler. · **Insight:** the documented "conventions sample" excludes
lint and format configs. `JUNK_PATH_PATTERNS` drops `eslint`, `prettier`, `.config.` and others. So any
feature that wants configs must read them by path. `MockGitClient.readFile` returns `''` for an unknown
path instead of throwing, while the real adapter throws `ENOENT`. Code that reads optional files must
treat an empty string as "missing", or tests will see phantom files. In this repo's own clone the root
has no eslint/prettier/tsconfig (they live per package), so a real scan sent only the 12 ranked files. ·
**Evidence:** `server/src/modules/repo-intel/service.ts:713`, `server/src/adapters/mocks.ts:293`,
`server/src/modules/conventions/service.ts` (`collectSamples`) · **Apply when:** sampling repo files for a
model, or testing code that reads optional files through the git port.

### 2026-10-28 — PR intent is never generated on GET, and `container.prIntent` must stay one cached instance
**Context:** plan 002 Intent Layer. · **Insight:** the user explicitly excluded generating intent when
the PR Overview opens. `GET /pulls/:id/intent` calls `IntentService.get`, which only reads the stored
row and reports `stale` (fingerprint = title, body, head_sha, linked docs, provider + model). The model
is called only from `ensure()`, i.e. review-run start and `POST /pulls/:id/intent/recalculate`.
`ensure()` single-flights per PR through an in-memory `Map` on the service instance, so the container
getter caches the instance (`this._prIntent ??= …`). Building a fresh `IntentService` per request or
per run would silently allow duplicate model calls. · **Evidence:** `server/src/modules/intent/routes.ts:23`,
`server/src/modules/intent/service.ts:43`, `server/src/platform/container.ts:129` · **Apply when:**
changing intent triggers, adding a caller of intent, or refactoring the container getters.

### 2026-10-28 — types shared by `domain.ts` and `ports.ts` go in the module's `types.ts`
**Context:** plan 003 Smart Diff, `buildSmartDiff` (domain) and the `SmartDiffStore` port both need
`SmartDiffSourceFile` / `ReviewHead` / `FindingAnchor`. · **Insight:** `domain.ts` is ring 1 and may not
import `ports.ts` (ring 2, depcruise `domain-is-pure`). Declare the plain shapes in the module's
`types.ts` (domain ring) and let `ports.ts` import them from there. The depcruise `--ignore-known`
comparison reported 0 new violations with this layout. · **Evidence:** `server/src/modules/smart-diff/types.ts`,
`server/src/modules/smart-diff/ports.ts:1`, `server/src/modules/smart-diff/domain.ts` · **Apply when:**
a pure domain function and a port in the same module need the same input type.

### 2026-11-03 — blast radius is a 1-hop read: `BFS_DEPTH` drives only `getCriticalPaths`
**Context:** plan 005 Blast Radius; the brief said both `MAX_CALLERS_PER_SYMBOL` and `BFS_DEPTH` limit the blast
map. · **Insight:** `getBlastRadius` returns only direct references of the changed symbols; `BFS_DEPTH` is read
only in `getCriticalPaths`. Before plan 005 the facade also applied `MAX_CALLERS_PER_SYMBOL` to the whole caller
list (one global `slice`) and tagged every fallback `no_data`; S2 made the cap per `viaSymbol` and the reasons
honest (`flag_off`, `index_failed`, `index_partial` with data). `repo_too_large` is still never produced. ·
**Evidence:** `server/src/modules/repo-intel/service.ts:392` (per-symbol cap), `:686` (`BFS_DEPTH`),
`server/test/repo-intel-blast.test.ts` · **Apply when:** a feature promises "depth N" impact, or reads
`degraded`/`reason` from the repo-intel facade.

### 2026-11-03 — `POST /repos/:id/resync` answers 202 even when no job was enqueued
**Context:** plan 005, the Resync button on the Blast radius card. · **Insight:** the route swallows enqueue
errors and still returns 202, with `{ status: 'accepted', degraded: true, reason: 'no_handler' }` instead of
`{ status: 'accepted', jobId }`. A caller that treats 202 as "queued" will lie to the user; check `degraded` /
`jobId` in the body. · **Evidence:** `server/src/modules/repo-intel/routes.ts:47-63` · **Apply when:** calling
resync from the UI, MCP or a script and reporting the outcome.

### 2026-11-03 — `GET /repos/:id/index-state` without a row returns a placeholder: `lastIndexedSha: ''`, epoch `updatedAt`
**Context:** plan 005 S7, detecting that a resync finished. · **Insight:** the status enum has no "running" value,
so completion is detected by `lastIndexedSha` / `updatedAt` changing from the value captured at click time. For a
never-indexed repo the facade returns a synthetic `degraded` state with `lastIndexedSha: ''` and
`updatedAt: new Date(0)`, so the first real index row always counts as "advanced". Don't treat `status` as a
progress signal. · **Evidence:** `server/src/modules/repo-intel/service.ts:192-205`,
`client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadiusCard/helpers.ts:51` ·
**Apply when:** polling index-state to know when an index or resync job completed.

### 2026-11-06 — a clone doc read has three outcomes besides ok: `missing` (404), `too_large`, and `unsafe` (422)
**Context:** plan 006 S5/S7, reading project-context docs from a repo clone. · **Insight:** the plan said
"symlink → missing", but the spec wants a symlinked or outside-the-clone `?path=` to answer 422
`invalid_context_path`, while a vanished file answers 404 `context_doc_not_found`. Folding symlinks into
`missing` makes those two indistinguishable, so `CloneDocSource.read` returns a separate `unsafe` status; the
file endpoint maps it to 422, and the scan and the review run treat it like `missing` (skip). · **Evidence:**
`server/src/modules/project-context/infrastructure/clone-doc-source.ts:56,63,66`,
`server/src/modules/project-context/service.ts:69,147,212` · **Apply when:** adding another reader of clone files
whose API must tell "not there" from "not allowed".

### 2026-11-10 — "latest run per agent" now lives once per vendored copy: `pickLatestPerAgent` in `@devdigest/shared`
**Context:** plan 008 (PR brief) R2. · **Insight:** Supersedes: "\"latest run per agent\" = latest `reviews` row per
`(pr_id, agent_id)`; the rule is duplicated in the client". The grouping rule (first item per agent from a newest-first
list; null/undefined agent = one group) moved to `vendor/shared/rules/latest-per-agent.ts`, byte-identical in
`server/src/vendor/shared` and `client/src/vendor/shared` — the first non-contract file in the shared kernel. Server
callers: `pulls/routes.ts` (PR-list loop), `smart-diff/domain.ts:20`, `brief/domain.ts`; client: `src/lib/latest-review.ts`.
Change the rule in both vendored copies, not in a caller. · **Evidence:** `server/src/vendor/shared/rules/latest-per-agent.ts`,
`server/test/latest-per-agent.test.ts` · **Apply when:** changing which run per agent counts anywhere.

### 2026-11-10 — `parseFileRef` (`file_refs` grammar) is hand-copied in server and client and already drifted once
**Context:** plan 008 /run-plan, architecture finding A1. · **Insight:** the brief's `file_refs` grammar (`path`,
`path:N`, `path:N-M`) is parsed by two copies: server `brief/domain.ts` (grounding: a ref is kept only when
`parseFileRef(ref).path` is an allowed path) and client `OverviewTab/helpers.ts` (links). The server copy first used
`/^(.*):(\d+)$/`, so `src/a.ts:12-18` became the whole path and grounding silently dropped valid range refs — and a
risk whose refs were all ranges. The copies are now identical (trim, same regex, `m?.[1] || trimmed` fallback, line ≥ 1
else null; `":12"` → line 12, accepted by the user). Moving it to `vendor/shared/rules/file-ref.ts` is an accepted open
item. Until then, change both bodies together. · **Evidence:** `server/src/modules/brief/domain.ts:85-95`,
`client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/helpers.ts:3-12`, `server/test/brief-domain.test.ts` ·
**Apply when:** touching brief grounding, the `file_refs` format or the Overview brief links.

### 2026-12-03 — cross-module cleanup in one transaction: owner repo takes a `beforeDelete(tx)` hook, the other module exposes a facade with an opaque `tx`
**Context:** plan 009, architecture finding A2 (agent delete must remove its eval cases, AC-129). · **Insight:** writing
`.delete(t.evalCases)` inside `agents/repository.ts` put evals' ownership rule in the agents module (WARNING). The fix
that passed review: `EvalOwnerCleanup.deleteForOwner(ws, kind, id, tx?)` in `evals/types.ts`, implemented by an evals
repository, cached on the container; `AgentsRepository.deleteById(ws, id, beforeDelete?)` calls the hook inside its own
transaction. `tx` is typed `unknown` so neither the facade nor agents imports Drizzle types. In a legacy service that
already takes `Container`, pass the facade as an explicit constructor option — a new `this.container.x` read was flagged
(KNOWN-EXTENDED) because the depcruise baseline pair hides it. · **Evidence:** `server/src/modules/agents/repository.ts:81-84`,
`server/src/modules/agents/service.ts:59,81`, `server/src/modules/evals/types.ts:126`, `server/src/platform/container.ts:178` ·
**Apply when:** one module's delete must also delete another module's rows atomically.

### 2026-12-18 — `API_HOST` / `WEB_HOST` are required by `loadConfig`: every test, CI job and old `.env` needs them
**Context:** removing hard-coded `http://localhost` (prod deploy). · **Insight:** there is deliberately no default
host in code: `apiOrigin = ${API_HOST}:${API_PORT}`, CORS `webOrigin = ${WEB_HOST}:${WEB_PORT}`; a missing or
non-bare host (`localhost`, `http://x:3001`, `http://x/api`) throws `Invalid server environment (server/.env): …`
at `loadConfig`. Every test that builds the app reads `process.env`, so CI's `server-unit.yml` /
`server-integration.yml` set both at workflow level (CI has no `server/.env`), and a local `.env` created before
2026-12-18 lacks them — `scripts/dev.sh` backfills them from `.env.example`, a bare `pnpm dev` does not. ·
**Evidence:** `server/src/platform/config.ts` (`HostUrl`), `server/test/config.test.ts`, `scripts/dev.sh`
(`backfill_env`) · **Apply when:** adding a URL to the config, a new CI job or a test that calls `loadConfig`, or the
API dies at boot with "API_HOST is required".

### 2026-12-19 — Tests get `API_HOST` / `WEB_HOST` from the vitest setup file, not from CI workflow `env`
**Context:** removing the hard-coded `localhost` env blocks from `server-unit.yml` / `server-integration.yml`. ·
**Insight:** Supersedes: "`API_HOST` / `WEB_HOST` are required by `loadConfig`: every test, CI job and old `.env` needs
them" — for tests only. `test/setup-env.ts` (vitest `setupFiles`) sets both with `??=`, so `pnpm test` works with no
`server/.env` (CI, fresh clone) and the server workflows declare nothing. It runs before any test imports
`config.ts`, and `dotenv` never overrides a set var, so in tests a local `.env`'s hosts are ignored unless the shell
exports them — harmless, tests never reach those hosts. The e2e job still sets them: there they are the real address
of the processes it starts on the runner. · **Evidence:** `server/test/setup-env.ts`, `server/vitest.config.ts`
(`setupFiles`); unit lane 333/333 green with `.env` moved away and `env -u API_HOST -u WEB_HOST` · **Apply when:**
a new required env var breaks tests or tempts a CI-only `env:` block — add a test default there instead.

## Tool & Library Notes

_Quirks of dependencies, tools, CLIs and the environment._

### 2026-10-07 — a body-less POST reaches the Zod validator as `null`, not `undefined`
**Context:** moving `POST /pulls/:id/review` from `RunRequest.parse(req.body ?? {})` to `schema.body`.
· **Insight:** Fastify passes `null` for a missing body, so `Schema.default({})` still fails
("Expected object, received null"); use `Schema.nullish().transform((b) => b ?? {})`. ·
**Apply when:** giving an "empty body is OK" route a `schema.body`.

### 2026-10-09 — `pnpm db:migrate` prints a Postgres NOTICE that looks like an error
**Context:** applying migration `0010` (agent_runs.cost_usd). · **Insight:** `runMigrations`
runs `CREATE EXTENSION IF NOT EXISTS vector` first. postgres.js logs the resulting NOTICE as an
object dump ending in `routine: 'transformCreateStmt'`. It is harmless: success is the
`✓ migrations applied` line after it. · **Evidence:** `server/src/db/migrate.ts:23` ·
**Apply when:** `db:migrate` output looks like a stack/error object — check for the ✓ line before debugging.

### 2026-10-13 — dependency-cruiser path rules must match pnpm's `.pnpm/` layout
**Context:** writing and running the onion-architecture import rules against `server/src`. ·
**Insight:** under pnpm, npm imports resolve to `node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/…`,
so a `to.path` like `^node_modules/drizzle-orm/` matches nothing and the rule passes without
reporting anything. Use `(^|/)node_modules/<pkg>/`. Running `pnpm exec depcruise ../reviewer-core/src`
from `server/` resolves `@devdigest/shared` through the server's tsconfig alias to
`src/vendor/shared/index.ts`, so exempt that path in reviewer-core rules. `tsPreCompilationDeps: true`
is needed for `dependencyTypesNot: ['type-only']` to see `import type`. · **Evidence:**
`.claude/skills/onion-architecture/references/enforcement.md` (configs verified: 16 server
violations, reviewer-core clean) · **Apply when:** writing any dependency-cruiser rule for server or reviewer-core.

### 2026-10-15 — a dependency-cruiser baseline matches `from → to` file pairs, not usages
**Context:** adding a baseline workflow to the onion-architecture skill (v2.0.0). · **Insight:**
`depcruise src --config X --output-type baseline --output-to known.json` (`depcruise-baseline` is the
deprecated alias), then `--ignore-known known.json`, hides every violation whose `{from, to, rule}`
is already listed. A new forbidden usage on a known edge, such as one more `this.container.x` read in a
legacy service that already imports the container, is therefore invisible. Paths must also match
exactly: a scratch copy with a symlinked `node_modules` resolves npm targets to different paths, so known
drizzle edges reappear there as "new". Build the baseline and the comparison from the same checkout
layout. · **Evidence:** a `known.json` entry is `{type, from, to, unresolvedTo, dependencyTypes, rule}`;
on `server/src` it lists 27 known and gives 0 new against the same tree, and 20 instead of 15 on a
symlinked copy · **Apply when:** using `--ignore-known` to judge whether a change added violations.

### 2026-10-17 — fflate `unzipSync` with `filter: () => false` lists a zip without inflating anything
**Context:** writing the zip-bomb-safe skill importer. · **Insight:** `unzipSync(bytes, { filter })`
calls `filter` once per entry with `{ name, size, originalSize, compression }` read from the
central directory, and decompresses only the entries it returns `true` for. A first pass that
returns `false` therefore gives the whole listing (names + **declared** uncompressed sizes) at no
inflate cost. A second pass inflates just the wanted entry. `originalSize` is what the archive
claims, so re-check the inflated byte length too. A non-zip input throws, so catch and map it to a
422. · **Evidence:** `server/src/modules/skills/import.ts:66`, `server/src/modules/skills/import.ts:100`,
`server/test/skills-import.test.ts` (zip-bomb case) · **Apply when:** reading any uploaded archive.

### 2026-10-18 — `pnpm db:generate` hangs silently when a change drops a column and adds others in the same table
**Context:** migration `0012_conventions_extractor` (dropped `conventions.accepted` and added `status` plus 6
other columns). · **Insight:** drizzle-kit asks "created or renamed from another column?" once for every new
column in that table. Without a TTY (agent shell) the command just sits there until it times out. Nothing
is written. Run it under a pseudo-terminal and press Enter once per prompt. The first option is
"create column".
`(sleep 20; for i in $(seq 1 12); do printf '\r'; sleep 3; done) | script -qec "pnpm db:generate --name X" /dev/null`.
Check the generated SQL afterwards for `ADD COLUMN` and no `RENAME`. · **Evidence:**
`server/src/db/migrations/0012_conventions_extractor.sql` · **Apply when:** a schema change removes a column
while adding columns to the same table (or renames one).

### 2026-10-27 — `pnpm typecheck` now covers `server/test/**` via `tsconfig.test.json`
**Context:** plan `docs/plans/001-typecheck-tests.md` · **Insight:** Supersedes: "`pnpm typecheck`
never sees `server/test/**`; vitest runs tests without type checking". `typecheck` (server and
reviewer-core) now runs `tsc --noEmit -p tsconfig.test.json` (extends `tsconfig.json`, adds
`test/**/*.ts`); turning it on surfaced 13 latent errors in `server/test` and 1 in
`reviewer-core/test`, all fixed in test code only. `build` and dependency-cruiser stay on
`tsconfig.json` (src only) — widening its `include` would make `build` emit tests into `dist/`.
The pr-self-review typecheck, `implementer-verify` and `test-writer-verify` pick
`tsconfig.test.json` when it exists, else `tsconfig.json`. A tsconfig placed **outside** the
package fails with `TS2688: Cannot find type definition file for 'node'` (`types` resolve from
the config's directory) — keep ad-hoc configs inside the package ·
**Evidence:** `server/tsconfig.test.json`, `server/package.json:10`, `reviewer-core/package.json:8`,
`.claude/skills/pr-self-review/scripts/checks.mjs` (`runTypecheck`), `.claude/hooks/implementer-verify.mjs`,
`.claude/hooks/test-writer-verify.mjs` · **Apply when:** adding a test-only directory or a new
tsc invocation in a script/hook — point it at `tsconfig.test.json`, not `tsconfig.json`.

### 2026-10-28 — `MockLLMProvider` reuses the `structured` fixture for every schema, so a run's intent step fails soft in tests
**Context:** plan 002, review runs now make an extra structured call (`schemaName: 'Intent'`) before the
agent call. · **Insight:** the mock returns `structuredBySchema[schemaName] ?? structured`, so a test that
sets only the review fixture feeds that review JSON to the `Intent` schema. The parse fails, the run
logs "intent unavailable" and continues without intent, so the test passes while no intent reached the
prompt. A test that wants intent in the run must pass `structuredBySchema: { Intent: … }`. ·
**Evidence:** `server/src/adapters/mocks.ts:91`, `server/test/reviews.it.test.ts` · **Apply when:**
writing a run test that asserts on intent, the scope filter, or `MockLLMProvider.calls` counts.

### 2026-10-28 — regenerating an uncommitted migration that is already applied locally needs a manual local rollback, run from the main thread
**Context:** plan 002 Revision 3 removed a column from the not-yet-committed `0015`. · **Insight:**
the clean path is: `git checkout -- server/src/db/migrations/meta/_journal.json`, delete the untracked
`0015_*.sql` and `meta/0015_snapshot.json`, then `pnpm db:generate --name …` (no hand-editing). The local
dev DB still has the old columns and a `drizzle.__drizzle_migrations` row for the old `0015`, so
`db:migrate` would skip the new file. Drop the old columns and delete that row in one transaction, then
`pnpm db:migrate` applies the regenerated file (verified: new row id 20). The `implementer-guard` hook
blocks the implementer from `git checkout` and any shell command touching `src/db/migrations`, so these
steps run in the main thread with the user's OK. · **Evidence:** `server/src/db/migrations/0015_pr_intent_fingerprint.sql`,
`server/src/db/migrations/meta/_journal.json` · **Apply when:** changing a schema whose generated migration
is uncommitted but already migrated locally.

### 2026-11-06 — drizzle-orm 0.38.4 `check()` works and `db:generate` emits the CHECK constraints
**Context:** plan 006 S3, the first table-level CHECKs in the schema. · **Insight:** `check(name, sql\`…\`)` from
`drizzle-orm/pg-core` in the table's extra-config callback is supported in 0.38.4; `pnpm db:generate` writes
`CONSTRAINT "<name>" CHECK (…)` into `CREATE TABLE`, so no hand-written SQL is needed for enum-like text columns or
`>= 0` guards. · **Evidence:** `server/src/db/schema/context.ts:150-155`,
`server/src/db/migrations/0016_add_project_context.sql:6,17-18` · **Apply when:** a column needs a DB-level value
constraint.

### 2026-11-06 — `@fastify/rate-limit` rejects with a plain `statusCode: 429` object, which the error handler turned into `internal_error`
**Context:** plan 006 S7, per-route rescan limit with the spec's `rate_limited` code. · **Insight:** the plugin's
error is not an `AppError`, so the shared handler fell through to its generic 500/`internal_error` branch; it
needs an explicit `statusCode === 429` branch that sends `{ error: { code: 'rate_limited' } }`. Rate limiting is off
under `NODE_ENV=test`, so a test of it must build the app with `nodeEnv: 'development'` (it lane only). ·
**Evidence:** `server/src/app.ts:164-167`; T-22 in `server/test/project-context.it.test.ts` · **Apply when:** adding
`config.rateLimit` to a route or any plugin that throws non-`AppError` errors.

### 2026-11-10 — `MockLLMProvider` throws a plain `Error` when its fixture fails the schema — that is the "invalid model output" test seam
**Context:** plan 008 T-5, AC-13 (bad model output → 502, no row stored). · **Insight:** `completeStructured` in the
mock validates the fixture against the requested schema and throws `new Error('MockLLMProvider fixture failed schema…')`.
A service that wraps model failures (the brief service throws `ExternalServiceError`) turns it into 502
`external_service_error`, so an integration test gets "invalid model output" just by passing a fixture that
fails the schema; no custom provider is needed. · **Evidence:** `server/src/adapters/mocks.ts:95`,
`server/src/modules/brief/service.ts:80`, `server/test/brief.it.test.ts` · **Apply when:** testing a model-output
validation failure path.

### 2026-12-03 — postgres-js 23505 carries the index name in `constraint_name` (or `cause.constraint_name`)
**Context:** plan 009, mapping each partial unique index (run in progress, active case name, single-case run) to its
own 409. · **Insight:** a unique violation from postgres-js exposes the violated index as `constraint_name`; through
Drizzle it may sit on `err.cause`. Reading both lets one insert map several partial unique indexes to distinct domain
errors instead of a check-then-insert race. Verified by the 409 cases of T-10/T-13 passing. ·
**Evidence:** `server/src/modules/evals/helpers.ts:77-85` (`uniqueViolationOf`) · **Apply when:** a 23505 must become a
specific domain error, or a table has more than one unique index.

### 2026-12-18 — Zod `.refine()` still runs after a failed `.url()`: guard `new URL` with `URL.canParse`
See `mcp/INSIGHTS.md` → "Zod `.refine()` still runs after a failed `.url()`: guard `new URL` with `URL.canParse`".

### 2026-12-19 — Browsers drop the default port from `Origin`; `@fastify/cors` compares strings exactly
**Context:** prod-readiness of the env-composed CORS origin. · **Insight:** `https://app` + `WEB_PORT=443` composed as
a template gave `https://app:443`, while the browser sends `Origin: https://app` — every UI request would fail CORS.
It never shows in dev, CI or worktrees: their ports (3000, 3100, 30x0) are non-default, so both strings carry the port.
Compose origins with `new URL(host)` + `url.port = port` + `url.origin`, which drops 443/80 for their scheme. ·
**Evidence:** `server/src/platform/config.ts` (`originOf`), `server/src/app.ts:94`, preflight case in
`server/test/routes-smoke.test.ts` (fails with the template) · **Apply when:** building any origin or allowlist entry
from host + port.

## Recurring Errors & Fixes

_An error that keeps coming back — quote its text — and the fix._

### 2026-11-11 — OpenRouter 402 "can only afford N" on conventions / intent / brief calls
See `reviewer-core/INSIGHTS.md` → "OpenRouter 402 "You requested up to 65536 tokens, but can only afford N" = no `max_tokens`, even with BYOK".

### 2026-12-03 — the full `.it.test` lane can report "18 skipped" and still exit green
**Context:** plan 009 verification fixes, running `pnpm exec vitest run .it.test` with `devdigest-postgres` up. ·
**Insight:** one full run printed `Test Files 2 passed | 18 skipped`, with no failure. The same files passed when run
alone, and a re-run of the full lane passed all 20 files. Every `*.it.test.ts` gates on `dockerAvailable()`, which runs
`docker info` with a 5 s timeout. The likely cause is that check timing out under the parallel load, so whole files skip
silently. Always read the skipped count. Re-run when files skip while Docker is up, and never accept a green run that has
skipped integration files as proof. · **Evidence:** `server/test/helpers/pg.ts:23-27` · **Apply when:** an integration
run shows skipped files although `docker ps` lists running containers.

### 2026-12-22 — "[vitest-worker]: Timeout calling "fetch"" fails whole suite files on an overloaded machine
**Context:** unit and integration lanes run while other agents were testing in parallel (load average 45–50). ·
**Insight:** 8 of 39 unit files failed to load with this error while every loaded test passed; the same overload made
`reviews.it.test.ts` hit the 5 s `waitForRunTrace` poll ("trace of run … was never written"). Both passed when re-run
alone. · **Evidence:** `server/test/helpers/runs.ts` (`waitForRunTrace`) · **Apply when:** suites fail to load or a trace
poll times out: check the load and re-run the lane alone before suspecting the change.

### 2026-12-28 — `brief.it` "two parallel POSTs" got different `generated_at`: `Promise.all` of injects does not guarantee overlap
**Context:** the test failed once in the full integration lane and passed 3 of 3 alone. · **Insight:** `BriefService` only
joins a generation that is still running; with an instant mock model the first request can finish before the second
arrives. Hold the model with `MockLLMProvider`'s `holdBySchema` and release it only after a spy on the service method
saw both calls. · **Evidence:** `server/test/brief.it.test.ts:189`, `server/src/modules/brief/service.ts:53` ·
**Apply when:** testing any in-flight de-duplication or concurrency rule through `app.inject`.

## Session Notes

_One dated line per session that added entries: `- YYYY-MM-DD — task: titles added`._

- 2026-10-09 — SSH remote switch + demo review PR: reviews never use the working copy's git remote; clones are HTTPS + PAT
- 2026-10-09 — Run Cost Badge: persisted run traces are never re-parsed, so new `RunTrace` fields must be optional, `pnpm db:migrate` prints a Postgres NOTICE that looks like an error

- 2026-10-12 — PR-list FINDINGS latest review only: "latest review" tests: rows from one multi-row insert share `created_at`

- 2026-10-13 — onion-architecture skill: dependency-cruiser path rules must match pnpm's `.pnpm/` layout
- 2026-10-14 — onion-architecture eval runs: the "hermetic" unit lane still writes to the dev DB: `buildApp()` reaps runs on boot
- 2026-10-15 — onion-architecture skill v2.0.0: a dependency-cruiser baseline matches `from → to` file pairs, not usages
- 2026-10-17 — PR-list FINDINGS per agent: "latest run per agent" = latest `reviews` row per `(pr_id, agent_id)`; the rule is duplicated in the client
- 2026-10-17 — L02 Skills spec + Test Quality Reviewer seed: skills scaffolding is half-wired: links persist, but no run ever loads them, a seeded agent joins every "Run all" review and gets no `agent_versions` v1
- 2026-10-17 — L02 Skills server implementation: a run is marked `done` before its trace is written: polling status then GET `/runs/:id/trace` can 404, skills are now wired into runs; the link guards are in place, fflate `unzipSync` with `filter: () => false` lists a zip without inflating anything
- 2026-10-18 — fix depcruise CRITICALs in skills/reviews: a new module only passes the onion rules if its repository returns contract DTOs
- 2026-10-18 — L02 Conventions Extractor: a synchronous model call of ~70 s is fine end to end: no client or server request timeout, a module that needs another module's function gets it through a `types.ts` facade on the container, `getConventionSamples` filters configs out; tests' `MockGitClient` returns `''`, not ENOENT, `pnpm db:generate` hangs silently when a change drops a column and adds others in the same table
- 2026-10-27 — plan 001 typecheck of tests: `pnpm typecheck` now covers `server/test/**` via `tsconfig.test.json`
- 2026-10-28 — plan 002 Intent Layer: PR intent is never generated on GET, and `container.prIntent` must stay one cached instance, `MockLLMProvider` reuses the `structured` fixture for every schema, so a run's intent step fails soft in tests
- 2026-10-28 — plan 002 Revision 3 (drop risk areas): regenerating an uncommitted migration that is already applied locally needs a manual local rollback, run from the main thread
- 2026-10-28 — plan 003 Smart Diff: PR file lists stop at 100: `getPullRequest` calls `pulls.listFiles` once with `per_page: 100`, types shared by `domain.ts` and `ports.ts` go in the module's `types.ts`
- 2026-11-03 — plan 005 Blast Radius: the seeded PR #482 can never show a real blast radius: the seed repo has no clone, blast radius is a 1-hop read: `BFS_DEPTH` drives only `getCriticalPaths`, `POST /repos/:id/resync` answers 202 even when no job was enqueued, `GET /repos/:id/index-state` without a row returns a placeholder: `lastIndexedSha: ''`, epoch `updatedAt`
- 2026-11-05 — /run-plan e2e runs (enabled skill count, throwaway worktrees): `constants.ts` importing a type from `helpers.ts` is a new `domain-is-pure` violation, even with `import type`
- 2026-11-06 — plan 006 Project Context (/run-plan): a clone doc read has three outcomes besides ok, drizzle-orm 0.38.4 `check()` works, `@fastify/rate-limit` rejects with a plain 429 object, trace `tokens.specs` counts the wrapped slot (open question)
- 2026-11-06 — self-review fixes (context paths): delete-then-insert of a child list in a transaction still races: concurrent PUTs fail with 23505 → 500
- 2026-11-10 — plan 008 PR brief (/run-plan, resumed): "latest run per agent" now lives once per vendored copy, `parseFileRef` is hand-copied in server and client and already drifted once, `MockLLMProvider` throws a plain `Error` when its fixture fails the schema
- 2026-11-11 — OpenRouter 402 on conventions Re-scan with BYOK: pointer "OpenRouter 402 "can only afford N" on conventions / intent / brief calls"
- 2026-12-03 — plan 009 eval pipeline (/run-plan): eval it-tests: wipe `eval_suite_runs` + `eval_cases` in `beforeEach`; per-route rate limits need `nodeEnv: 'development'`, cross-module cleanup in one transaction: owner repo takes a `beforeDelete(tx)` hook, the other module exposes a facade with an opaque `tx`, postgres-js 23505 carries the index name in `constraint_name` (or `cause.constraint_name`)
- 2026-12-03 — plan 009 verification fixes (AC-101, T-13, db:generate/db:seed): the full `.it.test` lane can report "18 skipped" and still exit green
- 2026-12-18 — host from env, no hard-coded localhost: `API_HOST` / `WEB_HOST` are required by `loadConfig`: every test, CI job and old `.env` needs them, Zod `.refine()` still runs after a failed `.url()`: guard `new URL` with `URL.canParse`
- 2026-12-18 — package scripts as the one launch path (`pnpm dev` / `serve`): `pnpm start` (`node dist/server.js`) cannot boot the API: run it with tsx (`pnpm run serve`)
- 2026-12-19 — test host defaults instead of CI env: Tests get `API_HOST` / `WEB_HOST` from the vitest setup file, not from CI workflow `env`
- 2026-12-19 — CORS origin on 443/80: Browsers drop the default port from `Origin`; `@fastify/cors` compares strings exactly
- 2026-12-22 — plan 010 multi-agent review: it-tests with running or stale rows: insert them after `buildApp()`, and release held model calls before the next boot, a test that runs seeded agents must override every LLM provider plus `github` and `secrets`, "[vitest-worker]: Timeout calling "fetch"" fails whole suite files on an overloaded machine
- 2026-12-28 — self-review warnings of plan 010: `brief.it` "two parallel POSTs" got different `generated_at`: `Promise.all` of injects does not guarantee overlap

## Open Questions

_Still unresolved — what is known, what isn't, where to look next._

### 2026-11-06 — trace `tokens.specs` counts the wrapped Project context slot, not the sum of the docs' tokens
**Context:** plan 006 T-23, comparing trace tokens with the Context tab. · **Insight:** `countPromptTokens` counts
`assembly.specs`, i.e. the whole `<untrusted source="spec:…">` blocks joined, so it is larger than the sum of
`spec_refs[].tokens` (74 vs 25 in one fixture). Each `spec_refs[].tokens` does equal the Context list count
(NFR-4). Unresolved: AC-49 says `tokens.specs` is "the total" without saying which; the test asserts only `> 0`.
Ask the spec owner before asserting equality. · **Evidence:** `server/src/modules/reviews/helpers.ts:124`,
`server/src/modules/reviews/run-executor.ts:303` · **Apply when:** showing or testing `tokens.specs` next to
document token counts.
