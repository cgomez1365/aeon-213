# Deep Research Block

Turn any topic into a structured, cited research report in seconds.
Works out of the box — no accounts, no API keys, no setup beyond your AI provider.

---

## How it works

1. **You type a topic** ("causes of World War 1", "how does photosynthesis work")
2. **AEON generates targeted search queries** using your AI model
3. **Live sources are fetched** from Wikipedia (or a paid provider if you upgrade)
4. **AI writes a structured report** citing each source inline as [1], [2], [3]
5. **Report is saved** to your research history and Memory block automatically

---

## Search — what's built in

### Wikipedia (default — zero setup required)

Deep Research ships with **Wikipedia search built in**. No account, no API key, no configuration needed.

- Wikipedia's public API is free for everyone
- Returns real article pages with proper citations
- Covers history, science, math, literature, geography, and more
- Content is age-appropriate and fact-checked by editors
- Works in multiple languages (see config.json → search.language)

This is the default and will work for most homework and research tasks.

---

## Upgrading to live web search (optional)

Wikipedia covers a lot, but if you need **current news, recent events, or broader web results**, you can add a paid provider. All have free tiers — enough for thousands of searches per month.

### Option A — Serper (recommended for breadth)
Gives you Google Search results directly.

1. Go to https://serper.dev
2. Sign up (free) → copy your API key
3. Open AEON → Settings → Web Search
4. Set provider to `serper`, paste your key, save
5. That's it — restart is not required

**Free tier:** 2,500 queries/month

---

### Option B — Brave Search
Privacy-focused alternative to Google.

1. Go to https://brave.com/search/api/
2. Create a free account → get your API key
3. In AEON Settings → Web Search: set provider to `brave`, paste key

**Free tier:** 2,000 queries/month

---

### Option C — Tavily (built for AI)
Designed specifically for AI research agents — very accurate.

1. Go to https://tavily.com
2. Sign up → copy API key
3. In AEON Settings → Web Search: set provider to `tavily`, paste key

**Free tier:** 1,000 queries/month

---

## Block configuration (config.json)

This file lives at `blocks/deep-research/config.json` and controls how this block behaves.
You can edit it directly — changes take effect on the next research run (no restart needed).

```json
{
  "search": {
    "provider": "wikipedia",   ← change to "serper", "brave", or "tavily" to upgrade
    "resultsPerQuery": 5,      ← how many results to fetch per search query
    "language": "en"           ← Wikipedia language: "en", "es", "fr", "de", "pt", etc.
  },
  "safety": {
    "safeMode": true,          ← blocks adult-keyword queries (recommended for students)
    "addEducationalContext": true  ← appends "explained simply for students" to queries
  }
}
```

**config.json overrides .env** — if you set `provider` here, it takes precedence over `SEARCH_PROVIDER` in your .env file.

---

## Age safety / parental use

The block ships with `safeMode: true` in config.json.

When safe mode is on:
- Queries containing adult keywords (`explicit`, `adult`, `18+`, `nsfw`) are blocked
- All search queries include "explained simply for students" context
- Wikipedia sources are inherently age-appropriate

**For parents:** Safe mode is on by default. You don't need to change anything.
If you're installing AEON for a younger user, leave `safeMode: true` in config.json.

**To expand the blocked keywords** (e.g. add specific terms): edit `blockedKeywords` in config.json.
**To disable safe mode** (for adult research use): set `safeMode: false` in config.json.

---

## This block only needs your AI key

Deep Research reads **only two things** from your .env file:
- `AI_PROVIDER` — which AI to use for writing the report
- `AI_MODEL` — which model (defaults to the provider's best model automatically)

Search is handled by this block itself (Wikipedia built-in, or paid provider via Settings).
The block does **not** require its own separate API key to function.

---

## What makes a good research topic?

| Works well | Won't get great results |
|------------|------------------------|
| "causes of World War 1" | "is AI conscious" (too philosophical) |
| "how does photosynthesis work" | "what should I do with my life" |
| "French Revolution timeline" | "my opinion on climate change" |
| "Newton's laws of motion explained" | topics too recent for Wikipedia |

**Tip:** For current events (last few weeks), upgrade to Serper or Tavily for live web results.
Wikipedia is best for established knowledge, history, and science.

---

## Troubleshooting

**"No sources found"**
Wikipedia search didn't return results for your exact phrasing. Try rephrasing the topic
more specifically. If it keeps happening, your topic may be too niche for Wikipedia —
consider upgrading to Serper for broader web coverage.

**"AI model not configured"**
Your AI provider key is missing. Open Settings and add your API key there.
If you're using Ollama (local), make sure it's running: open a terminal and type `ollama list`.

**"Query blocked by safe mode"**
Your topic triggered the safe mode keyword filter. Either rephrase the topic to avoid
flagged words, or edit `blockedKeywords` in config.json if the block is too aggressive.

**Report has no citations [1][2]**
This happens when search is disabled (`provider: "none"`) or a provider key is missing.
The AI wrote from memory — the content is still accurate but not sourced.
Add a provider in config.json to get cited reports.

---

## Files in this folder

```
blocks/deep-research/
  manifest.json    — block registration (name, routes, permissions)
  routes.js        — server-side research pipeline
  index.html       — browser UI (search bar, progress, report viewer)
  config.json      — YOUR configuration file (search provider, safe mode, language)
  README.md        — this file
```
