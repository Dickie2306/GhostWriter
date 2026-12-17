// Presentational. Voice profile viewer/editor.

export default function ProfilePane({ content, exists, dirty, busy, progress, error, savedFlash, onChange, onSave, onReanalyze }) {
  return (
    <div>
      {error && <div className="banner error">{error}</div>}
      {!exists && !busy && (
        <div className="banner info">
          No voice profile yet. Add posts to the corpus, then run the analysis.
        </div>
      )}

      <div className="card">
        <div className="row">
          <h2 style={{ flex: 1 }}>VOICE_PROFILE.md</h2>
          <button className="primary shrink" disabled={busy || !dirty} onClick={onSave}>
            Save
          </button>
          <button
            className="danger shrink"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  'Re-analyze regenerates VOICE_PROFILE.md from the corpus and OVERWRITES your hand edits. Continue?'
                )
              )
                onReanalyze();
            }}
          >
            Re-analyze
          </button>
        </div>
        {savedFlash && <div className="status-ok">Saved.</div>}
        {busy && (
          <div className="progress">
            {progress.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
            <div>working…</div>
          </div>
        )}
        <div className="spacer" />
        <textarea
          rows={30}
          className="mono"
          value={content}
          disabled={busy}
          onChange={(e) => onChange(e.target.value)}
          placeholder="The voice profile appears here after analysis."
        />
      </div>
    </div>
  );
}
