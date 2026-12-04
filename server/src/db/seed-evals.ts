import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from './client.js';
import * as t from './schema.js';

/**
 * Demo eval cases (SPEC-007) for the Security Reviewer: small handcrafted diffs,
 * 3 `must_find`, 3 `must_not_flag` with ranges and 1 `must_not_flag` with `[]`.
 * Line numbers refer to the new side of the single hunk of each diff.
 */

interface SeedExpectation {
  file: string;
  start_line: number;
  end_line: number;
  severity?: 'CRITICAL' | 'WARNING' | 'SUGGESTION';
  category?: string;
  title?: string;
}

interface SeedCase {
  name: string;
  caseKind: 'must_find' | 'must_not_flag';
  prTitle: string;
  prBody: string;
  path: string;
  lines: string[];
  expected: SeedExpectation[];
}

/** A unified diff that adds `lines` as a new file (every line is on the new side, from line 1). */
function newFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');
}

const SEED_CASES: SeedCase[] = [
  {
    name: 'sql-injection-in-user-lookup',
    caseKind: 'must_find',
    prTitle: 'Add user lookup by email',
    prBody: 'Adds a helper that finds a user by the email from the query string.',
    path: 'src/users/lookup.ts',
    lines: [
      "import { db } from '../db.js';",
      '',
      'export async function findUserByEmail(email: string) {',
      '  // email comes straight from the request query string',
      '  const rows = await db.query(`SELECT * FROM users WHERE email = \'${email}\'`);',
      '  return rows[0] ?? null;',
      '}',
    ],
    expected: [
      {
        file: 'src/users/lookup.ts',
        start_line: 5,
        end_line: 5,
        severity: 'CRITICAL',
        category: 'security',
        title: 'SQL injection through string interpolation',
      },
    ],
  },
  {
    name: 'hardcoded-payment-api-key',
    caseKind: 'must_find',
    prTitle: 'Wire the payment provider client',
    prBody: 'Creates the client used by the checkout flow.',
    path: 'src/payments/client.ts',
    lines: [
      "import Stripe from 'stripe';",
      '',
      "const SECRET_KEY = 'sk_live_EXAMPLE_not_a_real_key';",
      '',
      'export const payments = new Stripe(SECRET_KEY);',
    ],
    expected: [
      {
        file: 'src/payments/client.ts',
        start_line: 3,
        end_line: 3,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded live API key',
      },
    ],
  },
  {
    name: 'ssrf-in-webhook-preview',
    caseKind: 'must_find',
    prTitle: 'Add webhook URL preview',
    prBody: 'Lets users preview what their webhook URL returns.',
    path: 'src/webhooks/preview.ts',
    lines: [
      'export async function previewWebhook(url: string) {',
      '  // url is user input and is fetched from inside our network',
      '  const res = await fetch(url);',
      '  return { status: res.status, body: await res.text() };',
      '}',
    ],
    expected: [
      {
        file: 'src/webhooks/preview.ts',
        start_line: 3,
        end_line: 3,
        severity: 'CRITICAL',
        category: 'security',
        title: 'SSRF: user-controlled URL is fetched server-side',
      },
    ],
  },
  {
    name: 'parameterized-query-is-safe',
    caseKind: 'must_not_flag',
    prTitle: 'Add order lookup',
    prBody: 'Finds an order by id with a parameterized query.',
    path: 'src/orders/lookup.ts',
    lines: [
      "import { db } from '../db.js';",
      '',
      'export async function findOrder(id: string) {',
      "  const rows = await db.query('SELECT * FROM orders WHERE id = $1', [id]);",
      '  return rows[0] ?? null;',
      '}',
    ],
    expected: [{ file: 'src/orders/lookup.ts', start_line: 3, end_line: 6 }],
  },
  {
    name: 'secret-read-from-env-is-safe',
    caseKind: 'must_not_flag',
    prTitle: 'Read the mail API key from the environment',
    prBody: 'The key is injected by the deploy pipeline.',
    path: 'src/mail/config.ts',
    lines: [
      'export function mailApiKey(): string {',
      '  const key = process.env.MAIL_API_KEY;',
      "  if (!key) throw new Error('MAIL_API_KEY is not set');",
      '  return key;',
      '}',
    ],
    expected: [{ file: 'src/mail/config.ts', start_line: 1, end_line: 5 }],
  },
  {
    name: 'allowlisted-fetch-is-safe',
    caseKind: 'must_not_flag',
    prTitle: 'Fetch exchange rates',
    prBody: 'The host is a constant, only the currency code is variable.',
    path: 'src/rates/fetch-rates.ts',
    lines: [
      "const RATES_HOST = 'https://rates.example.com';",
      '',
      'export async function fetchRate(currency: string) {',
      '  if (!/^[A-Z]{3}$/.test(currency)) throw new Error(\'bad currency\');',
      '  const res = await fetch(`${RATES_HOST}/v1/${currency}`);',
      '  return res.json();',
      '}',
    ],
    expected: [{ file: 'src/rates/fetch-rates.ts', start_line: 3, end_line: 7 }],
  },
  {
    name: 'docs-only-change-has-no-findings',
    caseKind: 'must_not_flag',
    prTitle: 'Fix typos in the README',
    prBody: 'Documentation only.',
    path: 'README.md',
    lines: ['# Payments API', '', 'Handles checkout and refunds.', 'See `docs/` for the full reference.'],
    expected: [],
  },
];

/** Insert the demo cases for the agent; a case is added only when no active case with that name exists. */
export async function seedEvalCases(db: Db, workspaceId: string, agentId: string): Promise<void> {
  for (const c of SEED_CASES) {
    const [existing] = await db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
          eq(t.evalCases.name, c.name),
          isNull(t.evalCases.archivedAt),
        ),
      );
    if (existing) continue;
    await db.insert(t.evalCases).values({
      workspaceId,
      ownerKind: 'agent',
      ownerId: agentId,
      name: c.name,
      caseKind: c.caseKind,
      source: 'manual',
      inputDiff: newFileDiff(c.path, c.lines),
      inputMeta: { title: c.prTitle, body: c.prBody },
      expectedOutput: c.expected,
    });
  }
}
