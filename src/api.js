// All server communication. Components never fetch; App wires these in.

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${method} ${url} failed (${res.status})`);
  return data;
}

export const api = {
  corpus: () => request('GET', '/api/corpus'),
  removePost: (slug) => request('DELETE', `/api/corpus/${encodeURIComponent(slug)}`),
  ingestFiles: (files) => request('POST', '/api/ingest/file', { files }),
  ingestUrl: (url) => request('POST', '/api/ingest/url', { url }),
  ingestFeed: (urls) => request('POST', '/api/ingest/feed', { urls }),
  ingestPaste: (title, text) => request('POST', '/api/ingest/paste', { title, text }),

  profile: () => request('GET', '/api/profile'),
  saveProfile: (content) => request('PUT', '/api/profile', { content }),
  analyze: () => request('POST', '/api/analyze'),

  archetypes: () => request('GET', '/api/archetypes'),
  drafts: () => request('GET', '/api/drafts'),
  openDraft: (file) => request('GET', `/api/drafts/${encodeURIComponent(file)}`),
  saveDraft: (file, body) => request('PUT', `/api/drafts/${encodeURIComponent(file)}`, { body }),
  generate: (brief, words, archetype) => request('POST', '/api/generate', { brief, words, archetype }),
  audit: (file) => request('POST', '/api/audit', { file }),

  templates: () => request('GET', '/api/templates'),
  addTemplate: (name, content) => request('POST', '/api/templates', { name, content }),
  removeTemplate: (name) => request('DELETE', `/api/templates/${encodeURIComponent(name)}`),
  build: (draftFile, template) => request('POST', '/api/build', { draftFile, template }),

  job: (id) => request('GET', `/api/jobs/${id}`),
};

// Poll a job to completion. onProgress receives the progress lines each tick.
export async function awaitJob(jobId, onProgress) {
  for (;;) {
    const job = await api.job(jobId);
    onProgress?.(job.progress);
    if (job.status === 'done') return job.result;
    if (job.status === 'error') throw new Error(job.error);
    await new Promise((r) => setTimeout(r, 1500));
  }
}
