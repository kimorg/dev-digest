import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

/** A minimal env: only what loadConfig requires, so `.env` values never leak in. */
const env = (over: Record<string, string | undefined> = {}) =>
  ({ API_HOST: 'http://localhost', WEB_HOST: 'http://localhost', ...over }) as NodeJS.ProcessEnv;

describe('loadConfig — origins are ${*_HOST}:${*_PORT}', () => {
  it('composes the API origin and the CORS web origin from host + port', () => {
    const c = loadConfig(env({ API_HOST: 'https://api.example.com', WEB_HOST: 'https://app.example.com', API_PORT: '8443', WEB_PORT: '443' }));
    expect(c.apiOrigin).toBe('https://api.example.com:8443');
    expect(c.webOrigin).toBe('https://app.example.com');
  });

  // Browsers omit the scheme's default port from `Origin`, and @fastify/cors compares
  // strings exactly: `https://app.example.com:443` would reject every request from the UI.
  it.each([
    ['https://app.example.com', '443', 'https://app.example.com'],
    ['http://app.example.com', '80', 'http://app.example.com'],
    ['https://app.example.com', '80', 'https://app.example.com:80'],
    ['http://app.example.com', '443', 'http://app.example.com:443'],
  ])('CORS web origin %s + port %s is %s (default port dropped, like the Origin header)', (host, port, origin) => {
    expect(loadConfig(env({ WEB_HOST: host, WEB_PORT: port })).webOrigin).toBe(origin);
  });

  it.each(['0', '70000', '-1'])('rejects WEB_PORT=%s — out of 1–65535 (URL would silently drop it)', (bad) => {
    expect(() => loadConfig(env({ WEB_PORT: bad }))).toThrow(/WEB_PORT/);
  });

  it('drops the default port of the API origin too', () => {
    expect(loadConfig(env({ API_HOST: 'https://api.example.com', API_PORT: '443' })).apiOrigin).toBe('https://api.example.com');
  });

  it('drops a trailing slash of the host before appending the port', () => {
    expect(loadConfig(env({ WEB_HOST: 'http://localhost/', WEB_PORT: '3100' })).webOrigin).toBe('http://localhost:3100');
  });

  it.each(['API_HOST', 'WEB_HOST'])('fails when %s is missing — there is no default host', (key) => {
    expect(() => loadConfig(env({ [key]: undefined }))).toThrow(
      new RegExp(`Invalid server environment \\(server/\\.env\\): .*${key} is required`),
    );
  });

  it.each(['localhost', 'http://localhost:3001', 'http://localhost/api', 'http://localhost?x=1'])(
    'rejects API_HOST=%s: scheme + host only, the port comes from API_PORT',
    (bad) => {
      expect(() => loadConfig(env({ API_HOST: bad }))).toThrow(/API_HOST/);
    },
  );
});
