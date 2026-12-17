// Single wrapper around Claude. Two backends, same interface:
//
//   cli (default)  Shells out to the local `claude` CLI in print mode,
//                  authenticated by the user's Claude subscription login.
//                  No API key, no per-call billing.
//   api            Direct fetch to the Anthropic API using
//                  ANTHROPIC_API_KEY from server/.env.
//
// Select with ANTHROPIC_BACKEND=cli|api in server/.env.
// Everything downstream calls complete({ system, prompt, maxTokens }).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_URL = 'https://api.anthropic.com/v1/messages';

let envLoaded = false;
export function loadEnv() {
  if (envLoaded) return;
  try {
    process.loadEnvFile(path.join(SERVER_DIR, '.env'));
  } catch {
    // No .env file; fall through to whatever is already in the environment.
  }
  envLoaded = true;
}

export function getModel() {
  loadEnv();
  if (process.env.ANTHROPIC_MODEL) return process.env.ANTHROPIC_MODEL;
  // The claude CLI accepts a short alias; the API needs a full model ID.
  return getBackend() === 'api' ? 'claude-sonnet-5-5' : 'sonnet';
}

// Thinking effort for the cli backend: low | medium | high | xhigh | max.
// Unset means the CLI's own default. A per-call value (opts.effort) wins,
// then ANTHROPIC_EFFORT from server/.env.
export function getEffort(override) {
  loadEnv();
  const value = override || process.env.ANTHROPIC_EFFORT || '';
  return ['low', 'medium', 'high', 'xhigh', 'max'].includes(value) ? value : '';
}

export function getBackend() {
  loadEnv();
  return process.env.ANTHROPIC_BACKEND === 'api' ? 'api' : 'cli';
}

export async function complete(opts) {
  return getBackend() === 'api' ? completeApi(opts) : completeCli(opts);
}

// ---------------------------------------------------------------------------
// cli backend
// ---------------------------------------------------------------------------

// An empty directory the CLI runs in, so it never picks up CLAUDE.md or
// project settings from wherever the server happens to be started.
let runnerDir;
function getRunnerDir() {
  if (!runnerDir) {
    runnerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghostwriter-claude-'));
  }
  return runnerDir;
}

function completeCli({ system, prompt, effort }) {
  const args = [
    '--print',
    '--output-format', 'text',
    '--model', getModel(),
    '--tools', '',
    '--no-session-persistence',
  ];
  if (system) args.push('--system-prompt', system);
  const level = getEffort(effort);
  if (level) args.push('--effort', level);

  return new Promise((resolve, reject) => {
    // The CLI must authenticate with the subscription login, not whatever
    // API key happens to be in our environment (loadEnvFile puts server/.env
    // into process.env, and the CLI would prefer that key over OAuth).
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;

    const child = spawn('claude', args, {
      cwd: getRunnerDir(),
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) =>
      reject(new Error(`could not run the claude CLI: ${e.message}`))
    );
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      } else {
        resolve(out.trim());
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

// ---------------------------------------------------------------------------
// api backend
// ---------------------------------------------------------------------------

function getKey() {
  loadEnv();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error(
      'ANTHROPIC_BACKEND=api but ANTHROPIC_API_KEY is not set in server/.env.'
    );
  }
  return key;
}

async function completeApi({ system, prompt, maxTokens = 8000 }) {
  const key = getKey();
  const body = JSON.stringify({
    model: getModel(),
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: prompt }],
  });

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body,
    });

    if (res.status === 429 || res.status === 529 || res.status >= 500) {
      if (attempt >= 4) throw new Error(`Anthropic API error ${res.status} after ${attempt} attempts`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Anthropic API error ${res.status}: ${detail.slice(0, 500)}`);
    }

    const data = await res.json();
    return data.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
  }
}
