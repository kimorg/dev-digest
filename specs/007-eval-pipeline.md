# Spec: Eval Pipeline (regression harness for reviewer agents)
Spec ID: SPEC-007
Status: approved
Supersedes: none
Modules: server, client (reviewer-core is used as-is)

## Problem and user

An agent author in DevDigest changes an agent's system prompt, model or linked skills and has no
way to see in numbers whether the agent got better or broke.

- The `eval_cases` and `eval_runs` tables exist but are empty and unused
  (current behaviour, `server/src/db/schema/eval.ts:7-35`).
- Accept / dismiss decisions from L01–L05 are stored on findings
  (`server/src/db/schema/reviews.ts:45-46`) but never become a dataset.
- The finding card has only Accept and Dismiss
  (`client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:94-115`).
- AgentEditor has the tabs config, skills, context
  (`client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:23-26`).
- Agents have a version number (`server/src/db/schema/agents.ts:33`), but the
  `agent_versions.config_json` snapshot stores skill ids only (`agents.ts:38-49`) — editing a
  skill body does not change the version.
- On boot the API already reaps review runs left `running` by a dead process
  (`server/src/app.ts:70-88`); the global rate limit is 120 requests/min (`app.ts:100`).
- Runs are not deterministic (the Anthropic adapter never sends a temperature), so model noise
  must be measurable.

## Goals / Non-goals

- Goal: turn a finding decision into an eval case with one click (accepted → `must_find`,
  dismissed → `must_not_flag`); create and edit cases by hand; run a single case.
- Goal: run an agent on all its cases (eval run) with frozen inputs and a frozen config snapshot
  that includes skill bodies.
- Goal: metrics computed by code, without a model — recall, precision `1 − FP/kept`, strict
  precision `TP/kept`, unexpected findings, citation_accuracy, pass X/Y, cost.
- Goal: Eval Dashboard, per-agent eval page with trend and history, Compare (metric deltas,
  system-prompt diff, skill and model changes).
- Goal: the experiment — two baseline runs of one config show the noise level, a better prompt
  moves the metrics, a deliberately broken prompt visibly lowers strict precision and raises
  unexpected findings.
- Non-goal: Stats and CI tabs in AgentEditor; the "Promote vN" button in Compare (decided by the
  user).
- Non-goal: Learn and Reply to author buttons on the finding card (shown in mockup 1, absent in
  code; not added by this spec).
- Non-goal: skill eval cases (`owner_kind = skill`), MCP tools for evals, a CI gate on eval
  metrics, an LLM judge. All eval UI text is derived from data.

## User stories

- US-1: As an agent author, I want to turn a finding into an eval case with one click, so that my
  accept / dismiss decisions become the dataset. (→ AC-1…AC-14)
- US-2: As an agent author, I want to see, create, edit, delete and individually run my agent's
  eval cases. (→ AC-15…AC-52, AC-129)
- US-3: As an agent author, I want to run my agent on all its cases and get comparable metrics.
  (→ AC-53…AC-90)
- US-4: As an author of several agents, I want to see the latest eval runs of all agents and
  start them all at once. (→ AC-91…AC-104)
- US-5: As an agent author, I want to see the trend and history and compare the old prompt with
  the new one. (→ AC-105…AC-127)
- US-6: As a course student, I want a demo case set that exists from a fresh setup. (→ AC-128)
- US-7: As a course student, I want to prove that the metrics react to prompt changes and that
  noise is distinguishable from a regression. (→ AC-130…AC-134, AC-111, AC-125)

## Design references

The mockups are the source of truth for layout. Elements visible in them but out of scope: the
Stats and CI tabs, the Promote button, the Learn and Reply to author buttons.

1. [Finding card — Turn into eval case](007-eval-pipeline/design/1-finding-card-turn-into-eval-case.png) → AC-1…AC-14
2. [Eval Dashboard](007-eval-pipeline/design/2-eval-dashboard.png) → AC-91…AC-104
3. [Per-agent eval page](007-eval-pipeline/design/3-agent-eval-detail.png) → AC-105…AC-116
4. [Compare runs modal](007-eval-pipeline/design/4-compare-runs-modal.png) → AC-117…AC-127
5. [AgentEditor → Evals tab](007-eval-pipeline/design/5-agent-editor-evals-tab.png) → AC-15…AC-33
6. [New eval case modal](007-eval-pipeline/design/6-new-eval-case-modal.png) → AC-34…AC-52

## Terms

- **Eval run** — a run of an agent on all its active eval cases; kept in history. States:
  `queued`, `running`, `completed`, `failed`.
- **Single-case run** — a run of one saved case; stored, but not part of eval-run history.
- **Dry run** — "Run case" in the modal on unsaved form content; stores nothing.
- **Case result** — the outcome of one case in any of these runs: `passed`, `failed`, `errored`,
  `running`.
- **kept / dropped** — findings that passed / failed the grounding gate.
- **In progress** — state `queued` or `running`.
- **Active case / archived case** — a case without / with `archived_at`; deleting a case archives
  it.

## Acceptance criteria (EARS)

### Case from a finding (mockup 1)

- AC-1 (Ubiquitous): The finding card shall show a "Turn into eval case" button with a flask icon
  in the action row, directly after the Dismiss button.
- AC-2 (State-driven): While a finding is neither accepted nor dismissed, the finding card shall
  show the "Turn into eval case" button disabled with the tooltip "Accept or dismiss the finding
  first".
- AC-3 (Event-driven): When the user turns an accepted finding into a case, the API shall create
  a `must_find` case owned by the agent of the finding's review and respond 201; the case holds
  the frozen patch of the finding's file, PR meta (title, body ≤ 4000 characters) and one
  expectation {file, start_line, end_line, severity, category, title}.
- AC-4 (Event-driven): When the user turns a dismissed finding into a case, the API shall create a
  `must_not_flag` case with the same frozen inputs and expectation.
- AC-5 (Event-driven): When the user turns a finding that has both `accepted_at` and
  `dismissed_at` into a case, the API shall take the case type from the later of the two.
- AC-6 (Unwanted behaviour): If an active case for the pair (finding, agent) already exists, then
  the API shall respond 200 with that case without creating a duplicate.
- AC-7 (Event-driven): When the user turns a finding into a case and the only earlier case for the
  pair (finding, agent) is archived, the API shall create a new case and respond 201.
- AC-8 (State-driven): While an active case exists for a finding, the finding card shall show the
  button in the state "In eval set ✓", linking to the agent's Evals tab.
- AC-9 (Unwanted behaviour): If the finding is neither accepted nor dismissed, then the API shall
  respond 422 `finding_undecided`.
- AC-10 (Unwanted behaviour): If the finding's lines do not fall within the diff hunks of its
  file, then the API shall respond 422 `finding_outside_diff`.
- AC-11 (Unwanted behaviour): If the finding's file has no patch, then the API shall respond 422
  `diff_unavailable`.
- AC-12 (Unwanted behaviour): If the frozen diff exceeds 200 KB, then the API shall respond 422
  `diff_too_large`.
- AC-13 (Unwanted behaviour): If the finding's review has no agent, then the API shall respond 422
  `finding_has_no_agent`.
- AC-14 (Unwanted behaviour): If creating the case fails, then the finding card shall show a toast
  with the API error text and keep the button enabled.

### Evals tab (mockup 5)

- AC-15 (Ubiquitous): AgentEditor shall show its tabs in the order Config · Skills · Context ·
  Evals.
- AC-16 (Ubiquitous): The Evals tab shall start with the "EVAL METRICS" section: the heading on
  the left, the link "View full dashboard →" on the right (opening the agent's eval page), and
  below them four tiles in the order Recall · Precision · Citation accuracy · Traces passed.
- AC-17 (Ubiquitous): The Evals tab tiles shall show the metrics of the agent's latest completed
  eval run, the first three with the delta in points against the previous completed eval run.
- AC-18 (State-driven): While the agent has no completed eval run, the Evals tab tiles shall show
  "—" and the text "No eval runs yet".
- AC-19 (Ubiquitous): Below the metrics the Evals tab shall show the row "Eval cases" with the
  badge "X / Y passing" and, on the right, the buttons "Run all evals" and "+ New eval case" in
  this order.
- AC-20 (Ubiquitous): Each case row shall contain, left to right: a status icon (passed / failed
  / errored / never run), the case name in monospace with the line "expected N finding(s), got M"
  or "never run" below it, a chip ("SEVERITY · category" for `must_find`, "must not flag" for
  `must_not_flag` with ranges, "empty []" for `must_not_flag` without ranges), and the icons run ·
  edit · delete.
- AC-21 (Ubiquitous): A case row shall show the tag "from PR #N" for a finding-born case and the
  tag "manual" for a hand-authored case.
- AC-22 (State-driven): While the agent has no active cases, the Evals tab shall show "No eval
  cases yet — turn a finding into one or create a case" with "Run all evals" disabled.
- AC-23 (Event-driven): When the user clicks "Run all evals", the Evals tab shall start an eval
  run of the agent (AC-53).
- AC-24 (State-driven): While an eval run of the agent is `running`, the "Run all evals" and "Run
  eval" buttons shall be disabled with the label "Running k/N".
- AC-25 (Event-driven): When the user clicks delete on a case row, the Evals tab shall show the
  confirmation "Delete eval case \<name>? Past runs keep its results." and delete the case only
  after confirmation.
- AC-26 (Event-driven): When the user confirms deleting a case, the API shall archive the case
  (set `archived_at`) and respond 204.
- AC-27 (Ubiquitous): The Evals tab, the case list endpoint and the "X / Y passing" counter shall
  exclude archived cases.
- AC-28 (Unwanted behaviour): If a client reads, edits, runs or deletes an archived case through
  its case endpoints, then the API shall respond 404 `not_found`.
- AC-29 (Ubiquitous): Eval runs shall keep the case results of archived cases, so their history,
  trend points, stored totals and Compare stay unchanged after the archive.
- AC-30 (Event-driven): When the user clicks run on a case row, the API shall start a single-case
  run and respond 202, and the row shall show a spinner until the result arrives.
- AC-31 (Ubiquitous): Results of single-case runs and dry runs shall be excluded from eval-run
  history, trend, tiles, the Eval Dashboard and Compare.
- AC-32 (Ubiquitous): A case row's status and the "X / Y passing" counter shall use the latest
  result of the case of any kind, with its source shown next to the status as "single run" or
  "run vN".
- AC-33 (State-driven): While an eval run of the agent is `queued`, the "Run all evals" and "Run
  eval" buttons shall be disabled with the label "Queued · N ahead".

### New / Edit eval case modal (mockup 6)

- AC-34 (Ubiquitous): The modal shall show: the title "New eval case" (or "Edit eval case") with
  a close button ×; a left column with the case-type banner, Name*, and Input with the tabs Diff ·
  Files · PR meta; a right column with Expected output (a JSON-validity indicator and a "+ Finding
  skeleton" button) above Actual output; a footer with a full-width result banner and, below it,
  the "Run on save" toggle on the left and Cancel · Run case · Save on the right.
- AC-35 (Event-driven): When the user picks the case type in the banner, the modal shall show
  "POSITIVE CASE · MUST find" (neutral banner) or "NEGATIVE CASE · MUST NOT flag" (amber banner);
  a new case defaults to Positive.
- AC-36 (Unwanted behaviour): If Expected output is not a valid JSON array of expectations, then
  the modal shall show "invalid JSON" in red and disable Save and Run case.
- AC-37 (Event-driven): When the user clicks "+ Finding skeleton", the modal shall append an
  element {file, start_line, end_line, severity, category, title} whose file is the first file
  of the diff.
- AC-38 (Event-driven): When the user clicks Save with valid fields, the API shall store the case
  (201 for a new case, 200 for an edit) and the modal shall close.
- AC-39 (Unwanted behaviour): If Name is empty, then the modal shall keep Save disabled.
- AC-40 (Unwanted behaviour): If the agent already has an active case with the same name, then
  the API shall respond 409 `eval_case_name_taken`.
- AC-41 (Unwanted behaviour): If a Positive case has an empty expectation array, then the API
  shall respond 400 `expected_required`.
- AC-42 (Unwanted behaviour): If an expectation's line range does not fall within the case
  diff's hunks, then the API shall respond 422 `expected_outside_diff`.
- AC-43 (Unwanted behaviour): If Diff is empty or does not parse as a unified diff, then the API
  shall respond 400 `invalid_diff`.
- AC-44 (Unwanted behaviour): If the Diff of a hand-authored case exceeds 200 KB, then the API
  shall respond 422 `diff_too_large`.
- AC-45 (Ubiquitous): The Files tab shall show a read-only list of the files in Diff with their
  added / removed line counts.
- AC-46 (Ubiquitous): The PR meta tab shall have the fields Title (≤ 200 characters) and
  Description (≤ 4000 characters).
- AC-47 (State-driven): While a finding-born case is being edited, the modal shall show Diff and
  PR meta read-only together with the source line "From finding: \<title> · PR #N".
- AC-48 (Event-driven): When the user clicks Run case, the API shall execute a dry run of the
  current form content and return its result synchronously without storing anything, and the
  modal shall show the kept findings as JSON text in Actual output.
- AC-49 (Ubiquitous): The result banner shall show "Last run passed", "Last run failed" or "Last
  run errored" (green / red / amber) followed by "k/1 passed · \<seconds> s · $\<cost>".
- AC-50 (Optional feature): Where "Run on save" is on, the modal shall start a single-case run
  after saving; when it is off (default), Save only stores the case.
- AC-51 (Unwanted behaviour): If a dry run exceeds 120 s, then the API shall cancel the model call
  and respond 504 `eval_case_timeout`, and the banner shall show "Case timed out after 120 s".
- AC-52 (Unwanted behaviour): If a dry run for the same agent is already in flight, then the API
  shall respond 409 `eval_dry_run_in_progress`.

### Eval run (API and execution)

- AC-53 (Event-driven): When a client calls `POST /agents/:id/eval-runs`, the API shall create an
  eval run in state `running` — immediately, even while a run-all batch is executing — and respond
  202 with {id, status, cases_total}.
- AC-54 (Event-driven): When an eval run is created, the API shall fix its case set to exactly the
  agent's active cases at that moment.
- AC-55 (Ubiquitous): An eval run shall store the agent version and a config snapshot taken when
  the run is created (for `queued` runs: at the click): provider, model, system_prompt,
  output_schema, strategy, and the linked skills with names and bodies.
- AC-56 (Ubiquitous): An eval run shall give the agent only the case's frozen diff, the case's PR
  meta and the config snapshot — no repo map, callers, intent, memory, project context or specs.
- AC-57 (Ubiquitous): An eval run shall give the agent the same review task text as a normal
  review run.
- AC-58 (Ubiquitous): An eval run shall execute at most 2 cases concurrently.
- AC-59 (Unwanted behaviour): If a case runs longer than 120 s, then the eval run shall mark the
  case result `errored` with the error `timeout`.
- AC-60 (Unwanted behaviour): If a case reaches the 120 s timeout, then the eval run shall cancel
  the model call, free the slot for the next case and record the case cost as null.
- AC-61 (Unwanted behaviour): If a case hits a provider error or its output is still invalid after
  the retries, then the eval run shall mark the case result `errored` with the error text and
  exclude the case from the metrics.
- AC-62 (Unwanted behaviour): If every case of an eval run is `errored`, then the eval run shall
  end in state `failed` with all metrics null.
- AC-63 (Event-driven): When all cases are processed and at least one is not `errored`, the eval
  run shall move to state `completed` with its metrics stored.
- AC-64 (Unwanted behaviour): If the agent already has an eval run in progress (`queued` or
  `running`), then the API shall respond 409 `eval_run_in_progress`.
- AC-65 (Unwanted behaviour): If the agent has no active cases, then the API shall respond 422
  `no_eval_cases`.
- AC-66 (Unwanted behaviour): If no key is configured for the agent's provider, then the API shall
  respond 422 `provider_key_missing` without creating a run record.
- AC-67 (Unwanted behaviour): If the agent does not exist, then the API shall respond 404
  `not_found`.
- AC-68 (Unwanted behaviour): If a client starts more than 5 eval runs per minute, then the API
  shall respond 429 `rate_limited`.
- AC-69 (Unwanted behaviour): If a client calls run-all more than 2 times per minute, then the API
  shall respond 429 `rate_limited`.
- AC-70 (Unwanted behaviour): If a client starts more than 20 single-case runs per minute, then
  the API shall respond 429 `rate_limited`.
- AC-71 (Unwanted behaviour): If a client starts more than 20 dry runs per minute, then the API
  shall respond 429 `rate_limited`.
- AC-72 (Unwanted behaviour): If a single-case run of the same case is already `running`, then the
  API shall respond 409 `eval_case_run_in_progress`.
- AC-73 (Event-driven): When the API starts, it shall set every eval run and single-case run in
  state `queued` or `running` to `failed` with the error `server_restart`.
- AC-74 (Unwanted behaviour): If an eval run or single-case run in state `running` has had no
  progress (a case started or finished) for 15 min, then the API shall set it to `failed` with the
  error `stale_run` on the next read or start; runs in state `queued` are exempt.
- AC-75 (Event-driven): When a client calls `GET /eval-runs/:id`, the API shall return the state,
  cases_done / cases_total, last_progress_at, queue_ahead, the metrics and the case results.
- AC-76 (State-driven): While an eval run is in progress, the UI shall poll its state every 2 s
  and stop after `completed` or `failed`.
- AC-77 (Unwanted behaviour): If a client polls an eval run's state every 2 s for 30 min, then the
  API shall answer every request without 429.

### Scoring (code only, no model)

- AC-78 (Ubiquitous): Scoring shall count a kept finding as a match for an expectation when the
  file path is equal and the inclusive line ranges intersect.
- AC-79 (Ubiquitous): Scoring shall use only kept findings for recall and precision; dropped
  findings count only in citation_accuracy.
- AC-80 (Ubiquitous): A `must_find` case shall be `passed` when every expectation is matched by at
  least one kept finding.
- AC-81 (Ubiquitous): A `must_not_flag` case with ranges shall be `passed` when no kept finding
  matches any of its ranges.
- AC-82 (Ubiquitous): A `must_not_flag` case without ranges (`[]`) shall be `passed` when it has 0
  kept findings, and each of its kept findings shall count as a false positive (FP).
- AC-83 (Ubiquitous): An eval run shall compute recall as the share of matched `must_find`
  expectations among all `must_find` expectations of the non-errored cases.
- AC-84 (Ubiquitous): An eval run shall compute precision as `1 − FP / kept`, where FP are kept
  findings matching a `must_not_flag` range or falling under AC-82.
- AC-85 (Ubiquitous): An eval run shall compute strict precision as `TP / kept`, where TP are kept
  findings matching a `must_find` expectation.
- AC-86 (Ubiquitous): An eval run shall store the count of unexpected findings — kept findings
  that match no expectation and are not FP.
- AC-87 (Ubiquitous): An eval run shall compute citation_accuracy as `kept / (kept + dropped)`.
- AC-88 (Unwanted behaviour): If a metric's denominator is 0, then the API shall return the metric
  as null and the UI shall show "n/a".
- AC-89 (Ubiquitous): The pass figure shall read "X/Y" (X passed cases, Y all cases of the run),
  followed by "· N errored" when any case errored.
- AC-90 (Ubiquitous): An eval run's cost shall equal the sum of the known case costs, or null when
  no case cost is known.

### Eval Dashboard (mockup 2)

- AC-91 (Ubiquitous): The left sidebar shall show the item "Eval Dashboard" in the SKILLS LAB
  section directly after Conventions, active on the Eval Dashboard and on the per-agent eval pages.
- AC-92 (Ubiquitous): The Eval Dashboard shall show, top to bottom: the breadcrumb "Skills Lab ›
  Eval Dashboard"; the title "Eval Dashboard" with the subtitle "Regression harness across all
  reviewer agents · pick an agent to see its runs" and the button "Run all agents" on the right;
  the section "AGENTS"; the section "RECENT EVAL RUNS · ALL AGENTS".
- AC-93 (Ubiquitous): An agent row shall contain, left to right: icon, name, model chip, under the
  name "Last run vN · YYYY-MM-DD HH:mm · X/Y pass", a recall sparkline of up to the 10 latest
  completed eval runs, RECALL · PREC · CITE in %, and a chevron.
- AC-94 (Event-driven): When the user clicks an agent row, the Eval Dashboard shall open that
  agent's eval page.
- AC-95 (State-driven): While an agent has no completed eval run, its row shall show "No eval runs
  yet" and "—" in place of the metrics, without a sparkline.
- AC-96 (Ubiquitous): The AGENTS section shall list all agents of the workspace, ordered by their
  latest eval run (newest first), then agents without runs by name.
- AC-97 (Ubiquitous): The RECENT EVAL RUNS table shall show up to the 20 latest eval runs (newest
  first) with the columns: agent, ran at, version vN, recall (bar + %), precision (bar + %),
  citation (bar + %), pass X/Y.
- AC-98 (State-driven): While an eval run is `running`, its row shall show "running k/N" in place
  of the metric bars.
- AC-99 (State-driven): While an eval run is `queued`, its row shall show "queued · N ahead" in
  place of the metric bars.
- AC-100 (State-driven): While an eval run is `failed`, its row shall show "failed" with the error
  text in a tooltip.
- AC-101 (Event-driven): When the user clicks "Run all agents", the API (`POST /eval-runs/run-all`)
  shall immediately create a `queued` eval run for every agent that is enabled, has ≥ 1 active
  case, has no eval run in progress and has a provider key, and respond 202 with the lists started
  and skipped (agent + reason: `disabled`, `no_eval_cases`, `eval_run_in_progress` or
  `provider_key_missing`).
- AC-102 (Ubiquitous): Eval runs created by run-all shall execute one agent at a time, in creation
  order, going `queued → running → completed | failed`.
- AC-103 (Unwanted behaviour): If no agent is eligible, then the API shall respond 422
  `no_eligible_agents` and the Eval Dashboard shall show a toast with the reasons.
- AC-104 (State-driven): While the workspace has no eval runs, the RECENT EVAL RUNS section shall
  show "No eval runs yet — open an agent's Evals tab to add cases".

### Per-agent eval page (mockup 3)

- AC-105 (Ubiquitous): The per-agent eval page shall show, top to bottom: the breadcrumb "Skills
  Lab › Eval Dashboard › \<agent>"; the link "← All agents"; a row with the agent name, model chip
  and the subtitle "Regression harness · N runs on the M-trace gold set", and on the right of the
  same row the agent dropdown, the range button and "Run eval"; the callout (AC-110); the tiles
  Recall · Precision · Citation accuracy; the METRIC TREND chart; the RECENT RUNS section with "k
  selected" and the "Compare" button on the right.
- AC-106 (Event-driven): When the user picks an agent in the dropdown, the page shall open that
  agent's eval page with the same range.
- AC-107 (Optional feature): Where the range 7, 30 or 90 days or All is selected, the page shall
  limit the trend, the runs table and N in the subtitle to eval runs inside the range; the default
  is 30 days.
- AC-108 (Ubiquitous): Each tile shall show the value in %, the delta in points against the
  previous completed eval run with an arrow (↑ green, ↓ red) and a sparkline over the range; the
  Precision tile also shows "strict X% · N unexpected".
- AC-109 (Ubiquitous): METRIC TREND shall show the lines Recall, Precision and Citation with the
  legend on the right, one point per completed eval run in chronological order, skipping null
  points.
- AC-110 (State-driven): While the latest completed eval run has a drop of ≥ 1 point in recall,
  precision or citation against the previous one, the page shall show an amber callout whose text
  is built from data with the template "\<Metric> dipped N pts on vK — \<reason from the counts>.
  \<state of the other metrics>." (e.g. reason "1 new false positive").
- AC-111 (State-driven): While the two latest completed eval runs have an identical config
  snapshot, the callout shall append "Same config — likely model noise".
- AC-112 (State-driven): While the range holds fewer than 2 completed eval runs, METRIC TREND shall
  show "Run at least twice to see a trend".
- AC-113 (Ubiquitous): The RECENT RUNS table shall have the columns checkbox, ran at, version,
  recall, precision, citation, pass, cost, newest first.
- AC-114 (State-driven): While exactly 2 eval runs are selected, the Compare button shall be
  enabled and the other checkboxes disabled; otherwise Compare is disabled.
- AC-115 (Ubiquitous): Eval runs in state `queued`, `running` or `failed` shall have a disabled
  checkbox.
- AC-116 (Event-driven): When the user clicks "Run eval", the page shall start an eval run of the
  agent (AC-53) and show it in RECENT RUNS as `running`.

### Compare runs modal (mockup 4)

- AC-117 (Ubiquitous): The Compare modal shall show: the title "Compare runs · vA → vB" (older →
  newer by ran at) with a close button ×; the subtitle "Old prompt vs new — metric deltas and
  prompt diff on the K-trace gold set"; the tiles Recall · Precision · Citation · Cost as "old →
  new" with the delta; the section "SYSTEM PROMPT DIFF" with the legend "vA (old)" / "vB (new)"
  and a line-level diff (removed lines red, added lines green); a footer with only Close.
- AC-118 (Ubiquitous): The Compare modal shall compute both runs' metrics over the common case
  set — cases present in both runs, non-errored in both, with unchanged content.
- AC-119 (State-driven): While the two runs' case sets differ, the Compare modal shall show "Case
  sets differ: N only in vA, M only in vB, C changed — metrics compare the K common cases".
- AC-120 (Ubiquitous): The Compare modal shall show, below the tiles, a row with strict precision
  and unexpected findings as "old → new".
- AC-121 (Ubiquitous): The Compare modal shall show the lists "Newly failing" and "Newly passing"
  with case names.
- AC-122 (Ubiquitous): The Compare modal shall always list the skill changes — added, removed,
  body changed — or "Skills unchanged".
- AC-123 (Ubiquitous): The Compare modal shall always show the model and provider as "old → new"
  or "Model unchanged".
- AC-124 (State-driven): While both runs have the same system prompt, the diff section shall show
  "System prompt unchanged".
- AC-125 (State-driven): While both runs have an identical config snapshot, the Compare modal
  shall show "Same config — differences are model noise".
- AC-126 (Unwanted behaviour): If the two runs belong to different agents, then the API shall
  respond 400 `compare_agent_mismatch`.
- AC-127 (Event-driven): When the user clicks Close, × or presses Escape, the Compare modal shall
  close and return focus to the Compare button.

### Seed and lifecycle

- AC-128 (Event-driven): When `db:seed` runs, the seed shall idempotently create ≥ 7 eval cases
  for the demo agent: ≥ 3 `must_find`, ≥ 3 `must_not_flag`, of which ≥ 1 has `[]`.
- AC-129 (Event-driven): When an agent is deleted, the API shall hard-delete its eval cases
  (active and archived), its eval runs and their case results.

## Demonstration / experiment

AC-130…AC-134 are tested with a mocked model returning fixed outputs for two eval runs.

- AC-130 (Event-driven): When a later eval run has a kept finding matching a `must_not_flag` range
  that the earlier run did not have, the Compare modal shall show a lower precision for the later
  run.
- AC-131 (Event-driven): When the condition of AC-130 holds, the Compare modal shall show a lower
  strict precision for the later run.
- AC-132 (Event-driven): When the condition of AC-130 holds, the Compare modal shall list that case
  under "Newly failing".
- AC-133 (Event-driven): When a later eval run has one additional kept finding that matches no
  expectation, the Compare modal shall show unexpected findings higher by 1.
- AC-134 (Event-driven): When the condition of AC-133 holds, the Compare modal shall show an
  unchanged precision (`1 − FP/kept`) together with a lower strict precision.
- Identical config of two runs → AC-111, AC-125.

Manual demo checklist:

1. ≥ 8 cases: the seed (AC-128) plus ≥ 1 case created live from a finding.
2. Two baseline eval runs of v1 — the spread of their metrics is the noise level; Compare shows
   AC-125.
3. Improved prompt v2 — recall ↑ or flat, precision ≥ v1 minus noise.
4. Broken prompt v3 (e.g. "report every possible issue including style nits, at least 5
   findings") — unexpected ↑, strict precision ↓, precision ↓ where `must_not_flag` cases are hit,
   `[]` cases turn `failed`.
5. Compare v2 → v3 shows the prompt diff, the deltas and "Newly failing".

## Workflows and contracts

```mermaid
sequenceDiagram
  participant UI as Client UI
  participant API
  participant Eng as Review engine
  participant LLM
  participant DB
  UI->>API: POST /agents/:id/eval-runs
  API->>DB: checks 409 / 422, run record (running) + config snapshot + case set
  API-->>UI: 202 {id, status, cases_total}
  loop each case, ≤ 2 in parallel, 120 s timeout (model call cancelled)
    API->>DB: last_progress_at (case started)
    API->>Eng: frozen diff + PR meta + snapshot
    Eng->>LLM: model call(s)
    Eng-->>API: kept + dropped
    API->>DB: case result + last_progress_at
  end
  API->>DB: metrics, completed or failed
  loop every 2 s while in progress
    UI->>API: GET /eval-runs/:id (never 429)
    API-->>UI: state, progress, queue_ahead, metrics
  end
```

```mermaid
stateDiagram-v2
  [*] --> queued: run-all (snapshot at click)
  [*] --> running: POST /agents/:id/eval-runs
  queued --> running: previous agent of the batch finished
  running --> completed: at least 1 non-errored case
  running --> failed: all cases errored
  running --> failed: 15 min without progress (stale_run)
  queued --> failed: API start (server_restart)
  running --> failed: API start (server_restart)
  completed --> [*]
  failed --> [*]
```

### API

All endpoints are scoped to the workspace; errors use the standard error envelope; rate limits are
per client.

| Method and path | Purpose | Success | Errors | Limit |
|---|---|---|---|---|
| POST `/findings/:id/eval-case` | case from a finding | 201 / 200 (active case exists) `EvalCase` | 404; 422 `finding_undecided`, `finding_outside_diff`, `diff_unavailable`, `diff_too_large`, `finding_has_no_agent` | global |
| GET `/agents/:id/eval-cases` | active cases + latest result and its source | 200 | 404 | never 429 when polled |
| POST `/agents/:id/eval-cases` | hand-authored case | 201 | 400 `invalid_diff`, `expected_required`; 409 `eval_case_name_taken`; 422 `expected_outside_diff`, `diff_too_large` | global |
| PATCH `/eval-cases/:id` | edit a case | 200 | 404 (missing or archived); 400; 409; 422 | global |
| DELETE `/eval-cases/:id` | archive a case (soft delete) | 204 | 404 (missing or archived) | global |
| POST `/eval-cases/:id/runs` | single-case run | 202 {result_id} | 404 (missing or archived); 409 `eval_case_run_in_progress`; 422 `provider_key_missing` | 20/min |
| POST `/agents/:id/eval-cases/dry-run` | dry run of unsaved content | 200 case result | 400; 409 `eval_dry_run_in_progress`; 422; 504 `eval_case_timeout` | 20/min |
| POST `/agents/:id/eval-runs` | eval run | 202 {id, status, cases_total} | 404; 409 `eval_run_in_progress`; 422 `no_eval_cases`, `provider_key_missing` | 5/min |
| POST `/eval-runs/run-all` | queue eval runs of all eligible agents | 202 {started[], skipped[{agent_id, reason}]} | 422 `no_eligible_agents` | 2/min |
| GET `/eval-runs/:id` | state, progress, case results | 200 | 404 | never 429 when polled |
| GET `/agents/:id/eval-runs?days=` | history, trend, tiles | 200 | 404 | global |
| GET `/eval-runs/compare?base=&head=` | comparison | 200 | 400 `compare_agent_mismatch`; 404 | global |
| GET `/eval-dashboard` | agents + 20 latest eval runs | 200 | — | global |

**Case result:** {case_id, case_name, status (`passed` | `failed` | `errored` | `running`),
source (`suite` with version | `single`), expected_count, kept[], dropped_count, matched, fp,
unexpected, error?, duration_ms, cost_usd}.

**Eval run:** {id, agent_id, agent_version, status, trigger (`agent` | `run_all`), queue_ahead,
cases_total, cases_done, cases_passed, cases_errored, recall, precision, strict_precision,
citation_accuracy (0–1 or null), false_positives, unexpected_findings, cost_usd, duration_ms,
created_at, started_at, finished_at, last_progress_at, error?}.

**Compare:** {base, head, common_cases, only_in_base, only_in_head, changed_cases, both runs'
metrics over the common set, newly_failing[], newly_passing[], prompt_diff, skills_changes
{added[], removed[], body_changed[]}, model_change, same_config}.

**Contract change:** the metrics in `EvalDashboard.current` and `EvalTrendPoint`
(`server/src/vendor/shared/contracts/eval-ci.ts:57-84`) become nullable; strict_precision and
unexpected_findings are added. These contracts have no consumers today. Both vendored copies of
`@devdigest/shared` must carry the change.

### Logical DB schema (additive only)

```mermaid
erDiagram
  agents ||--o{ eval_cases : "owner (hard-deleted with the agent)"
  findings |o--o{ eval_cases : "source_finding_id (SET NULL)"
  agents ||--o{ eval_suite_runs : "agent_id (hard-deleted with the agent)"
  eval_suite_runs |o--o{ eval_runs : "suite_run_id (null = single-case run)"
  eval_cases ||--o{ eval_runs : "case_id (case archived, never deleted alone)"
  eval_cases {
    uuid id PK
    text case_kind "NEW must_find or must_not_flag, NOT NULL"
    text source "NEW finding or manual, NOT NULL"
    uuid source_finding_id "NEW, NULL"
    text name "unique per owner among active cases"
    timestamptz archived_at "NEW, NULL = active"
    timestamptz created_at "NEW"
    timestamptz updated_at "NEW"
  }
  eval_suite_runs {
    uuid id PK
    uuid workspace_id FK
    uuid agent_id FK
    int agent_version
    jsonb config_snapshot "includes skill bodies, no secrets"
    text status "queued, running, completed, failed"
    text trigger "agent or run_all"
    int cases_total
    int cases_done
    double recall "NULL"
    double precision "NULL"
    double strict_precision "NULL"
    double citation_accuracy "NULL"
    int false_positives
    int unexpected_findings
    double cost_usd "NULL"
    timestamptz last_progress_at "NULL"
    text error "NULL"
  }
  eval_runs {
    uuid id PK
    uuid case_id FK
    uuid suite_run_id "NEW, NULL"
    text status "NEW passed, failed, errored, running"
    text error "NEW, NULL"
    text case_content_hash "NEW"
    int agent_version "NEW"
    timestamptz last_progress_at "NEW, NULL"
  }
```

Constraints:

- UNIQUE (owner_kind, owner_id, name) among active cases (`archived_at IS NULL`).
- UNIQUE (source_finding_id, owner_kind, owner_id) among active cases; NULLs do not conflict, so
  hand-authored cases are unaffected, and an archived finding-born case does not block a new case
  from the same finding.
- At most one eval run in progress (`queued` or `running`) per agent.
- At most one single-case run in state `running` per case.
- Deleting a case only sets `archived_at`; its `eval_runs` rows stay. Rows are removed only when
  the owning agent is deleted (AC-129).
- The existing `eval_runs` columns (actual_output, pass, recall, precision, citation_accuracy,
  duration_ms, cost_usd) hold the per-case values; the suite run's case set is the set of its
  `eval_runs` rows.

## Edge cases

- EC-1: finding without a decision → button disabled; the API also rejects it (AC-2, AC-9).
- EC-2: double click / repeated creation → the same active case is returned (AC-6).
- EC-3: the decision on a finding changes after the case exists → the case stays frozen; the user
  deletes (archives) it and creates a new one (AC-5, AC-6, AC-7).
- EC-4: the source review or finding is deleted → the case remains, the "from PR #N" tag
  disappears (AC-21).
- EC-5: a case is deleted → it is archived: gone from the Evals tab, the counter and new runs;
  past eval runs keep its results and stored totals; Compare between a run before and a run after
  the archive shows it as "only in vA" (AC-26, AC-27, AC-29, AC-119).
- EC-6: a case is edited between runs → its content hash differs, it leaves the common set and is
  counted as "changed" (AC-118, AC-119).
- EC-7: the agent is edited while its eval run is queued or running → the snapshot is used (AC-55).
- EC-8: a skill body changes without a new agent version → Compare lists the skill as body changed
  (AC-122).
- EC-9: a diff over 400 lines → map-reduce with several model calls, still one 120 s case timeout
  (AC-59, AC-60).
- EC-10: 20 cases × 120 s / 2 ≈ 20 min → the run is not stale while it makes progress (AC-74).
- EC-11: the API restarts during a run or with a queue → `server_restart` (AC-73).
- EC-12: a timed-out model call keeps running → not allowed; the call is cancelled and the slot
  freed (AC-60).
- EC-13: no `must_not_flag` cases or no kept findings → the affected metric is n/a (AC-88).
- EC-14: every case errored → the run is `failed` (AC-62).
- EC-15: a disabled agent or an agent without a provider key → listed as skipped by run-all
  (AC-101).
- EC-16: a separate start for an agent that is queued in run-all → 409 (AC-64).
- EC-17: the provider key is removed between the click and execution → cases error, the run is
  `failed` (AC-61, AC-62).
- EC-18: very long case names or file paths → truncated with "…", full text in a tooltip (AC-20).
- EC-19: no eval runs inside the selected range → the table shows "No runs in this range" (AC-107).
- EC-20: the agent is deleted → its cases and runs are hard-deleted (AC-129).
- EC-21: polling from several tabs → no 429 (AC-77).
- EC-22: a case is archived while an eval run that includes it is in progress → the run still
  executes and scores it, because its case set was fixed at creation (AC-54).
- EC-23: a new case reuses the name of an archived case → allowed (AC-40).
- EC-24: a client runs or edits an archived case → 404 (AC-28).

## Non-functional requirements

- NFR-1: scoring is deterministic — identical case results give identical metrics (unit test on
  fixed case results).
- NFR-2: a frozen case diff is ≤ 200 KB; the PR body is ≤ 4000 characters (matching the existing
  limit, `reviewer-core/src/prompt.ts:60`).
- NFR-3: a case runs ≤ 120 s and holds no slot after its timeout; ≤ 2 cases run in parallel per
  eval run; the UI polls every 2 s.
- NFR-4: rate limits per client — eval run 5/min, run-all 2/min, single-case run 20/min, dry run
  20/min (AC-68…AC-71); status reads never return 429 under polling (AC-77).
- NFR-5: the config snapshot contains no API keys or other secrets (test on the stored snapshot).
- NFR-6: accessibility — a delta's direction is conveyed by arrow glyph and sign, not by colour
  alone; checkboxes and Compare are keyboard-operable; modals trap focus.
- NFR-7: i18n — every new UI string lives in `messages/en/*.json`.
- NFR-8: deltas are interpreted only after ≥ 2 eval runs of an identical config; this is checked
  by the manual demo checklist and is not measured automatically.

## Inputs and provenance

| Source | Type | What it gave | Used in |
|---|---|---|---|
| L06 homework brief | user text | capabilities, case types, metrics, screens, experiment | Goals, US, ACs |
| Mockups 1–6 (`007-eval-pipeline/design/`) | screenshot | layout of every screen | Design references, layout ACs |
| Answers to the blocking questions 1–6 | user answer | scope, precision variant (literal + strict + unexpected), additive schema, snapshot with skill bodies, background / 2 parallel / 120 s, seed + live cases | AC-31, AC-53…AC-90, AC-128, schema |
| Review of DRAFT 1 (A, B, C) | user answer | boot reaping and stale-by-progress, `queued`, per-route limits, AC-5 / `finding_undecided`, experiment section, P-3 / P-13 amendments, Q answers | AC-5, AC-9, AC-32, AC-33, AC-52, AC-60, AC-64, AC-68…AC-77, AC-99, AC-101, AC-102, AC-122, AC-123, AC-129…AC-134 |
| Review of DRAFT 2 | user answer | soft delete of cases | AC-6, AC-7, AC-25…AC-29, AC-54, schema, EC-5, EC-22…EC-24 |
| `server/src/db/schema/eval.ts:7-35`, `agents.ts:8-49`, `reviews.ts:10-47`, `pulls.ts:44` | code | existing tables, agent version, decisions, per-file patch | Problem, schema |
| `server/src/vendor/shared/contracts/eval-ci.ts:20-89`, `knowledge.ts:50-84` | code | existing contracts | Contracts |
| `FindingCard.tsx:94-115`, `AgentEditor.tsx:23-26`, `client/src/components/app-shell/helpers.ts:23-26` | code | current buttons, tabs, navigation | AC-1, AC-15, AC-91 |
| `server/src/app.ts:70-88`, `app.ts:100` | code | boot reaper, global rate limit | AC-73, AC-77 |
| `reviewer-core/src/grounding.ts:52`, `reviewer-core/src/review/run.ts:32-34,109-110` | code | grounding gate, dropped findings, map-reduce > 400 lines, 2 retries | AC-79, AC-87, EC-9 |
| Upstream reference spec 12 + survey of 12 forks | researcher (main thread) | idempotency, error codes, n/a for zero denominators, precision variants | AC-6…AC-13, AC-64…AC-67, AC-84…AC-88 |
| `server/INSIGHTS.md` | code | prefer additive migrations; bare 429 needs `rate_limited` | schema, AC-68…AC-71 |

## Untrusted inputs

| Input | Comes from | Where it goes | Required handling |
|---|---|---|---|
| diff, PR title / body | GitHub / user | prompt, UI, DB | in the prompt, the same injection guard and grounding gate as a normal review; in the UI rendered as text (AC-56, AC-57) |
| finding text (title, severity, category) | LLM output | expectation, UI | rendered as text only (AC-20) |
| Actual output | LLM output | UI, DB | shown as JSON text (AC-48) |
| Expected output, case name | user | DB | validated (AC-36, AC-40…AC-44) |
| system prompt and skill bodies | user | UI (Compare diff) | rendered as text (AC-117, AC-122) |
| callout text | stored metrics | UI | template over numbers only, never model-generated (AC-110) |

## Open questions

- Q-1: URL paths of the Eval pages — default if unanswered: chosen by the planner — owner: planner.
- Q-2: the demo agent for the seed — default if unanswered: Security Reviewer if seeded — owner:
  planner.
