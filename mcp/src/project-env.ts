/**
 * Composition-time I/O: read what this checkout's `server/.env` says about the API.
 *
 * The MCP code lives inside the checkout it serves (main or any git worktree), so the
 * file is found relative to this module — independent of the MCP client and its cwd.
 * Only `API_HOST` and `API_PORT` are taken; nothing from `server/` is imported (see AGENTS.md).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnvValue, type ProjectEnv } from './config.js';

/** `<checkout>/server/.env`, resolved from `mcp/src/`. */
export const PROJECT_ENV_FILE = fileURLToPath(new URL('../../server/.env', import.meta.url));

/** Missing file → `{}` (then only DEVDIGEST_API_URL can supply the URL); any other read error is thrown. */
export function readProjectEnv(file: string = PROJECT_ENV_FILE): ProjectEnv {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { apiHost: parseEnvValue(text, 'API_HOST'), apiPort: parseEnvValue(text, 'API_PORT') };
}
