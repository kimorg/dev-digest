import { AppError } from '../../../platform/errors.js';

/** The finding has neither `accepted_at` nor `dismissed_at` (AC-9). */
export class FindingUndecidedError extends AppError {
  constructor() {
    super('finding_undecided', 'Accept or dismiss the finding first', 422);
  }
}

/** The finding's lines are not inside the diff hunks of its file (AC-10). */
export class FindingOutsideDiffError extends AppError {
  constructor() {
    super('finding_outside_diff', "The finding's lines are outside the diff of its file", 422);
  }
}

/** The finding's file has no patch to freeze (AC-11). */
export class DiffUnavailableError extends AppError {
  constructor() {
    super('diff_unavailable', 'The finding file has no patch', 422);
  }
}

export class DiffTooLargeError extends AppError {
  constructor(maxBytes: number) {
    super('diff_too_large', `The case diff exceeds ${maxBytes} bytes`, 422);
  }
}

export class FindingHasNoAgentError extends AppError {
  constructor() {
    super('finding_has_no_agent', 'The finding review has no agent', 422);
  }
}

export class InvalidDiffError extends AppError {
  constructor() {
    super('invalid_diff', 'The diff is empty or is not a unified diff', 400);
  }
}

export class ExpectedRequiredError extends AppError {
  constructor() {
    super('expected_required', 'A positive case needs at least one expected finding', 400);
  }
}

export class ExpectedOutsideDiffError extends AppError {
  constructor(file: string) {
    super('expected_outside_diff', `Expected lines of ${file} are outside the diff hunks`, 422, {
      file,
    });
  }
}

export class EvalCaseNameTakenError extends AppError {
  constructor() {
    super('eval_case_name_taken', 'The agent already has an active eval case with this name', 409);
  }
}

export class EvalRunInProgressError extends AppError {
  constructor() {
    super('eval_run_in_progress', 'This agent already has an eval run in progress', 409);
  }
}

export class EvalCaseRunInProgressError extends AppError {
  constructor() {
    super('eval_case_run_in_progress', 'This case is already running', 409);
  }
}

export class EvalDryRunInProgressError extends AppError {
  constructor() {
    super('eval_dry_run_in_progress', 'A dry run for this agent is already in flight', 409);
  }
}

export class NoEvalCasesError extends AppError {
  constructor() {
    super('no_eval_cases', 'The agent has no active eval cases', 422);
  }
}

export class ProviderKeyMissingError extends AppError {
  constructor(provider: string) {
    super('provider_key_missing', `No API key is configured for ${provider}`, 422, { provider });
  }
}

export class NoEligibleAgentsError extends AppError {
  constructor(skipped: { agent_id: string; reason: string }[]) {
    super('no_eligible_agents', 'No agent can be evaluated right now', 422, { skipped });
  }
}

export class EvalCaseTimeoutError extends AppError {
  constructor(seconds: number) {
    super('eval_case_timeout', `Case timed out after ${seconds} s`, 504);
  }
}

export class CompareAgentMismatchError extends AppError {
  constructor() {
    super('compare_agent_mismatch', 'The two runs belong to different agents', 400);
  }
}
