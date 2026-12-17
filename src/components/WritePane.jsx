// Presentational. Brief in; draft, audit findings, and lint flags out.

import { useEffect, useState } from 'react';
import { groupDrafts } from '../drafts.js';

// Live status for a running job: pulsing dot, latest step, elapsed time.
function JobStatus({ progress }) {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const secs = Math.floor((now - started) / 1000);
  const elapsed = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const step = progress.length ? progress[progress.length - 1] : 'starting…';
  return (
    <div className="job-status">
      <span className="pulse" />
      <span>{step.replace(/\.\.\.$/, '…')}</span>
      <span className="elapsed">{elapsed}</span>
    </div>
  );
}

// Displays markdown-ish text: heading lines in the heading font, the rest
// as wrapped body text. Display only; copy still gets the raw markdown.
function ProseText({ text, className }) {
  const out = [];
  let buf = [];
  const flush = () => {
    // Trim blank lines at the edges so headings don't get an extra gap.
    const text = buf.join('\n').replace(/^\s*\n/, '').replace(/\n\s*$/, '');
    if (text.trim()) out.push(<div key={out.length} className="prose-block">{text}</div>);
    buf = [];
  };
  for (const line of String(text).split('\n')) {
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) {
      flush();
      out.push(<div key={out.length} className="prose-heading">{h[1]}</div>);
    } else {
      buf.push(line);
    }
  }
  flush();
  return <div className={className}>{out}</div>;
}

function LintReport({ lint }) {
  if (!lint) return null;
  if (!lint.violations.length) return <span className="pill ok">✓ Linter clean</span>;
  return (
    <div>
      {lint.blocked && (
        <div className="banner error">
          Linter: {lint.errors} hard-rule error(s). This draft violates rules that must never be violated.
        </div>
      )}
      {lint.violations.map((v, i) => (
        <div className="lint-item" key={i}>
          <span className={`pill ${v.severity}`}>{v.severity}</span>
          <span className="lint-rule">
            line {v.line ?? '?'} · {v.rule}
          </span>
          <span className="excerpt">{v.excerpt}</span>
        </div>
      ))}
    </div>
  );
}

function Result({ title, body, lint, label, file, busy, onCopy, copied, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(body);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startEdit = () => {
    setText(body);
    setError('');
    setEditing(true);
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(file, text);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`card result${editing ? ' editing' : ''}`}>
      <div className="row">
        <h2 style={{ flex: 1 }}>{label}: {title}</h2>
        {editing ? (
          <>
            <button className="ghost shrink" disabled={saving} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="primary shrink" disabled={saving || !text.trim() || text === body} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        ) : (
          <>
            <button className="ghost shrink" disabled={busy} onClick={startEdit}>
              Edit
            </button>
            <button className="ghost shrink" onClick={() => onCopy(body)}>
              {copied ? 'Copied ✓' : 'Copy to clipboard'}
            </button>
          </>
        )}
      </div>
      {error && <div className="banner error">{error}</div>}
      {!editing && <LintReport lint={lint} />}
      <div className="spacer" />
      {editing ? (
        <textarea
          className="prose-edit"
          rows={Math.min(40, Math.max(12, text.split('\n').length + 2))}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
      ) : (
        <ProseText className="prose" text={body} />
      )}
    </div>
  );
}

// Reopen an earlier generation run to keep editing, auditing, or building it.
function PastDrafts({ drafts, busy, job, progress, onOpenRun }) {
  const [key, setKey] = useState('');
  const runs = groupDrafts(drafts || []);
  if (!runs.length) return null;
  return (
    <div className="card">
      <h2>Past Drafts</h2>
      <div className="row-compact">
        <div className="field">
          <label>Open an earlier draft to edit, audit, or build</label>
          <select value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">Choose a draft…</option>
            {runs.map((run) => (
              <option key={run.key} value={run.key}>
                {run.heading}
                {run.versions.length > 1 ? ` (audited ×${run.versions.length - 1})` : ''}
              </option>
            ))}
          </select>
        </div>
        <button className="primary push" disabled={busy || !key} onClick={() => onOpenRun(key)}>
          Open
        </button>
      </div>
      {job === 'open' && <JobStatus progress={progress} />}
    </div>
  );
}

export default function WritePane({ archetypes, busy, job, progress, error, draft, audit, onGenerate, onAudit, onSaveDraft, drafts, onOpenRun }) {
  const [brief, setBrief] = useState('');
  const [words, setWords] = useState('');
  const [archetype, setArchetype] = useState('');
  const [copied, setCopied] = useState('');

  const copy = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(''), 1500);
  };

  return (
    <div>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <h2>Brief</h2>
        <textarea
          rows={4}
          placeholder="What should the post be about? Provide the facts, the angle, & anything else the draft should include..."
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
        />
        <div className="spacer" />
        <div className="row-compact">
          <div className="field">
            <label>Archetype (optional)</label>
            {archetypes.length ? (
              <select value={archetype} onChange={(e) => setArchetype(e.target.value)}>
                <option value="">No preference</option>
                {archetypes.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                placeholder="e.g. The Build Log"
                value={archetype}
                onChange={(e) => setArchetype(e.target.value)}
              />
            )}
          </div>
          <div className="field">
            <label>Target words (optional)</label>
            <input type="number" min="100" step="50" value={words} onChange={(e) => setWords(e.target.value)} />
          </div>
          <button
            className="primary push"
            disabled={busy || !brief.trim()}
            onClick={() => onGenerate(brief.trim(), words, archetype)}
          >
            Generate
          </button>
        </div>
        {job === 'generate' && <JobStatus progress={progress} />}
      </div>

      <PastDrafts drafts={drafts} busy={busy} job={job} progress={progress} onOpenRun={onOpenRun} />

      {draft && (
        <>
          <Result
            label="Draft"
            title={draft.title}
            body={draft.body}
            lint={draft.lint}
            file={draft.file}
            busy={busy}
            onSave={onSaveDraft}
            onCopy={copy}
            copied={copied === draft.body}
          />
          <div className="card">
            <div className="row">
              <div className="grow">
                <h2>Audit</h2>
                <div className="meta" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-faint)' }}>
                  A separate critique pass: scores adherence, quotes drift, revises. Not automatic; run it when you want it.
                </div>
              </div>
              <button className="ghost shrink" disabled={busy} onClick={() => onAudit(audit ? audit.revisedFile : draft.file)}>
                {audit ? 'Second audit pass' : 'Audit this draft'}
              </button>
            </div>
            {job === 'audit' && <JobStatus progress={progress} />}
          </div>
        </>
      )}

      {audit && (
        <>
          <div className="card">
            <h2>Audit Findings (Pass {audit.pass})</h2>
            <ProseText className="findings" text={audit.report} />
          </div>
          <Result
            label={`Revised (Pass ${audit.pass})`}
            title={audit.title}
            body={audit.revisedBody}
            lint={audit.lint}
            file={audit.revisedFile}
            busy={busy}
            onSave={onSaveDraft}
            onCopy={copy}
            copied={copied === audit.revisedBody}
          />
        </>
      )}
    </div>
  );
}
