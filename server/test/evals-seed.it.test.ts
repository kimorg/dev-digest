import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-seed] Docker not available — skipping integration tests.');
}

/** SPEC-007 AC-128: the demo eval cases exist after `db:seed`, idempotently. */
d('eval seed (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function securityCases() {
    const db = pg.handle.db;
    const [agent] = await db.select().from(t.agents).where(eq(t.agents.name, 'Security Reviewer'));
    const rows = await db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.ownerId, agent!.id), isNull(t.evalCases.archivedAt)));
    return {
      total: rows.length,
      mustFind: rows.filter((r) => r.caseKind === 'must_find').length,
      mustNot: rows.filter((r) => r.caseKind === 'must_not_flag').length,
      empty: rows.filter((r) => r.caseKind === 'must_not_flag' && (r.expectedOutput as unknown[]).length === 0).length,
      names: rows.map((r) => r.name).sort(),
    };
  }

  it('creates ≥ 7 Security Reviewer cases (≥ 3 / ≥ 3, ≥ 1 with []) and keeps the same set on a second seed', async () => {
    await seed(pg.handle.db);
    const first = await securityCases();
    expect(first.total).toBeGreaterThanOrEqual(7);
    expect(first.mustFind).toBeGreaterThanOrEqual(3);
    expect(first.mustNot).toBeGreaterThanOrEqual(3);
    expect(first.empty).toBeGreaterThanOrEqual(1);

    await seed(pg.handle.db);
    expect(await securityCases()).toEqual(first);
  });
});
