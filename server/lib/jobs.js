// In-memory job runner for long operations (analysis ~minutes, generation
// ~a minute). The browser starts a job, then polls /api/jobs/:id.

import crypto from 'node:crypto';

const jobs = new Map();

export function startJob(kind, runner) {
  const id = crypto.randomUUID();
  const job = { id, kind, status: 'running', progress: [], result: null, error: null };
  jobs.set(id, job);

  runner((msg) => job.progress.push(msg))
    .then((result) => {
      job.status = 'done';
      job.result = result;
    })
    .catch((err) => {
      job.status = 'error';
      job.error = err.message;
    });

  // Keep finished jobs for an hour, then drop them.
  setTimeout(() => jobs.delete(id), 60 * 60 * 1000).unref();
  return id;
}

export function getJob(id) {
  return jobs.get(id) || null;
}
