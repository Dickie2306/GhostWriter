// Phase 5: mechanical hard-rule enforcement. Regex only, no LLM.
// A model usually remembers rules; a linter always enforces them.
// Rules live in rules.json so they are editable without touching code.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from './corpus.js';

const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rules.json');

export async function loadRules() {
  const raw = await fs.readFile(RULES_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  return parsed.rules || [];
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function excerptAround(text, index, length) {
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + length + 40);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return (prefix + text.slice(start, end) + suffix).replace(/\n/g, ' ');
}

// Sentences never cross line boundaries: headers, bullets, and separate
// paragraphs must not be glued into one "sentence".
function sentencesWithLines(prose) {
  const out = [];
  const lines = prose.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/^\s*(?:#+\s+|[-*>]\s+)/, '').trim();
    if (!stripped) continue;
    for (const sentence of stripped.split(/(?<=[.!?…])\s+(?=["'“‘(]?[A-Z0-9])/)) {
      const s = sentence.trim();
      if (s) out.push({ sentence: s, line: i + 1 });
    }
  }
  return out;
}

// Lint markdown text (frontmatter, if present, is skipped).
// Returns { violations, errors, warns, blocked }.
export async function lintText(text, rules) {
  rules = rules || (await loadRules());
  const { body } = parseFrontmatter(text);
  // Code blocks are exempt; prose rules should not fire on code.
  const prose = body.replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ' '));

  const violations = [];

  for (const rule of rules) {
    if (rule.type === 'sentence_length') {
      const max = rule.max_words || 40;
      for (const { sentence, line } of sentencesWithLines(prose)) {
        const count = sentence.split(/\s+/).filter(Boolean).length;
        if (count > max) {
          violations.push({
            rule: rule.name,
            severity: rule.severity,
            line,
            match: `${count} words`,
            excerpt: sentence.length > 140 ? sentence.slice(0, 140) + '…' : sentence,
          });
        }
      }
      continue;
    }

    if (!rule.pattern) continue;
    const re = new RegExp(rule.pattern, rule.flags ?? 'g');
    for (const m of prose.matchAll(re)) {
      violations.push({
        rule: rule.name,
        severity: rule.severity,
        line: lineOf(prose, m.index),
        match: m[0],
        excerpt: excerptAround(prose, m.index, m[0].length),
      });
    }
  }

  violations.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const errors = violations.filter((v) => v.severity === 'error').length;
  const warns = violations.length - errors;
  return { violations, errors, warns, blocked: errors > 0 };
}

export function formatLintReport({ violations, errors, warns, blocked }) {
  if (!violations.length) return 'linter: clean (0 errors, 0 warnings)';
  const lines = [
    blocked
      ? `linter: BLOCKED - ${errors} error(s), ${warns} warning(s)`
      : `linter: ${warns} warning(s)`,
  ];
  for (const v of violations) {
    lines.push(`  [${v.severity}] line ${v.line ?? '?'}: ${v.rule}`);
    lines.push(`      ${v.excerpt}`);
  }
  return lines.join('\n');
}
