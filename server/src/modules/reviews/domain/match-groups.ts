import type {
  AgentColumn,
  AgentColumnFinding,
  MatchGroup,
  MatchGroupTake,
} from '@devdigest/shared';
import { MATCH_TEXT_MAX_CHARS, SEVERITY_RANK } from '../constants.js';

/**
 * "Where agents disagree": findings of different agents grouped by code location
 * only (file + overlapping line ranges). Pure.
 */

export function normaliseFindingPath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\//, '');
}

interface Located {
  column: AgentColumn;
  finding: AgentColumnFinding;
  path: string;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareLocation = (a: Located, b: Located): number =>
  compareText(a.path, b.path) ||
  a.finding.start_line - b.finding.start_line ||
  a.finding.end_line - b.finding.end_line ||
  compareText(a.finding.id, b.finding.id);

/** Most severe first; ties go to the lower start line, then the lower id. */
const compareSeverity = (a: Located, b: Located): number =>
  SEVERITY_RANK[b.finding.severity] - SEVERITY_RANK[a.finding.severity] ||
  a.finding.start_line - b.finding.start_line ||
  compareText(a.finding.id, b.finding.id);

const hasValidRange = (f: AgentColumnFinding): boolean =>
  f.start_line >= 1 && f.end_line >= f.start_line;

const truncate = (text: string): string => text.slice(0, MATCH_TEXT_MAX_CHARS);

function toTake(column: AgentColumn, members: Located[]): MatchGroupTake {
  const agent = { agent_id: column.agent_id, agent_name: column.agent_name };
  const [top] = members.filter((m) => m.column.run_id === column.run_id).sort(compareSeverity);
  if (top) {
    return {
      ...agent,
      state: 'flagged',
      severity: top.finding.severity,
      note: truncate(top.finding.title),
    };
  }
  const state =
    column.status === 'done' ? 'did_not_flag' : column.status === 'running' ? 'pending' : 'did_not_run';
  return { ...agent, state, severity: null, note: null };
}

function toGroup(columns: AgentColumn[], members: Located[]): MatchGroup {
  const takes = columns.map((c) => toTake(c, members));
  const severities = new Set(takes.flatMap((take) => (take.severity ? [take.severity] : [])));
  const top = [...members].sort(compareSeverity)[0]!;
  return {
    file: members[0]!.path,
    start_line: Math.min(...members.map((m) => m.finding.start_line)),
    end_line: Math.max(...members.map((m) => m.finding.end_line)),
    title: truncate(top.finding.title),
    is_conflict: severities.size > 1 || takes.some((take) => take.state === 'did_not_flag'),
    takes,
    findings: members.map(({ column, finding, path }) => ({
      finding_id: finding.id,
      agent_name: column.agent_name,
      severity: finding.severity,
      title: finding.title,
      file: path,
      start_line: finding.start_line,
      end_line: finding.end_line,
    })),
  };
}

/** Groups sorted by file path, then first line; the same input in any order gives the same output. */
export function buildMatchGroups(columns: AgentColumn[]): MatchGroup[] {
  const located: Located[] = columns
    .filter((column) => column.status === 'done')
    .flatMap((column) =>
      column.findings
        .filter(hasValidRange)
        .map((finding) => ({ column, finding, path: normaliseFindingPath(finding.file) })),
    )
    .sort(compareLocation);

  const clusters: Located[][] = [];
  let lastLine = 0;
  for (const item of located) {
    const current = clusters.at(-1);
    if (current && current[0]!.path === item.path && item.finding.start_line <= lastLine) {
      current.push(item);
      lastLine = Math.max(lastLine, item.finding.end_line);
    } else {
      clusters.push([item]);
      lastLine = item.finding.end_line;
    }
  }
  return clusters.map((members) => toGroup(columns, members));
}
