// Presentational. GhostBuilder: pick a template + an approved draft,
// click Build, get an HTML page file styled like the template.

import { useRef, useState } from 'react';
import { groupDrafts, versionLabel } from '../drafts.js';

export default function BuildPane({ templates, drafts, busy, progress, error, result, onUploadTemplate, onRemoveTemplate, onBuild }) {
  const fileInput = useRef();
  const [template, setTemplate] = useState('');
  const [draftFile, setDraftFile] = useState('');

  return (
    <div>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <h2>Page Templates</h2>
        <div className="list">
          {templates.map((t) => (
            <div className="list-item" key={t.name}>
              <div className="grow">
                <div className="title">{t.name}.html</div>
                <div className="meta pill-row">
                  {t.hasSkeleton ? <span className="pill ok">skeleton ready</span> : <span className="pill warn">no skeleton, re-upload</span>}
                </div>
              </div>
              <button className="danger shrink" disabled={busy} onClick={() => onRemoveTemplate(t.name)}>
                Remove
              </button>
            </div>
          ))}
          {!templates.length && (
            <div className="meta">
              No templates yet. Upload an existing HTML page from your site; its design becomes reusable.
            </div>
          )}
        </div>
        <div className="spacer" />
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".html,.htm"
          style={{ display: 'none' }}
          onChange={(e) => {
            onUploadTemplate([...e.target.files]);
            e.target.value = '';
          }}
        />
        <div className="upload-row">
          <button className="ghost" disabled={busy} onClick={() => fileInput.current.click()}>
            Upload template page…
          </button>
          {busy && (
            <div className="progress">
              {progress.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
              <div>working…</div>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Build a Page</h2>
        <div className="row-compact">
          <div className="field">
            <label>Template</label>
            <select value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="">Choose a template…</option>
              {templates.filter((t) => t.hasSkeleton).map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Draft</label>
            <select value={draftFile} onChange={(e) => setDraftFile(e.target.value)}>
              <option value="">Choose a draft…</option>
              {groupDrafts(drafts).map((run) => (
                <optgroup key={run.key} label={run.heading}>
                  {run.versions.map((v) => (
                    <option key={v.file} value={v.file}>
                      {versionLabel(v)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button className="primary push" disabled={busy || !template || !draftFile} onClick={() => onBuild(draftFile, template)}>
            Build
          </button>
        </div>
      </div>

      {result && (
        <div className="card result">
          <h2>Built: {result.title}</h2>
          <div className="meta" style={{ color: 'var(--text-faint)', fontSize: 'var(--text-xs)' }}>
            data/builds/{result.file} — template: {result.template}
          </div>
          <div className="spacer" />
          <div className="row">
            <a className="shrink" href={`/builds/${result.file}`} target="_blank" rel="noreferrer">
              <button className="ghost">Preview page</button>
            </a>
            <a className="shrink" href={`/builds/${result.file}`} download={result.file}>
              <button className="primary">Download HTML</button>
            </a>
            <div />
          </div>
        </div>
      )}
    </div>
  );
}
