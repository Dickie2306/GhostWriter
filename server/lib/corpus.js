// Read/write the flat-file corpus in data/corpus/.
// One markdown file per post, with a small YAML frontmatter block:
//   title, source (file|url|paste), date (if known), word_count

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CORPUS_DIR = path.join(ROOT, 'data', 'corpus');
export const DRAFTS_DIR = path.join(ROOT, 'data', 'drafts');
export const VOICE_PROFILE_PATH = path.join(ROOT, 'data', 'VOICE_PROFILE.md');

export function slugify(text) {
  return (
    String(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '') // strip combining diacritics left by NFKD
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'untitled'
  );
}

export function wordCount(text) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  return words.length;
}

function yamlEscape(value) {
  const s = String(value);
  if (/[:#\-?[\]{}&*!|>'"%@`,\n]/.test(s) || s !== s.trim()) {
    // Newlines are stored as \\n so a value always stays on one line.
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
  }
  return s;
}

export function buildFrontmatter(meta) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${key}: ${yamlEscape(value)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

// Parse a leading YAML frontmatter block. Only flat key: value pairs are
// supported, which is all we ever write and all we need to read back.
export function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!match) return { meta: {}, body: raw };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).replace(/\\(["\\n])/g, (_, c) => (c === 'n' ? '\n' : c));
    }
    meta[kv[1]] = value;
  }
  return { meta, body: raw.slice(match[0].length) };
}

async function uniquePath(dir, slug) {
  let candidate = slug;
  for (let i = 2; ; i++) {
    const file = path.join(dir, `${candidate}.md`);
    try {
      await fs.access(file);
      candidate = `${slug}-${i}`;
    } catch {
      return file;
    }
  }
}

// Save a post into the corpus. Returns { file, slug }.
export async function savePost({ title, source, date, body }) {
  await fs.mkdir(CORPUS_DIR, { recursive: true });
  const cleanBody = String(body).replace(/\r\n/g, '\n').trim() + '\n';
  const meta = {
    title: title || 'Untitled',
    source,
    date: date || undefined,
    word_count: wordCount(cleanBody),
  };
  const file = await uniquePath(CORPUS_DIR, slugify(meta.title));
  await fs.writeFile(file, `${buildFrontmatter(meta)}\n\n${cleanBody}`, 'utf8');
  return { file, slug: path.basename(file, '.md') };
}

export async function listPosts() {
  await fs.mkdir(CORPUS_DIR, { recursive: true });
  const entries = await fs.readdir(CORPUS_DIR);
  const posts = [];
  for (const name of entries.filter((n) => n.endsWith('.md')).sort()) {
    const file = path.join(CORPUS_DIR, name);
    const raw = await fs.readFile(file, 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    posts.push({ slug: path.basename(name, '.md'), file, meta, body });
  }
  return posts;
}

export async function removePost(slug) {
  const file = path.join(CORPUS_DIR, `${path.basename(slug, '.md')}.md`);
  await fs.rm(file);
  return file;
}
