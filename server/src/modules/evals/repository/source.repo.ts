import { and, asc, eq } from 'drizzle-orm';
import type { Finding } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentRow } from '../../../db/rows.js';
import type { AgentSource, EvalSourceReader, FindingSource } from '../ports.js';
import type { EvalSnapshotSkill } from '../types.js';

function toAgentSource(row: AgentRow): AgentSource {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    model: row.model,
    systemPrompt: row.systemPrompt,
    outputSchema: row.outputSchema ?? null,
    strategy: row.strategy,
    enabled: row.enabled,
    version: row.version,
  };
}

/** Read-only access to the findings, PRs and agents a case or run is built from. */
export class EvalSourceRepository implements EvalSourceReader {
  constructor(private db: Db) {}

  async getFinding(workspaceId: string, findingId: string): Promise<FindingSource | undefined> {
    const [row] = await this.db
      .select({
        finding: t.findings,
        agentId: t.reviews.agentId,
        prId: t.reviews.prId,
        prNumber: t.pullRequests.number,
        prTitle: t.pullRequests.title,
        prAuthor: t.pullRequests.author,
        prBody: t.pullRequests.body,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id))
      .innerJoin(t.pullRequests, eq(t.reviews.prId, t.pullRequests.id))
      .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
    if (!row) return undefined;

    const [file] = await this.db
      .select({ patch: t.prFiles.patch })
      .from(t.prFiles)
      .where(and(eq(t.prFiles.prId, row.prId), eq(t.prFiles.path, row.finding.file)));

    const f = row.finding;
    return {
      findingId: f.id,
      file: f.file,
      startLine: f.startLine,
      endLine: f.endLine,
      severity: f.severity as Finding['severity'],
      category: f.category as Finding['category'],
      title: f.title,
      acceptedAt: f.acceptedAt,
      dismissedAt: f.dismissedAt,
      agentId: row.agentId,
      pr: { number: row.prNumber, title: row.prTitle, author: row.prAuthor, body: row.prBody },
      patch: file?.patch ?? null,
    };
  }

  async getAgent(workspaceId: string, agentId: string): Promise<AgentSource | undefined> {
    const [row] = await this.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return row ? toAgentSource(row) : undefined;
  }

  async listAgents(workspaceId: string): Promise<AgentSource[]> {
    const rows = await this.db
      .select()
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(asc(t.agents.name));
    return rows.map(toAgentSource);
  }

  async enabledSkills(agentId: string): Promise<EvalSnapshotSkill[]> {
    const rows = await this.db
      .select({ skill: t.skills })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(and(eq(t.agentSkills.agentId, agentId), eq(t.skills.enabled, true)))
      .orderBy(asc(t.agentSkills.order));
    return rows.map((r) => ({
      name: r.skill.name,
      description: r.skill.description,
      version: r.skill.version,
      body: r.skill.body,
    }));
  }
}
