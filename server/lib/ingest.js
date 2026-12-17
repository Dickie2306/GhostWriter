// Shared ingest engine used by the API routes. Mirrors scripts/ingest.js:
// all three paths land in data/corpus/ as normalized markdown.

import { savePost, parseFrontmatter, wordCount } from './corpus.js';
import { extractArticle, htmlToMarkdown, looksLikeFeed, parseFeed } from './extract.js';

export function titleFromBody(body, fallback) {
  const firstLine = String(body).split('\n').find((l) => l.trim());
  if (!firstLine) return fallback;
  const heading = /^#+\s+(.*)$/.exec(firstLine.trim());
  if (heading) return heading[1].trim();
  const w = firstLine.trim().split(/\s+/);
  return w.length <= 12 ? firstLine.trim() : `${w.slice(0, 8).join(' ')}…`;
}

export async function ingestFileContent({ name, content }) {
  const ext = (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  if (!['.md', '.txt', '.html', '.htm'].includes(ext)) {
    throw new Error(`unsupported file type: ${name}`);
  }
  let title, date, body;
  if (ext === '.html' || ext === '.htm') {
    ({ title, date, body } = extractArticle(content));
  } else {
    const { meta, body: rest } = parseFrontmatter(content);
    body = rest.trim();
    title = meta.title;
    date = meta.date;
  }
  if (!body?.trim()) throw new Error(`no content extracted from ${name}`);
  title = title || titleFromBody(body, name.replace(/\.[^.]+$/, ''));
  const firstLine = body.split('\n', 1)[0];
  if (/^#\s+/.test(firstLine) && firstLine.replace(/^#\s+/, '').trim() === title) {
    body = body.slice(firstLine.length).trim();
  }
  return savePost({ title, source: 'file', date, body });
}

async function fetchText(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'GhostWriter/0.1 (personal corpus ingest)' },
  });
  if (!res.ok) throw new Error(`fetch failed for ${url}: HTTP ${res.status}`);
  return res.text();
}

async function ingestPostUrl(url) {
  const html = await fetchText(url);
  const { title, date, body } = extractArticle(html);
  if (!body || wordCount(body) < 30) {
    throw new Error(`extracted only ${wordCount(body || '')} words from ${url}; not an article?`);
  }
  return savePost({ title: title || titleFromBody(body, new URL(url).pathname), source: 'url', date, body });
}

// Returns { saved } for a single post, or { feed } listing entries when the
// URL is an RSS/Atom feed or sitemap (caller then picks and calls ingestUrls).
export async function ingestUrl(url) {
  const text = await fetchText(url);
  if (looksLikeFeed(text)) {
    const entries = parseFeed(text);
    if (!entries.length) throw new Error('feed/sitemap detected but no entries found');
    return { feed: entries };
  }
  const { title, date, body } = extractArticle(text);
  if (!body || wordCount(body) < 30) {
    throw new Error(`extracted only ${wordCount(body || '')} words; page may not be an article`);
  }
  const saved = await savePost({ title: title || titleFromBody(body, new URL(url).pathname), source: 'url', date, body });
  return { saved };
}

export async function ingestUrls(urls) {
  const results = [];
  for (const url of urls) {
    try {
      results.push({ url, saved: await ingestPostUrl(url) });
    } catch (err) {
      results.push({ url, error: err.message });
    }
  }
  return results;
}

export async function ingestPaste({ title, text }) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('nothing to ingest');
  const body = /<\/?(?:p|div|article|h[1-6]|br)\b/i.test(raw) ? htmlToMarkdown(raw) : raw;
  return savePost({ title: title || titleFromBody(body, 'Pasted post'), source: 'paste', body });
}
