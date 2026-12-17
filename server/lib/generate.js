// Phase 3: generation. Assembles VOICE_PROFILE.md in full, the exemplar
// posts named in the profile's EXEMPLARS section in full, the brief, and
// the hard rules restated. Never the whole corpus: selective few-shot
// beats exhaustive dumping.

import fs from 'node:fs/promises';
import path from 'node:path';
import { complete } from './anthropic.js';
import { listPosts, slugify, wordCount, buildFrontmatter, VOICE_PROFILE_PATH, DRAFTS_DIR } from './corpus.js';

export async function loadProfile() {
  const profile = await fs.readFile(VOICE_PROFILE_PATH, 'utf8').catch(() => null);
  if (!profile) {
    throw new Error('data/VOICE_PROFILE.md not found. Run the analysis first (scripts/analyze.js).');
  }
  return profile;
}

function sectionOf(profile, heading) {
  // (?![\s\S]) is end-of-string; JS regex has no \Z.
  const re = new RegExp(`^##\\s+${heading}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'im');
  const m = re.exec(profile);
  return m ? m[1].trim() : '';
}

// The profile names 2-3 corpus posts as few-shot anchors. Match corpus
// slugs against the EXEMPLARS section text so hand-edits to the wording
// don't break parsing.
export async function resolveExemplars(profile) {
  const section = sectionOf(profile, 'EXEMPLARS');
  if (!section) throw new Error('VOICE_PROFILE.md has no EXEMPLARS section.');
  const posts = await listPosts();
  const named = posts.filter((p) => section.includes(p.slug)).slice(0, 3);
  if (!named.length) {
    throw new Error('No corpus posts matched the EXEMPLARS section. Check the slugs in VOICE_PROFILE.md.');
  }
  return named;
}

// Archetype names from the profile's Post Archetypes section, for the UI
// dropdown. Matches bold lead-ins like "**A. The Build Log** — ..." so the
// list follows the user's hand edits. Empty array if nothing parses.
export async function listArchetypes() {
  const profile = await loadProfile().catch(() => '');
  const section = /^##\s+.*archetypes.*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(profile)?.[1] || '';
  const names = [];
  for (const m of section.matchAll(/^\*\*[A-Z]\.\s*([^*\n]+?)\*\*/gm)) {
    const name = m[1].trim().replace(/\s*[—–:-]\s*$/, '');
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export function hardRules(profile) {
  const section = sectionOf(profile, 'HARD RULES');
  if (!section) throw new Error('VOICE_PROFILE.md has no HARD RULES section.');
  return section;
}

const GHOSTWRITER_SYSTEM = `You are a ghostwriter. You write blog posts as one specific writer, in their voice, indistinguishably.

You are given their voice profile (compiled from forensic analysis of their corpus), two or three of their actual posts as exemplars, and a brief for the new post.

Ground rules:
- The voice profile is law. Where the profile gives numbers (sentence lengths, paragraph shapes, frequencies), hit them.
- The HARD RULES section is absolute. One violation is a failed draft.
- The exemplars show the voice in motion. Absorb their moves; never copy their sentences or reuse their specific anecdotes as if they happened again.
- Do not invent verifiable facts beyond what the brief supports. Where the brief is thin, stay concrete but small: the writer will fact-check and fill in.
- Never sound like an assistant writing "in the style of." No pastiche winks, no exaggeration of tics beyond their measured frequency.

Output format: first line exactly "TITLE: <post title>", then a blank line, then the post body in markdown. Nothing else: no preamble, no notes, no explanation.`;

export async function generateDraft({ brief, words, archetype, effort }) {
  const profile = await loadProfile();
  const exemplars = await resolveExemplars(profile);
  const rules = hardRules(profile);

  const exemplarBlock = exemplars
    .map((p) => `<exemplar slug="${p.slug}" title="${p.meta.title}">\n${p.body.trim()}\n</exemplar>`)
    .join('\n\n');

  const briefParts = [`Topic / brief: ${brief}`];
  if (words) briefParts.push(`Target length: about ${words} words (within 20%).`);
  if (archetype) briefParts.push(`Use the "${archetype}" archetype skeleton from the profile's Post Archetypes section.`);

  const prompt = `<voice_profile>
${profile.trim()}
</voice_profile>

<exemplars>
${exemplarBlock}
</exemplars>

<brief>
${briefParts.join('\n')}
</brief>

<hard_rules>
Restating the absolute rules. Violating any of these fails the draft:

${rules}
</hard_rules>

Write the post now.`;

  const raw = await complete({ system: GHOSTWRITER_SYSTEM, prompt, maxTokens: 4000, effort });

  // Peel off the TITLE: line.
  const m = /^\s*TITLE:\s*(.+?)\s*\n+([\s\S]*)$/.exec(raw);
  const title = m ? m[1].trim() : 'Untitled draft';
  const body = (m ? m[2] : raw).trim() + '\n';

  await fs.mkdir(DRAFTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const file = path.join(DRAFTS_DIR, `${stamp}-${slugify(title)}.md`);
  const meta = {
    title,
    created: new Date().toISOString(),
    brief,
    archetype: archetype || undefined,
    word_count: wordCount(body),
  };
  await fs.writeFile(file, `${buildFrontmatter(meta)}\n\n${body}`, 'utf8');
  return { file, title, body, meta, exemplarSlugs: exemplars.map((p) => p.slug) };
}
