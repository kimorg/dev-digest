# Multi-Agent Review (L07): вимоги та критерії для специфікації

> Матеріал для `spec-creator`. Це ще не спека: фінальна піде в `specs/008-multi-agent-review.md` (англійською). Позначки: **[R]** — рекомендоване рішення, **[?]** — питання, яке має вирішити користувач.

## 0. Джерела

- `upstream/lesson-7-lab/agent-runner` — CI-раннер **одного** агента (Export to CI). Multi-agent там немає. Для цієї фічі він поза скоупом: не чіпати `agent-runner/`, `ci/`.
- Еталон: `upstream/lesson-7-lab/multiagents-finish`, коміт `cf47df3`. Там є спека `specs/2026-07-08-multi-agent-review.md`, план `docs/plans/multi-agent-review.md` і ретро (≈ $50, 12 субагентів).
- Форки: 17 спек тієї ж фічі. Найповніші у AlenaMushko, inc198107, carryMeOhio, EugeneChechel, Brodja, Grenkin1988, slavate.
- Макети (5 PNG — спільні для курсу, взято з форку Ale0078, у репо поки не перенесені): PR-picker, Configure run (порожній і заповнений), Results у режимах Columns і Tabs.

## 1. Що вже є в нашому коді (переиспользуємо)

| Можливість | Стан |
|---|---|
| `multi_agent_runs` (`id, workspaceId, prId, ranAt`) | заглушка: ні FK з `agent_runs`, ні читань, ні записів |
| Контракти `MultiAgentRun` / `AgentColumn` / `Conflict` / `ConflictTake` | є, обидві копії однакові |
| `POST /pulls/:id/review` `{agentId}` або `{all}` | працює. Вибраної **підмножини** агентів немає. Ним користується MCP |
| `run-executor.executeRuns` | diff та intent завантажує **один раз** (добре), але агентів запускає **послідовно** (`for … await`) |
| `POST /runs/:id/cancel`, reaper на старті, `GET /pulls/:id/runs/active`, SSE `/runs/:id/events` | працюють |
| `RunTraceDrawer` (`?trace=<runId>`) | колокований під PR-роутом, треба винести в shared |
| `RunReviewDropdown` (один агент або всі) | замінити на picker |
| Accept/Dismiss, **Turn into eval case** (`POST /findings/:id/eval-case`, `EvalCaseButton`) | працюють. Eval у нас уже є (L06), тому кнопка має бути робочою, а не плейсхолдером, як в апстрімі |
| `agents.description`, `agents.enabled` | є |
| ⚠️ `completeAgentRun` перезаписує `status` без умови | race: пізня відповідь моделі затирає `cancelled` на `done` |

## 2. Цілі / не-цілі

**Цілі:**
1. Запустити **вибраний набір** агентів на одному PR паралельно.
2. Згрупувати такий запуск в один збережений multi-agent run.
3. Показати результати як Columns або Tabs, плюс блок «Where agents disagree».
4. Live-статус кожного агента і посилання на його trace.
5. Оцінка часу й вартості до запуску.

**Не-цілі:**
- `agent-runner/`, `ci/`.
- Per-Agent Stats / Agent Performance.
- Compose review.
- Learn (до Memory): лишається видимим вимкненим плейсхолдером.
- Reply to author.
- Зміни grounding gate і `wrapUntrusted`.

## 3. Функціональні вимоги та критерії

### A. Запуск
- **FR-A1** Picker на сторінці PR замінює `RunReviewDropdown`.
  - *AC:* показує всі enabled-агенти з чекбоксами й оцінкою часу для кожного.
  - *AC:* кнопка «Run multi-agent review (N)», де N — кількість вибраних. При N=0 кнопка disabled.
  - *AC:* лінк «Configure agents…» веде на Configure run з уже вибраним PR.
- **FR-A2** Сторінка Multi-Agent Review з пунктом у GLOBAL nav (макет).
  - *AC:* крок 1 — вибір PR, крок 2 — картки агентів (назва, `description`-тизер, оцінка).
  - *AC:* поки PR не вибрано, крок 2 і Run вимкнені, показано empty-state.
- **FR-A3** Обидві точки входу створюють рівно **один** multi-run, і в ньому **рівно вибрані** агенти.
  - *AC:* N вибраних агентів → 1 запис multi-run і N `agent_runs`, які на нього посилаються.
- **FR-A4** Валідація запиту.
  - *AC:* порожній список → 400.
  - *AC:* дублікати → 400 (або дедуплікація).
  - *AC:* чужий агент або чужий PR → 404.
  - *AC:* більше MAX агентів → 400. **[R]** MAX = 8.
  - *AC:* rate-limit — 10 запитів/хв, як у `/review`.
  - *AC:* передумови для стану PR (merged/closed) ті самі, що в одиночного review, включно з `warnMerged`.
- **FR-A5** **[R]** Не більше одного активного multi-run на PR.
  - *AC:* повторний старт, поки попередній ще `running`, → 409 `multi_run_active` з id активного run.
  - *AC:* перевірка стійка до гонок: подвійний клік не створює двох run.
- **FR-A6** Легасі-форми `/review` `{agentId}` / `{all}` працюють без змін (MCP).

### B. Виконання
- **FR-B1** Агенти виконуються **паралельно**, і збій одного не зупиняє решту.
  - *AC:* примусовий fail одного агента → решта доходить до `done`.
  - *AC:* wall-clock приблизно дорівнює найдовшому агенту, а не сумі (у hermetic-тесті це перевіряється через mock-модель, яку тримаємо і відпускаємо).
- **FR-B2** Diff і intent обчислюються один раз на весь multi-run.
  - *AC:* збій завантаження diff позначає `failed` **усі** колонки з однаковою причиною.
- **FR-B3** Скасування: **перший термінальний статус виграє**.
  - *AC:* після `POST /runs/:id/cancel` пізня відповідь моделі не перезаписує `cancelled`.
  - *AC:* скасування одного агента не зачіпає інших.
- **FR-B4** Ізоляція агентів.
  - *AC:* жоден агент не отримує висновки іншого.
  - *AC:* trace агента A не містить подій агента B (спільний pre-work log допустимий).

### C. Персистентність та API
- **FR-C1** У `agent_runs` з'являється nullable FK `multi_run_id → multi_agent_runs` (ON DELETE SET NULL) з індексом.
  - *AC:* multi-run і його `agent_runs` вставляються атомарно (в одній транзакції), виконання стартує після commit.
- **FR-C2** Статус multi-run **виводиться** з колонок: `running`, якщо хоч одна працює; `done`, якщо всі `done`; `partial`, якщо є і `done`, і `failed/cancelled`; `failed`, якщо жодна не `done`.
- **FR-C3** Ресурс читання — `MultiAgentRun`: колонки з полями status, score, verdict, summary, duration, cost, findings, плюс conflicts і totals.
  - *AC:* `total_duration` = max тривалостей колонок; `total_cost` = сума **відомих** витрат.
  - *AC:* невідома вартість — це `null` і в UI «—». Ніколи не 0. Додати прапорець `cost_incomplete`.
- **FR-C4** Run можна відкрити знову.
  - *AC:* є deep-link результатів **за id multi-run**.
  - *AC:* є «останній для PR» і «останній для workspace» (200 + `null`, без 404).
  - *AC:* є список або селектор останніх run для PR.
- **FR-C5** Видалений агент зберігає ім'я в колонці (snapshot з trace або «Deleted agent»).
- **[R] Маршрути** (за неймінгом server/AGENTS.md — множина): `POST /pulls/:id/multi-agent-runs`, `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent-runs?limit`.

### D. Live-статус і trace
- **FR-D1** Заголовок колонки показує `running / done / failed / cancelled`, а коли значення відомі — також час і вартість.
  - *AC:* зміна статусу видна в UI не пізніше ніж за 4 с.
  - *AC:* polling зупиняється, коли всі колонки термінальні.
- **FR-D2** «View trace» відкриває **той самий** `RunTraceDrawer` через `?trace=<runId>` — з колонки (Columns) і з summary-картки (Tabs).
  - *AC:* колонка в стані running відкриває drawer на вкладці Live-log.
  - *AC:* `?trace=` з run, якого немає в цьому multi-run, ігнорується.
- **FR-D3** Коли SSE втрачено або сервер перезапустився, UI деградує до polling. Run, який reaper позначив як failed, показується з поясненням «Interrupted».

### E. Оцінка до запуску
- **FR-E1** Оцінка для кожного агента — середнє `durationMs` і `costUsd` за **останні 10 `done`** локальних run цього агента. **[R]** Рахувати лише run на поточній парі provider+model.
- **FR-E2** Сума на клієнті: час = max, вартість = Σ. Агенти без історії пропускаються, а у підсумку видно «+K без історії».
  - *AC:* підсумок виглядає як «≈ Xs · $Y · parallel fan-out».
  - *AC:* агент без історії показує «— / no history».
  - *AC:* зміна вибору не робить нового запиту.
- **FR-E3** Джерело — розширена відповідь agents-list (`est_duration_ms`, `est_cost_usd`, `has_history`) **або** окремий endpoint. Див. [?] Q5.

### F. Результати: Columns і Tabs
- **FR-F1** Перемикач Columns/Tabs над **одним і тим самим** ресурсом.
  - *AC:* перемикання не перезапускає run.
  - *AC:* FindingCard, AgentSummary і DisagreeBlock існують в одному екземплярі кожен і використовуються обома режимами.
  - *AC:* стан view, вкладки агента і trace живе в URL.
- **FR-F2** Columns: колонка на агента з балом, часом, вартістю, списком знахідок (severity, title, `file:line`), «View trace» і кількістю знахідок.
  - *AC:* колонка failed показує причину й не блокує сусідні.
  - *AC:* при більш ніж 4–5 колонках з'являється горизонтальний скрол.
- **FR-F3** Tabs: вкладка на агента з бейджем score, summary-карткою і знахідками, що розгортаються.
  - *AC:* розгорнута знахідка показує confidence, rationale, suggested fix і дії.
- **FR-F4** Дії над знахідкою.
  - *AC:* Accept/Dismiss зберігаються й лишаються після reload.
  - *AC:* Turn into eval case використовує наявний `POST /findings/:id/eval-case`.
  - *AC:* Learn — видимий вимкнений плейсхолдер. Reply to author не показується.

### G. «Where agents disagree»
- **FR-G1** Групування детерміноване, на сервері, обчислюється під час читання і не зберігається. LLM чи embeddings не використовуються.
  - *AC:* той самий вхід у будь-якому порядку дає однаковий результат.
  - *AC:* сортування — за file, потім за line.
- **FR-G2** Правило збігу — див. [?] Q1. **[R]** Той самий нормалізований шлях і перетин включних діапазонів `[start,end]`; групи транзитивні (union-find).
  - *AC:* різні файли або діапазони без перетину → окремі групи.
- **FR-G3** Takes беруться **тільки з агентів цього multi-run** (рядок «Architecture» на макеті — артефакт макета).
  - *AC:* агент зі статусом `done` без знахідки в групі → «did not flag».
  - *AC:* агент `failed/cancelled` → «did not run», `running` → «pending». Ці стани **не** вважаються «did not flag».
  - *AC:* кілька знахідок одного агента в групі → береться найсуворіша.
- **FR-G4** «Show only conflicts» залишає групи, де серед `done`-агентів severity різняться або хтось не позначив.
  - *AC:* одностайні групи ховаються.
- **FR-G5** Якщо `done`-агентів менше двох, блок показує «Needs at least two finished agents».

## 4. Нефункціональні вимоги
- Відповідь agents-list з оцінками: p95 < 500 мс (агрегат у БД, без LLM). Перший рендер результатів: < 1 с (без часу LLM). Групування 500 знахідок: < 50 мс.
- i18n через `next-intl`, без захардкодженого тексту в JSX.
- WCAG 2.1 AA: чекбокси, segment control, tabs і toggle працюють з клавіатури й мають підписи.
- Логи: окремий рядок start і settle для кожного агента та для всього multi-run.
- Тести: hermetic unit для matcher-а (зокрема незалежність від порядку) і для виводу статусу. Integration (`*.it.test.ts`) для атомарного insert, 409 і cancel-race. Детермінований e2e на **сідованому** multi-run (PR #482), без викликів моделі.

## 5. Інваріанти та безпека
- Grounding gate, `wrapUntrusted` і `INJECTION_GUARD` лишаються без змін для кожного агента. Diff у `reviewer-core/` має бути порожнім.
- Тизери, summary і нотатки — це дані з моделі: рендеряться як текст, назад у prompt не подаються.
- Тексти помилок, що йдуть в API, SSE і toast, редагуються від секретів (Authorization/Bearer, ключі).
- Workspace-скоупінг на всіх нових читаннях і записах.
- Зміни контрактів робляться синхронно в обох копіях `vendor/shared`.

## 6. Edge cases (кожен має отримати AC або рішення «accepted»)
- Усі агенти впали → сторінка рендериться, усі колонки failed, статус `failed`.
- Агент без історії.
- 0 агентів, 1 агент (див. Q3).
- Нульові знахідки → агент у кожній групі «did not flag».
- Однакова знахідка в усіх агентів → одна група, ховається фільтром.
- Дві різні знахідки на тих самих рядках зливаються (свідомий trade-off правила «лише локація»).
- Знахідка без валідного діапазону → не групується.
- Trace ще не збережено одразу після `done` → «No trace available yet».
- Новий push у PR після run (`head_sha`, прапорець `stale`) — опційно.
- Вибраний агент вимкнений між вибором і стартом.
- Unmount клієнта посеред run → статус відновлюється з polling.

## 7. Відкриті рішення для користувача

Відповіді фіксуються тут перед запуском `spec-creator`. Відповіді дано 2026-12-21. Інші рішення (Learn/Reply не показуються, grounding у трейсі як є, «did not flag» без нотатки тощо) — у журналі рішень спеки `specs/008-multi-agent-review.md`.

| # | Питання | Варіанти (форки) | [R] | Відповідь |
|---|---|---|---|---|
| Q1 | Правило збігу | лише локація (upstream, Ale0078, Brodja, Grenkin) · + category або title Jaccard (inc198107, arebus, carryMeOhio, Leed131) · ±1–3 рядки допуску | лише локація у v1, правило в одній чистій функції з названими константами. mixua довелося після демо знижувати поріг 0.3→0.15 | лише локація (2026-12-21) |
| Q2 | Обмеження паралельності | без cap (більшість) · cap 4 через env + статус `queued` (inc198107, carryMeOhio, AlenaMushko) | без cap при MAX 8 агентах. Якщо cap все ж потрібен, `queued` мусять знати reaper, cancel і active-runs | без cap, MAX 8; запуск через `POST /pulls/:id/review` + `agentIds[]` (2026-12-21) |
| Q3 | Вибрано 1 агента | multi-run з 1 агента (Leed131, 123QWQ123) · звичайний review (MaxDMT16, inc198107) | завжди multi-run (один шлях коду), блок disagree прихований | multi-run лише від ≥ 2 агентів (сервер і UI); на PR-сторінці 1 агент = звичайний review; picker-и показують лише enabled (2026-12-21) |
| Q4 | Після запуску з PR | перехід на results (upstream) · лишитися на PR з toast-лінком (Ale0078, DanZhul, carryMeOhio) | перехід на results за id multi-run | лишитися на PR + toast з посиланням на результати (2026-12-21) |
| Q5 | Оцінка | поле в agents-list (upstream) · окремий `GET /agents/run-estimates` (Ale0078, Eugene) | поле в agents-list | поля в agents-list (2026-12-21) |
| Q6 | Live-механізм | polling (Brodja, slavate, Ale0078) · polling + SSE на колонку (≤4 потоки через ліміт HTTP/1.1) | polling ресурсу кожні 3 с, live-log лише в drawer | polling кожні 3 с (2026-12-21) |
| Q7 | Cancel all / Retry failed | non-goal (більшість) · є (inc198107) | per-agent cancel через наявний endpoint. Cancel all і Retry — non-goal | лише cancel окремого агента (2026-12-21) |
| Q8 | Збереження вибору агентів | ні (upstream) · `localStorage` `dd-*` (Ale0078, arebus) | `localStorage`, дефолт — усі enabled | `localStorage`, дефолт — усі enabled (2026-12-21) |

## 8. Уроки з ретро й форків (передати планувальнику)
- **Контрактний каскад:** нові обов'язкові поля в `Agent` ламають `toAgentDto` (`agents/helpers.ts`) і фікстури тестів у клієнті. Планер має перелічити всіх споживачів контракту.
- **Плутанина з id:** `trigger` повертає і `id` (multi-run), і `pr_id`. В апстрімі picker навігував не з тим id. Роут результатів робити за id multi-run.
- **Макет — джерело правди для лейауту:** Grenkin1988 повертав пункт меню в sidebar після реалізації. Макети треба передати в `spec-creator` (`--design`); за конвенцією репо вони лежать у `specs/NNN-<slug>/design/`.
- **Розподіл роботи:** контракти, схема й міграція — спершу один коміт; паралельні треки їх не чіпають. Найважчий трек (UI-сторінка) розбити на C1 і C2.
- **Сід** multi-run для e2e і ручної перевірки без моделі. Зараз сід не містить `agent_runs`, тому оцінки в e2e порожні.
- **Kit `Dropdown`** закривається на клік, тож picker-у з чекбоксами потрібен локальний popover. **Kit `Drawer`** не закривається по Escape.
