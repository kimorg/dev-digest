import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';

/**
 * Scheme + host of a service, WITHOUT port or path (`http://localhost`,
 * `https://devdigest.example.com`). Required — there is deliberately no default
 * host in code: each environment sets it, and the port is appended from
 * `API_PORT` / `WEB_PORT` (`${HOST}:${PORT}`).
 */
const HostUrl = z
  .string({ required_error: 'is required: scheme + host without port (see server/.env.example)' })
  .url()
  .refine((v) => {
    // Refinements still run after a failed .url() check, so parse defensively.
    if (!URL.canParse(v)) return false;
    const u = new URL(v);
    return u.port === '' && u.pathname === '/' && !u.search && !u.hash;
  }, 'must be scheme + host only — no port, path or query (the port comes from *_PORT)')
  .transform((v) => v.replace(/\/+$/, ''));

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:5432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  API_HOST: HostUrl,
  WEB_HOST: HostUrl,
  // 1–65535: originOf() relies on it — the URL port setter silently ignores an invalid port.
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  WEB_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  webPort: number;
  /** Absolute path where repos are cloned (~/.devdigest/workspace by default). */
  cloneDir: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Public origin of this API: `${API_HOST}:${API_PORT}` (default port dropped). */
  apiOrigin: string;
  /** Allowed CORS origin of the web app: `${WEB_HOST}:${WEB_PORT}`, as browsers send it (default port dropped). */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /** Per-case eval timeout override (ms); tests shorten the 120 s default. Not read from env. */
  evalCaseTimeoutMs?: number;
};

/**
 * `${host}:${port}` as the browser writes it in `Origin`: through `URL`, so the
 * scheme's default port is dropped (`https://x` + 443 → `https://x`). A plain
 * template would keep `:443`, and the CORS allowlist compares strings exactly.
 */
function originOf(host: string, port: number): string {
  const url = new URL(host);
  url.port = String(port);
  return url.origin;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
    throw new Error(`Invalid server environment (server/.env): ${detail}`);
  }
  const parsed = result.data;
  const cloneDirRaw =
    parsed.DEVDIGEST_CLONE_DIR ?? join(homedir(), '.devdigest', 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    webPort: parsed.WEB_PORT,
    cloneDir,
    secretsPath: join(homedir(), '.devdigest', 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    apiOrigin: originOf(parsed.API_HOST, parsed.API_PORT),
    webOrigin: originOf(parsed.WEB_HOST, parsed.WEB_PORT),
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
  };
}
