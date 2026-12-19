#!/usr/bin/env bash
#
# DevDigest per-worktree stack — run several git worktrees side by side, each
# with its own database, web port and API port. Works for any `git worktree`.
#
# Usage and the isolation model: ./scripts/worktree.sh --help

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CONTAINER="devdigest-postgres"
PG_USER="devdigest"
PG_PASS="devdigest"
PG_PORT=5432
SLOT_FIRST=3010
SLOT_LAST=3090
SLOT_STEP=10

log()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

ME="./scripts/worktree.sh"

usage() {
  cat <<EOF
Usage: $ME <command> [options]
       $ME help [<command>]      (also: -h, --help; <command> --help)

Run several git worktrees of DevDigest side by side. Each worktree gets its own
Postgres database, its own web/API ports and its own repo clones, so features can
be developed and checked in the UI independently. The main checkout keeps
./scripts/dev.sh (web 3000, API 3001, database devdigest).

Commands:
  setup   Prepare this worktree: env files, own database, deps, migrations, seed.
          Safe to re-run, e.g. after pulling new migrations.
  run     Start web + API of this worktree in the foreground. Ctrl-C stops both.
  stop    Stop this worktree's web + API (from any shell; also reaps leftovers).
  info    Show URLs, database and the API the devdigest MCP server will use.
  e2e     Run the hermetic browser e2e suite on this worktree's e2e ports.
  drop    Delete this worktree's database (asks for --yes).
  help    Show this help, or the help of one command: $ME help setup

Options:
  --port N    setup: pin slot N, a multiple of 10 (web = N, API = N+1).
              Default: first free slot of ${SLOT_FIRST}, $((SLOT_FIRST + SLOT_STEP)) … ${SLOT_LAST}.
  --name S    setup: database devdigest_S. Default: the branch name.
  --yes       drop: confirm the deletion.
  -h, --help  Show help (after a command: help of that command).

Ports of slot N (same layout as the main stack 3000/3001):
  web N  ·  API N+1  ·  e2e: Postgres N+2, API N+3, web N+4

Typical flow:
  git worktree add ../dd-feature-x -b feature/x main
  cd ../dd-feature-x
  $ME setup              # once (prints the URLs)
  $ME run                # open \${WEB_HOST}:<slot>
  $ME drop --yes         # when done, then: git worktree remove ../dd-feature-x

What is separate / shared:
  separate  database devdigest_<name> in the shared container ${CONTAINER} (:${PG_PORT}),
            ports, server/clones, client/.next
  shared    API keys (copied once from the main checkout's server/.env) and
            ~/.devdigest/secrets.json (keys saved in the Settings UI apply everywhere)
  Integration tests (*.it.test.ts) use testcontainers and are isolated already.

Files: server/.env (DATABASE_URL, API_HOST, API_PORT, WEB_HOST, WEB_PORT,
DEVDIGEST_CLONE_DIR) and client/.env (API_HOST, API_PORT, WEB_PORT). The devdigest MCP
server of Claude Code follows API_HOST:API_PORT of server/.env automatically. Slot and database are pinned there,
so renaming the branch keeps the same database; setup --port / --name re-pin them.

Requires: git, docker, pnpm >= 10, npm; ss (Linux) or lsof (macOS).
EOF
}

cmd_help() {
  case "$1" in
    setup) cat <<EOF
Usage: $ME setup [--port N] [--name S]

Prepare this worktree. Idempotent: re-run it any time (after a pull, a new
migration, a dependency change).

Steps:
  1. server/.env: copied from the main checkout (API keys included) if missing,
     then DATABASE_URL, API_HOST, API_PORT, WEB_HOST, WEB_PORT,
     DEVDIGEST_CLONE_DIR are set; client/.env: API_HOST, API_PORT, WEB_PORT.
  2. Postgres container ${CONTAINER}: started (or created) if needed.
  3. Database devdigest_<name>: created if missing, kept if it exists.
  4. pnpm install in server/ and client/ (build approvals copied from the main
     checkout), npm ci in reviewer-core/ and mcp/ if missing.
  5. Migrations + demo seed on this worktree's database.

Options:
  --port N   Pin slot N (multiple of 10): web = N, API = N+1. Refused if another
             worktree already pinned it. Default: the pinned slot, else the first
             free one of ${SLOT_FIRST} … ${SLOT_LAST}.
  --name S   Use database devdigest_S. Default: the pinned name, else the branch
             (or the folder name on a detached HEAD).

Examples:
  $ME setup
  $ME setup --port 3050 --name payments
EOF
    ;;
    run) cat <<EOF
Usage: $ME run

Start this worktree's API (tsx watch) and web (next dev) in the foreground, with
live reload. Ctrl-C (or closing the terminal) stops both.

  - Leftovers of an earlier run of this worktree on its ports are stopped first;
    a port held by any other process is an error.
  - If this shell is killed hard (kill -9), a watchdog stops the stack within ~2 s.
  - Requires a prior: $ME setup
EOF
    ;;
    stop) cat <<EOF
Usage: $ME stop

Stop this worktree's web + API: a running '$ME run' (from another shell) or
processes left behind by one. Only processes started from this worktree's folder
are touched; they get SIGTERM, and SIGKILL after 10 s if still alive.
EOF
    ;;
    info) cat <<EOF
Usage: $ME info

Print this worktree's web/API/e2e URLs, its database and the API URL the devdigest
MCP server will use. The MCP server (.mcp.json) reads API_HOST + API_PORT from this worktree's
server/.env by itself, so Claude Code needs no per-worktree MCP config.
EOF
    ;;
    e2e) cat <<EOF
Usage: $ME e2e

Run ./scripts/e2e.sh (the hermetic browser e2e suite: fresh ephemeral Postgres,
own API + web) on this worktree's e2e ports: Postgres N+2, API N+3, web N+4.
Does not touch this worktree's database or a running '$ME run'.
EOF
    ;;
    drop) cat <<EOF
Usage: $ME drop --yes

Delete this worktree's database with all its data (open connections are closed).
Without --yes it only tells you what it would drop. 'setup' creates a fresh
database again.

After a successful drop it prints the commands that remove this worktree from
git: 'git worktree remove <path>' (run from the main checkout) and, optionally,
'git branch -d|-D <branch>'. It warns when uncommitted or untracked files would
make git refuse, and when this worktree's web/API is still running.
EOF
    ;;
    help) usage ;;
    *) die "unknown command: $1 (see: $ME --help)" ;;
  esac
}

CMD="${1:-}"; [ $# -gt 0 ] && shift
case "$CMD" in
  -h|--help|help) if [ $# -gt 0 ]; then cmd_help "$1"; else usage; fi; exit 0 ;;
  "") usage >&2; exit 2 ;;
  setup|run|stop|e2e|info|drop) ;;
  *) die "unknown command: $CMD (see: $ME --help)" ;;
esac

ARG_PORT=""; ARG_NAME=""; YES=0
need_value() { [ $# -ge 2 ] && [ -n "$2" ] && [ "${2#-}" = "$2" ] || die "$1 needs a value (see: $ME $CMD --help)"; }
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) cmd_help "$CMD"; exit 0 ;;
    --port)    need_value "$@"; ARG_PORT="$2"; shift 2 ;;
    --port=*)  ARG_PORT="${1#*=}"; shift ;;
    --name)    need_value "$@"; ARG_NAME="$2"; shift 2 ;;
    --name=*)  ARG_NAME="${1#*=}"; shift ;;
    --yes)     YES=1; shift ;;
    *) die "unknown option for $CMD: $1 (see: $ME $CMD --help)" ;;
  esac
done
[ -z "$ARG_PORT$ARG_NAME" ] || [ "$CMD" = "setup" ] || die "--port / --name are options of setup (see: $ME setup --help)"
[ "$YES" -eq 0 ] || [ "$CMD" = "drop" ] || die "--yes is an option of drop (see: $ME drop --help)"
[ -z "$ARG_PORT" ] || { [[ "$ARG_PORT" =~ ^[0-9]+$ ]] && [ $((ARG_PORT % 10)) -eq 0 ]; } \
  || die "--port must be a multiple of 10 (web = N, API = N+1), e.g. 3050"
[ -z "$ARG_NAME" ] || [ -n "$(printf '%s' "$ARG_NAME" | tr -cd 'A-Za-z0-9')" ] || die "--name must contain letters or digits"

# --- helpers ------------------------------------------------------------------
env_get() { [ -f "$1" ] && sed -n "s/^$2=//p" "$1" | tail -1 || true; }

# Set KEY=VALUE in an env file (replace the line or append), keeping everything else.
env_set() {
  local file="$1" key="$2" val="$3" tmp
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$val" 'BEGIN{d=0} $0 ~ "^"k"=" {print k"="v; d=1; next} {print} END{if(!d) print k"="v}' "$file" > "$tmp"
  cat "$tmp" > "$file"; rm -f "$tmp"
}

# Remove every KEY=… line from an env file, keeping everything else.
env_del() {
  local file="$1" key="$2" tmp
  [ -f "$file" ] || return 0
  tmp="$(mktemp)"
  awk -v k="$key" '$0 !~ "^"k"=" {print}' "$file" > "$tmp"
  cat "$tmp" > "$file"; rm -f "$tmp"
}

slugify() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/_/g; s/^_+//; s/_+$//'; }

# Linux: ss (lsof misses listeners there, e.g. next-server on *:PORT). macOS: lsof.
port_free() {
  if command -v ss >/dev/null; then [ -z "$(ss -ltnH "sport = :$1" 2>/dev/null)" ]
  else ! lsof -nP -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1; fi
}

kill_tree() {
  local pid="$1" kid
  [ -n "$pid" ] || return 0
  for kid in $(pgrep -P "$pid" 2>/dev/null || true); do kill_tree "$kid"; done
  kill "$pid" 2>/dev/null || true
}

listeners() {
  if command -v ss >/dev/null; then ss -ltnpH "sport = :$1" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u
  else lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null || true; fi
}
proc_cwd() {
  if [ -e "/proc/$1/cwd" ]; then readlink "/proc/$1/cwd" 2>/dev/null || true
  else lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p'; fi
}
in_worktree() { case "$(proc_cwd "$1")" in "$ROOT"|"$ROOT"/*) return 0 ;; esac; return 1; }
# A dev-stack process, judged by its command line — NOT by `comm`: Node renames its
# main thread, so node / next dev show up as "MainThread". Never matches an
# interactive shell (bash, -bash, zsh …) or a `bash -c '…'` wrapper.
stack_proc() {
  local args
  args="$(ps -o args= -p "$1" 2>/dev/null)" || return 1
  set -f; set -- $args; set +f
  case "${1:-}" in */*) set -- "${1##*/}" "${@:2}" ;; esac
  case "${1:-}" in
    node|pnpm|npm|npx|tsx|next-server) return 0 ;;
    sh)   [ "${2:-}" = "-c" ] && return 0 ;;               # pnpm's `sh -c <script>`
    bash) case "${2:-}" in *worktree.sh) [ "${3:-}" = "run" ] && return 0 ;; esac ;;
  esac
  return 1
}

tree_pids() { local kid; echo "$1"; for kid in $(pgrep -P "$1" 2>/dev/null || true); do tree_pids "$kid"; done; }
alive() { kill -0 "$1" 2>/dev/null && case "$(ps -o stat= -p "$1" 2>/dev/null)" in Z*|"") return 1 ;; esac; }

# Stop whatever THIS worktree has listening on its API/web ports — the live stack
# (`stop` from another shell) or leftovers of a `run` killed so hard its trap never
# fired. A listener counts as ours only if its cwd is inside this worktree; we climb
# to the topmost dev-stack ancestor still inside it (worktree.sh run → pnpm → sh →
# tsx watch / next dev), snapshot that whole tree, SIGTERM it, and SIGKILL whatever
# is still alive after 10 s (next-server traps SIGTERM).
stop_own() {
  local port pid top ppid pids="" left p
  for port in "$API_PORT" "$WEB_PORT"; do
    for pid in $(listeners "$port"); do
      in_worktree "$pid" || continue
      top="$pid"
      while ppid="$(ps -o ppid= -p "$top" 2>/dev/null | tr -d ' ')"; [ -n "$ppid" ] && [ "$ppid" -gt 1 ] && [ "$ppid" != "$$" ] && in_worktree "$ppid" && stack_proc "$ppid"; do
        top="$ppid"
      done
      pids="$pids $(tree_pids "$top" | tr '\n' ' ')"
    done
  done
  [ -n "${pids// /}" ] || return 0
  kill -TERM $pids 2>/dev/null || true
  for _ in $(seq 1 20); do
    left=""; for p in $pids; do alive "$p" && left="$left $p"; done
    [ -n "$left" ] || return 0
    sleep 0.5
  done
  warn "still alive after SIGTERM — SIGKILL:$left"
  kill -KILL $left 2>/dev/null || true
  sleep 0.5
  return 0
}

# --- identity of this worktree ----------------------------------------------
WORKTREES="$(git worktree list --porcelain | sed -n 's/^worktree //p')"
MAIN_ROOT="$(printf '%s\n' "$WORKTREES" | head -1)"
[ "$(cd "$MAIN_ROOT" && pwd -P)" != "$(pwd -P)" ] || die "this is the main checkout — use ./scripts/dev.sh here"

# DB name: --name > pinned in server/.env > branch > worktree folder.
PINNED_DB="$(env_get server/.env DATABASE_URL | sed -n 's#.*/\([^/?]*\).*#\1#p')"
case "$PINNED_DB" in devdigest_*) ;; *) PINNED_DB="" ;; esac
if [ -n "$ARG_NAME" ]; then DB_NAME="devdigest_$(slugify "$ARG_NAME")"
elif [ -n "$PINNED_DB" ]; then DB_NAME="$PINNED_DB"
else DB_NAME="devdigest_$(slugify "$(git branch --show-current 2>/dev/null || true)")"
     [ "$DB_NAME" != "devdigest_" ] || DB_NAME="devdigest_$(slugify "$(basename "$ROOT")")"
fi
DB_NAME="$(printf '%s' "$DB_NAME" | cut -c1-63)"
[ "$DB_NAME" != "devdigest" ] && [ "$DB_NAME" != "devdigest_" ] || die "refusing to use the main database"
SLUG="${DB_NAME#devdigest_}"

# Slot (base port) recorded in an env file: WEB_PORT rounded down to a multiple of 10.
# Also reads the older layout (API = B, web = B+1) as slot B. Empty when unset.
slot_of() {
  local w; w="$(env_get "$1" WEB_PORT)"
  [[ "$w" =~ ^[0-9]+$ ]] && echo $(( w - w % 10 )) || true
}

# Slots claimed by OTHER worktrees (from their server/.env), one per line.
claimed_ports() {
  local wt
  printf '%s\n' "$WORKTREES" | while IFS= read -r wt; do
    [ "$(cd "$wt" 2>/dev/null && pwd -P)" = "$(pwd -P)" ] && continue
    slot_of "$wt/server/.env"
  done
}

pick_slot() {
  local claimed b off ok
  claimed="$(claimed_ports)"
  b=$SLOT_FIRST
  while [ "$b" -le "$SLOT_LAST" ]; do
    ok=1
    printf '%s\n' "$claimed" | grep -qx "$b" && ok=0
    if [ "$ok" -eq 1 ]; then
      for off in 0 1 2 3 4; do port_free $((b + off)) || { ok=0; break; }; done
    fi
    [ "$ok" -eq 1 ] && { echo "$b"; return 0; }
    b=$((b + SLOT_STEP))
  done
  return 1
}

# Base port: --port > pinned in server/.env (anything but the main 3000) > free slot (setup only).
PINNED_PORT="$(slot_of server/.env)"
[ "$PINNED_PORT" != "3000" ] || PINNED_PORT=""
if [ -n "$ARG_PORT" ]; then BASE_PORT="$ARG_PORT"
elif [ -n "$PINNED_PORT" ]; then BASE_PORT="$PINNED_PORT"
elif [ "$CMD" = "setup" ]; then BASE_PORT="$(pick_slot)" || die "no free slot in ${SLOT_FIRST}–${SLOT_LAST}; pass --port N"
elif [ "$CMD" = "drop" ]; then BASE_PORT=0
else die "this worktree is not set up yet — run: ./scripts/worktree.sh setup"
fi
if [ "$CMD" = "setup" ] && printf '%s\n' "$(claimed_ports)" | grep -qx "$BASE_PORT"; then
  die "slot $BASE_PORT is already pinned by another worktree — pick another --port"
fi
WEB_PORT=$BASE_PORT
API_PORT=$((BASE_PORT + 1))
DATABASE_URL="postgres://${PG_USER}:${PG_PASS}@127.0.0.1:${PG_PORT}/${DB_NAME}"
# Hosts (scheme + host, no port) are not invented here: server/.env, else server/.env.example.
# Every URL below is ${*_HOST}:${*_PORT}.
host_of() {
  local v; v="$(env_get server/.env "$1")"
  [ -n "$v" ] || v="$(env_get server/.env.example "$1")"
  [ -n "$v" ] || die "$1 is set neither in server/.env nor in server/.env.example"
  printf '%s' "${v%/}"
}
API_HOST="$(host_of API_HOST)"
WEB_HOST="$(host_of WEB_HOST)"

# --- env files ------------------------------------------------------------------
sync_env() {
  if [ ! -f server/.env ]; then
    if [ -f "$MAIN_ROOT/server/.env" ]; then
      cp "$MAIN_ROOT/server/.env" server/.env
      log "server/.env ← main checkout (API keys included)"
    else
      cp server/.env.example server/.env
      warn "server/.env ← .env.example — add API keys (ANTHROPIC/OPENROUTER/GITHUB_TOKEN)"
    fi
  fi
  [ -f client/.env ] || cp client/.env.example client/.env
  env_set server/.env DATABASE_URL "$DATABASE_URL"
  env_set server/.env API_PORT "$API_PORT"
  env_set server/.env WEB_PORT "$WEB_PORT"
  env_set server/.env DEVDIGEST_CLONE_DIR "./clones"
  env_set server/.env API_HOST "$API_HOST"
  env_set server/.env WEB_HOST "$WEB_HOST"
  env_set client/.env API_HOST "$API_HOST"
  env_set client/.env API_PORT "$API_PORT"
  env_set client/.env WEB_PORT "$WEB_PORT"
  env_del client/.env NEXT_PUBLIC_API_BASE   # replaced by API_HOST:API_PORT (client/next.config.mjs)
}

# --- Postgres -------------------------------------------------------------------
pg_ready() {
  local state status=starting
  command -v docker >/dev/null || die "docker not found"
  state="$(docker inspect -f '{{.State.Status}}' "$CONTAINER" 2>/dev/null || echo missing)"
  case "$state" in
    running) ;;
    exited|created) log "starting Postgres container"; docker start "$CONTAINER" >/dev/null ;;
    *) log "creating Postgres container"; docker compose -f "$ROOT/docker-compose.yml" up -d ;;
  esac
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo starting)"
    [ "$status" = "healthy" ] && return 0
    sleep 1
  done
  die "Postgres did not become healthy"
}

psql_admin() { docker exec "$CONTAINER" psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 -tAc "$1"; }
db_exists()  { [ "$(psql_admin "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'")" = "1" ]; }

print_info() {
  cat <<EOF

  worktree   $ROOT
  database   $DB_NAME   (container $CONTAINER, :$PG_PORT)
  web        ${WEB_HOST}:${WEB_PORT}
  API        ${API_HOST}:${API_PORT}      (health: /health)
  e2e        ./scripts/worktree.sh e2e   (pg :$((BASE_PORT+2)), API :$((BASE_PORT+3)), web :$((BASE_PORT+4)))

  MCP        the devdigest server of .mcp.json reads API_HOST + API_PORT from server/.env → ${API_HOST}:${API_PORT}
             (no config needed; restart claude or reconnect in /mcp after a port change)

EOF
}

# After `drop`: how to remove this worktree from git. Ignored files (.env,
# node_modules, clones, .next) go with it; untracked or modified files make
# `git worktree remove` refuse — --force would discard them, so we say so.
print_remove_hint() {
  local branch dirty n main_branch running=0 p
  branch="$(git branch --show-current 2>/dev/null || true)"
  dirty="$(git status --porcelain 2>/dev/null || true)"
  main_branch="$(git -C "$MAIN_ROOT" branch --show-current 2>/dev/null || true)"
  if [ "$BASE_PORT" -gt 0 ]; then
    for p in "$WEB_PORT" "$API_PORT"; do port_free "$p" || running=1; done
  fi

  printf '\n  Next — remove this worktree from git:\n\n'
  [ "$running" -eq 0 ] || printf '    %-58s # its web/API is still running\n' "$ME stop"
  printf '    %-58s # leave the folder before removing it\n' "cd $(printf '%q' "$MAIN_ROOT")"
  printf '    %s\n' "git worktree remove $(printf '%q' "$ROOT")"
  if [ -n "$branch" ]; then
    if [ -n "$main_branch" ] && git merge-base --is-ancestor "$branch" "$main_branch" 2>/dev/null; then
      printf '    %-58s # optional: merged into %s\n' "git branch -d $(printf '%q' "$branch")" "$main_branch"
    else
      printf '    %-58s # optional: NOT merged into %s,\n' "git branch -D $(printf '%q' "$branch")" "${main_branch:-the main branch}"
      printf '    %-58s #   deletes its unmerged commits (-d would refuse)\n' ""
    fi
  fi
  printf '\n'
  if [ -n "$dirty" ]; then
    n="$(printf '%s\n' "$dirty" | wc -l | tr -d ' ')"
    warn "$n uncommitted or untracked file(s) here — 'git worktree remove' will refuse."
    printf '  Commit/push them first, or discard them: git worktree remove --force %q\n' "$ROOT"
  fi
  printf '  .env, node_modules, server/clones and client/.next are deleted with the folder.\n\n'
}

# --- commands -----------------------------------------------------------------
case "$CMD" in
  setup)
    command -v pnpm >/dev/null || die "pnpm not found"
    [ "$(git config --get core.hooksPath || true)" = ".githooks" ] || git config core.hooksPath .githooks
    sync_env
    pg_ready
    if db_exists; then log "database $DB_NAME exists — keeping it"
    else log "creating database $DB_NAME"; psql_admin "CREATE DATABASE \"${DB_NAME}\" OWNER ${PG_USER}" >/dev/null
    fi
    # pnpm ≥10 refuses unapproved build scripts; the approvals live in the git-ignored
    # <pkg>/pnpm-workspace.yaml of the main checkout — reuse them.
    for pkg in server client; do
      [ -f "$pkg/pnpm-workspace.yaml" ] || [ ! -f "$MAIN_ROOT/$pkg/pnpm-workspace.yaml" ] \
        || cp "$MAIN_ROOT/$pkg/pnpm-workspace.yaml" "$pkg/pnpm-workspace.yaml"
    done
    # Always install: a feature branch may change deps; a no-op install takes seconds.
    log "pnpm install (server)"; (cd server && pnpm install)
    log "pnpm install (client)"; (cd client && pnpm install)
    [ -d reviewer-core/node_modules ] || { log "npm ci (reviewer-core)"; (cd reviewer-core && npm ci); }
    # The devdigest MCP server (.mcp.json) runs from this worktree's mcp/ via tsx.
    [ -d mcp/node_modules ]           || { log "npm ci (mcp)";           (cd mcp && npm ci); }
    export DATABASE_URL
    log "migrate $DB_NAME"; (cd server && pnpm db:migrate)
    log "seed $DB_NAME";    (cd server && pnpm db:seed)
    log "ready"
    print_info
    ;;

  run)
    sync_env
    pg_ready
    db_exists || die "database $DB_NAME missing — run: ./scripts/worktree.sh setup"
    # Leftovers of an earlier run of THIS worktree are reaped; anything else is a conflict.
    for p in "$API_PORT" "$WEB_PORT"; do
      if ! port_free "$p"; then warn "port $p held by an earlier run of this worktree — stopping it"; stop_own; break; fi
    done
    for p in "$API_PORT" "$WEB_PORT"; do port_free "$p" || die "port $p is busy (not this worktree's process)"; done
    # dotenv never overrides already-set env, so these exports win over any stale .env.
    export DATABASE_URL API_HOST API_PORT WEB_HOST WEB_PORT
    SERVER_PID=""; WEB_PID=""; DOG_PID=""
    cleanup() {
      trap - EXIT INT TERM
      log "stopping $SLUG stack"
      kill "$DOG_PID" 2>/dev/null || true
      kill_tree "$WEB_PID"; kill_tree "$SERVER_PID"; stop_own
    }
    trap cleanup EXIT INT TERM
    log "API on :$API_PORT (db $DB_NAME)"
    (cd server && pnpm dev) & SERVER_PID=$!
    log "web on :$WEB_PORT → ${WEB_HOST}:${WEB_PORT}"
    (cd client && pnpm dev) & WEB_PID=$!   # port: exported WEB_PORT (wins over client/.env)
    # Watchdog: if this shell is killed hard (SIGKILL — no trap runs), stop the stack.
    RUN_PID=$$
    ( trap - EXIT INT TERM; while kill -0 "$RUN_PID" 2>/dev/null; do sleep 2; done; stop_own ) >/dev/null 2>&1 &
    DOG_PID=$!
    # Portable "wait for either" (bash 3.2 on macOS has no `wait -n`).
    while kill -0 "$SERVER_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do sleep 1; done
    kill -0 "$WEB_PID" 2>/dev/null || warn "web exited — see its output above"
    kill -0 "$SERVER_PID" 2>/dev/null || warn "API exited — see its output above"
    ;;

  stop)
    stop_own
    for p in "$API_PORT" "$WEB_PORT"; do port_free "$p" || warn "port $p still busy (not this worktree's process)"; done
    log "stopped $SLUG stack"
    ;;

  e2e)
    E2E_PG_PORT=$((BASE_PORT + 2)) E2E_API_PORT=$((BASE_PORT + 3)) E2E_WEB_PORT=$((BASE_PORT + 4)) \
    E2E_PG_CONTAINER="devdigest-e2e-$(printf '%s' "$SLUG" | tr '_' '-')" \
      exec "$ROOT/scripts/e2e.sh"
    ;;

  info) print_info ;;

  drop)
    [ "$YES" -eq 1 ] || die "this drops $DB_NAME with all its data — re-run: $ME drop --yes"
    pg_ready
    psql_admin "DROP DATABASE IF EXISTS \"${DB_NAME}\" WITH (FORCE)" >/dev/null
    log "dropped $DB_NAME"
    print_remove_hint
    ;;
esac
