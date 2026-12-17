// State container. All data flow and API calls live here; the panes are
// presentational and receive everything as props.

import { useEffect, useState } from 'react';
import { api, awaitJob } from './api.js';
import { groupDrafts } from './drafts.js';
import CorpusPane from './components/CorpusPane.jsx';
import ProfilePane from './components/ProfilePane.jsx';
import WritePane from './components/WritePane.jsx';
import BuildPane from './components/BuildPane.jsx';

export default function App() {
  const [tab, setTab] = useState('write');
  const [theme, setTheme] = useState(() => localStorage.getItem('gw-theme') || 'dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('gw-theme', theme);
  }, [theme]);

  // Each tab has its own accent (card edges, ambient glow) via theme tokens.
  useEffect(() => {
    document.documentElement.setAttribute('data-tab', tab);
  }, [tab]);

  // corpus state
  const [posts, setPosts] = useState([]);
  const [feed, setFeed] = useState(null);
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [corpusError, setCorpusError] = useState('');

  // profile state
  const [profile, setProfile] = useState({ exists: false, content: '' });
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileProgress, setProfileProgress] = useState([]);
  const [profileError, setProfileError] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);

  // write state
  const [archetypes, setArchetypes] = useState([]);
  // '' when idle, otherwise which Write action is running: 'generate' | 'audit'
  const [writeBusy, setWriteBusy] = useState('');
  const [writeProgress, setWriteProgress] = useState([]);
  const [writeError, setWriteError] = useState('');
  const [draft, setDraft] = useState(null);
  const [audit, setAudit] = useState(null);

  // build state
  const [templates, setTemplates] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [buildBusy, setBuildBusy] = useState(false);
  const [buildProgress, setBuildProgress] = useState([]);
  const [buildError, setBuildError] = useState('');
  const [buildResult, setBuildResult] = useState(null);

  const refreshCorpus = () => api.corpus().then(setPosts).catch((e) => setCorpusError(e.message));
  const refreshProfile = () =>
    api.profile().then((p) => {
      setProfile(p);
      setProfileDirty(false);
    }).catch((e) => setProfileError(e.message));

  useEffect(() => {
    refreshCorpus();
    refreshProfile();
    api.archetypes().then(setArchetypes).catch(() => setArchetypes([]));
  }, []);

  // Write and Build both list past drafts; fetch fresh on each visit.
  const refreshDrafts = () => api.drafts().then(setDrafts).catch(() => {});
  useEffect(() => {
    if (tab === 'build') {
      api.templates().then(setTemplates).catch((e) => setBuildError(e.message));
      api.drafts().then(setDrafts).catch((e) => setBuildError(e.message));
    }
    if (tab === 'write') refreshDrafts();
  }, [tab]);

  const corpusAction = async (fn) => {
    setCorpusBusy(true);
    setCorpusError('');
    try {
      await fn();
      await refreshCorpus();
    } catch (e) {
      setCorpusError(e.message);
    } finally {
      setCorpusBusy(false);
    }
  };

  const handleAddFiles = (fileList) =>
    corpusAction(async () => {
      const files = await Promise.all(
        fileList.map(
          (f) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve({ name: f.name, content: reader.result });
              reader.onerror = reject;
              reader.readAsText(f);
            })
        )
      );
      const { results } = await api.ingestFiles(files);
      const failed = results.filter((r) => r.error);
      if (failed.length) throw new Error(failed.map((f) => `${f.name}: ${f.error}`).join('; '));
    });

  const handleFetchUrl = (url) =>
    corpusAction(async () => {
      setFeed(null);
      const result = await api.ingestUrl(url);
      if (result.feed) setFeed(result.feed);
    });

  const handleFeedPicks = (urls) =>
    corpusAction(async () => {
      const { results } = await api.ingestFeed(urls);
      const failed = results.filter((r) => r.error);
      if (failed.length) throw new Error(failed.map((f) => `${f.url}: ${f.error}`).join('; '));
      setFeed(null);
    });

  const handlePaste = (title, text) => corpusAction(() => api.ingestPaste(title, text));
  const handleRemove = (slug) => corpusAction(() => api.removePost(slug));

  const handleSaveProfile = async () => {
    setProfileError('');
    try {
      await api.saveProfile(profile.content);
      setProfileDirty(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } catch (e) {
      setProfileError(e.message);
    }
  };

  const handleReanalyze = async () => {
    setProfileBusy(true);
    setProfileError('');
    setProfileProgress([]);
    try {
      const { jobId } = await api.analyze();
      await awaitJob(jobId, setProfileProgress);
      await refreshProfile();
    } catch (e) {
      setProfileError(e.message);
    } finally {
      setProfileBusy(false);
    }
  };

  const handleGenerate = async (brief, words, archetype) => {
    setWriteBusy('generate');
    setWriteError('');
    setWriteProgress([]);
    setDraft(null);
    setAudit(null);
    try {
      const { jobId } = await api.generate(brief, words, archetype);
      setDraft(await awaitJob(jobId, setWriteProgress));
      refreshDrafts();
    } catch (e) {
      setWriteError(e.message);
    } finally {
      setWriteBusy('');
    }
  };

  // Save a hand-edited draft or revision back to its own file, then
  // refresh whichever card shows it. Throws so the card can show the error.
  // Reopen a past run: its original draft, plus the latest audited
  // version and findings if it was audited.
  const handleOpenRun = async (key) => {
    const run = groupDrafts(drafts).find((r) => r.key === key);
    if (!run) return;
    setWriteBusy('open');
    setWriteError('');
    setWriteProgress(['opening draft...']);
    try {
      const original = run.versions.find((v) => v.pass === 0);
      const latest = run.versions.filter((v) => v.pass > 0).at(-1);
      const [o, r] = await Promise.all([
        original ? api.openDraft(original.file) : null,
        latest ? api.openDraft(latest.file) : null,
      ]);
      const base = o || r;
      setDraft({ file: base.file, title: base.title, body: base.body, lint: base.lint });
      setAudit(
        r
          ? { report: r.report || '', revisedFile: r.file, title: r.title, revisedBody: r.body, lint: r.lint, pass: r.pass }
          : null
      );
    } catch (e) {
      setWriteError(e.message);
    } finally {
      setWriteBusy('');
    }
  };

  const handleSaveDraft = async (file, body) => {
    const saved = await api.saveDraft(file, body);
    if (draft?.file === file) setDraft((d) => ({ ...d, body: saved.body, lint: saved.lint }));
    if (audit?.revisedFile === file) setAudit((a) => ({ ...a, revisedBody: saved.body, lint: saved.lint }));
    refreshDrafts();
  };

  const handleAudit = async (file) => {
    setWriteBusy('audit');
    setWriteError('');
    setWriteProgress([]);
    try {
      const { jobId } = await api.audit(file);
      setAudit(await awaitJob(jobId, setWriteProgress));
      refreshDrafts();
    } catch (e) {
      setWriteError(e.message);
    } finally {
      setWriteBusy('');
    }
  };

  const handleUploadTemplate = async (fileList) => {
    setBuildBusy(true);
    setBuildError('');
    setBuildProgress([]);
    try {
      for (const f of fileList) {
        const content = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsText(f);
        });
        const { jobId } = await api.addTemplate(f.name, content);
        await awaitJob(jobId, setBuildProgress);
      }
      setTemplates(await api.templates());
    } catch (e) {
      setBuildError(e.message);
    } finally {
      setBuildBusy(false);
    }
  };

  const handleRemoveTemplate = async (name) => {
    setBuildError('');
    try {
      await api.removeTemplate(name);
      setTemplates(await api.templates());
    } catch (e) {
      setBuildError(e.message);
    }
  };

  const handleBuild = async (draftFile, template) => {
    setBuildBusy(true);
    setBuildError('');
    setBuildProgress([]);
    setBuildResult(null);
    try {
      setBuildResult(await api.build(draftFile, template));
    } catch (e) {
      setBuildError(e.message);
    } finally {
      setBuildBusy(false);
    }
  };

  return (
    <>
      <header className="topbar">
        <h1>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setTab('write');
            }}
          >
            <span className="ghost">Ghost</span>
            {tab === 'build' ? <span className="builder">Builder</span> : 'Writer'}
            <span className="dot">.</span>
          </a>
        </h1>
        <span className="sub">Your Voice, On Demand!</span>
        <nav className="tabs">
          {[
            ['write', 'Write'],
            ['build', 'Build'],
            ['corpus', 'Corpus'],
            ['profile', 'Voice'],
          ].map(([id, label]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        <button
          className="theme-toggle"
          aria-label="Toggle theme"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          <svg className="icon-moon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
          </svg>
          <svg className="icon-sun" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42M12 6a6 6 0 1 0 0 12A6 6 0 0 0 12 6z" />
          </svg>
        </button>
      </header>

      <main className="pane">
        {tab === 'corpus' && (
          <CorpusPane
            posts={posts}
            feed={feed}
            busy={corpusBusy}
            error={corpusError}
            onAddFiles={handleAddFiles}
            onFetchUrl={handleFetchUrl}
            onIngestFeedPicks={handleFeedPicks}
            onPaste={handlePaste}
            onRemove={handleRemove}
          />
        )}
        {tab === 'profile' && (
          <ProfilePane
            content={profile.content}
            exists={profile.exists}
            dirty={profileDirty}
            busy={profileBusy}
            progress={profileProgress}
            error={profileError}
            savedFlash={savedFlash}
            onChange={(content) => {
              setProfile({ ...profile, content });
              setProfileDirty(true);
            }}
            onSave={handleSaveProfile}
            onReanalyze={handleReanalyze}
          />
        )}
        {tab === 'write' && (
          <WritePane
            archetypes={archetypes}
            busy={!!writeBusy}
            job={writeBusy}
            progress={writeProgress}
            error={writeError}
            draft={draft}
            audit={audit}
            onGenerate={handleGenerate}
            onAudit={handleAudit}
            onSaveDraft={handleSaveDraft}
            drafts={drafts}
            onOpenRun={handleOpenRun}
          />
        )}
        {tab === 'build' && (
          <BuildPane
            templates={templates}
            drafts={drafts}
            busy={buildBusy}
            progress={buildProgress}
            error={buildError}
            result={buildResult}
            onUploadTemplate={handleUploadTemplate}
            onRemoveTemplate={handleRemoveTemplate}
            onBuild={handleBuild}
          />
        )}
      </main>
    </>
  );
}
