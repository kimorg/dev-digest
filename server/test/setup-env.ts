/**
 * Test-only defaults for the hosts `loadConfig` requires (no default host in code —
 * see `HostUrl` in src/platform/config.ts). Tests never reach these hosts: they only
 * need a valid value so the app can be built from `process.env`. `??=` keeps any value
 * the shell or CI exports; `config.test.ts` passes its own env and is unaffected.
 *
 * Lets `pnpm test` run without `server/.env` (fresh clone, CI) — so the workflows
 * do not have to declare API_HOST / WEB_HOST.
 */
process.env.API_HOST ??= 'http://localhost';
process.env.WEB_HOST ??= 'http://localhost';
