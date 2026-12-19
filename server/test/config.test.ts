import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

/** A minimal env: only what loadConfig requires, so `.env` values never leak in. */
const env = (over: Record<string, string | undefined> = {}) =>
  ({ API_HOST: 'http://localhost', WEB_HOST: 'http://localhost', ...over }) as NodeJS.ProcessEnv;

describe('loadConfig — origins are ${*_HOST}:${*_PORT}', () => {
  it('composes the API origin and the CORS web origin from host + port', () => {
    const c = loadConfig(env({ API_HOST: 'https://api.example.com', WEB_HOST: 'https://app.example.com', API_PORT: '8443', WEB_PORT: '443' }));
    expect(c.apiOrigin).toBe('https://api.example.com:8443');
    expect(c.webOrigin).toBe('https://app.example.com:443');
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
