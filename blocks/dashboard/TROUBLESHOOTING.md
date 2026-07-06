# Dashboard — Troubleshooting

## "No AI model configured" warning on the dashboard

**Cause:** The AI provider and model haven't been set in Settings yet.

**Fix:** Go to **Settings → AI Provider** and enter your API key and model name. The dashboard reads this on every load — the warning disappears as soon as Settings is saved.

---

## Dashboard shows stale stats (memory count, file count is wrong)

**Cause:** Stats are fetched once on page load. If you added items in another block and came back immediately, the count may lag.

**Fix:** Refresh the page. Stats are live but not pushed automatically.

---

## Quick-action buttons do nothing

**Cause:** The target block may have been removed, or the server route didn't load.

**Fix:** Check that the block folder exists under `blocks/`. If you removed a block, the dashboard button for it will still appear until you restart AEON.

---

## Dashboard is blank / white screen

**Cause:** A JavaScript error during render, usually caused by a malformed `settings.json`.

**Fix:** Open your browser's developer tools (F12 → Console) and look for the error. The most common cause is a corrupt `settings/settings.json` — you can delete it and AEON will recreate it from the template on next boot (you'll need to re-enter your API key).

---

## "Not initialized" and redirected to Settings on every boot

**Cause:** `settings.json` is missing or the `_initialized` flag was never set.

**Fix:** Go through the Settings setup and click **Save**. Once saved, `_initialized: true` is written and the redirect stops.
