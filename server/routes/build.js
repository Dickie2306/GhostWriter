import { Router } from 'express';
import { listTemplates, addTemplate, removeTemplate } from '../lib/templates.js';
import { buildPage } from '../lib/htmlbuild.js';
import { startJob } from '../lib/jobs.js';

const router = Router();

router.get('/templates', async (req, res) => {
  res.json(await listTemplates());
});

// Body: { name, content } - an HTML page read client-side. The one-time
// skeleton analysis is an LLM call, so it runs as a job.
router.post('/templates', (req, res) => {
  const { name, content } = req.body || {};
  if (!name || !content) return res.status(400).json({ error: 'name and content required' });
  const jobId = startJob('template', (onProgress) => addTemplate({ name, content }, onProgress));
  res.json({ jobId });
});

router.delete('/templates/:name', async (req, res) => {
  await removeTemplate(req.params.name);
  res.json({ ok: true });
});

// Body: { draftFile, template } - mechanical, instant.
router.post('/build', async (req, res) => {
  const { draftFile, template } = req.body || {};
  if (!draftFile || !template) return res.status(400).json({ error: 'draftFile and template required' });
  try {
    res.json(await buildPage({ draftFile, template }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
