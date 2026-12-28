#!/usr/bin/env node
// Flags raw HTML tags in Markdown prose — placeholders such as "#<number> · <title>" that a
// Markdown renderer treats as real tags: <number> vanishes, and <title> / <script> / <style>
// swallow the rest of the file, so the preview "cuts off" mid-document.
//
// Text inside fenced code blocks, inline code spans (any backtick count, across lines),
// YAML frontmatter, HTML comments and backslash escapes (\<) is ignored. Only what CommonMark
// parses as a raw HTML tag is reported, so `a < b`, `<>`, `<fix | flip>` and <https://…>
// autolinks pass.
//
// Runs as a PostToolUse hook only (Write|Edit): reads the hook JSON on stdin and checks the one
// file in tool_input.file_path. Exit 2 + stderr report → the agent sees it and fixes the file;
// exit 0 (no output) when the file is clean, not Markdown or excluded.
import { readFileSync, existsSync } from 'node:fs';
import { relative, resolve, isAbsolute } from 'node:path';

// Not rendered docs: runtime data, dependencies, LLM prompt templates with intentional tags.
const EXCLUDED = ['server/clones/', 'node_modules/', 'server/src/prompts/'];

// Raw-text / RCDATA elements: everything after the opening tag becomes their content.
const SWALLOWING = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
// Formatting tags people write on purpose in Markdown.
const INTENTIONAL = new Set(['br', 'hr', 'kbd', 'sub', 'sup', 'details', 'summary']);

// CommonMark raw HTML: open tag (with attributes) or closing tag.
const ATTR = String.raw`(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>\x60]+|'[^']*'|"[^"]*"))?)`;
const TAG = new RegExp(String.raw`<([A-Za-z][A-Za-z0-9-]*)(${ATTR}*)\s*\/?>|<\/([A-Za-z][A-Za-z0-9-]*)\s*>`, 'g');

/** Replace every char except newlines with a space, so offsets and line numbers survive. */
const blank = (s) => s.replace(/[^\n]/g, ' ');

/** Masks the parts of a Markdown document that are not rendered as prose. */
export function maskNonProse(text) {
  let s = text.replace(/\r\n?/g, '\n');

  // YAML frontmatter at the very top.
  s = s.replace(/^---\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/, blank);

  // Fenced code blocks (``` or ~~~, indented ≤ 3 spaces or inside list items; closed by a fence
  // of the same char and ≥ length, or by the end of the document).
  const lines = s.split('\n');
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (!fence) {
      if (m && !(m[1][0] === '`' && lines[i].slice(lines[i].indexOf(m[1]) + m[1].length).includes('`'))) {
        fence = m[1];
        lines[i] = blank(lines[i]);
      }
    } else {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^\s*[`~]+\s*$/.test(lines[i])) fence = null;
      lines[i] = blank(lines[i]);
    }
  }
  s = lines.join('\n');

  // HTML comments.
  s = s.replace(/<!--[\s\S]*?-->/g, blank);

  // Inline code spans: a run of N backticks closed by the next run of exactly N backticks,
  // not crossing a blank line (paragraph end). Unmatched runs stay literal.
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\\' && i + 1 < s.length) { out += '  '; i += 2; continue; } // backslash escape
    if (s[i] !== '`') { out += s[i++]; continue; }
    let j = i;
    while (s[j] === '`') j++;
    const run = j - i;
    let k = j;
    let close = -1;
    while (k < s.length) {
      if (s[k] === '\n' && /^\n[ \t]*\n/.test(s.slice(k, k + 64))) break;
      if (s[k] === '`') {
        let e = k;
        while (s[e] === '`') e++;
        if (e - k === run) { close = e; break; }
        k = e;
      } else k++;
    }
    if (close === -1) { out += s.slice(i, j); i = j; continue; }
    out += blank(s.slice(i, close));
    i = close;
  }
  return out;
}

/** Returns [{ line, col, tag, swallowing }] for raw HTML tags in the document's prose. */
export function findRawHtml(text) {
  const masked = maskNonProse(text);
  const original = text.replace(/\r\n?/g, '\n');
  const lineStarts = [0];
  for (let i = 0; i < masked.length; i++) if (masked[i] === '\n') lineStarts.push(i + 1);
  const findings = [];
  for (const m of masked.matchAll(TAG)) {
    const name = (m[1] ?? m[3]).toLowerCase();
    const hasAttrValue = m[1] !== undefined && /=/.test(m[2]);
    const swallowing = SWALLOWING.has(name);
    if (!swallowing && (INTENTIONAL.has(name) || hasAttrValue)) continue;
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= m.index) line++;
    findings.push({
      line: line + 1,
      col: m.index - lineStarts[line] + 1,
      tag: original.slice(m.index, m.index + m[0].length),
      swallowing,
    });
  }
  return findings;
}

function isExcluded(rel) {
  return rel.startsWith('..') || EXCLUDED.some((p) => rel.startsWith(p) || rel.includes(`/${p}`));
}

function report(rel, findings) {
  const lines = findings.map((f) =>
    `  ${rel}:${f.line}:${f.col}  ${f.tag}${f.swallowing ? '  ← hides the rest of the document in a rendered preview' : ''}`);
  return `${rel}: raw HTML tag(s) in Markdown prose — a renderer hides them${findings.some((f) => f.swallowing) ? ' and everything after a <title>/<script>-like tag' : ''}:\n${lines.join('\n')}\nFix: wrap the placeholder in backticks (\`#<number> · <title>\`) or escape it (\\<title>). Keep real HTML only with attributes (e.g. <img src="…">) or <br>/<kbd>/<details>.`;
}

function checkFile(abs, root) {
  const rel = relative(root, abs).split('\\').join('/');
  if (!rel.endsWith('.md') || isExcluded(rel) || !existsSync(abs)) return null;
  const findings = findRawHtml(readFileSync(abs, 'utf8'));
  return findings.length ? report(rel, findings) : null;
}

function main() {
  // Never block on our own failure: a broken checker must not stop the agent.
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  let input;
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { process.exit(0); }
  const fp = input?.tool_input?.file_path;
  if (typeof fp !== 'string') process.exit(0);
  const abs = isAbsolute(fp) ? fp : resolve(input.cwd || root, fp);
  const msg = checkFile(abs, root);
  if (msg) { process.stderr.write(`${msg}\n`); process.exit(2); }
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
