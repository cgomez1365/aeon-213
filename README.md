# AEON 2.1.3

**Your personal AI operating environment. Modular. Local. Yours.**

*A [Broken Gear Industries](https://broken-gear-industries.pages.dev/) project.*

---

## License — read this first

AEON is **free to use, forever** — personally, in your organization, or in a non-profit. Modify it however you like for your own use. Your blocks are your property.

AEON is **not free to redistribute**: no reselling, no repackaging into other products, no re-uploading modified or unmodified copies. Full terms: [LICENSE](LICENSE) · [Terms of Use](TERMS_OF_USE.md).

Paid blocks from the official store carry their own per-purchase EULA.

---

## Quick Start

1. **Double-click `LAUNCH.bat`**
2. It creates `.env` automatically and opens it in Notepad
3. Add your AI key (see the provider guide below)
4. Save `.env`, then double-click `LAUNCH.bat` again
5. AEON opens at `http://localhost:3000`
6. Complete the Settings wizard — you're in

No database. No cloud account. Just Node.js and an AI key.

---

## Requirements

- **Node.js 18+** — https://nodejs.org (download the LTS version)
- **An AI provider** — see the full guide below. Several are free.
- **Windows** — for `LAUNCH.bat`. Mac/Linux: open a terminal and run `node server/server.js`

---

## AI Providers — Full Setup Guide

AEON supports 7 providers. You only need one. Pick whichever fits your situation.

To switch providers at any time: edit `.env`, change `AI_PROVIDER` and `AI_MODEL`, save, restart `LAUNCH.bat`.

---

### 1. OpenAI (Default)

**Best for:** most users. GPT-4o is fast, capable, and widely supported.
**Cost:** paid. ~$0.01–0.03 per typical AEON session.

**Setup:**

1. Go to https://platform.openai.com/api-keys
2. Click **Create new secret key** → copy it
3. Open your `.env` file and set:

```
AI_PROVIDER=openai
AI_MODEL=gpt-4o
OPENAI_API_KEY=sk-...your-key-here...
```

**Available models:**

| Model | Speed | Cost | Notes |
|---|---|---|---|
| `gpt-4o` | Fast | Medium | Best default. Recommended. |
| `gpt-4o-mini` | Very fast | Low | Good for most tasks, cheaper. |
| `gpt-4-turbo` | Medium | Higher | Longer context window. |
| `gpt-3.5-turbo` | Fast | Very low | Basic tasks only. |

---

### 2. Anthropic (Claude)

**Best for:** long documents, nuanced writing, analysis. Claude is excellent at following detailed instructions.
**Cost:** paid. Similar to OpenAI pricing.

**Setup:**

1. Go to https://console.anthropic.com/
2. Click **API Keys** in the sidebar → **Create Key** → copy it
3. Open your `.env` and set:

```
AI_PROVIDER=anthropic
AI_MODEL=claude-sonnet-5
ANTHROPIC_API_KEY=sk-ant-...your-key-here...
```

**Available models:**

| Model | Speed | Cost | Notes |
|---|---|---|---|
| `claude-sonnet-5` | Fast | Medium | Best default. Recommended. |
| `claude-opus-4-8` | Medium | Higher | Most capable. Best for complex research. |
| `claude-haiku-4-5-20251001` | Very fast | Low | Lightweight tasks. |

---

### 3. Ollama — 100% Free, 100% Local

**Best for:** privacy, offline use, no API costs. Runs entirely on your machine. No data leaves your computer.
**Cost:** free. Uses your CPU/GPU.
**Trade-off:** slower than cloud APIs. Needs a decent computer (8GB+ RAM for most models).

**Setup:**

1. Download and install Ollama: https://ollama.com/download
2. Open a terminal (Command Prompt or PowerShell) and pull a model:
   ```
   ollama pull llama3
   ```
   (this downloads the model, ~4GB for llama3 — do this once)
3. Start the Ollama server (it may start automatically after install):
   ```
   ollama serve
   ```
4. Open your `.env` and set:

```
AI_PROVIDER=ollama
AI_MODEL=llama3
OLLAMA_BASE_URL=http://localhost:11434
```

**Available models** (run `ollama pull <model>` for each):

| Model | Size | Notes |
|---|---|---|
| `llama3` | ~4GB | Best general-purpose. Start here. |
| `mistral` | ~4GB | Fast and capable. Great alternative. |
| `phi3` | ~2GB | Microsoft's small model. Good on low-RAM machines. |
| `gemma2` | ~5GB | Google's open model. Strong reasoning. |
| `codellama` | ~4GB | Best for code generation. |
| `llava` | ~4GB | Vision model — can describe images. |
| `qwen2.5` | ~4GB | Strong multilingual support. |

**Using Ollama for embeddings too (fully local Second Brain):**

By default AEON uses OpenAI for embeddings even when chat uses Ollama.
To make embeddings local too:
```
ollama pull nomic-embed-text
```
Then add to `.env`:
```
EMBED_PROVIDER=ollama
EMBED_MODEL=nomic-embed-text
```
Now AEON runs with zero external API calls.

---

### 4. Groq

**Best for:** speed. Groq's inference hardware is dramatically faster than cloud GPU providers. llama3 70B in ~1 second.
**Cost:** free tier available. Generous rate limits.

**Setup:**

1. Go to https://console.groq.com
2. Sign up (free) → click **API Keys** → **Create API Key** → copy it
3. Open your `.env` and set:

```
AI_PROVIDER=groq
AI_MODEL=llama-3.1-70b-versatile
GROQ_API_KEY=gsk_...your-key-here...
```

**Available models:**

| Model | Speed | Notes |
|---|---|---|
| `llama-3.1-70b-versatile` | Extremely fast | Best quality. Recommended. |
| `llama-3.1-8b-instant` | Blazing fast | Smaller, great for quick tasks. |
| `mixtral-8x7b-32768` | Very fast | Long context window (32K tokens). |
| `gemma2-9b-it` | Very fast | Google Gemma. Solid alternative. |
| `llama-3.2-90b-text-preview` | Fast | Most capable Groq model. |

---

### 5. Grok (xAI)

**Best for:** users who want xAI's model. Strong reasoning and current-events awareness.
**Cost:** paid. Check https://x.ai/api for current pricing.

**Setup:**

1. Go to https://console.x.ai
2. Sign in with your X (Twitter) account or create one
3. Navigate to **API Keys** → **Create API Key** → copy it
4. Open your `.env` and set:

```
AI_PROVIDER=grok
AI_MODEL=grok-beta
GROK_API_KEY=xai-...your-key-here...
```

**Available models:**

| Model | Notes |
|---|---|
| `grok-beta` | Current default. Solid general-purpose. |
| `grok-2` | More capable. Higher cost. |
| `grok-2-mini` | Faster, cheaper version of grok-2. |

---

### 6. Gemini (Google)

**Best for:** users in the Google ecosystem. Gemini Flash is very fast and has a generous free tier.
**Cost:** free tier available (Gemini Flash). Paid tiers for higher usage.

**Setup:**

1. Go to https://aistudio.google.com/app/apikey
2. Sign in with your Google account
3. Click **Create API Key** → copy it
4. Open your `.env` and set:

```
AI_PROVIDER=gemini
AI_MODEL=gemini-1.5-flash
GEMINI_API_KEY=AIza...your-key-here...
```

**Available models:**

| Model | Speed | Cost | Notes |
|---|---|---|---|
| `gemini-1.5-flash` | Very fast | Free tier | Best starting point. Recommended. |
| `gemini-1.5-pro` | Medium | Paid | Longer context, stronger reasoning. |
| `gemini-2.0-flash-exp` | Fast | Free (experimental) | Latest generation. |

---

### 7. Other (Any OpenAI-Compatible Endpoint)

**Best for:** LM Studio, Together AI, OpenRouter, Perplexity, Mistral, Fireworks, or any provider that speaks the OpenAI chat completions format. If it has a `/v1/chat/completions` endpoint, it works here.

**Setup:**

1. Get the base URL and API key from your provider
2. Open your `.env` and set:

```
AI_PROVIDER=other
AI_MODEL=the-model-name-from-your-provider
OTHER_BASE_URL=https://your-provider.com/v1
OTHER_API_KEY=your-key-here
```

**Common providers and their URLs:**

| Provider | Base URL | Notes |
|---|---|---|
| **LM Studio** (local) | `http://localhost:1234/v1` | No key needed. Set `OTHER_API_KEY=not-needed`. |
| **Together AI** | `https://api.together.xyz/v1` | https://api.together.ai |
| **OpenRouter** | `https://openrouter.ai/api/v1` | Access 100+ models from one key. https://openrouter.ai |
| **Perplexity** | `https://api.perplexity.ai` | Web-search-augmented AI. https://perplexity.ai |
| **Mistral** | `https://api.mistral.ai/v1` | https://console.mistral.ai |
| **Fireworks AI** | `https://api.fireworks.ai/inference/v1` | Very fast inference. https://fireworks.ai |
| **Anyscale** | `https://api.endpoints.anyscale.com/v1` | https://anyscale.com |

**LM Studio example (fully local, free):**
1. Download LM Studio: https://lmstudio.ai
2. Download a model inside LM Studio
3. Start the local server in LM Studio (click "Local Server" tab → Start Server)
4. Set in `.env`:
```
AI_PROVIDER=other
AI_MODEL=whatever-model-you-loaded-in-lmstudio
OTHER_BASE_URL=http://localhost:1234/v1
OTHER_API_KEY=not-needed
```

---

## Embeddings & Second Brain

Second Brain uses semantic search — it converts your documents into vectors to find meaning, not just keywords. This requires an embeddings model.

**Default:** uses OpenAI `text-embedding-ada-002` (requires `OPENAI_API_KEY`)

**If you don't want to use OpenAI for embeddings**, you have two options:

**Option A — Keep OPENAI_API_KEY just for embeddings:**
Set your chat provider to whatever you want, but keep `OPENAI_API_KEY` set too.
```
AI_PROVIDER=groq        ← chat uses Groq
GROQ_API_KEY=gsk_...
OPENAI_API_KEY=sk-...   ← embeddings still use OpenAI
```

**Option B — Use Ollama for fully local embeddings:**
```bash
ollama pull nomic-embed-text
```
Then in `.env`:
```
EMBED_PROVIDER=ollama
EMBED_MODEL=nomic-embed-text
```
Combined with `AI_PROVIDER=ollama`, this gives you a fully local AEON with zero external calls.

---

## Switching Providers

You can switch at any time without losing any data. Data lives in `/data/` and is provider-agnostic.

1. Edit `.env`
2. Change `AI_PROVIDER`, `AI_MODEL`, and the matching key
3. Save
4. Close the LAUNCH.bat window and re-open it

That's it. All your memories, files, and research stay intact.

---

## What's Inside

| Block | What It Does |
|---|---|
| ⚙️ Settings | First-run wizard. AI provider config. System hub. |
| 🏠 Dashboard | System health. Block status. Recent activity. |
| 🧠 Memory | Save anything for AEON to remember. Searchable. |
| ✍️ Writer | AI writing assistant. Generate, edit, save drafts. |
| 📁 Files | Upload PDFs/docs. Auto-embeds → Second Brain. |
| 🔬 Deep Research | Multi-step AI research. Structured reports. |
| 📊 Activity | Full audit log. Every action, timestamped. |
| 🌐 Second Brain | Ask anything. Searches all your files and memories. |
| 🌍 Roam | Cloud sync, remote access, and cloud hosting — free tiers, zero terminal. |
| 🧩 Block Template | Starter scaffold for building your own blocks. Copy, rename, ship. |

---

## Make It Yours — Build Your Own Blocks

AEON is designed to be extended. Every block is a self-contained folder: one manifest, one routes file, one UI file. If you can describe what you want, an AI coding tool can build it.

**Recommended tools:**

- **[Claude Code](https://claude.ai/code)** — Point it at your AEON folder and tell it what you want. It reads the existing blocks, understands the pattern, and builds new ones to spec.
- **[Antigravity](https://antigravity.dev)** — AI-native IDE. Great for iterating on block UIs and routes with live feedback.
- **[Cursor](https://cursor.sh)** — Open the aeon-213 folder, highlight any block, ask it to build a variation.
- **[Windsurf](https://codeium.com/windsurf)** — Strong at multi-file edits across manifest, routes, and UI in one pass.

**Tell your IDE:**
> "Look at `blocks/memory/` as a reference. Build me a block called `journal` that lets me write dated entries and search them. Same manifest + routes + index.html structure."

AEON auto-discovers it on next restart. No imports. No registry. Just drop the folder.

---

## The Core Flow

```
Upload a PDF in Files
       ↓
Text extracted + chunked + embedded automatically
       ↓
Ask a question in Second Brain
       ↓
AEON finds the most relevant chunks by semantic similarity
       ↓
AI writes a grounded answer, citing your sources
```

---

## File Structure

```
aeon-201/
├── LAUNCH.bat              ← Start here. One click.
├── .env                    ← Your secrets (never commit this)
├── .env.example            ← Template — all options documented
│
├── server/                 ← 🧠 Brain: Express server + block auto-loader
│   ├── server.js
│   └── block-loader.js
│
├── blocks/                 ← 🫀 Organs: 8 self-contained blocks
│   ├── settings/           Each block = manifest.json + routes.js + index.html
│   ├── dashboard/
│   ├── memory/
│   ├── writer/
│   ├── files/
│   ├── deep-research/
│   ├── activity/
│   └── second-brain/
│
├── services/               ← 💪 Muscles: Shared logic all blocks import
│   ├── ai.js               (all AI/LLM calls — swap providers here)
│   ├── memory.js           (read/write the memory store)
│   ├── storage.js          (file system operations)
│   └── embeddings.js       (vector store for Second Brain)
│
├── settings/               ← ⚡ Nerves: Single source of truth for config
│   └── settings.json
│
├── rules/                  ← 🩸 Blood Vessels: What each block is allowed to do
│   └── rules.json
│
├── security/               ← 🩸 Blood Vessels: Enforcement on every request
│   └── security.js
│
├── public/                 ← 🎨 Skin: Shared CSS + JS across all block UIs
│   ├── css/aeon.css
│   └── js/aeon.js
│
└── data/                   ← 💾 Persistent store (auto-created on first run)
    ├── memory/             one .json file per memory
    ├── files/              uploaded files + metadata
    ├── embeddings/         vector chunks for Second Brain
    ├── research/           deep research reports
    ├── drafts/             writer drafts
    └── activity.log        append-only event log
```

---

## Adding a New Block

1. Create `blocks/your-block/` with three files:
   - `manifest.json` — name, version, description, permissions
   - `routes.js` — Express router (auto-mounted at `/api/your-block/*`)
   - `index.html` — UI (auto-served at `/blocks/your-block`)
2. Add the block to `settings/settings.json` → `blocks` section
3. Add permissions to `rules/rules.json` → `blocks` section
4. Restart AEON — it auto-discovers the block

No imports to update. No registry to modify.

---

## Troubleshooting

**"AEON is not configured yet" on every page**
→ Go to `http://localhost:3000/blocks/settings` and complete the setup wizard.

**Second Brain returns no results**
→ Upload files in the Files block first. Check that `OPENAI_API_KEY` (or `EMBED_PROVIDER=ollama`) is set — embeddings require this separately from chat.

**Ollama errors: "connection refused"**
→ Ollama isn't running. Open a terminal and run: `ollama serve`

**Ollama errors: "model not found"**
→ You haven't pulled the model yet. Run: `ollama pull llama3` (or whatever model you set in `AI_MODEL`)

**Port 3000 already in use**
→ Add `PORT=3001` to `.env` (or any open port). Restart.

**File upload fails**
→ Check the file is PDF, TXT, or MD. Max 25MB. Check `aeon-server.log` for details.

**AI calls fail with auth error**
→ Double-check your API key in `.env`. Make sure there are no spaces around the `=` sign. Restart after editing `.env`.

**Server log**
→ `aeon-server.log` in the AEON folder. Open it in any text editor.

---

## Architecture Principles

- **Manifest as truth** — every block declares itself in `manifest.json`
- **Settings as nervous system** — one `settings.json`, all blocks read from it, only the Settings block writes to it
- **Services as muscles** — blocks import shared logic, never duplicate it
- **Rules as blood vessels** — permissions live in `rules.json`, enforced by `security.js` on every API call
- **No database** — JSON files in `/data/`. To upgrade to a real DB, replace the service implementations — blocks never notice.

---

## Community License

AEON is **free to use forever** — personally, in your organization, or in a non-profit. Modify it however you like for your own use. Your blocks are your property.

AEON is **not free to redistribute or white-label**: no reselling, no repackaging into other products, no re-uploading modified or unmodified copies. Full terms: [LICENSE](LICENSE) · [Terms of Use](TERMS_OF_USE.md)

Questions or commercial licensing: [broken-gear-industries.pages.dev](https://broken-gear-industries.pages.dev/)

---

*AEON 2.1.3 — Build your own intelligence layer.*

*A [Broken Gear Industries](https://broken-gear-industries.pages.dev/) project.*
