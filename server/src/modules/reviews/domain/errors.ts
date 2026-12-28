import { AppError, ConflictError } from '../../../platform/errors.js';
import { MAX_MULTI_RUN_AGENTS, MIN_MULTI_RUN_AGENTS } from '../constants.js';

const REQUEST_ERROR_MESSAGES = {
  invalid_run_request: 'Send agentIds without agentId or all',
  multi_run_too_few_agents: `A multi-agent run needs at least ${MIN_MULTI_RUN_AGENTS} agents`,
  multi_run_too_many_agents: `A multi-agent run takes at most ${MAX_MULTI_RUN_AGENTS} agents`,
  duplicate_agent_ids: 'agentIds must not contain duplicates',
} as const;

export type MultiRunRequestCode = keyof typeof REQUEST_ERROR_MESSAGES;

/** A schema-valid multi-run request that breaks a rule of its own. */
export class MultiRunRequestError extends AppError {
  constructor(code: MultiRunRequestCode) {
    super(code, REQUEST_ERROR_MESSAGES[code], 400);
  }
}

export class AgentDisabledError extends AppError {
  constructor(agentIds: string[]) {
    super('agent_disabled', 'A selected agent is disabled', 400, { agent_ids: agentIds });
  }
}

/** The PR already has a multi-agent run with a running column. */
export class MultiRunActiveError extends ConflictError {
  constructor(multiRunId: string | undefined) {
    super('A multi-agent run is already active for this pull request', 'multi_run_active', {
      multi_run_id: multiRunId,
    });
  }
}
