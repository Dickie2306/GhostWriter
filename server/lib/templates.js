// GhostBuilder template store. Uploaded site pages live in data/templates/
// as <name>.html plus <name>.skeleton.html - the same markup with
// {{TITLE}}, {{DATE}}, {{EXCERPT}}, {{CONTENT}} placeholders. The skeleton
// is produced once per template by a single Claude call; every build after
// that is mechanical and free.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { complete } from './anthropic.js';
import { slugify } from './corpus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TEMPLATES_DIR = path.join(ROOT, 'data', 'templates');
export const BUILDS_DIR = path.join(ROOT, 'data', 'builds');

// The analyst never echoes the page (too fragile for large real-world
// files). It returns a small JSON locator; the skeleton surgery happens
// here in code, on the original bytes.
const ANALYST_SYSTEM = `You analyze one complete HTML blog page and locate its post-specific parts. You return ONLY a JSON object - no explanation, no code fences.

Fields (every "variant" is an EXACT substring copied verbatim from the source, including any HTML entity encoding exactly as it appears):

- "title_variants": array of exact strings that render the post's title (as found in <title>, og/twitter metas, the headline element). If <title> combines post title and site name, give only the post-title portion. Give each distinct encoding as its own entry.
- "date_display_variants": array of exact human-readable date strings for the post's publication date (e.g. "July 2, 2025"). Empty array if none.
- "date_iso_variants": array of exact machine-readable date strings (datetime attributes, article:published_time values). Empty array if none.
- "excerpt_variants": array of exact post-specific description strings (meta description, og:description). Empty array if none or if they are site-generic.
- "content_start_anchor": an exact substring of at least 20 characters that appears EXACTLY ONCE in the page and ends immediately before the first character of the article body (the post's actual prose: its headings, paragraphs, lists). Typically the opening tag of the content container plus preceding context.
- "content_end_anchor": an exact substring of at least 20 characters that appears exactly once after the anchor above, beginning immediately after the last character of the article body. Typically the content container's closing tag plus following context.

The article body is the prose a new post would replace. The headline and date line are NOT part of it if they sit in their own header element.`;

export async function listTemplates() {
  await fs.mkdir(TEMPLATES_DIR, { recursive: true });
  const files = await fs.readdir(TEMPLATES_DIR);
  const names = files
    .filter((f) => f.endsWith('.html') && !f.endsWith('.skeleton.html'))
    .map((f) => path.basename(f, '.html'))
    .sort();
  const out = [];
  for (const name of names) {
    const hasSkeleton = files.includes(`${name}.skeleton.html`);
    out.push({ name, hasSkeleton });
  }
  return out;
}

export async function addTemplate({ name, content }, onProgress = () => {}) {
  if (!/<html[\s>]/i.test(content) && !/<!doctype html/i.test(content)) {
    throw new Error('that file does not look like a complete HTML page');
  }
  await fs.mkdir(TEMPLATES_DIR, { recursive: true });
  const slug = slugify(name.replace(/\.html?$/i, ''));
  const file = path.join(TEMPLATES_DIR, `${slug}.html`);
  await fs.writeFile(file, content, 'utf8');

  onProgress('analyzing template into a skeleton...');
  const raw = await complete({
    system: ANALYST_SYSTEM,
    prompt: `<page>\n${content}\n</page>\n\nReturn the locator JSON now.`,
    maxTokens: 2000,
  });

  const logPath = path.join(TEMPLATES_DIR, `${slug}.analysis.log`);
  const fail = async (why) => {
    await fs.writeFile(logPath, `FAILED: ${why}\n\n--- raw analyst output ---\n${raw}\n`, 'utf8');
    await fs.rm(file, { force: true });
    throw new Error(`template analysis failed: ${why} (details saved to data/templates/${slug}.analysis.log)`);
  };

  let loc;
  try {
    loc = JSON.parse(raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```\s*$/, '').trim());
  } catch {
    return fail('analyst did not return valid JSON');
  }

  const { content_start_anchor: start, content_end_anchor: end } = loc;
  if (!start || !end || !Array.isArray(loc.title_variants) || !loc.title_variants.length) {
    return fail('locator is missing the content anchors or title');
  }
  const i = content.indexOf(start);
  const j = i === -1 ? -1 : content.indexOf(end, i + start.length);
  if (i === -1) return fail('content_start_anchor not found in the page');
  if (j === -1) return fail('content_end_anchor not found after the start anchor');

  // Excise the article body, then swap exact strings for placeholders.
  // Longest-first within each group so substrings don't clobber supersets.
  let skeleton = content.slice(0, i + start.length) + '\n{{CONTENT}}\n' + content.slice(j);
  const swap = (variants, placeholder) => {
    for (const v of [...(variants || [])].filter(Boolean).sort((a, b) => b.length - a.length)) {
      skeleton = skeleton.replaceAll(v, placeholder);
    }
  };
  swap(loc.excerpt_variants, '{{EXCERPT}}');
  swap(loc.date_iso_variants, '{{DATE_ISO}}');
  swap(loc.date_display_variants, '{{DATE}}');
  swap(loc.title_variants, '{{TITLE}}');

  if (!skeleton.includes('{{TITLE}}') || !skeleton.includes('{{CONTENT}}')) {
    return fail('placeholders did not land: the title strings were not found in the page');
  }

  await fs.writeFile(path.join(TEMPLATES_DIR, `${slug}.skeleton.html`), skeleton, 'utf8');
  await fs.rm(logPath, { force: true });
  onProgress('skeleton saved');
  return { name: slug };
}

export async function removeTemplate(name) {
  const slug = path.basename(name);
  await fs.rm(path.join(TEMPLATES_DIR, `${slug}.html`), { force: true });
  await fs.rm(path.join(TEMPLATES_DIR, `${slug}.skeleton.html`), { force: true });
}

export async function readSkeleton(name) {
  const slug = path.basename(name);
  const file = path.join(TEMPLATES_DIR, `${slug}.skeleton.html`);
  const content = await fs.readFile(file, 'utf8').catch(() => null);
  if (!content) throw new Error(`template "${slug}" has no skeleton; re-upload it`);
  return content;
}
