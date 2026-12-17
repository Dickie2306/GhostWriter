# GhostWriter

Learns your writing voice from your blog posts, drafts new ones that sound like you, & builds them into pages for your site!

GhostWriter studies the posts you've already published, distills your style into a voice profile you can read and edit, then writes new drafts in that voice from a short brief. A built-in auditor checks every draft against your profile, a linter enforces your hard rules, and **GhostBuilder** turns the finished draft into an HTML page styled like your own site.

Everything runs on your computer. Your posts, profile, and drafts never leave your machine except as prompts to Claude, and nothing is ever published for you.

![The Write tab](docs/screenshots/write.png)

## Features

- **Learns your voice, not a generic one**: eight focused analysis passes (diction, rhythm, paragraph shape, openings & closings, stance, recurring metaphors, post archetypes, and what you never do), backed by sentence statistics computed in code so the numbers are real
- **A voice profile you control**: everything it learned lands in one plain-text file, `VOICE_PROFILE.md`, that you can read, correct, and save right in the app
- **Drafts from a brief**: describe the post, optionally pick one of your own post shapes and a target length, and get a draft in your voice
- **A tough auditor**: a separate pass quotes every spot that drifts from your voice (or overdoes your habits), scores each dimension, and applies targeted fixes without rewriting the parts that were already right
- **Hard rules that always hold**: a mechanical linter flags anything you've banned, like em dashes or filler phrases, every time, no AI involved
- **Edit in place**: fix facts right in the app, reopen any past draft later, and keep going
- **GhostBuilder**: upload a page from your own website once, then turn any finished draft into a ready-to-upload HTML page with the same design
- **Light & dark themes**, no database, no accounts, no publishing integrations

![GhostBuilder](docs/screenshots/build.png)

## Requirements

- **Node.js 20 or newer**
- **Claude**, one of:
  - a **Claude subscription** (Pro or Max) with **[Claude Code](https://claude.com/claude-code)** installed and signed in: the default setup, no API key needed
  - an **Anthropic API key** on an account with API credits
- **At least three of your published posts** (more is better; a dozen or so gives the analysis plenty to work with)
- Tested on **macOS**. It should work on Windows and Linux too, but hasn't been verified there yet.

GhostWriter works with Claude only. Its prompts and quality checks were tuned and tested on Claude.

## Install

```bash
git clone https://github.com/Dickie2306/GhostWriter.git
cd GhostWriter
npm install
cp server/.env.example server/.env
npm run build
```

Sign in to Claude Code once, if you haven't already: run `claude`, type `/login`, choose **Log in with Claude account**, approve in your browser, then type `/exit`.

Start GhostWriter:

```bash
npm start
```

Then open **http://localhost:3117**. Keep that terminal window open while you use the app; closing it stops GhostWriter.

**Using an API key instead?** In `server/.env`, set `ANTHROPIC_BACKEND=api`, put your key in `ANTHROPIC_API_KEY=`, and set `ANTHROPIC_MODEL` to a full model ID (for example `claude-sonnet-5-5`).

## Getting started

1. **Corpus**: add your published posts. Drop in `.md`, `.txt`, or `.html` files, paste text, or give it a post URL, an RSS feed, or a sitemap and pick which posts to pull in. Only add your own blog writing; résumés and site pages teach it the wrong voice.
2. **Voice**: click **Re-analyze** to build your voice profile (a few minutes). Then read it. If something doesn't sound like you, fix it and click **Save**. This file is the heart of GhostWriter, so it's worth the read.
3. **Write**: describe the post you want and click **Generate**. Check the facts first (the draft only knows what's in your brief), fix anything with **Edit**, then click **Audit this draft** to tune the voice.
4. **Build** (optional): upload one of your site's existing post pages as a template, pick it and your draft, and click **Build**. Preview the page, then download it and upload it to your site yourself.

![The Corpus tab](docs/screenshots/corpus.png)

## How it works

| Stage | What happens |
| --- | --- |
| Ingest | Posts are cleaned up and saved as markdown files in `data/corpus/` |
| Analyze | Eight narrow passes plus a synthesis step write `data/VOICE_PROFILE.md` |
| Generate | Your profile, the two or three example posts it names, your brief, and your hard rules go to Claude (never your whole corpus) |
| Audit | A separate, deliberately critical pass returns findings, scores, and exact find-and-replace fixes, which are applied in code |
| Lint | Plain pattern matching from `server/lib/rules.json`, run on every draft before you see it |
| Build | One Claude call turns an uploaded page into a reusable template; every build after that is instant and offline |

Everything GhostWriter makes lives in `data/`, which is excluded from git, so your writing never ends up in a repository by accident. The server only listens on your own machine (`127.0.0.1`), and Claude credentials stay on the server side, never in the browser.

The same pipeline also runs from the command line: `scripts/ingest.js`, `analyze.js`, `generate.js`, `audit.js`, and `lint.js`.

## Customize

- **Your hard rules**: `server/lib/rules.json` ships with the author's own rules (no em dashes, no bold, no hedging words, and a few more). **Edit it before your first draft** so GhostWriter doesn't flag habits that are actually yours. Each rule is a name, a pattern, and a severity: `error` blocks with a warning banner, `warn` just highlights.
- **Your voice profile**: edit `VOICE_PROFILE.md` in the **Voice** tab anytime. Post shapes you rename there show up in the Write tab's **Archetype** menu automatically.
- **Speed vs. depth**: `ANTHROPIC_EFFORT` in `server/.env` (`low`, `medium`, `high`, `xhigh`, `max`). `medium` was the best balance of speed and prose quality in testing.
- **Model**: `ANTHROPIC_MODEL` in `server/.env`.
- **Look & feel**: every color, font, size, and spacing value lives in `src/theme.css`. Run `npm run build` after changing anything in `src/`.

Restart GhostWriter after changing `server/.env`.

## Troubleshooting

- **"Failed to authenticate" or "OAuth session expired"**: your Claude Code sign-in expired. Run `claude`, type `/login`, sign in again, then type `/exit`. No need to restart GhostWriter.
- **Nothing happens at `localhost:3117`**: make sure the `npm start` window is still open and running.
- **npm warns that `fsevents` has install scripts**: that's an optional macOS file watcher used only by `npm run dev`. `npm run build` and `npm start` don't need it, so you can ignore the warning.
- **A template upload fails**: the error names a log file in `data/templates/` showing exactly what went wrong.

## Disclaimer

GhostWriter is an independent project and is not affiliated with or endorsed by Anthropic. Drafts are a starting point: the model only knows what's in your brief and your past posts, so it can get details wrong. Always check the facts before you publish.

## History

### v1.0.0: December 17, 2026

First public release: voice analysis, generation, audit, linting, in-app editing, past drafts, GhostBuilder, and light & dark themes.

## License

MIT. See [LICENSE](LICENSE).

The bundled fonts, [DM Sans](src/assets/fonts/DM-Sans-OFL.txt) and [Space Grotesk](src/assets/fonts/Space-Grotesk-OFL.txt), are licensed under the SIL Open Font License.
