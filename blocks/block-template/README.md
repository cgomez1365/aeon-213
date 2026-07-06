# AEON Block Template

**This folder is a complete, working block.** Copy it, rename it, build in it — then
drag your finished folder into `blocks/` and restart AEON (close the window, run
LAUNCH.bat). It appears in the sidebar automatically. That's the whole install.

Built for two audiences: an experienced developer, or an AI coding assistant
(Claude Code, Cursor, Antigravity...) that you point at this folder and say
"build me a block that does X."

---

## The contract — 3 files, nothing else required

```
your-block/
├── manifest.json   ← identity: name, icon, label. The sidebar reads this.
├── routes.js       ← your API. Express router, mounted at /api/<folder-name>/
└── index.html      ← your UI. Served at /blocks/<folder-name>
```

Rules the loader enforces:
- **Folder name = block name = URL.** Folder `habits` → API at `/api/habits/*`, UI at `/blocks/habits`. Lowercase, hyphens ok, no spaces.
- `manifest.json` must exist and be valid JSON, or the block is skipped (with a warning in the server log).
- `routes.js` must export an Express router (`module.exports = router`).
- No build step, no npm publish, no registration anywhere. Drop in, restart, done.

---

## Reading & writing data

**Your storage is a folder you own:** `data/<your-block>/`. Create it, write JSON
files into it. See `routes.js` for the exact pattern. Rules:

- One record = one JSON file (this is what makes cloud sync and backups work per-record).
- Never write outside `data/` — and never write into another block's data folder.
- `data/` is gitignored and auto-synced by the Roam block (if the user enables it) —
  you get backup and multi-device sync **for free, with zero code**, just by
  writing files there.

## Talking to AEON's brain (services)

Services are shared muscle — never call AI providers or parse files yourself:

```js
const { chat, complete } = require('../../services/ai');       // AI — any provider the user configured
const memory      = require('../../services/memory');           // read/save/search user memories
const embeddings  = require('../../services/embeddings');       // semantic search index
const search      = require('../../services/search');           // web search (wikipedia/duckduckgo/serper...)
const storage     = require('../../services/storage');          // uploaded files
```

Why this matters: the user picks their AI provider in Settings. If you call
`complete()`, your block works with OpenAI, Gemini, Groq, Ollama — automatically,
including all fallback and crash-recovery logic. If you hardcode a provider,
your block breaks the moment the user switches. **Never hardcode a provider,
model, or API key. Read nothing from .env directly unless you added the key.**

## Talking to other blocks

Two doors, pick by need:

1. **Shared services (preferred).** Want to save something the user can find later?
   `memory.save(...)` — now Memory, Second Brain, and search all see it.
   Want it semantically searchable? `embeddings.embed(...)`.
2. **HTTP to another block's API** — from your UI (`AEON.api('/api/files')`) or
   server-side (`fetch('http://localhost:'+(process.env.PORT||3000)+'/api/files')`).
   Treat other blocks' APIs like public APIs: they might not be installed —
   handle the 404.

**Never** `require()` another block's routes.js and never read another block's
data files directly. Blocks come and go; services are forever.

## The UI kit (public/js/aeon.js — loaded by your index.html)

```js
AEON.sidebar('your-block')          // the nav — pass your folder name for the active highlight
AEON.api(path, {method, body})      // fetch wrapper — throws on error, parses JSON
AEON.toast(msg, 'success'|'error'|'warn'|'info')
AEON.loading(true|false)            // global spinner
AEON.capList(items, mapFn, shown, 'moreFnName')  // capped lists — REQUIRED for any list that grows
```

Style with `/public/css/aeon.css` classes: `card`, `btn btn-primary/ghost/danger`,
`form-input`, `form-select`, `badge`, `page-title`, `text-dim`, `text-muted`.
Match the look — users notice a block that doesn't.

---

## Checklist before you drag it in

- [ ] Folder name is lowercase, no spaces, and not already in `blocks/`
- [ ] `manifest.json` parses (paste it into a JSON validator)
- [ ] No hardcoded providers, models, keys, ports, or usernames anywhere
- [ ] Every list the user can grow uses `AEON.capList` (no infinite scroll)
- [ ] Every route wrapped in try/catch → `res.status(500).json({ error: e.message })`
- [ ] Errors are plain English ("Could not reach X — check Y"), not stack traces
- [ ] Works when EMPTY: first-open with zero data shows a friendly hint, not a crash
- [ ] Data lives only in `data/<your-block>/`

## Common errors & fixes

| Symptom | Cause | Fix |
|---|---|---|
| Block missing from sidebar after restart | manifest.json invalid or missing | Check server log for `⚠ [name] Missing manifest.json`; validate the JSON |
| `Cannot GET /blocks/yourname` | index.html missing or folder name mismatch | File must be exactly `index.html` in the block root |
| API returns 404 | routes.js doesn't export a router, or crashed at load | Server log shows the require error; run `node -e "require('./blocks/yourname/routes.js')"` |
| "AEON is not defined" in browser console | forgot the script tag | `<script src="/public/js/aeon.js"></script>` before your script |
| AI calls fail only for some users | you hardcoded a provider/model | use `services/ai` `complete()`/`chat()` and pass no model |
| Writes vanish after Roam sync | you wrote outside `data/` | keep all state in `data/<your-block>/` |
| Block works, then breaks after another block is removed | you required that block's files | talk through services or HTTP only |

## Expansion ideas (what separates a good block from a template copy)

- **Push to Memory** — give users a "→ Memory" button (see writer block) so your
  block's output becomes part of their permanent, searchable knowledge.
- **Embed your content** — call `embeddings.embed({id, text, source: 'your-block', title})`
  and Second Brain can answer questions about your block's data.
- **AI actions** — a "Summarize" / "Suggest" button is one `complete()` call.
- **config.json in your block folder** — user-editable settings, read fresh on
  each request so changes apply without restart (see deep-research block).
- **Log meaningful events** — every API call is already audit-logged to the
  Activity block automatically; you get observability for free.

## Study these installed blocks (best real examples)

- `blocks/memory` — clean CRUD + pagination + auto-embedding
- `blocks/writer` — AI actions, undo/redo, selection editing
- `blocks/deep-research` — multi-step AI pipeline + per-block config.json
- `blocks/roam` — child processes, external APIs, state machines (advanced)
