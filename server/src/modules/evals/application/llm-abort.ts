import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';

/**
 * Wraps a provider so every structured call carries `signal`: aborting it cancels the
 * in-flight HTTP request of the adapter (and stops its reprompt loop) instead of only
 * ignoring the answer.
 */
export function withAbortSignal(llm: LLMProvider, signal: AbortSignal): LLMProvider {
  return {
    id: llm.id,
    listModels: () => llm.listModels(),
    complete: (req) => llm.complete(req),
    embed: (texts) => llm.embed(texts),
    completeStructured: <T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> =>
      llm.completeStructured({ ...req, signal: req.signal ?? signal }),
  };
}
