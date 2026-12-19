import { describe, expect, it } from 'vitest';
import { loadConfig, parseEnvValue } from '../src/config.js';

describe('loadConfig — API URL resolution', () => {
  it('uses DEVDIGEST_API_URL when set, even if server/.env has a port', () => {
    const c = loadConfig({ DEVDIGEST_API_URL: 'http://api.example:8080' }, { apiHost: 'http://localhost', apiPort: '3011' });
    expect(c.apiUrl).toBe('http://api.example:8080');
    expect(c.apiUrlSource).toBe('env');
  });

  it('falls back to API_HOST:API_PORT of server/.env when DEVDIGEST_API_URL is unset', () => {
    const c = loadConfig({}, { apiHost: 'https://devdigest.example.com', apiPort: '3011' });
    expect(c.apiUrl).toBe('https://devdigest.example.com:3011');
    expect(c.apiUrlSource).toBe('project');
  });

  it('drops a trailing slash of API_HOST before appending the port', () => {
    expect(loadConfig({}, { apiHost: 'http://localhost/', apiPort: '3011' }).apiUrl).toBe('http://localhost:3011');
  });

  it('treats an empty DEVDIGEST_API_URL (what ${DEVDIGEST_API_URL:-} expands to) as unset', () => {
    const c = loadConfig({ DEVDIGEST_API_URL: '' }, { apiHost: 'http://localhost', apiPort: '3021' });
    expect(c.apiUrl).toBe('http://localhost:3021');
    expect(c.apiUrlSource).toBe('project');
  });

  it('fails without DEVDIGEST_API_URL and without API_HOST/API_PORT — there is no default URL', () => {
    for (const project of [undefined, {}, { apiHost: undefined, apiPort: undefined }, { apiHost: '', apiPort: '' }]) {
      expect(() => loadConfig({ DEVDIGEST_API_URL: '' }, project)).toThrow(
        /No API URL: set DEVDIGEST_API_URL, or API_HOST and API_PORT in server\/\.env/,
      );
    }
  });

  it('names the missing half when server/.env has only API_PORT or only API_HOST', () => {
    expect(() => loadConfig({}, { apiPort: '3011' })).toThrow(/API_HOST missing in server\/\.env.*DEVDIGEST_API_URL/);
    expect(() => loadConfig({}, { apiHost: 'http://localhost' })).toThrow(/API_PORT missing in server\/\.env/);
  });

  it.each(['localhost', 'http://localhost:3001', 'http://localhost/api', 'not a url'])(
    'rejects API_HOST=%s from server/.env (scheme + host only) with a hint',
    (bad) => {
      expect(() => loadConfig({}, { apiHost: bad, apiPort: '3011' })).toThrow(
        /Invalid API_HOST in server\/\.env.*DEVDIGEST_API_URL/,
      );
    },
  );

  it('strips trailing slashes from an explicit URL', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:4000///' }).apiUrl).toBe('http://localhost:4000');
  });

  it.each(['abc', '0', '65536', '30.5', '-1'])('rejects API_PORT=%s from server/.env with a hint', (bad) => {
    expect(() => loadConfig({}, { apiHost: 'http://localhost', apiPort: bad })).toThrow(/Invalid API_PORT in server\/\.env.*DEVDIGEST_API_URL/);
  });

  it('does not validate server/.env when DEVDIGEST_API_URL overrides it', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:4000' }, { apiHost: 'bad', apiPort: 'abc' }).apiUrl).toBe(
      'http://localhost:4000',
    );
  });

  it('rejects an invalid DEVDIGEST_API_URL', () => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'not a url' })).toThrow(/Invalid devdigest-mcp environment/);
  });

  it.each(['${DEVDIGEST_API_URL}', '${DEVDIGEST_API_URL:-}', '${DEVDIGEST_API_URL:-http://x:1}'])(
    'treats the unexpanded reference %s (a client without .mcp.json expansion) as unset and warns',
    (literal) => {
      const c = loadConfig({ DEVDIGEST_API_URL: literal }, { apiHost: 'http://localhost', apiPort: '3011' });
      expect(c.apiUrl).toBe('http://localhost:3011');
      expect(c.apiUrlSource).toBe('project');
      expect(c.warnings).toHaveLength(1);
      expect(c.warnings[0]).toContain(`DEVDIGEST_API_URL is the unexpanded reference "${literal}"`);
    },
  );

  it('applies the unexpanded-reference rule to every variable, and warns about none when all are real', () => {
    const c = loadConfig(
      { DEVDIGEST_API_URL: 'http://localhost:4000', DEVDIGEST_MCP_POLL_MS: '${DEVDIGEST_MCP_POLL_MS:-}' },
    );
    expect(c.pollMs).toBe(3000);
    expect(c.warnings).toEqual([expect.stringContaining('DEVDIGEST_MCP_POLL_MS')]);
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:4000' }).warnings).toEqual([]);
  });

  it('does not treat a value that merely contains ${…} as unexpanded — only a whole reference is', () => {
    const c = loadConfig({ DEVDIGEST_API_URL: 'http://${HOST}:3001' }, { apiHost: 'http://localhost', apiPort: '3011' });
    expect(c.apiUrlSource).toBe('env');
    expect(c.warnings).toEqual([]);
  });

  it('keeps the other settings independent of the URL source', () => {
    const c = loadConfig(
      { DEVDIGEST_MCP_POLL_MS: '5000', DEVDIGEST_MCP_RUN_TIMEOUT_MS: '9000' },
      { apiHost: 'http://localhost', apiPort: '3011' },
    );
    expect(c).toMatchObject({ pollMs: 5000, runTimeoutMs: 9000, apiUrl: 'http://localhost:3011' });
  });
});

describe('parseEnvValue', () => {
  it('reads a plain KEY=value line among others', () => {
    expect(parseEnvValue('DATABASE_URL=postgres://x\nAPI_PORT=3011\nWEB_PORT=3010\n', 'API_PORT')).toBe('3011');
  });

  it('returns undefined for a missing key or an empty value', () => {
    expect(parseEnvValue('WEB_PORT=3010\n', 'API_PORT')).toBeUndefined();
    expect(parseEnvValue('API_PORT=\n', 'API_PORT')).toBeUndefined();
    expect(parseEnvValue('', 'API_PORT')).toBeUndefined();
  });

  it('matches the whole key, not a prefix or suffix', () => {
    expect(parseEnvValue('E2E_API_PORT=3103\nAPI_PORTS=1\n', 'API_PORT')).toBeUndefined();
  });

  it('ignores comment lines and strips trailing comments of unquoted values', () => {
    expect(parseEnvValue('# API_PORT=1111\nAPI_PORT=3011   # worktree slot\n', 'API_PORT')).toBe('3011');
  });

  it('handles export, whitespace, quotes and CRLF', () => {
    expect(parseEnvValue('export API_PORT=3011\n', 'API_PORT')).toBe('3011');
    expect(parseEnvValue('  API_PORT = 3011  \n', 'API_PORT')).toBe('3011');
    expect(parseEnvValue('API_PORT="3011"\n', 'API_PORT')).toBe('3011');
    expect(parseEnvValue("API_PORT='3011'\r\nX=1\r\n", 'API_PORT')).toBe('3011');
    expect(parseEnvValue('NOTE="a # not a comment"\n', 'NOTE')).toBe('a # not a comment');
  });

  it('lets the last assignment win', () => {
    expect(parseEnvValue('API_PORT=3001\nAPI_PORT=3011\n', 'API_PORT')).toBe('3011');
  });
});
