// Presentational. All data and handlers arrive as props.

import { useRef, useState } from 'react';

export default function CorpusPane({ posts, feed, busy, error, onAddFiles, onFetchUrl, onIngestFeedPicks, onPaste, onRemove }) {
  const fileInput = useRef();
  const [url, setUrl] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [picked, setPicked] = useState(new Set());

  const togglePick = (i) => {
    const next = new Set(picked);
    next.has(i) ? next.delete(i) : next.add(i);
    setPicked(next);
  };

  return (
    <div>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <h2>Corpus ({posts.length} {posts.length === 1 ? 'Post' : 'Posts'})</h2>
        <div className="list">
          {posts.map((p) => (
            <div className="list-item" key={p.slug}>
              <div className="grow">
                <div className="title">{p.meta.title}</div>
                <div className="meta">
                  {p.meta.source} · {p.meta.word_count} words{p.meta.date ? ` · ${p.meta.date}` : ''} · {p.slug}
                </div>
              </div>
              <button className="danger shrink" disabled={busy} onClick={() => onRemove(p.slug)}>
                Remove
              </button>
            </div>
          ))}
          {!posts.length && <div className="meta">Corpus is empty. Add posts below.</div>}
        </div>
      </div>

      <div className="card">
        <h2>Add Posts</h2>

        <h3>From files (.md, .txt, .html)</h3>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".md,.txt,.html,.htm"
          style={{ display: 'none' }}
          onChange={(e) => {
            onAddFiles([...e.target.files]);
            e.target.value = '';
          }}
        />
        <button className="ghost" disabled={busy} onClick={() => fileInput.current.click()}>
          Choose files…
        </button>

        <h3>From a URL (post, RSS feed, or sitemap)</h3>
        <div className="row">
          <input type="text" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="ghost shrink" disabled={busy || !url.trim()} onClick={() => onFetchUrl(url.trim())}>
            Fetch
          </button>
        </div>

        {feed && (
          <>
            <h3>Feed entries — pick which to ingest</h3>
            <div className="list">
              {feed.map((entry, i) => (
                <label className="list-item" key={i} style={{ cursor: 'pointer' }}>
                  <input type="checkbox" className="shrink" checked={picked.has(i)} onChange={() => togglePick(i)} />
                  <div className="grow">
                    <div className="title">{entry.title}</div>
                    <div className="meta">{entry.url}{entry.date ? ` · ${entry.date}` : ''}</div>
                  </div>
                </label>
              ))}
            </div>
            <div className="spacer" />
            <button
              className="primary"
              disabled={busy || !picked.size}
              onClick={() => {
                onIngestFeedPicks(feed.filter((_, i) => picked.has(i)).map((e) => e.url));
                setPicked(new Set());
              }}
            >
              Ingest {picked.size} selected
            </button>
          </>
        )}

        <h3>Paste text</h3>
        <label>Title (optional)</label>
        <input type="text" value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} />
        <div className="spacer" />
        <textarea rows={6} placeholder="Paste a post…" value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
        <div className="spacer" />
        <button
          className="ghost"
          disabled={busy || !pasteText.trim()}
          onClick={() => {
            onPaste(pasteTitle.trim(), pasteText);
            setPasteTitle('');
            setPasteText('');
          }}
        >
          Ingest pasted text
        </button>
      </div>
    </div>
  );
}
