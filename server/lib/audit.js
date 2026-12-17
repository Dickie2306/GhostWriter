// Phase 4: audit and revise. A separate call with a separate framing:
// the auditor is not nice. It quotes drift, scores adherence per
// dimension, and returns targeted find/replace edits. The edits are
// applied here in code, so clean passages cannot change. One pass; a
// second only on request.

import fs from 'node:fs/promises';
import path from 'node:path';
import { complete } from './anthropic.js';
import { parseFrontmatter, buildFrontmatter, wordCount } from './corpus.js';
import { loadProfile } from './generate.js';

const AUDITOR_SYSTEM = `You are a voice auditor. A ghostwriter has produced a draft that is supposed to be indistinguishable from a specific blogger's writing. Your job is to catch every place it is not. You are not here to be nice, and you are not here to improve the writing by your own standards: the voice profile is the only standard. A perfectly good sentence that the blogger would not have written is a defect.

Work through the draft against the profile, dimension by dimension. Look especially for the two classic ghostwriting failures:
1. Drift: passages that ignore the profile (wrong rhythm, wrong stance, generic-LLM phrasing, hedging where the writer asserts).
2. Caricature: the writer's tics applied more densely than their measured frequency. If the profile says a move appears once per post and the draft uses it three times, that is a defect of the same weight as drift.

Output exactly this structure:

## FINDINGS
A numbered list. Each finding: the quoted passage (verbatim), the dimension it violates, and what the corpus does instead. ("Paragraph 4 opens with a hedge; the corpus opens with claims.") If a dimension is clean, do not invent findings for it.

## SCORES
One line per dimension, scored /10 with a five-word-max justification:
diction: n/10 - ...
rhythm: n/10 - ...
paragraph shape: n/10 - ...
openings: n/10 - ...
closings: n/10 - ...
stance: n/10 - ...

## EDITS
A JSON array, one object per correction, inside a \`\`\`json fence:
[{"find": "<exact text copied verbatim from the draft>", "replace": "<corrected text>"}]
Rules for edits:
- "find" must be copied character-for-character from the draft and must appear in it exactly once. Use a full sentence or more, enough to be unique.
- Fix every finding through an edit. Touch nothing a finding does not name. Do not add new material.
- Never change the title. The title belongs to the writer: if it drifts from the profile, say so in FINDINGS and suggest an alternative there, but make no edit for it.
- If the draft needs no edits, output [].`;

export async function auditDraft(draftPath, { effort } = {}) {
  const raw = await fs.readFile(draftPath, 'utf8');
  const { meta, body } = parseFrontmatter(raw);
  const profile = await loadProfile();

  const prompt = `<voice_profile>
${profile.trim()}
</voice_profile>

<draft title="${meta.title || 'Untitled'}">
${body.trim()}
</draft>

Audit the draft against the profile now.`;

  const raw_out = await complete({ system: AUDITOR_SYSTEM, prompt, maxTokens: 4000, effort });

  // Split the auditor's output into report and edits.
  const splitAt = raw_out.search(/^##\s+EDITS\s*$/im);
  if (splitAt === -1) {
    throw new Error('Auditor output is missing its "## EDITS" section; nothing was written. Try the audit again.');
  }
  let report = raw_out.slice(0, splitAt).trim();
  const editsRaw = raw_out.slice(splitAt).replace(/^##\s+EDITS\s*/im, '').trim();
  const json = (/```(?:json)?\s*([\s\S]*?)```/.exec(editsRaw)?.[1] ?? editsRaw).trim();

  let edits;
  try {
    edits = JSON.parse(json);
    if (!Array.isArray(edits)) throw new Error();
  } catch {
    throw new Error('Auditor returned edits that are not valid JSON; nothing was written. Try the audit again.');
  }

  // Apply edits mechanically. Anything that cannot be applied cleanly is
  // reported, never guessed at.
  let revisedBody = body.trim();
  const title = meta.title || 'Untitled';
  const skipped = [];
  let applied = 0;
  for (const edit of edits) {
    // Titles are the writer's call; a stray title edit is reported, not applied.
    if (edit && typeof edit.title === 'string') {
      skipped.push(`title change to "${edit.title.trim()}" (titles are yours to change)`);
      continue;
    }
    const find = edit?.find;
    const replace = edit?.replace;
    if (typeof find !== 'string' || typeof replace !== 'string' || !find) {
      skipped.push('(malformed edit)');
      continue;
    }
    const first = revisedBody.indexOf(find);
    if (first === -1 || revisedBody.indexOf(find, first + 1) !== -1) {
      const quoted = find.length > 90 ? find.slice(0, 87) + '...' : find;
      skipped.push(`"${quoted}" (not found exactly once in the draft)`);
      continue;
    }
    revisedBody = revisedBody.slice(0, first) + replace + revisedBody.slice(first + find.length);
    applied++;
  }
  revisedBody += '\n';

  report += `\n\n## EDITS APPLIED\n${applied} of ${edits.length} edit(s) applied.`;
  if (skipped.length) {
    report += `\nNot applied:\n` + skipped.map((t) => `- ${t}`).join('\n');
  }

  // Naming: base.md -> base.audit1.md + base.rev1.md; base.rev1.md -> pass 2.
  const dir = path.dirname(draftPath);
  let base = path.basename(draftPath, '.md');
  let pass = 1;
  const prior = /^(.*)\.rev(\d+)$/.exec(base);
  if (prior) {
    base = prior[1];
    pass = Number(prior[2]) + 1;
  }
  const reportPath = path.join(dir, `${base}.audit${pass}.md`);
  const revisedPath = path.join(dir, `${base}.rev${pass}.md`);

  await fs.writeFile(reportPath, report + '\n', 'utf8');
  const revMeta = {
    title,
    created: new Date().toISOString(),
    brief: meta.brief,
    archetype: meta.archetype,
    audit_pass: pass,
    revised_from: path.basename(draftPath),
    word_count: wordCount(revisedBody),
  };
  await fs.writeFile(revisedPath, `${buildFrontmatter(revMeta)}\n\n${revisedBody}`, 'utf8');

  return { report, reportPath, revisedPath, title, revisedBody, pass };
}
