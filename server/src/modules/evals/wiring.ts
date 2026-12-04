import type { Container } from '../../platform/container.js';
import { EvalCaseRepository } from './repository/case.repo.js';
import { EvalRunRepository } from './repository/run.repo.js';
import { EvalSourceRepository } from './repository/source.repo.js';
import { EvalService } from './service.js';
import { EvalExecutor } from './application/executor.js';
import { EVAL_CASE_TIMEOUT_MS } from './constants.js';

export interface EvalModule {
  service: EvalService;
  executor: EvalExecutor;
}

/**
 * Composition for the evals module. Build ONE per app: the executor holds the run-all
 * queue and the dry-run single-flight set in memory.
 */
export function buildEvalModule(
  container: Container,
  log?: { warn: (obj: unknown, msg?: string) => void },
): EvalModule {
  const cases = new EvalCaseRepository(container.db);
  const runs = new EvalRunRepository(container.db);
  const source = new EvalSourceRepository(container.db);
  const parseDiff = container.parseDiff;

  const executor = new EvalExecutor({
    cases,
    runs,
    source,
    resolveLlm: (provider) => container.llm(provider),
    parseDiff,
    caseTimeoutMs: container.config.evalCaseTimeoutMs ?? EVAL_CASE_TIMEOUT_MS,
    ...(log ? { log } : {}),
  });
  const service = new EvalService({
    cases,
    runs,
    source,
    parseDiff,
    reapStale: () => executor.reapStale(),
  });
  return { service, executor };
}
