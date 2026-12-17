#!/usr/bin/env node
// Phase 4 CLI. Audits a draft against the voice profile, writes the
// findings and a revised draft, and lints the revision.
//
//   node scripts/audit.js                      audit the newest unaudited draft
//   node scripts/audit.js data/drafts/x.md     audit a specific draft
//   node scripts/audit.js data/drafts/x.rev1.md   second pass, on request only

import fs from 'node:fs/promises';
import path from 'node:path';
import { auditDraft } from '../server/lib/audit.js';
import { lintText, formatLintReport } from '../server/lib/linter.js';
import { DRAFTS_DIR } from '../server/lib/corpus.js';

let target = process.argv[2];

if (!target) {
  const files = (await fs.readdir(DRAFTS_DIR).catch(() => []))
    .filter((f) => f.endsWith('.md') && !/\.(audit|rev)\d+\.md$/.test(f))
    .sort();
  if (!files.length) {
    console.error('error: no drafts found in data/drafts/. Generate one first.');
    process.exit(1);
  }
  target = path.join(DRAFTS_DIR, files[files.length - 1]);
  console.log(`  auditing newest draft: ${path.basename(target)}`);
}

try {
  console.log('  running audit pass...');
  const { report, reportPath, revisedPath, title, revisedBody, pass } = await auditDraft(target);

  console.log(`  findings saved: ${reportPath}`);
  console.log(`  revision saved: ${revisedPath}\n`);

  console.log('='.repeat(72));
  console.log(`AUDIT FINDINGS (pass ${pass})`);
  console.log('='.repeat(72) + '\n');
  console.log(report);

  console.log('\n' + '='.repeat(72));
  console.log(`REVISED DRAFT - ${title}`);
  console.log('='.repeat(72) + '\n');
  console.log(revisedBody);

  const lint = await lintText(revisedBody);
  console.log('='.repeat(72));
  console.log(formatLintReport(lint));
  if (pass === 1) {
    console.log('\nA second audit pass is available on request (run this script on the .rev1.md file). It does not loop automatically.');
  }
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(1);
}
