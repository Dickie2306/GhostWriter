import fs from 'node:fs/promises';
import { Router } from 'express';
import { VOICE_PROFILE_PATH } from '../lib/corpus.js';
import { runAnalysis } from '../lib/analysis.js';
import { startJob } from '../lib/jobs.js';

const router = Router();

router.get('/profile', async (req, res) => {
  const content = await fs.readFile(VOICE_PROFILE_PATH, 'utf8').catch(() => null);
  res.json({ exists: content !== null, content: content || '' });
});

router.put('/profile', async (req, res) => {
  const content = req.body?.content;
  if (typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'content required' });
  }
  await fs.writeFile(VOICE_PROFILE_PATH, content, 'utf8');
  res.json({ ok: true });
});

// Re-analyze the corpus. Overwrites hand edits; the UI confirms first.
router.post('/analyze', (req, res) => {
  const jobId = startJob('analyze', (onProgress) => runAnalysis({ onProgress }));
  res.json({ jobId });
});

export default router;
