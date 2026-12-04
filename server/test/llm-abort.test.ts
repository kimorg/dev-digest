import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { ClientOptions } from '@anthropic-ai/sdk';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

/**
 * SPEC-007 AC-60, EC-12: aborting `StructuredRequest.signal` must cancel the in-flight HTTP
 * request of the adapter (not just ignore the answer) and must not trigger a retry.
 */

const Answer = z.object({ answer: z.string() });
const messages = [
  { role: 'system' as const, content: 's' },
  { role: 'user' as const, content: 'u' },
];

async function settle(p: Promise<unknown>): Promise<{ ms: number; rejected: boolean }> {
  const t0 = Date.now();
  try {
    await p;
    return { ms: Date.now() - t0, rejected: false };
  } catch {
    return { ms: Date.now() - t0, rejected: true };
  }
}

describe('AnthropicProvider — abort (stub fetch)', () => {
  it('rejects within 1 s of the abort, the request saw an aborted signal, and nothing is retried', async () => {
    const seen: AbortSignal[] = [];
    const fetch = (_url: unknown, init?: { signal?: AbortSignal | null }) =>
      new Promise<Response>((_resolve, reject) => {
        const s = init?.signal;
        if (s) seen.push(s);
        s?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const llm = new AnthropicProvider('k', { fetch: fetch as unknown as ClientOptions['fetch'], maxRetries: 2 });

    const ctrl = new AbortController();
    const pending = llm.completeStructured({
      model: 'claude-sonnet-5-5',
      schema: Answer,
      schemaName: 'Answer',
      messages,
      signal: ctrl.signal,
    });
    setTimeout(() => ctrl.abort(new Error('case timeout')), 50);

    const r = await settle(pending);
    expect(r.rejected).toBe(true);
    expect(r.ms).toBeLessThan(1000);
    expect(seen).toHaveLength(1); // one HTTP attempt: no retry after the abort
    expect(seen[0]!.aborted).toBe(true);
  });
});

describe('OpenRouterProvider — abort (loopback http server)', () => {
  it('rejects within 1 s of the abort and the server saw a single request', async () => {
    let requests = 0;
    const server = createServer(() => {
      requests++; // never answers
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    try {
      const llm = new OpenRouterProvider('k', {
        baseURL: `http://127.0.0.1:${port}/v1`,
        timeoutMs: 30_000,
        maxRetries: 2,
      });
      const ctrl = new AbortController();
      const pending = llm.completeStructured({
        model: 'm',
        schema: Answer,
        schemaName: 'Answer',
        messages,
        signal: ctrl.signal,
      });
      setTimeout(() => ctrl.abort(new Error('case timeout')), 100);

      const r = await settle(pending);
      expect(r.rejected).toBe(true);
      expect(r.ms).toBeLessThan(1000);
      await new Promise((res) => setTimeout(res, 200)); // a retry would have arrived by now
      expect(requests).toBe(1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
