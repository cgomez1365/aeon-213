# Block Template — Builder's Bible

This is not a troubleshooting guide. This is a blank canvas.

Use this block to **store ideas for blocks you want to build** — things like an AI-assisted scheduler, a habit tracker, an invoice generator, or a custom dashboard. Write one idea per card. When you're ready to build one, hand this folder to an AI coding assistant and say the magic words below.

---

## How to build a block with an AI assistant

### Step 1 — Save your idea first

Open the Block Template block in AEON and write your idea as a card. Include:
- What it does in one sentence
- What data it stores (list, calendar, images, etc.)
- Any specific behaviors you want (AI actions, search, reminders)

### Step 2 — Open the folder in your AI assistant

**Claude Code (recommended):**
1. Open a terminal in the `blocks/block-template/` folder
2. Run: `claude`
3. Say: *"Read TROUBLESHOOTING.md completely. Then read routes.js, index.html, and manifest.json. Then ask me which idea to build."*

**Antigravity / browser AI:**
1. Drag the entire `blocks/block-template/` folder into the conversation
2. Say: *"Read everything in this folder, especially TROUBLESHOOTING.md. Then ask me which of my saved ideas to build."*

**Codex / GitHub Copilot Workspace:**
1. Open the repo root in Copilot Workspace
2. Reference `blocks/block-template/TROUBLESHOOTING.md` as context
3. Create a task: *"Build a new block based on the patterns in block-template"*

### Step 3 — The exact prompt to give the AI

Copy and paste this word for word:

> "You are building a new block for AEON — a modular AI workspace that runs locally on Node.js/Express. Read the full Builder's Bible (TROUBLESHOOTING.md in this folder) before writing a single line of code. Then analyze: server/server.js (boot + block loader), services/ai.js (never call AI providers directly — always use this), public/js/aeon.js (shared frontend helpers), and one existing block like blocks/memory/ for reference. Then ask me: what is the block idea, and any follow-up questions you need. Only start building after you have clear answers. Output three files: manifest.json, routes.js, index.html. Do not hardcode any API key, model name, provider, or URL."

The AI will ask you clarifying questions, then build the complete block ready to drop into `blocks/`.

---

## The 3-file contract (what every block must have)

Every block is exactly 3 files in its own folder under `blocks/`:

```
blocks/your-block-name/
  manifest.json   ← who you are (name, icon, sidebar order)
  routes.js       ← your API (Express router, loaded automatically)
  index.html      ← your UI (served at /blocks/your-block-name)
```

That's it. The server discovers and loads everything automatically — no registration, no config changes needed.

---

## Rules the AI must follow (no exceptions)

### Never hardcode anything

| Wrong | Right |
|-------|-------|
| `model: 'gpt-4o'` | `const { complete } = require('../../services/ai')` |
| `fetch('https://api.openai.com/...')` | `await complete(prompt, systemPrompt)` |
| `process.env.OPENAI_API_KEY` | handled inside services/ai.js |
| `provider: 'gemini'` in config.json | `"provider": ""` (blank = follow Settings) |
| `apiKey: 'sk-...'` anywhere | never — keys live in .env, managed by Settings |

### Always use shared services

```js
// AI — one call, works with any provider the user configured
const { complete, chat } = require('../../services/ai');
const answer = await complete('your prompt here', 'your system prompt');

// Memory — save to the user's permanent knowledge base
const memory = require('../../services/memory');
await memory.save({ title: 'title', content: 'body', tags: ['tag'] });

// Search — web search with the user's configured provider
const search = require('../../services/search');
const results = await search.search('query');

// Embeddings — make your data semantically searchable
const embeddings = require('../../services/embeddings');
await embeddings.index(id, text);
const hits = await embeddings.search('query', 5);
```

### Storage pattern (one JSON file per record)

```js
const BLOCK_NAME = path.basename(__dirname);  // auto-names from folder
const DATA_DIR = path.join(__dirname, '../../data', BLOCK_NAME);
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// Save a record
const id = uuidv4();
fs.writeFileSync(path.join(DATA_DIR, `${id}.json`), JSON.stringify({ id, ...data }));

// List all records
const items = fs.readdirSync(DATA_DIR)
  .filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')));
```

### Routes must be Express Router, not app.get()

```js
const express = require('express');
const router = express.Router();

router.get('/items', (req, res) => { ... });
router.post('/items', async (req, res) => { ... });

module.exports = router;  // must export the router
```

### Frontend must use AEON helpers

```html
<script src="/public/js/aeon.js"></script>
<script>
  // API calls
  const data = await AEON.api('/api/your-block/items');

  // Capped list rendering (never render all items — cap at 30, add Show More)
  document.getElementById('list').innerHTML =
    AEON.capList(items, item => `<div class="card">${item.title}</div>`, shown, 'loadMore');

  // Notifications
  AEON.toast('Saved!', 'success');

  // Navigation
  AEON.nav('memory');  // goes to /blocks/memory
</script>
```

### HTML must use AEON's design system

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AEON — Your Block Name</title>
  <link rel="stylesheet" href="/public/css/aeon.css">
</head>
<body>
  <div id="app"></div>
  <script src="/public/js/aeon.js"></script>
  <script>
    function render() {
      document.getElementById('app').innerHTML = `
        <div class="aeon-layout">
          ${AEON.sidebar('your-block-name')}
          <main class="aeon-main">
            <div class="page-title">
              <h1>🧩 Your Block Name</h1>
              <div class="sub">One sentence describing what this does.</div>
            </div>
            <!-- your content here -->
          </main>
        </div>`;
    }
    render();
  </script>
</body>
</html>
```

CSS classes available (from `aeon.css`):
- Layout: `aeon-layout`, `aeon-sidebar`, `aeon-main`, `page-title`
- Cards: `card`, `card-sm`
- Buttons: `btn`, `btn-primary`, `btn-ghost`, `btn-danger`
- Forms: `form-input`, `form-textarea`, `form-select`, `form-label`
- Text: `text-muted`, `text-dim`, `text-sm`, `text-mono`
- Utils: `flex-between`, `mb-8`, `mb-16`, `gap-8`

---

## Manifest template (copy this exactly, rename my-block)

```json
{
  "name": "your-block-name",
  "label": "Your Block Label",
  "version": "1.0.0",
  "description": "One sentence: what this block does.",
  "icon": "🧩",
  "author": "you",
  "permissions": ["read:data/your-block-name", "write:data/your-block-name", "call:ai"],
  "loadOrder": 10
}
```

The `name` must match the folder name exactly. The sidebar shows `label` and `icon`.

---

## Common block patterns (give these to the AI as examples)

**List + detail (Memory, Files, Writer):** render a capped list on the left, full view on click. Pagination with `AEON.capList`. CRUD routes: GET list, GET one, POST create, PUT update, DELETE.

**Search + results (Deep Research, Second Brain):** input at top, results below. POST to trigger async operation, poll for result, display when done.

**Status dashboard (Roam, Dashboard):** read-only panels showing live state. GET /status, auto-refresh with setInterval, pill badges for on/off.

**Settings-style form (Settings):** key-value form that reads from and writes to server config. GET config, POST save, hot-reload without restart.

**Chat interface (Second Brain):** message thread, input at bottom, streaming or polled responses, history scroll.

---

## What NOT to build into a block

- Authentication/login — handled by the kernel (security/security.js)
- Routing/navigation — use `AEON.nav()` and the sidebar
- API key management — handled by Settings, read via `process.env`
- Database connections — use JSON file storage or the services layer
- External CSS frameworks — AEON.css is the design system; don't fight it

---

## Checklist before handing off to the AI

- [ ] I know what the block is called (becomes the folder name)
- [ ] I know what data it stores (list of X? calendar entries? settings?)
- [ ] I know what AI actions it performs (summarize? generate? analyze?)
- [ ] I know what it shows on screen (list? form? dashboard? chat?)
- [ ] I do NOT need the AI to invent any API keys or provider names

Hand the AI this file + that checklist filled in, and it has everything needed to build a complete, working, AEON-native block.
