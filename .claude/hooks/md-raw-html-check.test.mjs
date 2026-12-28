// Cases for md-raw-html-check.mjs. Run: node --test .claude/hooks/md-raw-html-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { findRawHtml } from './md-raw-html-check.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'md-raw-html-check.mjs');
const tags = (md) => findRawHtml(md).map((f) => f.tag);

test('flags placeholders that render as tags, with line and column', () => {
  const md = 'intro\n  lists every PR as "#<number> · <title>" and marks merged PRs;\n';
  const f = findRawHtml(md);
  assert.deepEqual(f.map((x) => x.tag), ['<number>', '<title>']);
  assert.equal(f[0].line, 2);
  assert.equal(f[0].col, 23);
  assert.equal(f[1].swallowing, true);
  assert.deepEqual(tags('Row 2 shows "#<number> <PR title>"'), ['<number>', '<PR title>']);
  assert.deepEqual(tags('see </untrusted> and <script>'), ['</untrusted>', '<script>']);
});

test('ignores code spans, fences, frontmatter, comments and escapes', () => {
  assert.deepEqual(tags('as "`#<number> · <title>`" here'), []);
  assert.deepEqual(tags('`` See `x` → "<title>". ``'), []);
  assert.deepEqual(tags('line `Intent <a|b> ·\n<in>/<out> tokens` end'), []); // span across lines
  assert.deepEqual(tags('```ts\nconst a = <div>{x}</div>;\n```\n'), []);
  assert.deepEqual(tags('- item\n  ```\n  <title>\n  ```\n'), []); // fence inside a list
  assert.deepEqual(tags('~~~\n<title>\n~~~\n'), []);
  assert.deepEqual(tags('---\ndescription: docs/plans/NNN-<slug>.md\n---\n# Title\n'), []);
  assert.deepEqual(tags('<!-- <title> -->'), []);
  assert.deepEqual(tags('escaped \\<number> and \\<title>'), []);
});

test('an unclosed fence or unmatched backtick does not hide later tags', () => {
  assert.deepEqual(tags('a ` b\n\n<title>'), ['<title>']);
  assert.deepEqual(tags('`` not closed `\n\nx <id>'), ['<id>']);
});

test('passes text that is not raw HTML', () => {
  assert.deepEqual(tags('p95 < 500 ms, a<b, "<> file:line", <fix batch | flip>, x <- y'), []);
  assert.deepEqual(tags('<https://example.com> and <me@example.com>'), []);
});

test('keeps intentional HTML, but never a content-swallowing tag', () => {
  assert.deepEqual(tags('line<br>break <kbd>Esc</kbd> <details><summary>More</summary></details>'), []);
  assert.deepEqual(tags('<img src="a.png" alt="x"> <a href="https://x">x</a>'), ['</a>']);
  assert.deepEqual(tags('<p align="center">x'), []);
  assert.deepEqual(tags('<title lang="en">'), ['<title lang="en">']);
});

function hook(input, projectDir) {
  return spawnSync('node', [script], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    encoding: 'utf8',
  });
}

test('hook mode: exit 2 with a report for a bad .md, 0 otherwise', () => {
  const dir = mkdtempSync(join(tmpdir(), 'md-check-'));
  try {
    mkdirSync(join(dir, 'specs'));
    mkdirSync(join(dir, 'server/src/prompts'), { recursive: true });
    writeFileSync(join(dir, 'specs/bad.md'), 'shows "#<number> · <title>"\n');
    writeFileSync(join(dir, 'specs/good.md'), 'shows "`#<number> · <title>`"\n');
    writeFileSync(join(dir, 'specs/bad.txt'), '<title>\n');
    writeFileSync(join(dir, 'server/src/prompts/p.md'), '<untrusted>x</untrusted>\n');

    const bad = hook({ tool_name: 'Write', tool_input: { file_path: join(dir, 'specs/bad.md') } }, dir);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /specs\/bad\.md:1:9 {2}<number>/);
    assert.match(bad.stderr, /<title> {2}← hides the rest/);
    assert.match(bad.stderr, /wrap the placeholder in backticks/);

    const rel = hook({ tool_name: 'Edit', tool_input: { file_path: 'specs/bad.md' }, cwd: dir }, dir);
    assert.equal(rel.status, 2);

    for (const p of ['specs/good.md', 'specs/bad.txt', 'server/src/prompts/p.md', 'specs/missing.md']) {
      assert.equal(hook({ tool_name: 'Write', tool_input: { file_path: join(dir, p) } }, dir).status, 0, p);
    }
    assert.equal(hook('not json', dir).status, 0);
    assert.equal(hook({ tool_name: 'Write', tool_input: {} }, dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
