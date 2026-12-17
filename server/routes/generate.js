import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { DRAFTS_DIR, parseFrontmatter, wordCount } from '../lib/corpus.js';
import { generateDraft, listArchetypes } from '../lib/generate.js';
import { lintText } from '../lib/linter.js';
import { startJob } from '../lib/jobs.js';

const router = Router();

router.get('/archetypes', async (req, res) => {
  res.json(await listArchetypes());
});

router.get('/drafts', async (req, res) => {
  // Audit reports are findings, not drafts; they are not listed.
  const names = (await fs.readdir(DRAFTS_DIR).catch(() => []))
    .filter((f) => f.endsWith('.md') && !/\.audit\d+\.md$/.test(f))
    .sort()
    .reverse();
  const drafts = [];
  for (const name of names) {
    const raw = await fs.readFile(path.join(DRAFTS_DIR, name), 'utf8');
    const { meta } = parseFrontmatter(raw);
    drafts.push({ file: name, meta });
  }
  res.json(drafts);
});

// Body: { brief, words?, archetype? } -> job whose result is
// { file, title, body, lint }
router.post('/generate', (req, res) => {
  const { brief, words, archetype } = req.body || {};
  if (!brief?.trim()) return res.status(400).json({ error: 'brief required' });

  const jobId = startJob('generate', async (onProgress) => {
    onProgress('generating draft...');
    const draft = await generateDraft({
      brief: brief.trim(),
      words: words ? Number(words) : undefined,
      archetype: archetype?.trim() || undefined,
    });
    onProgress('linting...');
    const lint = await lintText(draft.body);
    return {
      file: path.basename(draft.file),
      title: draft.title,
      body: draft.body,
      exemplars: draft.exemplarSlugs,
      lint,
    };
  });
  res.json({ jobId });
});

// Open one draft or audited version. For an audited version (x.revN.md)
// the matching audit findings (x.auditN.md) come back as `report`.
router.get('/drafts/:file', async (req, res) => {
  const file = path.basename(req.params.file);
  if (!file.endsWith('.md') || /\.audit\d+\.md$/.test(file)) {
    return res.status(400).json({ error: 'not a draft' });
  }
  const raw = await fs.readFile(path.join(DRAFTS_DIR, file), 'utf8').catch(() => null);
  if (raw === null) return res.status(404).json({ error: 'draft not found' });
  const { meta, body } = parseFrontmatter(raw);
  const rev = /^(.*)\.rev(\d+)\.md$/.exec(file);
  const report = rev
    ? await fs.readFile(path.join(DRAFTS_DIR, `${rev[1]}.audit${rev[2]}.md`), 'utf8').catch(() => '')
    : undefined;
  res.json({
    file,
    title: meta.title || 'Untitled',
    body: body.trim() + '\n',
    lint: await lintText(body),
    pass: rev ? Number(rev[2]) : 0,
    report: report?.trim(),
  });
});

// Body: { body } - save a hand-edited draft back to its own file. The
// header block is kept as-is (only word_count and an edited stamp change),
// so nothing about the draft's history is lost. Returns fresh lint.
router.put('/drafts/:file', async (req, res) => {
  const file = path.basename(req.params.file);
  const body = req.body?.body;
  if (!file.endsWith('.md') || /\.audit\d+\.md$/.test(file)) {
    return res.status(400).json({ error: 'not an editable draft' });
  }
  if (typeof body !== 'string' || !body.trim()) {
    return res.status(400).json({ error: 'the draft cannot be empty' });
  }
  const draftPath = path.join(DRAFTS_DIR, file);
  const raw = await fs.readFile(draftPath, 'utf8').catch(() => null);
  if (raw === null) return res.status(404).json({ error: 'draft not found' });

  const clean = body.replace(/\r\n/g, '\n').trim() + '\n';
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(raw);
  let header = fm ? fm[0].replace(/\s*$/, '') : '---\n---';
  header = header
    .replace(/^word_count: .*$/m, `word_count: ${wordCount(clean)}`)
    .replace(/^edited: .*\n/m, '')
    .replace(/\n---$/, `\nedited: "${new Date().toISOString()}"\n---`);
  await fs.writeFile(draftPath, `${header}\n\n${clean}`, 'utf8');
  res.json({ file, body: clean, lint: await lintText(clean) });
});

export default router;
