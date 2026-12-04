import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { EvalOwnerCleanup } from '../types.js';

/** Hard-deletes every eval case (active and archived) of an owner; case results cascade. */
export class EvalOwnerCleanupRepository implements EvalOwnerCleanup {
  constructor(private db: Db) {}

  async deleteForOwner(
    workspaceId: string,
    ownerKind: 'agent' | 'skill',
    ownerId: string,
    tx?: unknown,
  ): Promise<void> {
    const db = (tx as Db | undefined) ?? this.db;
    await db
      .delete(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, ownerKind),
          eq(t.evalCases.ownerId, ownerId),
        ),
      );
  }
}
