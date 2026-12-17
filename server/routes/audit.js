import path from 'node:path';
import { Router } from 'express';
import { DRAFTS_DIR } from '../lib/corpus.js';
import { auditDraft } from '../lib/audit.js';
import { lintText } from '../lib/linter.js';
import { startJob } from '../lib/jobs.js';

const router = Router();

// Body: { file } - a draft filename inside data/drafts/ -> job whose
// result is { report, revisedFile, title, revisedBody, lint, pass }
router.post('/audit', (req, res) => {
  const file = path.basename(String(req.body?.file || ''));
  if (!file.endsWith('.md')) return res.status(400).json({ error: 'file required' });

  const jobId = startJob('audit', async (onProgress) => {
    onProgress('running audit pass...');
    const result = await auditDraft(path.join(DRAFTS_DIR, file));
    onProgress('linting revision...');
    const lint = await lintText(result.revisedBody);
    return {
      report: result.report,
      revisedFile: path.basename(result.revisedPath),
      title: result.title,
      revisedBody: result.revisedBody,
      lint,
      pass: result.pass,
    };
  });
  res.json({ jobId });
});

export default router;
