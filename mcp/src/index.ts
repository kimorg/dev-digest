/**
 * Composition root (stdio). stdout carries ONLY JSON-RPC — every log goes to stderr.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createHttpApi } from './adapters/http-api.js';
import { loadConfig, type ApiUrlSource } from './config.js';
import { PROJECT_ENV_FILE, readProjectEnv } from './project-env.js';
import { buildServer } from './server.js';

const SOURCE_LABEL: Record<ApiUrlSource, string> = {
  env: 'from DEVDIGEST_API_URL',
  project: `from API_HOST + API_PORT in ${PROJECT_ENV_FILE}`,
};

function main(): void {
  let config;
  try {
    config = loadConfig(process.env, readProjectEnv());
  } catch (err) {
    console.error(`[devdigest-mcp] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const api = createHttpApi({ apiUrl: config.apiUrl });
  const handle = serveStdio(() => buildServer({ api, config }), {
    onerror: (err) => console.error('[devdigest-mcp] transport error:', err),
  });

  let closing = false;
  const shutdown = (): void => {
    if (closing) return;
    closing = true;
    handle.close().finally(() => process.exit(0));
  };
  process.stdin.on('end', shutdown);
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  for (const warning of config.warnings) console.error(`[devdigest-mcp] warning: ${warning}`);
  console.error(`[devdigest-mcp] ready — API at ${config.apiUrl} (${SOURCE_LABEL[config.apiUrlSource]})`);
}

main();
