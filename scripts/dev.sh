#!/usr/bin/env bash
#
# DevDigest local bootstrap — bring the whole stack up from zero.
#
#   ./scripts/dev.sh              # full: docker → migrate → seed → server + client
#   ./scripts/dev.sh --no-seed    # skip the demo seed
#   ./scripts/dev.sh --no-client  # run only Postgres + API (no Next.js)
#   ./scripts/dev.sh --db-only    # just Postgres + migrate + seed, then exit
#
# Idempotent: re-running installs only what's missing, migrations and seed
# both upsert. Ctrl-C stops the dev servers and leaves Postgres running.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CONTAINER="devdigest-postgres"
RUN_SEED=1
RUN_CLIENT=1
DB_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --no-seed)   RUN_SEED=0 ;;
    --no-client) RUN_CLIENT=0 ;;
    --db-only)   DB_ONLY=1 ;;
    -h|--help)   sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown flag: $arg" >&2; exit 2 ;;
  esac
done

log()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }

# --- prerequisites -----------------------------------------------------------
command -v docker >/dev/null || { echo "docker not found"; exit 1; }
command -v pnpm   >/dev/null || { echo "pnpm not found (npm i -g pnpm)"; exit 1; }

# --- git hooks (PR self-review gate, see .claude/skills/pr-self-review) ------
if [ "$(git config --get core.hooksPath || true)" != ".githooks" ]; then
  git config core.hooksPath .githooks
  log "enabled PR self-review git hooks (core.hooksPath=.githooks)"
fi

# --- env files ---------------------------------------------------------------
for dir in server client; do
  if [ ! -f "$dir/.env" ] && [ -f "$dir/.env.example" ]; then
    cp "$dir/.env.example" "$dir/.env"
    warn "created $dir/.env from .env.example — add your API keys (OPENAI/ANTHROPIC/GITHUB_TOKEN) in server/.env"
  fi
done
# URLs are ${*_HOST}:${*_PORT} with no default host in code: an older .env may lack
# the keys, so append any that are missing from .env.example (existing values win).
backfill_env() { # <dir> <KEY>...
  local dir="$1" key line; shift
  for key in "$@"; do
    grep -q "^${key}=" "$dir/.env" && continue
    line="$(grep -m1 "^${key}=" "$dir/.env.example" || true)"
    [ -n "$line" ] || continue
    [ -z "$(tail -c1 "$dir/.env")" ] || printf '\n' >> "$dir/.env"   # no newline at EOF
    printf '%s\n' "$line" >> "$dir/.env"
    warn "added $line to $dir/.env (from .env.example)"
  done
}
backfill_env server API_HOST WEB_HOST

# The web app and the API must agree, or every browser request fails CORS: the
# client calls ${API_HOST}:${API_PORT}, the API allows only ${WEB_HOST}:${WEB_PORT}.
# Source of truth: the shell, else server/.env, else the config defaults. Exported,
# they win over both .env files (dotenv / Next never override set env) in this run.
env_get() { sed -n "s/^$2=//p" "$1" | tail -1; }
API_HOST="${API_HOST:-$(env_get server/.env API_HOST)}"; API_HOST="${API_HOST%/}"
WEB_HOST="${WEB_HOST:-$(env_get server/.env WEB_HOST)}"; WEB_HOST="${WEB_HOST%/}"
API_PORT="${API_PORT:-$(env_get server/.env API_PORT)}"; API_PORT="${API_PORT:-3001}"
WEB_PORT="${WEB_PORT:-$(env_get server/.env WEB_PORT)}"; WEB_PORT="${WEB_PORT:-3000}"
export API_HOST API_PORT WEB_HOST WEB_PORT
# client/.env serves a bare `pnpm dev` in client/: fill what is missing from the
# values above (not from client/.env.example — its API_PORT may not be this API's),
# warn where it disagrees, drop the NEXT_PUBLIC_API_BASE of older layouts (ignored).
for key in API_HOST API_PORT WEB_PORT; do
  have="$(env_get client/.env "$key")"
  if [ -z "$have" ] && ! grep -q "^${key}=" client/.env; then
    [ -z "$(tail -c1 client/.env)" ] || printf '\n' >> client/.env
    printf '%s=%s\n' "$key" "${!key}" >> client/.env
    warn "added ${key}=${!key} to client/.env (from server/.env)"
  elif [ "${have%/}" != "${!key}" ]; then
    warn "client/.env has ${key}=${have}, the API uses ${!key} — this run uses ${!key}; a bare 'pnpm dev' in client/ would not"
  fi
done
if grep -q '^NEXT_PUBLIC_API_BASE=' client/.env; then
  tmp="$(mktemp)"; grep -v '^NEXT_PUBLIC_API_BASE=' client/.env > "$tmp" || true
  cat "$tmp" > client/.env; rm -f "$tmp"
  warn "removed NEXT_PUBLIC_API_BASE from client/.env (replaced by API_HOST:API_PORT)"
fi

# --- Postgres ----------------------------------------------------------------
# The container name is fixed (container_name: devdigest-postgres), so if one is
# already running (possibly under another compose project) we reuse it instead
# of failing on a name conflict. If it exists but is stopped, start it; else
# create it via compose.
state="$(docker inspect -f '{{.State.Status}}' "$CONTAINER" 2>/dev/null || echo "missing")"
case "$state" in
  running) log "Postgres container already running — reusing it" ;;
  exited|created) log "starting existing Postgres container"; docker start "$CONTAINER" >/dev/null ;;
  *)       log "starting Postgres (docker compose up -d)"; docker compose up -d ;;
esac

log "waiting for Postgres to be healthy"
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || echo "starting")"
  [ "$status" = "healthy" ] && break
  sleep 1
done
[ "${status:-}" = "healthy" ] || { echo "Postgres did not become healthy in time"; exit 1; }
log "Postgres healthy"

# --- install deps (only if missing) ------------------------------------------
install_if_needed() {
  if [ ! -d "$1/node_modules" ]; then
    log "installing deps in $1"
    (cd "$1" && pnpm install)
  fi
}
install_if_needed server
[ "$DB_ONLY" -eq 0 ] && [ "$RUN_CLIENT" -eq 1 ] && install_if_needed client
# reviewer-core's RAW source is imported by the API at runtime (tsconfig alias);
# without its deps the API crashes at boot with ERR_MODULE_NOT_FOUND. It uses npm.
[ -d reviewer-core/node_modules ] || { log "installing deps in reviewer-core"; (cd reviewer-core && npm ci); }

# --- migrate + seed ----------------------------------------------------------
log "applying migrations"
(cd server && pnpm db:migrate)

if [ "$RUN_SEED" -eq 1 ]; then
  log "seeding demo data"
  (cd server && pnpm db:seed)
fi

if [ "$DB_ONLY" -eq 1 ]; then
  log "DB ready. Postgres is running; server/client not started (--db-only)."
  exit 0
fi

# --- dev servers -------------------------------------------------------------
SERVER_PID=""
cleanup() {
  log "shutting down dev servers (Postgres stays up; stop it with: docker compose down)"
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

log "starting API on ${API_HOST}:${API_PORT} (server)"
(cd server && pnpm dev) &
SERVER_PID=$!

if [ "$RUN_CLIENT" -eq 1 ]; then
  log "starting web on ${WEB_HOST}:${WEB_PORT} (client) — Ctrl-C to stop both"
  (cd client && pnpm dev)
else
  log "API running (PID $SERVER_PID) — Ctrl-C to stop"
  wait "$SERVER_PID"
fi
