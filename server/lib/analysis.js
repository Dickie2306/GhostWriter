// Phase 2: voice analysis. Multiple narrow analytical passes over the
// corpus, then one synthesis pass that writes data/VOICE_PROFILE.md.
//
// Mechanical numbers (sentence lengths, paragraph shapes, punctuation
// habits) are computed here in code and handed to the model as ground
// truth. The model interprets; it does not count.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { complete } from './anthropic.js';
import { listPosts, VOICE_PROFILE_PATH } from './corpus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ANALYSIS_DIR = path.join(ROOT, 'data', 'analysis');

// ---------------------------------------------------------------------------
// Mechanical stats
// ---------------------------------------------------------------------------

// Strip markdown down to prose so counts reflect sentences, not syntax.
function toProse(markdown) {
  return String(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#+\s+.*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/[ \t]+/g, ' ');
}

function splitSentences(prose) {
  return prose
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?…])\s+(?=["'“‘(]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).filter(Boolean).length > 0);
}

function words(text) {
  return String(text).trim().split(/\s+/).filter(Boolean);
}

function round(n, places = 1) {
  return Number(n.toFixed(places));
}

export function computePostStats(body) {
  const prose = toProse(body);
  const paragraphs = prose
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => words(p).length > 0);
  const sentences = splitSentences(prose);
  const lens = sentences.map((s) => words(s).length);
  const total = words(prose).length;

  const sorted = [...lens].sort((a, b) => a - b);
  const mean = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  const paraSentences = paragraphs.map((p) => splitSentences(p).length);
  const contractions = (prose.match(/\b\w+[’'](?:t|s|re|ve|ll|d|m)\b/gi) || []).length;

  return {
    words: total,
    sentences: lens.length,
    sentence_mean: round(mean),
    sentence_median: median,
    sentence_min: sorted[0] ?? 0,
    sentence_max: sorted[sorted.length - 1] ?? 0,
    pct_short_le6: lens.length ? round((100 * lens.filter((l) => l <= 6).length) / lens.length) : 0,
    pct_long_ge30: lens.length ? round((100 * lens.filter((l) => l >= 30).length) / lens.length) : 0,
    paragraphs: paragraphs.length,
    para_sentences_mean: paragraphs.length
      ? round(paraSentences.reduce((a, b) => a + b, 0) / paragraphs.length)
      : 0,
    pct_single_sentence_paras: paragraphs.length
      ? round((100 * paraSentences.filter((n) => n === 1).length) / paragraphs.length)
      : 0,
    contractions_per_100w: total ? round((100 * contractions) / total) : 0,
    em_dashes: (body.match(/—/g) || []).length,
    semicolons: (body.match(/;/g) || []).length,
    questions: (prose.match(/\?/g) || []).length,
    exclamations: (prose.match(/!/g) || []).length,
    i_per_100w: total ? round((100 * (prose.match(/\b(?:I|I['’](?:m|ve|ll|d))\b/g) || []).length) / total) : 0,
    you_per_100w: total ? round((100 * (prose.match(/\byou(?:r|['’]re|['’]ve|['’]ll)?\b/gi) || []).length) / total) : 0,
  };
}

export function statsTable(posts) {
  const rows = posts.map((p) => ({ slug: p.slug, ...computePostStats(p.body) }));
  const keys = Object.keys(rows[0]).filter((k) => k !== 'slug');
  const lines = [
    'slug | ' + keys.join(' | '),
    ...rows.map((r) => r.slug + ' | ' + keys.map((k) => r[k]).join(' | ')),
  ];

  // Corpus-level aggregate, weighted by nothing fancy: overall means.
  const agg = keys
    .map((k) => `${k}: ${round(rows.reduce((a, r) => a + r[k], 0) / rows.length)}`)
    .join(', ');
  return { table: lines.join('\n'), aggregate: `Corpus means per post -> ${agg}`, rows };
}

// ---------------------------------------------------------------------------
// Corpus assembly for prompts
// ---------------------------------------------------------------------------

function corpusBlock(posts) {
  return posts
    .map(
      (p) =>
        `<post slug="${p.slug}" title="${p.meta.title}"${p.meta.date ? ` date="${p.meta.date}"` : ''} words="${p.meta.word_count}">\n${p.body.trim()}\n</post>`
    )
    .join('\n\n');
}

function edgesBlock(posts, n = 120) {
  return posts
    .map((p) => {
      const w = words(p.body);
      const opening = w.slice(0, n).join(' ');
      const closing = w.length > n ? w.slice(-n).join(' ') : '(post is short; opening covers it)';
      return `<post slug="${p.slug}" title="${p.meta.title}">\n<opening>\n${opening}\n</opening>\n<closing>\n${closing}\n</closing>\n</post>`;
    })
    .join('\n\n');
}

// ---------------------------------------------------------------------------
// Analytical passes
// ---------------------------------------------------------------------------

const ANALYST_SYSTEM = `You are a forensic stylist. You analyze one writer's corpus to produce evidence that another writer could use to imitate them precisely.

Rules for every finding:
- Quote the corpus. Every claim needs at least one verbatim example, cited by post slug.
- Be specific enough to act on. "Conversational and clear" is worthless. "Uses 'so' as a paragraph-opening pivot, roughly once per post" is useful.
- Numbers you are given were computed mechanically and are ground truth. Do not recount; interpret.
- If the corpus does not support a finding, say so. Do not pad.
- Note anything that appears in fewer than a third of posts as "occasional", and do not present it as a signature habit.
- Write in tight markdown with short headers. No preamble, no summary of your task.`;

const PASSES = [
  {
    key: 'diction',
    title: 'Diction and register',
    needsStats: true,
    prompt: `Analyze DICTION AND REGISTER only.

Cover: vocabulary tier (plain / mid / elevated, with example word choices); formality level and where it flexes; contraction habits (the mechanical contraction rate is in the stats); jargon tolerance and which domains the jargon comes from; technical versus conceptual framing; profanity or slang if any; characteristic verbs and adjectives the writer reaches for; filler or crutch words.

End with a section "Words and phrasings this writer would never use" based on register mismatch with the corpus.`,
  },
  {
    key: 'rhythm',
    title: 'Rhythm and syntax',
    needsStats: true,
    prompt: `Analyze RHYTHM AND SYNTAX only.

The mechanical stats table gives you sentence length distributions per post: mean, median, min, max, % of sentences at 6 words or fewer, % at 30 or more. Restate the corpus-level numbers plainly, then interpret them: where do the very short sentences appear and what job do they do (quote examples)? What does a typical long sentence look like structurally (clause stacking? lists? parentheticals?)? Fragment usage: find actual fragments and quote them. Coordination vs subordination habits. Sentence openers: what words or structures start sentences most often? Where is rhythm variation used for emphasis?`,
  },
  {
    key: 'paragraphs',
    title: 'Paragraph architecture',
    needsStats: true,
    prompt: `Analyze PARAGRAPH ARCHITECTURE only.

The stats give paragraph counts, mean sentences per paragraph, and % single-sentence paragraphs. Interpret: typical paragraph length and range; do paragraphs open with the claim or build to it (quote openings that show the pattern); how paragraphs link to each other (explicit transitions? cold jumps?); what single-sentence paragraphs are used for, if present; where whitespace itself is doing rhetorical work.`,
  },
  {
    key: 'edges',
    title: 'Openings and closings',
    needsEdges: true,
    prompt: `Analyze OPENINGS AND CLOSINGS only. You are given the first ~120 and last ~120 words of every post. These are the most habitual, most fingerprintable parts of anyone's writing.

For openings: classify how each post starts (scene? claim? question? address to reader? in-media-res?), then name the dominant pattern(s) with quotes. What does the first sentence specifically tend to do? How fast does the post reach its actual subject?

For closings: same treatment. Does the writer summarize, call to action, land a punchline, trail off, circle back to the opening? Quote the final sentences that best show the habit.

End with: "To fake this writer's opening, do X. To fake their closing, do Y." Be concrete.`,
  },
  {
    key: 'stance',
    title: 'Stance and point of view',
    needsStats: true,
    prompt: `Analyze STANCE AND POINT OF VIEW only.

Cover: person and address (the stats include first-person "I" and second-person "you" rates per 100 words); the writer's relationship to the reader (peer? guide? performer?); where confidence sits versus hedging, with quoted examples of each; how disagreement or criticism is voiced; self-deprecation or self-promotion habits; humor: type, frequency, placement; sincerity versus irony balance; how the writer handles being wrong or uncertain.`,
  },
  {
    key: 'wells',
    title: 'Recurring wells',
    prompt: `Analyze RECURRING WELLS only: the sources this writer draws on repeatedly.

Cover: metaphor families (what domains do metaphors come from — sports? cooking? machinery? theater?); recurring reference points (people, works, technologies, events they cite more than once); analogies or comparisons that recur; running bits, callbacks, or in-jokes across posts; named entities that function as shorthand. Quote every well you identify. If the corpus is too small to show true recurrence, say which candidates appear twice and flag the rest as single occurrences.`,
  },
  {
    key: 'archetypes',
    title: 'Post archetypes',
    prompt: `Analyze POST ARCHETYPES only. Most writers unconsciously reuse three or four post shapes. Cluster this corpus structurally.

For each archetype: give it a short name; list which posts (by slug) belong to it; describe the skeleton as a reusable sequence of moves (e.g., "1. Open on a concrete scene. 2. Zoom out to the general problem. 3. ..."); note typical length.

Then nominate the 2-3 individual posts that best represent the writer's voice overall — the ones you would hand to an imitator as few-shot examples. Name them by slug and justify each nomination in one sentence.`,
  },
  {
    key: 'negative',
    title: 'Negative space',
    needsStats: true,
    prompt: `Analyze NEGATIVE SPACE only: what this writer never does. Absence is as fingerprintable as habit, and constructions absent from the corpus should be treated as prohibited when imitating.

Check for and report presence/absence of: em dashes and semicolons (counts are in the stats); rhetorical questions; direct address commands ("Think about it."); narrative signal phrases ("it's worth noting", "importantly", "needless to say"); listicles and numbered structure; bold/italic emphasis habits; exclamation marks; scare quotes; parenthetical asides; second-person hypotheticals; inspirational or call-to-action endings; hedging stacks ("might perhaps somewhat"); academic connectives ("moreover", "furthermore", "thus"); emoji.

Output a two-part result: "Confirmed absent (prohibit these)" and "Rare (use at most once per post)". Base every entry on the actual corpus, not on genre expectations.`,
  },
];

// ---------------------------------------------------------------------------
// Synthesis
// ---------------------------------------------------------------------------

// Seed hard rules, restated verbatim in the profile per the build spec.
export const SEED_HARD_RULES = `- No em dashes. Ever. Not one.
- No "X; it is Y" semicolon constructions.
- No narrative signal phrases. No "it is worth noting," "importantly," "it should be said," "one might argue."
- Any sentence over 40 words is flagged for review.`;

const SYNTHESIS_SYSTEM = `You are compiling a voice profile: the single document a skilled writer would study to imitate one specific blogger indistinguishably. You are given the outputs of eight narrow analytical passes over the blogger's corpus, plus mechanically computed statistics.

Requirements:
- The profile must be human-readable and hand-editable markdown. The blogger will personally correct it.
- Specific over generic, always. Keep the numbers. Keep the best verbatim quotes as evidence (attributed by slug). Cut analyst throat-clearing.
- Where passes disagree or overlap, reconcile; do not duplicate.
- Do not invent anything not present in the pass outputs.`;

function synthesisPrompt(passOutputs, aggregate, postList) {
  return `Synthesize the following pass outputs into VOICE_PROFILE.md.

Structure the document exactly like this:

# Voice Profile
One tight paragraph: who this writer sounds like, in plain words. (This is the only place a summary is allowed.)

## 1. Diction and register
## 2. Rhythm and syntax   (keep the real numbers here)
## 3. Paragraph architecture
## 4. Openings
## 5. Closings
## 6. Stance and POV
## 7. Recurring wells
## 8. Post archetypes   (each as a named, reusable skeleton)
## 9. Negative space   (what never happens; treat as prohibitions)

## HARD RULES
Start this section with these seed rules verbatim, exactly as written:
${SEED_HARD_RULES}
Then add any prohibitions from the negative-space analysis that are absolute (confirmed absent from the corpus), phrased as flat imperatives.

## EXEMPLARS
Name the 2-3 corpus posts (by slug, from the list below) that best represent the voice, one line of justification each. These will be injected in full as few-shot anchors at generation time, so pick for voice-representativeness, not topic.

Corpus posts available: ${postList}

Corpus-level statistics (ground truth): ${aggregate}

--- PASS OUTPUTS ---

${passOutputs}`;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export async function runAnalysis({ onProgress = () => {}, synthesizeOnly = false } = {}) {
  const posts = await listPosts();
  if (posts.length < 3) {
    throw new Error(`Corpus has only ${posts.length} post(s); need at least 3 for analysis.`);
  }
  await fs.mkdir(ANALYSIS_DIR, { recursive: true });

  const { table, aggregate } = statsTable(posts);
  const corpus = corpusBlock(posts);
  const edges = edgesBlock(posts);
  const statsBlockText = `<mechanical_stats>\nPer-post statistics (computed in code, ground truth):\n\n${table}\n\n${aggregate}\n</mechanical_stats>`;

  const outputs = [];
  for (const pass of PASSES) {
    const outFile = path.join(ANALYSIS_DIR, `${pass.key}.md`);

    if (synthesizeOnly) {
      const cached = await fs.readFile(outFile, 'utf8').catch(() => null);
      if (cached) {
        outputs.push({ pass, text: cached });
        onProgress(`cached: ${pass.title}`);
        continue;
      }
    }

    onProgress(`analyzing: ${pass.title}`);
    const parts = [pass.prompt];
    if (pass.needsStats) parts.push(statsBlockText);
    parts.push(
      pass.needsEdges
        ? `<corpus_edges>\n${edges}\n</corpus_edges>`
        : `<corpus>\n${corpus}\n</corpus>`
    );
    const text = await complete({
      system: ANALYST_SYSTEM,
      prompt: parts.join('\n\n'),
      maxTokens: 4000,
    });
    await fs.writeFile(outFile, text, 'utf8');
    outputs.push({ pass, text });
  }

  onProgress('synthesizing VOICE_PROFILE.md');
  const passOutputs = outputs
    .map(({ pass, text }) => `### PASS: ${pass.title}\n\n${text}`)
    .join('\n\n---\n\n');
  const postList = posts.map((p) => `${p.slug} ("${p.meta.title}", ${p.meta.word_count}w)`).join('; ');

  const profile = await complete({
    system: SYNTHESIS_SYSTEM,
    prompt: synthesisPrompt(passOutputs, aggregate, postList),
    maxTokens: 8000,
  });

  await fs.writeFile(VOICE_PROFILE_PATH, profile.trim() + '\n', 'utf8');
  onProgress(`wrote ${VOICE_PROFILE_PATH}`);
  return { profilePath: VOICE_PROFILE_PATH, passCount: outputs.length };
}
