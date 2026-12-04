import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { EvalCaseRecord, EvalCaseResult } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { CasePatch, EvalCaseStore, NewCase } from '../ports.js';
import { toCaseRecord, toCaseResult, uniqueViolationOf } from '../helpers.js';
import { EvalCaseNameTakenError } from '../domain/errors.js';

const NAME_ACTIVE_UQ = 'eval_cases_owner_name_active_uq';

/** Postgres store of `eval_cases` (agent-owned cases only). */
export class EvalCaseRepository implements EvalCaseStore {
  constructor(private db: Db) {}

  private scope(workspaceId: string, id: string) {
    return and(
      eq(t.evalCases.workspaceId, workspaceId),
      eq(t.evalCases.ownerKind, 'agent'),
      eq(t.evalCases.id, id),
    );
  }

  async getActive(workspaceId: string, id: string): Promise<EvalCaseRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(this.scope(workspaceId, id), isNull(t.evalCases.archivedAt)));
    return row ? toCaseRecord(row) : undefined;
  }

  async getAny(workspaceId: string, id: string): Promise<EvalCaseRecord | undefined> {
    const [row] = await this.db.select().from(t.evalCases).where(this.scope(workspaceId, id));
    return row ? toCaseRecord(row) : undefined;
  }

  async listActive(workspaceId: string, agentId: string): Promise<EvalCaseRecord[]> {
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
          isNull(t.evalCases.archivedAt),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id))
      .limit(500);
    return rows.map(toCaseRecord);
  }

  async findActiveByFinding(
    workspaceId: string,
    agentId: string,
    findingId: string,
  ): Promise<EvalCaseRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
          eq(t.evalCases.sourceFindingId, findingId),
          isNull(t.evalCases.archivedAt),
        ),
      );
    return row ? toCaseRecord(row) : undefined;
  }

  async insert(input: NewCase): Promise<EvalCaseRecord> {
    try {
      const [row] = await this.db
        .insert(t.evalCases)
        .values({
          workspaceId: input.workspaceId,
          ownerKind: 'agent',
          ownerId: input.agentId,
          name: input.name,
          caseKind: input.caseKind,
          source: input.source,
          sourceFindingId: input.sourceFindingId,
          inputDiff: input.inputDiff,
          inputMeta: input.inputMeta,
          expectedOutput: input.expected,
        })
        .returning();
      return toCaseRecord(row!);
    } catch (err) {
      if (uniqueViolationOf(err) === NAME_ACTIVE_UQ) throw new EvalCaseNameTakenError();
      throw err;
    }
  }

  async update(
    workspaceId: string,
    id: string,
    patch: CasePatch,
  ): Promise<EvalCaseRecord | undefined> {
    try {
      const [row] = await this.db
        .update(t.evalCases)
        .set({
          name: patch.name,
          caseKind: patch.caseKind,
          inputDiff: patch.inputDiff,
          inputMeta: patch.inputMeta,
          expectedOutput: patch.expected,
          updatedAt: new Date(),
        })
        .where(and(this.scope(workspaceId, id), isNull(t.evalCases.archivedAt)))
        .returning();
      return row ? toCaseRecord(row) : undefined;
    } catch (err) {
      if (uniqueViolationOf(err) === NAME_ACTIVE_UQ) throw new EvalCaseNameTakenError();
      throw err;
    }
  }

  async archive(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .update(t.evalCases)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(this.scope(workspaceId, id), isNull(t.evalCases.archivedAt)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  async latestResults(caseIds: string[]): Promise<Map<string, EvalCaseResult>> {
    if (caseIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([t.evalRuns.caseId], { run: t.evalRuns, name: t.evalCases.name })
      .from(t.evalRuns)
      .innerJoin(t.evalCases, eq(t.evalRuns.caseId, t.evalCases.id))
      .where(inArray(t.evalRuns.caseId, caseIds))
      .orderBy(t.evalRuns.caseId, desc(t.evalRuns.ranAt), desc(t.evalRuns.id));
    return new Map(rows.map((r) => [r.run.caseId, toCaseResult(r.run, r.name)]));
  }

  async countActiveByAgent(workspaceId: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ agentId: t.evalCases.ownerId, n: count() })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          isNull(t.evalCases.archivedAt),
        ),
      )
      .groupBy(t.evalCases.ownerId);
    return new Map(rows.map((r) => [r.agentId, r.n]));
  }
}
