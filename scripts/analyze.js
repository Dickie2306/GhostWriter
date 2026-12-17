#!/usr/bin/env node
// Phase 2 CLI. Runs the analytical passes and writes data/VOICE_PROFILE.md.
//
//   node scripts/analyze.js                  full run (8 passes + synthesis)
//   node scripts/analyze.js --synthesize-only  reuse cached pass outputs in
//                                              data/analysis/, redo synthesis
//   node scripts/analyze.js --stats           print mechanical stats, no API calls

import { runAnalysis, statsTable } from '../server/lib/analysis.js';
import { listPosts } from '../server/lib/corpus.js';

const args = process.argv.slice(2);

if (args.includes('--stats')) {
  const posts = await listPosts();
  if (!posts.length) {
    console.error('Corpus is empty.');
    process.exit(1);
  }
  const { table, aggregate } = statsTable(posts);
  console.log(table.replace(/ \| /g, '\t'));
  console.log('\n' + aggregate);
  process.exit(0);
}

try {
  const started = Date.now();
  const { profilePath, passCount } = await runAnalysis({
    synthesizeOnly: args.includes('--synthesize-only'),
    onProgress: (msg) => console.log(`  ${msg}`),
  });
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`\nDone: ${passCount} passes -> ${profilePath} (${secs}s)`);
  console.log('Open it, read it, and correct anything that is not you.');
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(1);
}
