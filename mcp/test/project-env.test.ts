import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PROJECT_ENV_FILE, readProjectEnv } from '../src/project-env.js';

const dir = mkdtempSync(path.join(tmpdir(), 'devdigest-mcp-env-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('readProjectEnv', () => {
  it('points at server/.env of the checkout the MCP code lives in', () => {
    const checkout = path.resolve(__dirname, '..', '..');
    expect(PROJECT_ENV_FILE).toBe(path.join(checkout, 'server', '.env'));
  });

  it('returns API_HOST and API_PORT from the file', () => {
    const file = path.join(dir, 'with-port.env');
    writeFileSync(
      file,
      'DATABASE_URL=postgres://u:p@127.0.0.1:5432/devdigest_x\nAPI_HOST=http://localhost\nAPI_PORT=3011\nWEB_PORT=3010\n',
    );
    expect(readProjectEnv(file)).toEqual({ apiHost: 'http://localhost', apiPort: '3011' });
  });

  it('returns no host or port when the file has neither', () => {
    const file = path.join(dir, 'no-port.env');
    writeFileSync(file, 'WEB_PORT=3010\n');
    expect(readProjectEnv(file)).toEqual({ apiHost: undefined, apiPort: undefined });
  });

  it('returns {} when the file does not exist (only DEVDIGEST_API_URL can supply the URL)', () => {
    expect(readProjectEnv(path.join(dir, 'missing.env'))).toEqual({});
  });

  it('throws a readable error for other read failures', () => {
    const asDir = path.join(dir, 'is-a-directory');
    mkdirSync(asDir);
    expect(() => readProjectEnv(asDir)).toThrow(/cannot read .*is-a-directory/);
  });
});
