#!/usr/bin/env node
// Phase 5 CLI. Mechanical hard-rule lint of any markdown file.
//
//   node scripts/lint.js data/drafts/some-draft.md

import fs from 'node:fs/promises';
import { lintText, formatLintReport } from '../server/lib/linter.js';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/lint.js <markdown file>');
  process.exit(1);
}

const text = await fs.readFile(file, 'utf8');
const result = await lintText(text);
console.log(formatLintReport(result));
process.exit(result.blocked ? 2 : 0);
