import { z } from 'zod';
import {
  DEFAULT_POLL_MS,
  DEFAULT_RUN_TIMEOUT_MS,
  MIN_POLL_MS,
} from './constants.js';

const Env = z.object({
  DEVDIGEST_API_URL: z.string().url().optional(),
  DEVDIGEST_MCP_RUN_TIMEOUT_MS: z.coerce.number().int().positive().default(DEFAULT_RUN_TIMEOUT_MS),
  DEVDIGEST_MCP_POLL_MS: z.coerce.number().int().min(MIN_POLL_MS).default(DEFAULT_POLL_MS),
});

const ApiPort = z.coerce.number().int().min(1).max(65_535);

/** Scheme + host without port, path or query (`http://localhost`); trailing slashes dropped. */
const ApiHost = z
  .string()
  .url()
  .refine((v) => {
    // Refinements still run after a failed .url() check, so parse defensively.
    if (!URL.canParse(v)) return false;
    const u = new URL(v);
    return u.port === '' && u.pathname === '/' && !u.search && !u.hash;
  })
  .transform((v) => v.replace(/\/+$/, ''));

/** Where `apiUrl` came from — logged at startup so a wrong target is easy to spot. */
export type ApiUrlSource = 'env' | 'project';

export interface Config {
  /** API base URL without a trailing slash. */
  apiUrl: string;
  apiUrlSource: ApiUrlSource;
  runTimeoutMs: number;
  pollMs: number;
  /** Non-fatal config problems for the startup log (stderr), e.g. an unexpanded `${VAR}`. */
  warnings: string[];
}

/** A whole value that is still a `${VAR}` / `${VAR:-x}` reference: the MCP client did not expand it. */
const UNEXPANDED_REF = /^\$\{[^}]*\}$/;

/** Values read from the checkout this server runs in (see `project-env.ts`). */
export interface ProjectEnv {
  /** Raw `API_HOST` of the checkout's `server/.env` (scheme + host, no port); undefined when missing. */
  apiHost?: string;
  /** Raw `API_PORT` of the checkout's `server/.env`; undefined when the file or key is missing. */
  apiPort?: string;
}

/**
 * Parse the environment once, at startup. Empty values count as unset, and so does a value
 * that is still a literal `${…}` reference — Claude Code expands those in `.mcp.json`, other
 * clients (MCP Inspector 2.13.0) pass them through as text. Such a value is reported in
 * `warnings` instead of failing, since it can never be a valid setting.
 *
 * API URL, first match wins:
 *   1. `DEVDIGEST_API_URL` — explicit override (e.g. an API on another host);
 *   2. `API_HOST` + `API_PORT` of this checkout's `server/.env` → `<API_HOST>:<API_PORT>`, so
 *      every git worktree talks to its own API without per-worktree config.
 * There is no default host in code: with neither source, startup fails with a hint.
 */
export function loadConfig(env: Record<string, string | undefined>, project: ProjectEnv = {}): Config {
  const warnings: string[] = [];
  const pick = (key: keyof z.input<typeof Env>) => {
    const value = env[key];
    if (!value) return undefined;
    if (UNEXPANDED_REF.test(value)) {
      warnings.push(`${key} is the unexpanded reference "${value}" — the MCP client did not substitute it; treated as unset`);
      return undefined;
    }
    return value;
  };
  const parsed = Env.safeParse({
    DEVDIGEST_API_URL: pick('DEVDIGEST_API_URL'),
    DEVDIGEST_MCP_RUN_TIMEOUT_MS: pick('DEVDIGEST_MCP_RUN_TIMEOUT_MS'),
    DEVDIGEST_MCP_POLL_MS: pick('DEVDIGEST_MCP_POLL_MS'),
  });
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid devdigest-mcp environment — ${detail}`);
  }

  let apiUrl: string;
  let apiUrlSource: ApiUrlSource;
  if (parsed.data.DEVDIGEST_API_URL) {
    apiUrl = parsed.data.DEVDIGEST_API_URL;
    apiUrlSource = 'env';
  } else if (project.apiHost || project.apiPort) {
    const missing = [!project.apiHost && 'API_HOST', !project.apiPort && 'API_PORT'].filter(Boolean);
    if (missing.length > 0) {
      throw new Error(`${missing.join(' and ')} missing in server/.env — set it, or set DEVDIGEST_API_URL`);
    }
    const host = ApiHost.safeParse(project.apiHost);
    if (!host.success) {
      throw new Error(
        `Invalid API_HOST in server/.env: "${project.apiHost}" — expected scheme + host without port ` +
          '(see server/.env.example), or set DEVDIGEST_API_URL',
      );
    }
    const port = ApiPort.safeParse(project.apiPort);
    if (!port.success) {
      throw new Error(
        `Invalid API_PORT in server/.env: "${project.apiPort}" — expected 1–65535, or set DEVDIGEST_API_URL`,
      );
    }
    apiUrl = `${host.data}:${port.data}`;
    apiUrlSource = 'project';
  } else {
    throw new Error(
      'No API URL: set DEVDIGEST_API_URL, or API_HOST and API_PORT in server/.env (see server/.env.example)',
    );
  }

  return {
    apiUrl: apiUrl.replace(/\/+$/, ''),
    apiUrlSource,
    runTimeoutMs: parsed.data.DEVDIGEST_MCP_RUN_TIMEOUT_MS,
    pollMs: parsed.data.DEVDIGEST_MCP_POLL_MS,
    warnings,
  };
}

/**
 * Value of `key` in dotenv text, or undefined when absent or empty. Pure (no I/O).
 * Handles `export KEY=…`, surrounding quotes, trailing ` # comments` on unquoted
 * values and blank/comment lines; the last assignment wins.
 */
export function parseEnvValue(text: string, key: string): string | undefined {
  let value: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '');
    const eq = line.indexOf('=');
    if (line.startsWith('#') || eq <= 0 || line.slice(0, eq).trim() !== key) continue;
    let v = line.slice(eq + 1).trim();
    const quoted = /^(["'])(.*)\1$/.exec(v);
    value = quoted ? (quoted[2] ?? '') : v.replace(/\s+#.*$/, '');
  }
  return value ? value : undefined;
}
