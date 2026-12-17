// GhostWriter server. Purpose: hold Claude credentials server-side and
// proxy calls. Serves the built UI from dist/ when present.

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { loadEnv } from './lib/anthropic.js';
import { getJob } from './lib/jobs.js';
import ingestRoutes from './routes/ingest.js';
import analyzeRoutes from './routes/analyze.js';
import generateRoutes from './routes/generate.js';
import auditRoutes from './routes/audit.js';
import buildRoutes from './routes/build.js';
import { BUILDS_DIR } from './lib/templates.js';

loadEnv();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || 3117;

const app = express();
app.use(express.json({ limit: '10mb' }));

app.use('/api', ingestRoutes);
app.use('/api', analyzeRoutes);
app.use('/api', generateRoutes);
app.use('/api', auditRoutes);
app.use('/api', buildRoutes);

// Built pages, served for preview and download. Local files only.
app.use('/builds', express.static(BUILDS_DIR));

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'job not found' });
  res.json(job);
});

const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`GhostWriter server on http://127.0.0.1:${PORT}`);
});
