# Settings — Troubleshooting

## Changes saved but blocks still use the old model / provider

**Cause:** Settings writes to `.env` and the server hot-reloads env vars on each AI call. Most blocks pick up changes on the next request without a restart.

**Fix:** If a block seems stuck on old settings, restart AEON (close and run LAUNCH.bat). The `.env` file is re-read on boot.

---

## API key saved but AI calls still fail with "no key"

**Cause:** The key may have been saved with extra spaces, or the provider name doesn't match.

**Fix:** Go back to Settings, delete the key field, retype it (don't paste from a place that adds invisible characters), and save again.

---

## "Invalid API key" from the provider

**Cause:** The key is correct but the wrong provider is selected. Example: an OpenAI key set while `AI_PROVIDER=gemini`.

**Fix:** Make sure **AI Provider** and **API Key** match. Each provider uses a different key format — OpenAI keys start with `sk-`, Anthropic with `sk-ant-`, Groq with `gsk_`.

---

## Search provider changed to DuckDuckGo but Deep Research still shows "via wikipedia"

**Cause:** An older `blocks/deep-research/config.json` had the provider hardcoded.

**Fix:** This is fixed in the current version. Check `blocks/deep-research/config.json` — `"provider"` should be `""` (blank = follow Settings).

---

## Settings page is blank after saving

**Cause:** A JavaScript error or malformed JSON in `settings/settings.json`.

**Fix:** Open F12 → Console to find the error. If `settings.json` is corrupt, you can delete it — AEON recreates it from the default template on next boot. You'll need to re-enter your API keys.

---

## Ollama model set but AEON says "model not found"

**Cause:** The Ollama app isn't running, or the model name doesn't match exactly what Ollama has installed.

**Fix:** Open Ollama (check the system tray). Run `ollama list` in a terminal to see exact model names — copy the name exactly as shown (e.g., `llama3.2:latest` not `llama3.2`).
