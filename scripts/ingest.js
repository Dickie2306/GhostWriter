#!/usr/bin/env node
// Phase 1 ingest CLI. All three paths land in data/corpus/ as normalized
// markdown with frontmatter (title, source, date, word_count).
//
//   node scripts/ingest.js file <path> [more paths...]     .md .txt .html
//   node scripts/ingest.js url <url>                       post, RSS feed, or sitemap
//   node scripts/ingest.js url <url> --pick 1,3,5          non-interactive feed selection
//   node scripts/ingest.js paste [--title "My Title"]      reads from stdin
//   node scripts/ingest.js list                            show current corpus

import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { savePost, listPosts, parseFrontmatter, wordCount } from '../server/lib/corpus.js';
import { extractArticle, htmlToMarkdown, looksLikeFeed, parseFeed } from '../server/lib/extract.js';

const [, , command, ...args] = process.argv;

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function report({ file, slug }, meta) {
  console.log(`  saved  ${path.relative(process.cwd(), file)}`);
  console.log(`         title: ${meta.title}   words: ${meta.words}${meta.date ? `   date: ${meta.date}` : ''}`);
}

function titleFromBody(body, fallback) {
  const firstLine = String(body).split('\n').find((l) => l.trim());
  if (!firstLine) return fallback;
  const heading = /^#+\s+(.*)$/.exec(firstLine.trim());
  if (heading) return heading[1].trim();
  const words = firstLine.trim().split(/\s+/);
  return words.length <= 12 ? firstLine.trim() : `${words.slice(0, 8).join(' ')}…`;
}

async function ingestFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!['.md', '.txt', '.html', '.htm'].includes(ext)) {
    console.warn(`  skip   ${filePath} (unsupported extension ${ext || 'none'})`);
    return;
  }
  const raw = await fs.readFile(filePath, 'utf8');
  let title, date, body;

  if (ext === '.html' || ext === '.htm') {
    ({ title, date, body } = extractArticle(raw));
  } else {
    const { meta, body: rest } = parseFrontmatter(raw);
    body = rest.trim();
    title = meta.title;
    date = meta.date;
  }
  if (!body || !body.trim()) {
    console.warn(`  skip   ${filePath} (no content extracted)`);
    return;
  }
  title = title || titleFromBody(body, path.basename(filePath, ext));
  // A markdown H1 that duplicates the title is redundant.
  const firstLine = body.split('\n', 1)[0];
  if (/^#\s+/.test(firstLine) && firstLine.replace(/^#\s+/, '').trim() === title) {
    body = body.slice(firstLine.length).trim();
  }
  const saved = await savePost({ title, source: 'file', date, body });
  report(saved, { title, date, words: wordCount(body) });
}

async function fetchText(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'GhostWriter/0.1 (personal corpus ingest)' },
  });
  if (!res.ok) fail(`fetch failed for ${url}: HTTP ${res.status}`);
  return res.text();
}

async function ingestPostUrl(url) {
  const html = await fetchText(url);
  const { title, date, body } = extractArticle(html);
  if (!body || wordCount(body) < 30) {
    console.warn(`  skip   ${url} (extracted only ${wordCount(body || '')} words; page may not be an article)`);
    return;
  }
  const finalTitle = title || titleFromBody(body, new URL(url).pathname);
  const saved = await savePost({ title: finalTitle, source: 'url', date, body });
  report(saved, { title: finalTitle, date, words: wordCount(body) });
}

function parsePickArg() {
  const i = args.indexOf('--pick');
  if (i === -1) return undefined;
  const spec = args[i + 1];
  if (!spec) fail('--pick needs a value, e.g. --pick 1,3,5 or --pick all');
  return spec;
}

function resolvePicks(spec, count) {
  if (spec.trim().toLowerCase() === 'all') return Array.from({ length: count }, (_, i) => i);
  const picks = new Set();
  for (const part of spec.split(',')) {
    const range = /^(\d+)-(\d+)$/.exec(part.trim());
    if (range) {
      for (let n = Number(range[1]); n <= Number(range[2]); n++) picks.add(n - 1);
    } else if (/^\d+$/.test(part.trim())) {
      picks.add(Number(part.trim()) - 1);
    }
  }
  return [...picks].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
}

async function ingestUrl(url) {
  const text = await fetchText(url);

  if (!looksLikeFeed(text)) {
    // A single post page.
    const { title, date, body } = extractArticle(text);
    if (!body || wordCount(body) < 30) {
      console.warn(`  skip   ${url} (extracted only ${wordCount(body || '')} words; page may not be an article)`);
      return;
    }
    const finalTitle = title || titleFromBody(body, new URL(url).pathname);
    const saved = await savePost({ title: finalTitle, source: 'url', date, body });
    report(saved, { title: finalTitle, date, words: wordCount(body) });
    return;
  }

  const entries = parseFeed(text);
  if (!entries.length) fail('feed/sitemap detected but no entries found');

  console.log(`Found ${entries.length} entries:\n`);
  entries.forEach((e, i) => {
    console.log(`  ${String(i + 1).padStart(3)}. ${e.title}${e.date ? `  (${e.date})` : ''}`);
    console.log(`       ${e.url}`);
  });

  let spec = parsePickArg();
  if (!spec) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    spec = await rl.question('\nWhich to ingest? (e.g. 1,3,5 or 2-8 or all): ');
    rl.close();
  }
  const picks = resolvePicks(spec, entries.length);
  if (!picks.length) fail('no valid selection');

  console.log('');
  for (const i of picks) {
    console.log(`Fetching: ${entries[i].url}`);
    try {
      await ingestPostUrl(entries[i].url);
    } catch (err) {
      console.warn(`  skip   ${entries[i].url} (${err.message})`);
    }
  }
}

async function ingestPaste() {
  const titleIdx = args.indexOf('--title');
  const givenTitle = titleIdx !== -1 ? args[titleIdx + 1] : undefined;

  if (process.stdin.isTTY) {
    console.log('Paste your post below. Finish with Ctrl-D on an empty line.\n');
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) fail('nothing received on stdin');

  const body = /<\/?(?:p|div|article|h[1-6]|br)\b/i.test(raw) ? htmlToMarkdown(raw) : raw;
  const title = givenTitle || titleFromBody(body, 'Pasted post');
  const saved = await savePost({ title, source: 'paste', body });
  report(saved, { title, words: wordCount(body) });
}

async function listCorpus() {
  const posts = await listPosts();
  if (!posts.length) {
    console.log('Corpus is empty.');
    return;
  }
  console.log(`${posts.length} post(s) in corpus:\n`);
  for (const p of posts) {
    console.log(`  ${p.slug}`);
    console.log(`    ${p.meta.title}  [${p.meta.source}]  ${p.meta.word_count} words${p.meta.date ? `  ${p.meta.date}` : ''}`);
  }
}

switch (command) {
  case 'file': {
    if (!args.length) fail('usage: node scripts/ingest.js file <path> [more paths...]');
    for (const f of args) await ingestFile(f);
    break;
  }
  case 'url': {
    const url = args.find((a) => !a.startsWith('--') && a !== parsePickArg());
    if (!url) fail('usage: node scripts/ingest.js url <url> [--pick 1,3,5|all]');
    await ingestUrl(url);
    break;
  }
  case 'paste':
    await ingestPaste();
    break;
  case 'list':
    await listCorpus();
    break;
  default:
    console.log(`GhostWriter ingest

usage:
  node scripts/ingest.js file <path> [more paths...]   ingest .md/.txt/.html files
  node scripts/ingest.js url <url>                     ingest a post, RSS feed, or sitemap
  node scripts/ingest.js url <url> --pick 1,3,5        select feed entries without a prompt
  node scripts/ingest.js paste [--title "My Title"]    ingest from stdin
  node scripts/ingest.js list                          show the corpus`);
    process.exit(command ? 1 : 0);
}
