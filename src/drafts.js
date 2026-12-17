// Shared draft helpers: group draft files into generation runs (an
// original plus its audited versions) and label them for dropdowns.

// Group drafts by generation run: the original draft plus its audited
// versions, headed by the original's title and when it was generated.
export function runTime(d) {
  if (d.meta.created) return new Date(d.meta.created);
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(d.file);
  return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

export function formatWhen(date) {
  if (!date || Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${day}, ${time}`;
}

export function groupDrafts(drafts) {
  const runs = new Map();
  for (const d of drafts) {
    const name = d.file.replace(/\.md$/, '');
    const rev = /^(.*)\.rev(\d+)$/.exec(name);
    const key = rev ? rev[1] : name;
    if (!runs.has(key)) runs.set(key, { key, versions: [] });
    runs.get(key).versions.push({ ...d, pass: rev ? Number(rev[2]) : 0 });
  }
  return [...runs.values()]
    .map((run) => {
      run.versions.sort((x, y) => x.pass - y.pass);
      const original = run.versions.find((v) => v.pass === 0) || run.versions[0];
      const when = formatWhen(runTime(original));
      run.heading = [original.meta.title || run.key, when].filter(Boolean).join(' · ');
      return run;
    })
    .sort((x, y) => y.key.localeCompare(x.key));
}

export function versionLabel(v) {
  return v.pass === 0 ? 'Original draft' : `Audited (pass ${v.pass})`;
}
