import { describe, it, expect } from 'vitest';
import { redactSecrets, redactSecretsDeep } from '../src/platform/redact.js';
import { RunBus } from '../src/platform/sse.js';

/** SPEC-008 AC-119, AC-122: secrets in error text are replaced with `***`. */

describe('redactSecrets', () => {
  it.each([
    ['an Authorization header', '401 Authorization: Bearer abc.def-123456', 'abc.def-123456'],
    ['a non-Bearer Authorization value', 'request had Authorization: s3cretvalue99', 's3cretvalue99'],
    ['a bare Bearer value', 'upstream rejected Bearer eyJhbGciOi.payload.sig', 'eyJhbGciOi.payload.sig'],
    ['an OpenAI key', 'invalid key sk-proj-AbC123456789', 'AbC123456789'],
    ['an OpenRouter key', 'invalid key sk-or-v1-0123456789abcdef', '0123456789abcdef'],
    ['an Anthropic key', 'invalid key sk-ant-api03-ZZZ999888', 'ZZZ999888'],
    ['a GitHub token', 'clone failed for https://x:ghp_AAAA1111BBBB@github.com/a/b', 'AAAA1111BBBB'],
    ['a fine-grained GitHub token', 'bad credentials github_pat_11ABC_xyz789', '11ABC_xyz789'],
  ])('replaces %s', (_name, text, secret) => {
    const out = redactSecrets(text);
    expect(out).toContain('***');
    expect(out).not.toContain(secret);
  });

  it('leaves ordinary error text unchanged', () => {
    const text = 'Bearer token missing: task-force risk check failed for src/a.ts:12 (HTTP 500)';
    expect(redactSecrets(text)).toBe(text);
  });
});

describe('redactSecretsDeep', () => {
  it('redacts strings at any depth and keeps every other value', () => {
    const at = new Date(0);
    expect(
      redactSecretsDeep({ cause: 'key sk-test-SECRET', list: [{ e: 'Bearer abcdef123456' }, 7, null], ok: true, at }),
    ).toEqual({ cause: 'key ***', list: [{ e: 'Bearer ***' }, 7, null], ok: true, at });
    expect(redactSecretsDeep(undefined)).toBeUndefined();
  });
});

describe('RunBus.publish (AC-122)', () => {
  it('redacts the message for the live subscriber and in the buffer the Live log is saved from', () => {
    const bus = new RunBus();
    const live: string[] = [];
    bus.subscribe('run-redact', (e) => live.push(e.msg));

    bus.publish('run-redact', 'error', 'Run failed: Authorization: Bearer sk-test-SECRET');

    expect(live).toHaveLength(1);
    expect(live[0]).toContain('***');
    expect(live[0]).not.toContain('SECRET');
    expect(bus.buffer('run-redact').map((e) => e.msg)).toEqual(live);
  });
});
