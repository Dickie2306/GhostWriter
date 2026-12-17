// Dependency-free extraction: HTML -> clean markdown, plus RSS/sitemap
// listing for URL ingest. Deliberately pragmatic; if quality on real posts
// falls short, the upgrade path is @mozilla/readability + turndown.

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', copy: '©', trade: '™', reg: '®', middot: '·',
};

export function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// Convert an HTML fragment to markdown. Block tags become paragraph breaks,
// headings/lists/blockquotes/code keep their markdown equivalents, and
// everything else is stripped to text.
export function htmlToMarkdown(html) {
  let s = String(html);

  // Remove non-content subtrees entirely.
  for (const tag of ['script', 'style', 'noscript', 'svg', 'iframe', 'form', 'template']) {
    s = s.replace(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
  }
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');

  // Code blocks first, so their contents survive untouched.
  s = s.replace(/<pre[^>]*>[\s\S]*?<\/pre>/gi, (m) => {
    const inner = m.replace(/<\/?pre[^>]*>/gi, '').replace(/<\/?code[^>]*>/gi, '');
    return `\n\n\`\`\`\n${decodeEntities(inner.replace(/<[^>]*>/g, ''))}\n\`\`\`\n\n`;
  });
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${stripTags(inner)}\``);

  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_, level, inner) => `\n\n${'#'.repeat(Number(level))} ${stripTags(inner)}\n\n`);
  s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const text = htmlToMarkdown(inner);
    return `\n\n${text.split(/\n+/).map((l) => `> ${l}`).join('\n')}\n\n`;
  });
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${stripTags(inner)}`);
  s = s.replace(/<(?:ul|ol)[^>]*>/gi, '\n').replace(/<\/(?:ul|ol)>/gi, '\n\n');

  s = s.replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    const text = stripTags(inner);
    if (!text) return '';
    if (href.startsWith('#') || href.startsWith('javascript:')) return text;
    return `[${text}](${href})`;
  });
  s = s.replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, i) => `**${stripTags(i)}**`);
  s = s.replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, i) => `*${stripTags(i)}*`);
  s = s.replace(/<img[^>]*alt=["']([^"']+)["'][^>]*>/gi, '');
  s = s.replace(/<(?:br|hr)\s*\/?>/gi, '\n');
  s = s.replace(/<\/(?:p|div|section|article|figure|figcaption|tr|table|header|footer)>/gi, '\n\n');

  s = decodeEntities(s.replace(/<[^>]*>/g, ' '));

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Pull the main article region out of a full HTML page.
export function extractArticle(html) {
  const s = String(html);

  const title =
    matchFirst(s, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    matchFirst(s, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
    matchFirst(s, /<title[^>]*>([\s\S]*?)<\/title>/i) ||
    matchFirst(s, /<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const date =
    matchFirst(s, /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i) ||
    matchFirst(s, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i) ||
    matchFirst(s, /<time[^>]+datetime=["']([^"']+)["']/i);

  // Candidate containers, most specific first.
  let region =
    matchFirst(s, /<article[^>]*>([\s\S]*?)<\/article>/i) ||
    matchFirst(s, /<main[^>]*>([\s\S]*?)<\/main>/i) ||
    matchFirst(s, /<div[^>]+(?:class|id)=["'][^"']*(?:post-content|entry-content|article-body|post-body|content)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);

  if (region) {
    // Drop boilerplate inside the region.
    for (const tag of ['nav', 'aside', 'header', 'footer']) {
      region = region.replace(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
    }
  } else {
    region = matchFirst(s, /<body[^>]*>([\s\S]*?)<\/body>/i) || s;
    for (const tag of ['nav', 'aside', 'header', 'footer']) {
      region = region.replace(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
    }
  }

  let body = htmlToMarkdown(region);
  const cleanTitle = title ? stripTags(title) : undefined;

  // If the page title repeats as the first heading, drop the duplicate.
  if (cleanTitle) {
    const firstLine = body.split('\n', 1)[0];
    if (firstLine.replace(/^#+\s*/, '').trim().toLowerCase() === cleanTitle.trim().toLowerCase()) {
      body = body.slice(firstLine.length).trim();
    }
  }

  return {
    title: cleanTitle,
    date: date ? normalizeDate(date) : undefined,
    body,
  };
}

function matchFirst(text, regex) {
  const m = regex.exec(text);
  return m ? m[1].trim() : undefined;
}

function normalizeDate(raw) {
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toISOString().slice(0, 10);
}

export function looksLikeFeed(text) {
  const head = String(text).slice(0, 2000);
  return /<(?:rss|feed|urlset|sitemapindex)[\s>]/i.test(head);
}

// Parse RSS/Atom feeds and XML sitemaps into a uniform list of
// { title, url, date } entries.
export function parseFeed(xml) {
  const s = String(xml);
  const items = [];

  const grab = (block, tag) =>
    matchFirst(block, new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'));

  if (/<rss[\s>]/i.test(s) || /<channel[\s>]/i.test(s)) {
    for (const m of s.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
      const block = m[0];
      items.push({
        title: decodeEntities(grab(block, 'title') || 'Untitled'),
        url: grab(block, 'link'),
        date: grab(block, 'pubDate') ? normalizeDate(grab(block, 'pubDate')) : undefined,
      });
    }
  } else if (/<feed[\s>]/i.test(s)) {
    for (const m of s.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)) {
      const block = m[0];
      const href =
        matchFirst(block, /<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i) ||
        matchFirst(block, /<link[^>]+href=["']([^"']+)["']/i);
      items.push({
        title: decodeEntities(grab(block, 'title') || 'Untitled'),
        url: href,
        date: grab(block, 'published') || grab(block, 'updated')
          ? normalizeDate(grab(block, 'published') || grab(block, 'updated'))
          : undefined,
      });
    }
  } else if (/<(?:urlset|sitemapindex)[\s>]/i.test(s)) {
    for (const m of s.matchAll(/<url[\s>][\s\S]*?<\/url>|<sitemap[\s>][\s\S]*?<\/sitemap>/gi)) {
      const block = m[0];
      const loc = grab(block, 'loc');
      if (!loc) continue;
      items.push({
        title: decodeURIComponent(new URL(loc).pathname.replace(/\/$/, '').split('/').pop() || loc),
        url: loc,
        date: grab(block, 'lastmod') ? normalizeDate(grab(block, 'lastmod')) : undefined,
      });
    }
  }

  return items.filter((i) => i.url);
}
