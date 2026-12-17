import { Router } from 'express';
import { listPosts, removePost } from '../lib/corpus.js';
import { ingestFileContent, ingestUrl, ingestUrls, ingestPaste } from '../lib/ingest.js';

const router = Router();

router.get('/corpus', async (req, res) => {
  const posts = await listPosts();
  res.json(posts.map((p) => ({ slug: p.slug, meta: p.meta })));
});

router.delete('/corpus/:slug', async (req, res) => {
  try {
    await removePost(req.params.slug);
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: 'post not found' });
  }
});

// Body: { files: [{ name, content }] } - browser reads files client-side.
router.post('/ingest/file', async (req, res) => {
  const files = req.body?.files;
  if (!Array.isArray(files) || !files.length) {
    return res.status(400).json({ error: 'files[] required' });
  }
  const results = [];
  for (const f of files) {
    try {
      results.push({ name: f.name, saved: await ingestFileContent(f) });
    } catch (err) {
      results.push({ name: f.name, error: err.message });
    }
  }
  res.json({ results });
});

// Body: { url } -> { saved } or { feed: [{title,url,date}] }
router.post('/ingest/url', async (req, res) => {
  try {
    res.json(await ingestUrl(String(req.body?.url || '').trim()));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Body: { urls: [...] } - selected feed entries.
router.post('/ingest/feed', async (req, res) => {
  const urls = req.body?.urls;
  if (!Array.isArray(urls) || !urls.length) {
    return res.status(400).json({ error: 'urls[] required' });
  }
  res.json({ results: await ingestUrls(urls) });
});

// Body: { title?, text }
router.post('/ingest/paste', async (req, res) => {
  try {
    res.json({ saved: await ingestPaste(req.body || {}) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
