#!/usr/bin/env node
// Phase 3 CLI. Generates a draft into data/drafts/.
//
//   node scripts/generate.js "brief for the post"
//   node scripts/generate.js "brief" --words 600 --archetype "The Build Log"

import { generateDraft } from '../server/lib/generate.js';
import { lintText, formatLintReport } from '../server/lib/linter.js';

const args = process.argv.slice(2);

function takeOption(name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
}

const words = takeOption('--words');
const archetype = takeOption('--archetype');
const brief = args.join(' ').trim();

if (!brief) {
  console.error('usage: node scripts/generate.js "brief for the post" [--words 600] [--archetype "The Build Log"]');
  process.exit(1);
}

try {
  console.log('  generating draft...');
  const { file, title, body, exemplarSlugs } = await generateDraft({
    brief,
    words: words ? Number(words) : undefined,
    archetype,
  });
  console.log(`  exemplars used: ${exemplarSlugs.join(', ')}`);
  console.log(`  saved: ${file}\n`);
  console.log(`TITLE: ${title}\n`);
  console.log(body);
  const lint = await lintText(body);
  console.log(formatLintReport(lint));
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(1);
}
