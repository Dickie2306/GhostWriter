// GhostBuilder build engine. Mechanical: converts a draft's markdown to
// HTML (the subset the voice actually uses) and injects it into a template
// skeleton's placeholders. No LLM, no network - deterministic output.

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter, slugify } from './corpus.js';
import { readSkeleton, BUILDS_DIR } from './templates.js';
import { DRAFTS_DIR } from './corpus.js';

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Inline markdown: links, bold, italic, code. Applied after escaping.
function inline(text) {
  return text
    .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => `<a href="${href}">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

// Block-level markdown -> HTML for headings, paragraphs, lists,
// blockquotes, and code fences.
export function markdownToHtml(markdown) {
  const out = [];
  const lines = String(markdown).replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  const isBlank = (l) => !l || !l.trim();

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) { i++; continue; }

    if (line.startsWith('```')) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++; // closing fence
      out.push(`<pre><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(escapeHtml(heading[2].trim()))}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote><p>${inline(escapeHtml(buf.join(' ').trim()))}</p></blockquote>`);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, ''));
      out.push(`<ul>\n${items.map((it) => `  <li>${inline(escapeHtml(it.trim()))}</li>`).join('\n')}\n</ul>`);
      continue;
    }

    // Paragraph: consume until blank line or a new block marker.
    const buf = [line];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !/^(#{1,6}\s|```|\s*>\s?|\s*[-*]\s)/.test(lines[i])) {
      buf.push(lines[i++]);
    }
    out.push(`<p>${inline(escapeHtml(buf.join(' ').trim()))}</p>`);
  }

  return out.join('\n');
}

function firstParagraphText(markdown) {
  for (const block of String(markdown).split(/\n\s*\n/)) {
    const t = block.trim();
    if (!t || /^#|^```|^>|^[-*]\s/.test(t)) continue;
    const plain = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ');
    return plain.length > 160 ? plain.slice(0, 157).trimEnd() + '…' : plain;
  }
  return '';
}

// Format in UTC so the display date always matches the {{DATE_ISO}} value
// regardless of local timezone.
function longDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

// Build an HTML page from a draft file and a template name.
export async function buildPage({ draftFile, template }) {
  const draftPath = path.join(DRAFTS_DIR, path.basename(draftFile));
  const raw = await fs.readFile(draftPath, 'utf8');
  const { meta, body } = parseFrontmatter(raw);
  const skeleton = await readSkeleton(template);

  const title = meta.title || 'Untitled';
  const iso = (meta.created || new Date().toISOString()).slice(0, 10);

  const page = skeleton
    .replaceAll('{{TITLE}}', escapeHtml(title))
    .replaceAll('{{DATE_ISO}}', iso)
    .replaceAll('{{DATE}}', longDate(meta.created))
    .replaceAll('{{EXCERPT}}', escapeHtml(firstParagraphText(body)))
    .replace('{{CONTENT}}', markdownToHtml(body));

  await fs.mkdir(BUILDS_DIR, { recursive: true });
  const outName = `${slugify(title)}.html`;
  const outPath = path.join(BUILDS_DIR, outName);
  await fs.writeFile(outPath, page, 'utf8');
  return { file: outName, title, template };
}
