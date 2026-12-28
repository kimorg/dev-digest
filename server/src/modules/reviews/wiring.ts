import type { Container } from '../../platform/container.js';
import { MultiRunService } from './application/multi-runs.js';
import { ReviewRepository } from './repository.js';
import { MultiRunRepository } from './repository/multi-run.repo.js';
import { ReviewService } from './service.js';

/** Composition of the reviews module. */
export function buildReviewModule(container: Container): {
  reviews: ReviewService;
  multiRuns: MultiRunService;
} {
  const store = new MultiRunRepository(container.db);
  const repo = new ReviewRepository(container.db);
  return {
    reviews: new ReviewService(container, {
      intents: container.prIntent,
      countTokens: (text) => container.tokenizer.count(text),
      projectContext: container.projectContext,
      multiRuns: store,
    }),
    multiRuns: new MultiRunService({
      store,
      pullExists: async (workspaceId, prId) => !!(await repo.getPull(workspaceId, prId)),
    }),
  };
}
